// The Online release contract (scripts/release-check.mjs) against a real game server: the checks
// pass on a healthy server and fail when the PIN, the room code or the launcher target is wrong.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { startGameServer, type RunningServer } from '../src/net/server.ts';
// @ts-expect-error plain JS release script
import { checkGameFlow, checkLauncher, launcherTarget, LAUNCHER_SUITES, ONLINE_SURFACE } from '../../scripts/release-check.mjs';

let server: RunningServer | null = null;
afterEach(async () => {
  await server?.close();
  server = null;
});

describe('online release contract', () => {
  it('passes PIN, room code, two students and reconnection on a healthy server', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1', pin: '482913', seed: 7 });
    const result = await checkGameFlow(`http://127.0.0.1:${server.port}`, '482913');
    expect(result.code).toMatch(/\w+/);
    // The room was closed by the check: nothing is left behind on the server.
    expect(server.lobby.rooms.size).toBe(0);
  }, 30_000);

  it('fails when the teacher PIN is wrong', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1', pin: '482913', seed: 7 });
    await expect(checkGameFlow(`http://127.0.0.1:${server.port}`, '000000')).rejects.toThrow();
  }, 30_000);

  it('reads the directory the desktop launcher enters', () => {
    expect(launcherTarget('@echo off\r\npushd "C:\\Games\\Classroom Empires"\r\n')).toBe('C:\\Games\\Classroom Empires');
    expect(launcherTarget('@echo off\r\ncd /d "%~dp0"\r\n', join('C:\\Install', 'Classroom Empires.bat'))).toBe(join('C:\\Install'));
    expect(launcherTarget('@echo off\r\nnode x.mjs\r\n')).toBeNull();
  });

  it('rejects a launcher that is missing or points outside this repository', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ce-launcher-'));
    try {
      expect(checkLauncher(join(dir, 'missing.bat'), '.git').ok).toBe(false);
      const bat = join(dir, 'Classroom Empires.bat');
      writeFileSync(bat, `@echo off\r\npushd "${dir}"\r\n`);
      const r = checkLauncher(bat, join(process.cwd(), '.git'));
      expect(r.ok).toBe(false);
      expect(r.message).toMatch(/not this repository/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('watches the launcher, network, lobby and protocol files', () => {
    for (const f of ['scripts/desktop-online.mjs', 'scripts/launcher-ops.mjs', 'server/src/net/', 'server/src/lobby/', 'shared/protocol.ts', 'Classroom Empires.bat']) {
      expect(ONLINE_SURFACE).toContain(f);
    }
  });

  // Regression guard: any change (art, simulation, interface) that breaks the desktop launcher's
  // reuse, recovery or verification logic fails `npm test`, not only `npm run test:launcher`.
  it('runs every launcher suite, and npm run test:launcher lists them all', () => {
    const pkg = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8'));
    for (const suite of LAUNCHER_SUITES) expect(pkg.scripts['test:launcher']).toContain(suite);
    const r = spawnSync(process.execPath, ['--import', 'tsx', '--test', '--test-reporter=tap', ...LAUNCHER_SUITES], {
      cwd: process.cwd(), encoding: 'utf8', windowsHide: true, timeout: 120_000,
    });
    const summary = /# pass (\d+)[\s\S]*# fail (\d+)/.exec(r.stdout ?? '');
    expect(r.stdout?.slice(-800), r.stderr).toMatch(/# fail 0/);
    expect(r.status).toBe(0);
    expect(Number(summary?.[1])).toBeGreaterThanOrEqual(20);
  }, 120_000);
});
