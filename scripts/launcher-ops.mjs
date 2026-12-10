// Launcher recovery helpers: reuse a running game server and its tunnel, replace a stale build on
// request, clean connectors orphaned by a launcher that was killed, and explain each tunnel state.

import { spawnSync } from 'node:child_process';
import dns from 'node:dns';
import WebSocket from 'ws';

const SHORT = 7;
/** Short revision; keeps the "-local" marker so two builds of one commit never look identical. */
const short = (rev) => String(rev).slice(0, SHORT) + (String(rev).endsWith('-local') ? '-local' : '');
const pause = (ms) => new Promise((done) => setTimeout(done, ms));

/**
 * What answers on the game port: this build, an older Classroom Empires build, or another program.
 * A server that is still starting is awaited up to `waitMs`; then the port is reported as silent.
 */
export async function inspectRunningServer(origin, revision, { waitMs = 20_000 } = {}) {
  const deadline = Date.now() + waitMs;
  for (;;) {
    try {
      const page = await fetch(new URL('/', origin), { signal: AbortSignal.timeout(4000), redirect: 'manual' });
      await page.arrayBuffer().catch(() => {});
      const build = page.headers.get('x-classroom-empires-build');
      if (!build) return { kind: 'foreign' };
      return { kind: build === revision ? 'current' : 'stale', build };
    } catch {
      if (Date.now() >= deadline) {
        throw new Error('The program on the game port did not answer. If Classroom Empires is still starting, wait a moment and open it again; otherwise restart the computer.');
      }
      await pause(250);
    }
  }
}

/**
 * Ask a running game server, as the local teacher, to keep its public link on, and wait until the
 * server reports a verified link. The server owns the single connector: this never spawns one.
 * A tunnel that is off, or that stopped with an error, is started once; a later failure is reported.
 */
export function ensureRunningTunnel(origin, { timeoutMs = 180_000, onView = () => {} } = {}) {
  const url = new URL('/ws', origin);
  url.protocol = 'ws:';
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url, { handshakeTimeout: 8000, followRedirects: false });
    let requested = false;
    let settled = false;
    const finish = (error, view) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.terminate();
      if (error) reject(error);
      else resolve(view);
    };
    const timer = setTimeout(() => finish(new Error(
      'Cloudflare gave no verified public link in time. Check the internet connection, then press "Try again" in the teacher panel.')), timeoutMs);
    socket.once('open', () => socket.send(JSON.stringify({ t: 'teacher' })));
    socket.on('message', (raw) => {
      let msg;
      try { msg = JSON.parse(raw.toString()); } catch { return; }
      if (msg.t !== 'tunnel') return;
      const view = { state: msg.state, url: msg.url, message: msg.message };
      onView(view);
      if (view.state === 'on' && view.url) return finish(null, view);
      if (view.state === 'off' || view.state === 'error' || view.state === 'missing') {
        if (requested) return finish(new Error(describeTunnel(view)));
        if (msg.canToggle === false) return finish(new Error('The running game refused to start its public link from this computer.'));
        requested = true;
        socket.send(JSON.stringify({ t: 'tunnel', on: true }));
      }
    });
    socket.once('error', (error) => finish(new Error('Could not talk to the running game: ' + error.message)));
    socket.once('close', () => finish(new Error('The running game closed the connection before a public link was verified.')));
  });
}

/** cloudflared processes started for this game port whose parent (the launcher) no longer exists. */
export function findOrphanConnectors(processes, port, isAlive) {
  const target = new RegExp('--url\\s+"?http://(?:127\\.0\\.0\\.1|localhost):' + port + '(?![0-9])');
  return processes
    .filter((p) => /^cloudflared(\.exe)?$/i.test(p.name ?? '') && target.test(p.commandLine ?? '') && !isAlive(p.ppid))
    .map((p) => p.pid);
}

export function processAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

/** Processes with their parent and command line (Windows: CIM; elsewhere: ps). */
export async function listProcesses(name = 'cloudflared') {
  if (process.platform === 'win32') {
    const script = `Get-CimInstance Win32_Process -Filter "Name='${name}.exe'" | ForEach-Object { [pscustomobject]@{ pid=$_.ProcessId; ppid=$_.ParentProcessId; name=$_.Name; commandLine=$_.CommandLine } } | ConvertTo-Json -Compress`;
    const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', windowsHide: true, timeout: 15_000 });
    if (r.status !== 0 || !r.stdout.trim()) return [];
    const parsed = JSON.parse(r.stdout);
    return Array.isArray(parsed) ? parsed : [parsed];
  }
  const r = spawnSync('ps', ['-eo', 'pid=,ppid=,comm=,args='], { encoding: 'utf8', timeout: 5000 });
  if (r.status !== 0) return [];
  return r.stdout.split('\n').map((line) => /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/.exec(line)).filter(Boolean)
    .map(([, pid, ppid, comm, args]) => ({ pid: Number(pid), ppid: Number(ppid), name: comm.split('/').at(-1), commandLine: args }))
    .filter((p) => p.name === name);
}

export async function killProcessTree(pid) {
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true, timeout: 10_000 });
  } else {
    try { process.kill(pid, 'SIGTERM'); } catch { /* already gone */ }
  }
}

/** Stop connectors a killed launcher left behind for this port. Live owners are never touched. */
export async function cleanupOrphanConnectors(port, { list = listProcesses, isAlive = processAlive, kill = killProcessTree } = {}) {
  let processes;
  try { processes = await list(); } catch { return 0; }
  const orphans = findOrphanConnectors(processes, port, isAlive);
  for (const pid of orphans) await kill(pid);
  return orphans.length;
}

/** PID listening on 127.0.0.1:<port> (Windows netstat; null when unknown). */
export async function portOwnerPid(port) {
  if (process.platform !== 'win32') return null;
  const r = spawnSync('netstat', ['-ano', '-p', 'tcp'], { encoding: 'utf8', windowsHide: true, timeout: 10_000 });
  const row = r.stdout?.split('\n').find((line) => new RegExp('\\s(?:127\\.0\\.0\\.1|0\\.0\\.0\\.0):' + port + '\\s+\\S+\\s+LISTENING\\s+\\d+').test(line));
  const pid = Number(row?.trim().split(/\s+/).at(-1));
  return Number.isInteger(pid) && pid > 0 ? pid : null;
}

export async function processCommandLine(pid) {
  if (process.platform !== 'win32') {
    const r = spawnSync('ps', ['-o', 'args=', '-p', String(pid)], { encoding: 'utf8', timeout: 5000 });
    return r.stdout?.trim() ?? '';
  }
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    `(Get-CimInstance Win32_Process -Filter "ProcessId=${Number(pid)}").CommandLine`], { encoding: 'utf8', windowsHide: true, timeout: 15_000 });
  return r.stdout?.trim() ?? '';
}

export async function waitPortFree(isBusy, port, timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!(await isBusy(port))) return true;
    await pause(250);
  }
  return false;
}

/**
 * An older build holds the game port (typically after an update). Close it only when the teacher
 * types RESTART and the owner really is a Classroom Empires launcher; games running on it end.
 */
export async function replaceStaleServer({ port, build, revision, ask, log, ownerPid = portOwnerPid, commandLine = processCommandLine, kill = killProcessTree, waitFree }) {
  const pid = await ownerPid(port);
  log(`A different Classroom Empires build (${short(build)}) is still running on port ${port}${pid ? ` (process ${pid})` : ''}. The installed version is ${short(revision)}.`);
  const keep = 'The old build is still running. Close its window (or end its node.exe process in Task Manager), then open Classroom Empires again.';
  const answer = await ask('Type RESTART and press Enter to close the old build and start the installed one (games in progress on it will end). Press Enter alone to cancel: ');
  if (String(answer ?? '').trim().toUpperCase() !== 'RESTART') throw new Error(keep);
  if (!pid) throw new Error('Could not find which process holds port ' + port + '. ' + keep);
  if (!/desktop-online\.mjs|classroom-empires/i.test(await commandLine(pid))) {
    throw new Error(`Process ${pid} on port ${port} is not a Classroom Empires launcher, so it was left running. ` + keep);
  }
  await kill(pid);
  if (!(await waitFree(port))) throw new Error(`Port ${port} is still busy after closing the old build. Restart the computer, then open Classroom Empires again.`);
  log('The old build was closed.');
}

/** Console text for a tunnel state: the cause, and what the teacher can do. */
export function describeTunnel(view, previousUrl) {
  const message = view.message ? view.message.trim() : '';
  switch (view.state) {
    case 'on':
      if (!view.url) return 'Waiting for a verified HTTPS link…';
      if (previousUrl && previousUrl === view.url) return `Public link verified again (same link): ${view.url}`;
      if (previousUrl) {
        return `\nNEW STUDENT LINK: ${view.url}\nThe previous link ${previousUrl} no longer works. Quick Tunnel links change when Cloudflare opens a new tunnel, and browsers do not carry the old session over: students must open the new link and join again.\n`;
      }
      return `\nSTUDENTS ONLINE: ${view.url}\n`;
    case 'starting':
      return message ? `Cloudflare Tunnel is reconnecting: ${message}` : 'Preparing the Cloudflare Tunnel and verifying HTTPS and WSS…';
    case 'missing':
      return `${message || 'cloudflared was not found.'} Install it with: winget install --id Cloudflare.cloudflared — then open Classroom Empires again.`;
    case 'error':
      return `Public link unavailable: ${message || 'the connector failed.'} Check the internet connection, then press "Try again" in the teacher panel or open Classroom Empires again.`;
    default:
      return 'The public link is off. Use the teacher panel to prepare it.';
  }
}

/**
 * DNS lookup for public-link probes. A fresh trycloudflare name is asked to public resolvers so the
 * network's resolver never caches "does not exist" for it (measured 2026-10-20). Only when public
 * DNS is unreachable does it fall back to the system resolver.
 */
export function createPublicLookup(resolve4 = resolvePublic, system = dns.lookup) {
  return (hostname, options, callback) => {
    if (typeof options === 'function') { callback = options; options = {}; }
    const all = typeof options === 'object' && options?.all;
    resolve4(hostname).then((ips) => {
      if (!ips?.length) throw Object.assign(new Error('No address for ' + hostname), { code: 'ENOTFOUND' });
      if (all) callback(null, ips.map((address) => ({ address, family: 4 })));
      else callback(null, ips[0], 4);
    }).catch((error) => {
      if (error.code === 'ENOTFOUND' || error.code === 'ENODATA') return callback(error);
      system(hostname, options, callback);
    });
  };
}

const PUBLIC_DNS = ['1.1.1.1', '8.8.8.8', '9.9.9.9'];
async function resolvePublic(hostname) {
  let last;
  for (const server of PUBLIC_DNS) {
    const resolver = new dns.promises.Resolver({ timeout: 3000, tries: 1 });
    resolver.setServers([server]);
    try {
      return await resolver.resolve4(hostname);
    } catch (error) {
      if (error.code === 'ENOTFOUND' || error.code === 'ENODATA') throw error;
      last = error;
    }
  }
  throw last ?? Object.assign(new Error('Public DNS unavailable'), { code: 'ETIMEOUT' });
}
