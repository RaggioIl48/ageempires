import { spawnSync } from 'node:child_process';
import { randomInt } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { connect, isIP } from 'node:net';
import { realpathSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';
import WebSocket from 'ws';
import { openBrowser, ROOT } from './prepare.mjs';
import { startGameServer } from '../server/src/net/server.ts';

const FOUNDATIONS = 'e7e0a2edcf5e4980188265aedc889776ce5466ff';
const TIMEOUT = 8000;
const MODULE_ENTRY = /<script\b[^>]*\btype="module"[^>]*\bsrc="(\/assets\/[^"]+\.js)"/;

export function currentRevision() {
  const run = (args) => spawnSync('git', args, { cwd: ROOT, encoding: 'utf8', windowsHide: true, timeout: 5000 });
  const head = run(['rev-parse', 'HEAD']);
  const commit = head.stdout?.trim();
  if (head.status !== 0 || !/^[0-9a-f]{40}$/.test(commit ?? '') ||
      run(['merge-base', '--is-ancestor', FOUNDATIONS, commit]).status !== 0) {
    throw new Error('Esta carpeta no contiene Foundations Release. Abre el iniciador del escritorio que apunta al worktree integrado.');
  }
  const changes = run(['status', '--porcelain', '--', 'client', 'server', 'shared', 'vite.config.ts', 'package-lock.json', 'scripts/desktop-online.mjs']);
  if (changes.status !== 0) throw new Error('No se pudo identificar el estado local de la compilación.');
  return changes.stdout.trim() ? commit + '-local' : commit;
}

export function buildMeta(revision) {
  return '<meta name="classroom-empires-build" content="' + revision + '">';
}

function verifySocket(origin) {
  const url = new URL('/ws', origin);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  return new Promise((res, rej) => {
    const socket = new WebSocket(url, { handshakeTimeout: TIMEOUT, followRedirects: false });
    const n = randomInt(2 ** 30);
    const timer = setTimeout(() => finish(new Error('WebSocket did not answer the game ping.')), TIMEOUT);
    function finish(error) {
      clearTimeout(timer);
      if (error) rej(error);
      else res();
      socket.terminate();
    }
    socket.once('error', finish);
    socket.once('close', () => {
      clearTimeout(timer);
      rej(new Error('WebSocket closed before the game ping was answered.'));
    });
    socket.once('open', () => socket.send(JSON.stringify({ t: 'ping', n })));
    socket.once('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        finish(msg.t === 'pong' && msg.n === n ? null : new Error('Unexpected game ping response.'));
      } catch {
        finish(new Error('Invalid game ping response.'));
      }
    });
  });
}

export async function verifyStudentUrl(origin, entry, expected, revision) {
  const request = (path) => fetch(new URL(path, origin), { signal: AbortSignal.timeout(TIMEOUT), redirect: 'error' });
  const page = await request('/');
  const html = await page.text();
  if (revision && (page.headers.get('x-classroom-empires-build') !== revision || !html.includes(buildMeta(revision)))) {
    throw new Error('The client and server did not report the expected release revision.');
  }
  if (!page.ok || html.match(MODULE_ENTRY)?.[1] !== entry) {
    throw new Error('The student page does not refer to the current build.');
  }
  const chunk = await request(entry);
  if (!chunk.ok || !chunk.headers.get('content-type')?.includes('javascript') ||
      !Buffer.from(await chunk.arrayBuffer()).equals(expected)) {
    throw new Error('The served compiled JavaScript differs from the current build.');
  }
  await verifySocket(origin);
}

function portBusy(port) {
  return new Promise((done) => {
    const socket = connect(port, '127.0.0.1');
    socket.setTimeout(1000, () => socket.destroy());
    socket.once('connect', () => { socket.destroy(); done(true); });
    socket.once('error', () => done(false));
    socket.once('close', () => done(false));
  });
}

export async function verifyPublicStudentUrl(origin, entry, expected, revision) {
  if (new URL(origin).protocol !== 'https:') throw new Error('The student link requires HTTPS and WSS.');
  await verifyStudentUrl(origin, entry, expected, revision);
}

export async function verifyRunningRelease(origin, revision) {
  const page = await fetch(new URL('/', origin), { signal: AbortSignal.timeout(TIMEOUT), redirect: 'error' });
  const html = await page.text();
  if (!page.ok || page.headers.get('x-classroom-empires-build') !== revision || !html.includes(buildMeta(revision))) {
    throw new Error('The process on the game port does not report the expected release revision.');
  }
  const entry = html.match(MODULE_ENTRY)?.[1];
  if (!entry) throw new Error('The running release has no compiled JavaScript entry.');
  const chunk = await fetch(new URL(entry, origin), { signal: AbortSignal.timeout(TIMEOUT), redirect: 'error' });
  if (!chunk.ok || !chunk.headers.get('content-type')?.includes('javascript') || !(await chunk.arrayBuffer()).byteLength) {
    throw new Error('The running release has no usable compiled JavaScript.');
  }
  await verifySocket(origin);
}

export function readOnlineSettings(env = process.env, args = process.argv.slice(2)) {
  if (args.includes('--lan')) throw new Error('Aula mode has been retired. Open the Classroom Empires Online launcher.');
  const rawPort = env.CE_ORIGIN_PORT ?? '8080';
  const port = Number(rawPort);
  if (!/^\d+$/.test(rawPort) || !Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid game origin port.');
  const origin = env.CE_TUNNEL_ORIGIN?.trim();
  const tokenFile = env.CE_TUNNEL_TOKEN_FILE?.trim();
  const startup = args.includes('--no-auto-tunnel') ? { port, deferTunnel: true } : { port };
  if (!origin && !tokenFile) return startup;
  if (!origin || !tokenFile) throw new Error('Set both CE_TUNNEL_ORIGIN and CE_TUNNEL_TOKEN_FILE for a named tunnel.');
  let endpoint;
  try { endpoint = new URL(origin); } catch { throw new Error('Use an HTTPS origin for the named tunnel.'); }
  if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password || endpoint.port ||
      isIP(endpoint.hostname) || !endpoint.hostname.includes('.') || endpoint.hostname.endsWith('.localhost') ||
      endpoint.pathname !== '/' || endpoint.search || endpoint.hash) {
    throw new Error('Use a public HTTPS origin with no path, port or credentials for the named tunnel.');
  }
  if (!isAbsolute(tokenFile)) throw new Error('The named tunnel token file requires an absolute path.');
  let path;
  try {
    path = realpathSync(tokenFile);
    if (!statSync(path).isFile()) throw new Error();
  } catch {
    throw new Error('The configured named tunnel token file cannot be read.');
  }
  const fromRoot = relative(realpathSync(ROOT), path);
  if (!isAbsolute(fromRoot) && fromRoot !== '..' && !fromRoot.startsWith('..' + sep)) {
    throw new Error('Store the named tunnel token file outside the installation directory.');
  }
  return { ...startup, named: { origin: endpoint.origin, tokenFile: path } };
}

async function openMatchingRelease(local, revision) {
  await verifyRunningRelease(local, revision);
  console.log('Classroom Empires is already running this release. Opening the teacher panel.');
  openBrowser(local + '/teacher');
}

export async function runOnline(packageBuild) {
  if (!packageBuild) process.chdir(ROOT);
  const { port, named, deferTunnel } = readOnlineSettings();
  const local = 'http://127.0.0.1:' + port;
  const revision = packageBuild?.revision ?? currentRevision();
  if (await portBusy(port)) {
    await openMatchingRelease(local, revision);
    return;
  }
  console.log('Classroom Empires · build ' + revision);
  const tempRoot = resolve(tmpdir());
  const dist = packageBuild?.directory ?? await mkdtemp(join(tempRoot, 'classroom-empires-'));
  let server;
  let reader;
  let stopped = false;
  let requestStop;
  const stopping = new Promise((done) => { requestStop = done; });
  const stop = () => {
    stopped = true;
    requestStop();
  };
  const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'];
  for (const signal of signals) process.once(signal, stop);

  try {
    const indexPath = join(dist, 'index.html');
    if (!packageBuild) {
      console.log('Building the client for this release…');
      const { build } = await import('vite');
      await build({ root: join(ROOT, 'client'), configFile: join(ROOT, 'vite.config.ts'), build: { outDir: dist, emptyOutDir: false } });
      if (stopped) return;
      const source = await readFile(indexPath, 'utf8');
      if (!source.includes('</head>')) throw new Error('The compiled page has no document head.');
      await writeFile(indexPath, source.replace('</head>', buildMeta(revision) + '</head>'));
    }
    const index = await readFile(indexPath, 'utf8');
    const entry = index.match(MODULE_ENTRY)?.[1];
    if (!entry) throw new Error('The compiled page has no JavaScript entry.');
    const bundle = await readFile(join(dist, entry.slice(1)));
    server = await startGameServer({
      port,
      host: '127.0.0.1',
      pin: process.env.TEACHER_PIN?.trim() || String(randomInt(1000, 10000)),
      staticDir: dist,
      buildRevision: revision,
      tunnel: { named, verify: (url) => verifyPublicStudentUrl(url, entry, bundle, revision) },
      onTunnel(view) {
        if (stopped) return;
        if (view.state === 'on') console.log('\nSTUDENTS ONLINE: ' + view.url + '\n');
        else if (view.state === 'starting') console.log('Preparing or reconnecting Cloudflare Tunnel…');
        else if (view.state === 'missing' || view.state === 'error') console.error(view.message ?? 'Cloudflare Tunnel is unavailable.');
      },
    });
    if (stopped) return;
    await verifyStudentUrl(local, entry, bundle, revision);
    if (stopped) return;
    if (deferTunnel) console.log('Public link is off. Use the teacher panel to prepare it.');
    else server.startTunnel();
    console.log('TEACHER: ' + local + '/teacher');
    openBrowser(local + '/teacher');
    console.log('Press Enter or Ctrl+C in this window to close the game and its tunnel.');
    reader = createInterface({ input: process.stdin });
    reader.once('line', stop);
    reader.once('close', stop);
    await stopping;
  } catch (error) {
    if (error.code !== 'EADDRINUSE') throw error;
    await openMatchingRelease(local, revision);
  } finally {
    stopped = true;
    reader?.close();
    await server?.close();
    for (const signal of signals) process.removeListener(signal, stop);
    if (!packageBuild && dirname(dist) === tempRoot && basename(dist).startsWith('classroom-empires-')) {
      await rm(dist, { recursive: true, force: true, maxRetries: 3 });
    }
    if (server) console.log('Game server and tunnel closed.');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await runOnline().catch((error) => {
    console.error('\nCould not start Classroom Empires. ' + error.message);
    process.exitCode = 1;
  });
}
