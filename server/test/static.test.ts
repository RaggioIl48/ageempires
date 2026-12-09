// The server only serves files from the client folder, never outside it.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { startGameServer, type RunningServer } from '../src/net/server.ts';
import { TICK_MS } from '../../shared/data.ts';
import type { Conn } from '../src/lobby/conn.ts';
import type { ServerMessage } from '../../shared/protocol.ts';

let server: RunningServer;
let base: string;

/** Raw GET (without normalizing the path, like an attacker would). */
function get(path: string, headers: Record<string, string> = {}): Promise<{ status: number; body: string; headers: Record<string, string | string[] | undefined> }> {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port: server.port, path, method: 'GET', headers }, (res) => {
      let body = '';
      res.on('data', (d) => (body += d));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body, headers: res.headers }));
    });
    req.on('error', reject);
    req.end();
  });
}

beforeAll(async () => {
  base = mkdtempSync(join(tmpdir(), 'rts-static-'));
  mkdirSync(join(base, 'dist', 'assets'), { recursive: true });
  writeFileSync(join(base, 'dist', 'index.html'), '<h1>juego</h1>');
  writeFileSync(join(base, 'dist', 'assets', 'app.js'), 'console.log(1)');
  mkdirSync(join(base, 'dist', 'art'), { recursive: true });
  writeFileSync(join(base, 'dist', 'art', 'units.png'), 'PNG');
  writeFileSync(join(base, 'secreto.txt'), 'NO DEBE VERSE');
  server = await startGameServer({ port: 0, pin: '1234', host: '127.0.0.1', autoTick: false, staticDir: join(base, 'dist') });
});

afterAll(async () => {
  await server.close();
  rmSync(base, { recursive: true, force: true });
});

describe('static files', () => {
  it('serves the page and its files', async () => {
    expect((await get('/')).body).toContain('juego');
    const js = await get('/assets/app.js');
    expect(js.status).toBe(200);
    expect(js.body).toContain('console.log');
  });

  it('an unknown path returns the main page', async () => {
    expect((await get('/no-existe')).body).toContain('juego');
  });

  for (const path of ['/../secreto.txt', '/%2e%2e/secreto.txt', '/assets/../../secreto.txt', '/..%2fsecreto.txt', '/%2e%2e%5csecreto.txt']) {
    it(`does not leave the game folder: ${path}`, async () => {
      const r = await get(path);
      expect(r.body).not.toContain('NO DEBE VERSE');
    });
  }

  it('built code is cached forever; art is always re-checked (a 304 when unchanged)', async () => {
    expect((await get('/assets/app.js')).headers['cache-control']).toContain('immutable');
    const art = await get('/art/units.png');
    expect(art.headers['cache-control']).toBe('no-cache');
    const etag = art.headers.etag as string;
    expect(etag).toBeTruthy();
    const again = await get('/art/units.png', { 'If-None-Match': etag });
    expect(again.status).toBe(304);
    expect(again.body).toBe('');
    // La página siempre se revalida: una versión nueva del juego llega enseguida.
    expect((await get('/')).headers['cache-control']).toBe('no-cache');
  });

  it('a malformed URL does not crash the server', async () => {
    expect((await get('/%E0%A4%A')).status).toBe(400);
    expect((await get('/')).status).toBe(200);
  });
});

describe('who counts as "this computer" (teacher without a PIN)', () => {
  it('localhost and the computer\'s own network addresses; not other computers', async () => {
    const { isLocalAddress } = await import('../src/net/server.ts');
    const { networkInterfaces } = await import('node:os');
    expect(isLocalAddress('127.0.0.1')).toBe(true);
    expect(isLocalAddress('::1')).toBe(true);
    expect(isLocalAddress('::ffff:127.0.0.1')).toBe(true);
    const own = Object.values(networkInterfaces()).flat().find((a) => a && a.family === 'IPv4' && !a.internal);
    if (own) {
      expect(isLocalAddress(own.address)).toBe(true);
      expect(isLocalAddress(`::ffff:${own.address}`)).toBe(true);
    }
    expect(isLocalAddress('203.0.113.77')).toBe(false); // another computer
    expect(isLocalAddress(undefined)).toBe(false);
  });
});

describe('online-only server', () => {
  it('does not start the simulation when another server owns the port', async () => {
    const interval = vi.spyOn(globalThis, 'setInterval');
    try {
      await expect(startGameServer({ port: server.port, host: '127.0.0.1', pin: '1234' }))
        .rejects.toMatchObject({ code: 'EADDRINUSE' });
      expect(interval.mock.calls.some(([, delay]) => delay === TICK_MS)).toBe(false);
    } finally {
      interval.mock.calls.forEach(([, delay], index) => {
        const result = interval.mock.results[index];
        if (delay === TICK_MS && result?.type === 'return') clearInterval(result.value);
      });
      interval.mockRestore();
    }
  });


  it('withholds all sharing URLs until the public tunnel is verified', async () => {
    const instance = await startGameServer({
      port: 0, host: '127.0.0.1', pin: '1234', autoTick: false,
      urls: () => ['http://192.168.1.42:8080'],
      studentSite: 'https://pages.example.test/',
      tunnel: { verify: async () => {} },
    });
    try {
      const inbox: ServerMessage[] = [];
      const teacher: Conn = {
        role: 'none', room: null, pinFails: 0, isLocal: true,
        send: (message) => inbox.push(message), close: () => {}, congested: () => false,
      };
      instance.lobby.handle(teacher, { t: 'teacher' });
      expect(inbox.find((message) => message.t === 'teacherOk')?.urls).toEqual([]);
      expect(inbox.find((message) => message.t === 'tunnel')).toMatchObject({ state: 'off', urls: [] });
      expect(instance.startTunnel).toBeTypeOf('function');
    } finally {
      await instance.close();
    }
  });
});
