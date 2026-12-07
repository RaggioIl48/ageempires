import { spawnSync } from 'node:child_process';
import { randomInt } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { connect } from 'node:net';
import { networkInterfaces, tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';
import WebSocket from 'ws';
import { openBrowser, ROOT } from './prepare.mjs';
import { startGameServer } from '../server/src/net/server.ts';

const FOUNDATIONS = 'e7e0a2edcf5e4980188265aedc889776ce5466ff';
const PORT = 8080;
const LOCAL = 'http://127.0.0.1:' + PORT;
const TIMEOUT = 8000;
const MODULE_ENTRY = /<script\b[^>]*\btype="module"[^>]*\bsrc="(\/assets\/[^"]+\.js)"/;
const VIRTUAL = /vethernet|virtual|vmware|vbox|wsl|hyper-v|docker|tailscale|zerotier|hamachi|bluetooth/i;

function currentRevision() {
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

function buildMeta(revision) {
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

function portBusy() {
  return new Promise((done) => {
    const socket = connect(PORT, '127.0.0.1');
    socket.setTimeout(1000, () => socket.destroy());
    socket.once('connect', () => { socket.destroy(); done(true); });
    socket.once('error', () => done(false));
    socket.once('close', () => done(false));
  });
}

function studentLanUrls(port) {
  const adapters = Object.entries(networkInterfaces()).filter(([name]) => !VIRTUAL.test(name));
  return adapters.flatMap(([, addresses]) => (addresses ?? [])
    .filter(({ family, internal }) => family === 'IPv4' && !internal)
    .map(({ address }) => 'http://' + address + ':' + port));
}

function duplicateError() {
  return new Error('El puerto ' + PORT + ' ya está en uso. Si Classroom Empires está abierto, usa esa ventana. Si lo ocupa otro programa, cierra ese programa y vuelve a intentar.');
}

async function main() {
  process.chdir(ROOT);
  if (await portBusy()) throw duplicateError();
  const revision = currentRevision();
  const lanOnly = process.argv.includes('--lan');
  console.log('Classroom Empires Foundations · compilación ' + revision);

  const tempRoot = resolve(tmpdir());
  const dist = await mkdtemp(join(tempRoot, 'classroom-empires-'));
  let server;
  let reader;
  let publicUrl;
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
    console.log('Preparando el cliente de esta versión…');
    const { build } = await import('vite');
    await build({ build: { outDir: dist, emptyOutDir: false } });
    if (stopped) return;
    const indexPath = join(dist, 'index.html');
    const index = await readFile(indexPath, 'utf8');
    const entry = index.match(MODULE_ENTRY)?.[1];
    if (!entry) throw new Error('La compilación no contiene el archivo inicial de JavaScript.');
    if (!index.includes('</head>')) throw new Error('La página del juego no contiene la cabecera de compilación.');
    await writeFile(indexPath, index.replace('</head>', buildMeta(revision) + '</head>'));
    const bundle = await readFile(join(dist, entry.slice(1)));
    const lanUrls = studentLanUrls(PORT);
    console.log(lanOnly ? 'Iniciando el servidor de aula…' : 'Iniciando el servidor y Cloudflare…');
    server = await startGameServer({
      port: PORT,
      pin: String(randomInt(1000, 10000)),
      staticDir: dist,
      tunnel: true,
      autoTunnel: !lanOnly,
      buildRevision: revision,
      urls: () => lanUrls,
      onTunnel(view) {
        publicUrl = view.state === 'on' ? view.url : undefined;
        if (stopped) return;
        if (view.state === 'on') {
          const url = view.url;
          void verifyStudentUrl(url, entry, bundle, revision).then(() => {
            if (!stopped && publicUrl === url) console.log('\nESTUDIANTES POR INTERNET: ' + url + '\n');
          }, () => {
            if (!stopped && publicUrl === url) {
              console.error('Cloudflare anunció un enlace, pero falló la verificación del cliente o de la conexión al juego. Comprueba la red y reinicia el modo online desde el panel local.');
            }
          });
        } else if (view.state === 'starting') {
          console.log('Esperando a que Cloudflare confirme el enlace público…');
        } else if (view.state === 'missing') {
          console.error('No se encontró cloudflared. Instala Cloudflare cloudflared y vuelve a iniciar el modo online.');
        } else if (view.state === 'error') {
          console.error('Cloudflare no pudo abrir el enlace. La partida sigue disponible en la red local; comprueba Internet y vuelve a intentar desde el panel del profesor.');
        } else {
          console.log('Modo online apagado.');
        }
      },
    });
    if (stopped) return;
    await verifyStudentUrl(LOCAL, entry, bundle, revision);
    if (stopped) return;
    console.log('PROFESOR: ' + LOCAL + '/teacher');
    for (const url of lanUrls) console.log('ESTUDIANTES EN LA RED LOCAL: ' + url);
    openBrowser(LOCAL + '/teacher');
    console.log('Pulsa Enter o Ctrl+C en esta ventana para cerrar el juego y el túnel.');
    reader = createInterface({ input: process.stdin });
    reader.once('line', stop);
    reader.once('close', stop);
    await stopping;
  } catch (error) {
    if (error.code === 'EADDRINUSE') throw duplicateError();
    throw error;
  } finally {
    stopped = true;
    reader?.close();
    await server?.close();
    for (const signal of signals) process.removeListener(signal, stop);
    if (dirname(dist) === tempRoot && basename(dist).startsWith('classroom-empires-')) {
      await rm(dist, { recursive: true, force: true, maxRetries: 3 });
    }
    if (server) console.log('Servidor y túnel cerrados.');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await main().catch((error) => {
    console.error('\nNo se pudo iniciar Classroom Empires. ' + error.message);
    process.exit(1);
  });
}
