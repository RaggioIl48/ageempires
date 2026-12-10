import { spawnSync } from 'node:child_process';
import { randomInt } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import { connect, isIP } from 'node:net';
import { realpathSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';
import WebSocket from 'ws';
import { openBrowser, ROOT } from './prepare.mjs';
import {
  cleanupOrphanConnectors, createPublicLookup, describeTunnel, ensureRunningTunnel,
  inspectRunningServer, replaceStaleServer, waitPortFree,
} from './launcher-ops.mjs';
import { startGameServer } from '../server/src/net/server.ts';

const FOUNDATIONS = 'e7e0a2edcf5e4980188265aedc889776ce5466ff';
const TIMEOUT = 8000;
const MODULE_ENTRY = /<script\b[^>]*\btype="module"[^>]*\bsrc="(\/assets\/[^"]+\.js)"/;
const publicLookup = createPublicLookup();

/** Public names are resolved through public DNS (see createPublicLookup); loopback and IPs are not. */
function lookupFor(url) {
  return url.protocol === 'https:' || url.protocol === 'wss:' ? (isIP(url.hostname) ? undefined : publicLookup) : undefined;
}

/** GET without following redirects, resolving public hostnames through public DNS. */
function get(target) {
  const url = new URL(target);
  const client = url.protocol === 'https:' ? https : http;
  return new Promise((resolveGet, reject) => {
    const req = client.get(url, { lookup: lookupFor(url), timeout: TIMEOUT }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('error', reject);
      res.on('end', () => {
        const body = Buffer.concat(chunks);
        resolveGet({
          ok: res.statusCode >= 200 && res.statusCode < 300,
          headers: { get: (name) => { const v = res.headers[name.toLowerCase()]; return Array.isArray(v) ? v.join(', ') : v ?? null; } },
          text: () => body.toString('utf8'),
          body,
        });
      });
    });
    req.on('timeout', () => req.destroy(new Error('The request timed out.')));
    req.on('error', reject);
  });
}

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
    const socket = new WebSocket(url, { handshakeTimeout: TIMEOUT, followRedirects: false, lookup: lookupFor(url) });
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
  const request = (path) => get(new URL(path, origin));
  const page = await request('/');
  const html = page.text();
  if (revision && (page.headers.get('x-classroom-empires-build') !== revision || !html.includes(buildMeta(revision)))) {
    throw new Error('The client and server did not report the expected release revision.');
  }
  if (!page.ok || html.match(MODULE_ENTRY)?.[1] !== entry) {
    throw new Error('The student page does not refer to the current build.');
  }
  const chunk = await request(entry);
  if (!chunk.ok || !chunk.headers.get('content-type')?.includes('javascript') || !chunk.body.equals(expected)) {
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
  const page = await get(new URL('/', origin));
  const html = page.text();
  if (!page.ok || page.headers.get('x-classroom-empires-build') !== revision || !html.includes(buildMeta(revision))) {
    throw new Error('The process on the game port does not report the expected release revision.');
  }
  const entry = html.match(MODULE_ENTRY)?.[1];
  if (!entry) throw new Error('The running release has no compiled JavaScript entry.');
  const chunk = await get(new URL(entry, origin));
  if (!chunk.ok || !chunk.headers.get('content-type')?.includes('javascript') || !chunk.body.byteLength) {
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

/** One console question; an ended input counts as an empty answer. */
function ask(question) {
  return new Promise((done) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    let answered = false;
    rl.question(question, (answer) => { answered = true; rl.close(); done(answer); });
    rl.once('close', () => { if (!answered) done(''); });
  });
}

/**
 * The game port is already taken. Reuse the server when it is this build (and make sure its single
 * connector publishes a verified link), offer to replace an older build, refuse anything else.
 * Returns 'reused' or 'replaced' (the port is free again and a fresh start can follow).
 */
async function reuseRunningServer(local, port, revision, { deferTunnel, allowReplace }) {
  const found = await inspectRunningServer(local, revision);
  if (found.kind === 'foreign') {
    throw new Error(`Port ${port} is used by another program, not Classroom Empires. Close that program (or set CE_ORIGIN_PORT to a free port), then open Classroom Empires again.`);
  }
  if (found.kind === 'stale') {
    if (!allowReplace) throw new Error(`Another Classroom Empires build (${found.build.slice(0, 7)}) took port ${port} while this one was starting. Close it, then open Classroom Empires again.`);
    await replaceStaleServer({ port, build: found.build, revision, ask, log: (text) => console.log(text), waitFree: (p) => waitPortFree(portBusy, p) });
    return 'replaced';
  }
  await verifyRunningRelease(local, revision);
  console.log('Classroom Empires is already running this release (build ' + revision.slice(0, 7) + '). No second server or connector is started.');
  try {
    if (deferTunnel) {
      console.log('Public link left as it is (--no-auto-tunnel). Use the teacher panel to prepare it.');
    } else {
      console.log('Checking the public link of the running game…');
      let shown;
      const view = await ensureRunningTunnel(local, {
        onView: (v) => {
          if (v.state === 'off' || v.state === 'on') return;
          const text = v.state === 'starting' ? describeTunnel(v) : 'Restarting the public link. ' + describeTunnel(v);
          if (text !== shown) console.log(shown = text);
        },
      });
      console.log(describeTunnel(view));
    }
  } finally {
    console.log('TEACHER: ' + local + '/teacher');
    openBrowser(local + '/teacher');
  }
  console.log('The game keeps running in its original window; closing that window ends the game and its tunnel.');
  return 'reused';
}

export async function runOnline(packageBuild) {
  if (!packageBuild) process.chdir(ROOT);
  const { port, named, deferTunnel } = readOnlineSettings();
  const local = 'http://127.0.0.1:' + port;
  const revision = packageBuild?.revision ?? currentRevision();
  const orphans = await cleanupOrphanConnectors(port);
  if (orphans) console.log(`Closed ${orphans} Cloudflare connector(s) left behind by a launcher that did not close normally.`);
  if (await portBusy(port)) {
    if (await reuseRunningServer(local, port, revision, { deferTunnel, allowReplace: true }) === 'reused') return;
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
  // Any exit path (including an uncaught error) stops the connector synchronously: close() calls
  // tunnel.stop() before its first await, so cloudflared is never left behind by a normal exit.
  const stopConnectorOnExit = () => { void server?.close(); };
  process.once('exit', stopConnectorOnExit);
  let lastUrl;
  let lastText;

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
        const text = describeTunnel(view, lastUrl);
        if (view.state === 'on' && view.url) lastUrl = view.url;
        if (text === lastText) return;
        lastText = text;
        if (view.state === 'missing' || view.state === 'error') console.error(text);
        else console.log(text);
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
    await reuseRunningServer(local, port, revision, { deferTunnel, allowReplace: false });
  } finally {
    stopped = true;
    reader?.close();
    await server?.close();
    process.removeListener('exit', stopConnectorOnExit);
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
