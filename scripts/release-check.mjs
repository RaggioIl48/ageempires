// Online release contract (docs/ONLINE_RELEASE_CONTRACT.md): the executable gate a build must pass
// before it becomes the official installation. Run: npm run release:check [-- --public <https-origin>] [-- --promote]
//
// It builds the checked-out revision, serves it on an isolated loopback port (never the official
// 8080, never a tunnel), and checks the student page, the bundle, the game WebSocket, the teacher PIN
// behind a proxy, room codes, reconnection to the same seat, and the stale-release guard. With
// --public it repeats the HTTPS + WSS checks against the real public origin. With --promote, missing
// public evidence or a desktop launcher that points elsewhere is a failure, not a warning.
import { spawnSync } from 'node:child_process';
import { randomInt } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import WebSocket from 'ws';

export const OFFICIAL_BRANCH = process.env.CE_OFFICIAL_BRANCH ?? 'integration/classroom-empires-upgrade';
export const CANONICAL_REMOTE = /github\.com[/:]RaggioIl48\/ageempires(\.git)?$/i;
/** Files whose change can break the Online path; any change is listed for the reviewer. */
export const ONLINE_SURFACE = [
  'Classroom Empires.bat', 'Crear icono en el escritorio.bat', 'scripts/desktop-online.mjs', 'scripts/launcher-ops.mjs',
  'scripts/prepare.mjs', 'scripts/portable.mjs', 'server/src/index.ts', 'server/src/net/', 'server/src/lobby/',
  'shared/protocol.ts', 'client/src/net.ts', 'vite.config.ts', 'package.json', 'package-lock.json',
];
/** node:test suites of the desktop launcher; `npm run test:launcher`, this check and `npm test` run them all. */
export const LAUNCHER_SUITES = ['scripts/desktop-online.test.mjs', 'scripts/launcher-ops.test.mjs'];
const TIMEOUT = 8000;
const MODULE_ENTRY = /<script\b[^>]*\btype="module"[^>]*\bsrc="(\/assets\/[^"]+\.js)"/;

/** A game WebSocket client that keeps every message it receives. */
export function gameSocket(origin, headers) {
  const url = new URL('/ws', origin);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  const ws = new WebSocket(url, { headers, handshakeTimeout: TIMEOUT, followRedirects: false });
  const inbox = [];
  ws.on('message', (raw) => { try { inbox.push(JSON.parse(raw.toString())); } catch { /* not game JSON */ } });
  const client = {
    ws,
    send: (m) => ws.send(JSON.stringify(m)),
    next: (t, ms = TIMEOUT) => new Promise((done, fail) => {
      const until = Date.now() + ms;
      const look = () => {
        const i = inbox.findIndex((m) => m.t === t);
        if (i >= 0) return done(inbox.splice(i, 1)[0]);
        if (ws.readyState > WebSocket.OPEN) return fail(new Error(`connection closed while waiting for "${t}"`));
        if (Date.now() > until) return fail(new Error(`no "${t}" from the server`));
        setTimeout(look, 10);
      };
      look();
    }),
    close: () => ws.terminate(),
  };
  return new Promise((done, fail) => {
    ws.once('open', () => done(client));
    ws.once('error', fail);
  });
}

const PROXY = { 'x-forwarded-for': '203.0.113.9', 'cf-ray': 'release-check' };
const ROOM = { maxPlayers: 4, mapSize: 'normal', durationMin: 0, diplomacy: 'free', chat: true, fog: true, battlePause: 0 };

/**
 * Game-level checks over a running server: teacher PIN behind a proxy, room code, two students,
 * reconnection to the same seat, wrong code rejected. Every socket it opens is closed.
 */
export async function checkGameFlow(origin, pin) {
  const open = [];
  const connect = async (headers) => { const c = await gameSocket(origin, headers); open.push(c); return c; };
  try {
    const teacher = await connect(PROXY);
    teacher.send({ t: 'teacher' });
    const refused = await Promise.race([teacher.next('error').then(() => true), teacher.next('teacherOk').then(() => false)]);
    if (!refused) throw new Error('A proxied teacher was admitted without the PIN.');
    teacher.send({ t: 'teacher', pin });
    await teacher.next('teacherOk');
    teacher.send({ t: 'createRoom', settings: ROOM });
    const code = (await teacher.next('rooms')).rooms.at(-1)?.code;
    if (!code) throw new Error('The teacher could not create a room.');

    const stranger = await connect(PROXY);
    stranger.send({ t: 'join', code: code === 'ZZZZ' ? 'YYYY' : 'ZZZZ', name: 'Stranger' });
    await stranger.next('error');

    const ana = await connect(PROXY);
    ana.send({ t: 'join', code, name: 'Ana', faction: 'vikings' });
    const { token } = await ana.next('joined');
    const bruno = await connect(PROXY);
    bruno.send({ t: 'join', code, name: 'Bruno', faction: 'mongols' });
    await bruno.next('joined');
    teacher.send({ t: 'start', code });
    const first = await ana.next('welcome');
    await bruno.next('welcome');
    ana.close();
    const back = await connect(PROXY);
    back.send({ t: 'join', code, name: 'Ana', token });
    const again = await back.next('welcome');
    if (again.you !== first.you) throw new Error('Reconnection did not return the student to the same seat.');
    teacher.send({ t: 'closeRoom', code });
    for (;;) {
      const { rooms } = await teacher.next('rooms');
      if (!rooms.some((r) => r.code === code)) break;
    }
    return { code };
  } finally {
    for (const c of open) c.close();
  }
}

/** Public origin: HTTPS page with the expected revision and bundle, WSS ping, and a game reply over WSS. */
export async function checkPublicOrigin(origin, entry, bundle, revision) {
  const { verifyPublicStudentUrl } = await import('./desktop-online.mjs');
  await verifyPublicStudentUrl(origin, entry, bundle, revision);
  const probe = await gameSocket(origin);
  try {
    probe.send({ t: 'join', code: 'ZZZZ', name: 'release-check' });
    await probe.next('error');
  } finally {
    probe.close();
  }
}

/** Directory a launcher batch enters: its pushd line, or its own folder with `cd /d "%~dp0"`. */
export function launcherTarget(batText, batPath) {
  const pushd = /^\s*pushd\s+"([^"]+)"/im.exec(batText)?.[1];
  if (pushd) return pushd;
  return batPath && /^\s*cd\s+\/d\s+"%~dp0"/im.test(batText) ? dirname(batPath) : null;
}

/** Target path stored in a Windows shortcut (MS-SHLLINK LinkInfo local base path); null if none. */
export function lnkTarget(buf) {
  if (buf.length < 0x4c || buf.readUInt32LE(0) !== 0x4c) return null;
  const flags = buf.readUInt32LE(0x14);
  let at = 0x4c;
  if (flags & 1) at += 2 + buf.readUInt16LE(at);
  if (!(flags & 2)) return null;
  const headerSize = buf.readUInt32LE(at + 4);
  const cstr = (from, wide) => {
    if (wide) { let end = from; while (end + 1 < buf.length && buf.readUInt16LE(end)) end += 2; return buf.toString('utf16le', from, end); }
    let end = from; while (end < buf.length && buf[end]) end++; return buf.toString('latin1', from, end);
  };
  if (headerSize >= 0x24) {
    const off = buf.readUInt32LE(at + 0x1c);
    if (off) return cstr(at + off, true);
  }
  const off = buf.readUInt32LE(at + 0x10);
  return off ? cstr(at + off, false) : null;
}

/** Batch file a desktop entry starts: the .bat itself, or the .bat a .lnk points at. */
function launcherBatch(path) {
  if (!/\.lnk$/i.test(path)) return path;
  const target = lnkTarget(readFileSync(path));
  return target && /\.(bat|cmd)$/i.test(target) ? target : null;
}

function git(cwd, args) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', windowsHide: true, timeout: 10_000 });
  return r.status === 0 ? r.stdout.trim() : null;
}

/** Where the desktop launcher points: same repository, official branch. */
export function checkLauncher(entryPath, repoCommonDir, officialBranch = OFFICIAL_BRANCH) {
  if (!existsSync(entryPath)) return { ok: false, message: `desktop launcher not found: ${entryPath}` };
  const batPath = launcherBatch(entryPath);
  if (!batPath || !existsSync(batPath)) return { ok: false, message: `shortcut does not start a launcher batch: ${entryPath}` };
  const target = launcherTarget(readFileSync(batPath, 'utf8'), batPath);
  if (!target || !existsSync(target)) return { ok: false, message: `launcher target missing: ${target}` };
  const common = git(target, ['rev-parse', '--path-format=absolute', '--git-common-dir']);
  const branch = git(target, ['rev-parse', '--abbrev-ref', 'HEAD']);
  if (!common || resolve(common).toLowerCase() !== resolve(repoCommonDir).toLowerCase()) {
    return { ok: false, message: `launcher target is not this repository: ${target}` };
  }
  if (branch !== officialBranch) return { ok: false, message: `launcher target is on ${branch}, not ${officialBranch}` };
  return { ok: true, message: `launcher → ${target} (${branch} @ ${git(target, ['rev-parse', '--short', 'HEAD'])})`, target };
}

function parseArgs(argv) {
  const out = { promote: argv.includes('--promote'), public: null, base: OFFICIAL_BRANCH };
  const at = (flag) => { const i = argv.indexOf(flag); return i >= 0 ? argv[i + 1] : undefined; };
  out.public = at('--public') ?? process.env.CE_PUBLIC_ORIGIN ?? null;
  out.base = at('--base') ?? out.base;
  out.launcher = at('--launcher') ?? join(homedir(), 'Desktop', 'Classroom Empires.bat');
  return out;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const { ROOT } = await import('./prepare.mjs');
  const { buildMeta, currentRevision } = await import('./desktop-online.mjs');
  const { startGameServer } = await import('../server/src/net/server.ts');
  const results = [];
  const pass = (name, detail = '') => { results.push({ ok: true, name }); console.log(`  PASS  ${name}${detail ? ' — ' + detail : ''}`); };
  const fail = (name, error) => { results.push({ ok: false, name }); console.log(`  FAIL  ${name} — ${error?.message ?? error}`); };
  const warn = (name, msg) => console.log(`  WARN  ${name} — ${msg}`);
  const step = async (name, fn) => { try { pass(name, (await fn()) ?? ''); } catch (e) { fail(name, e); } };

  console.log('Classroom Empires · Online release check\n');
  // A. Identity and online surface.
  const revision = currentRevision();
  const head = git(ROOT, ['rev-parse', 'HEAD']);
  const branch = git(ROOT, ['rev-parse', '--abbrev-ref', 'HEAD']);
  const common = git(ROOT, ['rev-parse', '--path-format=absolute', '--git-common-dir']);
  const remote = git(ROOT, ['remote', 'get-url', 'origin']) ?? '';
  console.log(`  revision ${revision} on ${branch}\n  repository ${common}\n  origin ${remote || '(none)'}`);
  await step('revision is a clean commit (no local edits in client/server/shared/launcher)', () => {
    if (revision.endsWith('-local')) throw new Error('commit or stash local edits first');
  });
  if (!CANONICAL_REMOTE.test(remote)) warn('canonical remote', 'origin is not RaggioIl48/ageempires');
  const changed = (git(ROOT, ['diff', '--name-only', `${args.base}...HEAD`]) ?? '').split('\n').filter(Boolean);
  const online = changed.filter((f) => ONLINE_SURFACE.some((p) => f === p || (p.endsWith('/') && f.startsWith(p))));
  console.log(`\n  Online surface changed since ${args.base}: ${online.length ? '\n    ' + online.join('\n    ') : 'none'}`);
  if (online.includes('shared/protocol.ts')) warn('protocol', 'shared/protocol.ts changed: client and server must be promoted together');

  // B. Launcher test suite (not part of `npm test`).
  await step(`launcher suites (${LAUNCHER_SUITES.join(', ')})`, () => {
    const r = spawnSync(process.execPath, ['--import', 'tsx', '--test', '--test-reporter=tap', ...LAUNCHER_SUITES], { cwd: ROOT, encoding: 'utf8', windowsHide: true, timeout: 120_000 });
    const summary = /# pass (\d+)[\s\S]*# fail (\d+)/.exec(r.stdout ?? '');
    if (r.status !== 0 || !summary || summary[2] !== '0') throw new Error((r.stdout ?? '').slice(-600) || r.stderr);
    return `${summary[1]} passed`;
  });

  // C. Build this revision and serve it on an isolated loopback port.
  const dist = await mkdtemp(join(resolve(tmpdir()), 'ce-release-check-'));
  let server;
  try {
    const { build } = await import('vite');
    await build({ root: join(ROOT, 'client'), configFile: join(ROOT, 'vite.config.ts'), logLevel: 'error', build: { outDir: dist, emptyOutDir: false } });
    const indexPath = join(dist, 'index.html');
    await writeFile(indexPath, (await readFile(indexPath, 'utf8')).replace('</head>', buildMeta(revision) + '</head>'));
    const entry = (await readFile(indexPath, 'utf8')).match(MODULE_ENTRY)?.[1];
    const bundle = await readFile(join(dist, entry.slice(1)));
    const pin = String(randomInt(100000, 1000000));
    server = await startGameServer({ port: 0, host: '127.0.0.1', pin, staticDir: dist, buildRevision: revision });
    const local = `http://127.0.0.1:${server.port}`;
    const { verifyStudentUrl, verifyRunningRelease } = await import('./desktop-online.mjs');
    await step('HTTP page, revision header/meta, exact bundle and WebSocket ping', () => verifyStudentUrl(local, entry, bundle, revision));
    await step('stale-release guard rejects another revision', async () => {
      let rejected = false;
      await verifyRunningRelease(local, 'not-this-revision').catch(() => { rejected = true; });
      if (!rejected) throw new Error('a different revision was accepted');
    });
    await step('PIN behind proxy, room code, two students, reconnection to the same seat', () => checkGameFlow(local, pin).then(() => ''));

    // D. Public HTTPS/WSS (only with a real origin; never simulated).
    if (args.public) {
      await step(`public HTTPS + WSS at ${new URL(args.public).origin}`, () => checkPublicOrigin(args.public, entry, bundle, revision));
    } else if (args.promote) {
      fail('public HTTPS + WSS', new Error('not verified: pass --public <origin> of the running official server'));
    } else warn('public HTTPS + WSS', 'skipped (no --public origin); required with --promote');
  } catch (e) {
    fail('build and serve this revision', e);
  } finally {
    await server?.close();
    await rm(dist, { recursive: true, force: true, maxRetries: 3 });
  }

  // E. Desktop launcher.
  const launcher = checkLauncher(args.launcher, common);
  if (launcher.ok) pass('desktop launcher', launcher.message);
  else if (args.promote) fail('desktop launcher', new Error(launcher.message));
  else warn('desktop launcher', launcher.message);

  // F. Rollback reference.
  const previous = git(ROOT, ['rev-parse', '--short', args.base]);
  if (previous && !head.startsWith(previous)) {
    console.log(`\n  Rollback after promoting ${head.slice(0, 7)}: tag the current official revision first\n    git tag official-pre-${head.slice(0, 7)} ${previous}\n  and, if needed, in the official worktree: git switch --detach official-pre-${head.slice(0, 7)}`);
  } else {
    console.log(`\n  This revision is the official one (${head.slice(0, 7)}). Rollback targets are the official-pre-* tags (docs/ONLINE_RELEASE_CONTRACT.md).`);
  }
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${failed.length ? 'NOT READY' : 'READY'}: ${results.length - failed.length}/${results.length} checks passed.`);
  process.exitCode = failed.length ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await main().catch((e) => { console.error(e); process.exitCode = 1; });
}
