// Modo online desde el panel del profesor (túnel rápido de Cloudflare).
import { describe, expect, it, vi } from 'vitest';
import { parseClientMessage, type TunnelView } from '../../shared/protocol.ts';
import { Lobby } from '../src/lobby/lobby.ts';
import { EventEmitter } from 'node:events';
import { linkAlive, parseTunnelUrl, Tunnel } from '../src/net/tunnel.ts';

/** cloudflared de mentira: escribe el enlace que se le pide. */
function fakeSpawner(urls: string[], exitDelay = 1) {
  const children: EventEmitter[] = [];
  const argv: string[][] = [];
  const starts: number[] = [];
  const spawner = ((_exe: string, args: string[]) => {
    argv.push(args);
    starts.push(Date.now());
    const c = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter(), kill: () => { setTimeout(() => c.emit('exit', 0), exitDelay); return true; } });
    children.push(c);
    const url = urls[children.length - 1];
    setTimeout(() => c.stderr.emit('data', Buffer.from(`INF |  ${url}  |`)), 1);
    return c;
  }) as never;
  return { spawner, children, argv, starts };
}
const tick = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Msg = { t: string; [k: string]: unknown };
function conn(isLocal: boolean) {
  const inbox: Msg[] = [];
  return { inbox, c: { role: 'none', room: null, pinFails: 0, isLocal, send: (m: Msg) => inbox.push(m), congested: () => false, close: () => {} } };
}

describe('online mode (tunnel)', () => {
  it('reads the public link from what cloudflared prints', () => {
    const log = '2026-10-16T10:00:00Z INF |  https://brave-lion-river.trycloudflare.com  |';
    expect(parseTunnelUrl(log)).toBe('https://brave-lion-river.trycloudflare.com');
    expect(parseTunnelUrl('https://class.trycloudflare.com.example.test')).toBeNull();
    expect(parseTunnelUrl('connecting…')).toBeNull();
    expect(parseClientMessage(JSON.stringify({ t: 'tunnel', on: true }))).toEqual({ t: 'tunnel', on: true });
    expect(parseClientMessage(JSON.stringify({ t: 'tunnel', on: 'yes' }))).toBeNull();
  });

  it('without cloudflared it says how to install it (and does not crash)', () => {
    const seen: TunnelView[] = [];
    const t = new Tunnel(() => 8080, (v) => seen.push(v), () => null);
    t.start();
    expect(seen.at(-1)?.state).toBe('missing');
    expect(t.url).toBeNull();
  });

  it('shows the link only once it answers (a fresh link takes a while to exist on the internet)', async () => {
    const seen: TunnelView[] = [];
    let answers = 0;
    const { spawner } = fakeSpawner(['https://a-b-c.trycloudflare.com']);
    const t = new Tunnel(() => 8080, (v) => seen.push(v), () => 'cloudflared', async () => ++answers >= 3, 5, spawner);
    t.start();
    await tick(60);
    expect(answers).toBeGreaterThanOrEqual(3);
    expect(seen.at(-1)).toEqual({ state: 'on', url: 'https://a-b-c.trycloudflare.com' });
    expect(seen.filter((v) => v.state === 'on').length).toBe(1); // nunca antes de responder
    t.stop();
  });

  it('does not ask for a fresh link right away (the network DNS would remember "does not exist" for minutes)', async () => {
    const seen: TunnelView[] = [];
    const asked: number[] = [];
    const t0 = Date.now();
    const { spawner } = fakeSpawner(['https://late-dns.trycloudflare.com']);
    const t = new Tunnel(() => 8080, (v) => seen.push(v), () => 'cloudflared', async () => (asked.push(Date.now() - t0), true), 5, spawner, 80);
    t.start();
    await tick(40);
    expect(asked).toEqual([]); // todavía no
    await tick(100);
    expect(asked[0]).toBeGreaterThanOrEqual(75);
    expect(t.url).toBe('https://late-dns.trycloudflare.com');
    t.stop();
  });

  it('if the link dies, it opens a new one by itself', async () => {
    const seen: TunnelView[] = [];
    let dead = false;
    const { spawner, children } = fakeSpawner(['https://old-link.trycloudflare.com', 'https://new-link.trycloudflare.com']);
    const t = new Tunnel(() => 8080, (v) => seen.push(v), () => 'cloudflared', async (u) => !(dead && u.includes('old')), 5, spawner);
    t.start();
    await tick(30);
    expect(t.url).toBe('https://old-link.trycloudflare.com');
    dead = true;
    await tick(120);
    expect(children.length).toBe(2);
    expect(t.url).toBe('https://new-link.trycloudflare.com');
    t.stop();
  });


  it('points a Quick Tunnel at the actual IPv4 loopback listener', () => {
    const { spawner, argv } = fakeSpawner([]);
    const tunnel = new Tunnel(() => 31985, () => {}, () => 'cloudflared', async () => true, 5, spawner);
    try {
      tunnel.start();
      expect(argv).toEqual([['tunnel', '--no-autoupdate', '--url', 'http://127.0.0.1:31985']]);
    } finally {
      tunnel.stop();
    }
  });

  it('runs the managed connector with a token file and shares only the verified fixed HTTPS origin', async () => {
    vi.useFakeTimers();
    const managed = { origin: 'https://classes.example.test', tokenFile: 'C:/keys/connector.txt' };
    const { spawner, argv } = fakeSpawner(['https://ignored.trycloudflare.com']);
    let verifyReady!: () => void;
    const verify = vi.fn(() => new Promise<void>((resolve) => { verifyReady = resolve; }));
    const seen: TunnelView[] = [];
    const tunnel = new Tunnel(() => 8080, (v) => seen.push(v), () => 'cloudflared', async () => true, 5, spawner, 5, { named: managed, verify });
    try {
      tunnel.start();
      await vi.advanceTimersByTimeAsync(7);
      expect(argv).toEqual([['tunnel', '--no-autoupdate', 'run', '--token-file', managed.tokenFile]]);
      expect(verify).toHaveBeenCalledExactlyOnceWith(managed.origin);
      expect(tunnel.url).toBeNull();
      expect(seen.at(-1)?.state).toBe('starting');
      verifyReady();
      await vi.advanceTimersByTimeAsync(0);
      expect(tunnel.view()).toEqual({ state: 'on', url: managed.origin });
    } finally {
      tunnel.stop();
      vi.useRealTimers();
    }
  });

  it('retires the owned connector before replacement, and a stale verification cannot publish its link', async () => {
    vi.useFakeTimers();
    const { spawner, children } = fakeSpawner(['https://obsolete.trycloudflare.com', 'https://current.trycloudflare.com'], 80);
    let completeOld!: (value: boolean) => void;
    const verify = vi.fn((url: string) => url.includes('obsolete')
      ? new Promise<boolean>((resolve) => { completeOld = resolve; })
      : Promise.resolve(true));
    const tunnel = new Tunnel(() => 8080, () => {}, () => 'cloudflared', verify, 5, spawner);
    try {
      tunnel.start();
      await vi.advanceTimersByTimeAsync(20);
      tunnel.stop();
      tunnel.start();
      expect(children).toHaveLength(1);
      completeOld(true);
      await vi.advanceTimersByTimeAsync(79);
      expect(children).toHaveLength(1);
      expect(tunnel.url).toBeNull();
      await vi.advanceTimersByTimeAsync(20);
      expect(children).toHaveLength(2);
      expect(tunnel.url).toBe('https://current.trycloudflare.com');
    } finally {
      tunnel.stop();
      vi.useRealTimers();
    }
  });

  it('backs off with a finite number of replacements after connector exits and drops its old URL', async () => {
    vi.useFakeTimers();
    const { spawner, children, starts } = fakeSpawner(Array.from({ length: 5 }, (_, i) => 'https://run-' + i + '.trycloudflare.com'));
    const tunnel = new Tunnel(() => 8080, () => {}, () => 'cloudflared', async () => true, 5, spawner);
    try {
      tunnel.start();
      await vi.advanceTimersByTimeAsync(10);
      expect(tunnel.url).toBe('https://run-0.trycloudflare.com');
      const retryWaits = [];
      for (let i = 0; i < 4; i++) {
        expect(children).toHaveLength(i + 1);
        const exitedAt = Date.now();
        children[i].emit('exit', 1);
        expect(tunnel.url).toBeNull();
        await vi.advanceTimersByTimeAsync(5 * 2 ** i + 8);
        if (starts[i + 1] !== undefined) retryWaits.push(starts[i + 1] - exitedAt);
      }
      expect(children).toHaveLength(4);
      expect(retryWaits).toHaveLength(3);
      expect(retryWaits[1]).toBeGreaterThan(retryWaits[0]);
      expect(retryWaits[2]).toBeGreaterThan(retryWaits[1]);
      expect(tunnel.view().state).toBe('error');
      await vi.advanceTimersByTimeAsync(2000);
      expect(children).toHaveLength(4);
    } finally {
      tunnel.stop();
      vi.useRealTimers();
    }
  });

  it('withdraws a verified public URL during a failed check and republishes on recovery', async () => {
    vi.useFakeTimers();
    const publicUrl = 'https://health.trycloudflare.com';
    const { spawner, children } = fakeSpawner([publicUrl]);
    let ready = true;
    const verify = vi.fn(async () => { if (!ready) throw new Error('probe failed'); });
    const tunnel = new Tunnel(() => 8080, () => {}, () => 'cloudflared', async () => true, 50, spawner, 5, { verify });
    try {
      tunnel.start();
      await vi.advanceTimersByTimeAsync(10);
      expect(tunnel.url).toBe(publicUrl);
      ready = false;
      await vi.advanceTimersByTimeAsync(50);
      expect(tunnel.view().state).toBe('starting');
      expect(tunnel.url).toBeNull();
      ready = true;
      await vi.advanceTimersByTimeAsync(50);
      expect(tunnel.url).toBe(publicUrl);
      expect(children).toHaveLength(1);
    } finally {
      tunnel.stop();
      vi.useRealTimers();
    }
  });

  it('a link that does not exist is not alive', async () => {
    expect(await linkAlive('http://127.0.0.1:1')).toBe(false);
  });

  it('only the teacher on the server computer can turn it on or off; the link goes first for students', () => {
    let view: TunnelView = { state: 'off' };
    const calls: string[] = [];
    const lobby = new Lobby({
      pin: '1234',
      urls: () => (view.state === 'on' ? [view.url!, 'http://192.168.1.7:8080'] : ['http://192.168.1.7:8080']),
      tunnel: { start: () => calls.push('start'), stop: () => calls.push('stop'), view: () => view },
    });
    const local = conn(true), remote = conn(false);
    lobby.handle(local.c as never, { t: 'teacher' });
    expect(local.inbox.find((m) => m.t === 'tunnel')).toMatchObject({ state: 'off', canToggle: true });
    lobby.handle(remote.c as never, { t: 'teacher', pin: '1234' });
    expect(remote.inbox.find((m) => m.t === 'tunnel')).toMatchObject({ canToggle: false });

    lobby.handle(remote.c as never, { t: 'tunnel', on: true });
    expect(calls).toEqual([]);
    expect(remote.inbox.at(-1)?.t).toBe('error');

    lobby.handle(local.c as never, { t: 'tunnel', on: true });
    expect(calls).toEqual(['start']);
    view = { state: 'on', url: 'https://brave-lion-river.trycloudflare.com' };
    lobby.tunnelChanged();
    const msg = local.inbox.at(-1)!;
    expect(msg).toMatchObject({ t: 'tunnel', state: 'on', url: 'https://brave-lion-river.trycloudflare.com' });
    expect((msg.urls as string[])[0]).toBe('https://brave-lion-river.trycloudflare.com');
    lobby.handle(local.c as never, { t: 'tunnel', on: false });
    expect(calls).toEqual(['start', 'stop']);
  });
});
