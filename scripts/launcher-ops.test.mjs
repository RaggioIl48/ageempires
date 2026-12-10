// Launcher recovery: reuse of a running server, stale builds, orphan connectors and link announcements.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { test } from 'node:test';
import { WebSocketServer } from 'ws';

const ops = () => import('./launcher-ops.mjs');

/** A loopback HTTP + /ws server that behaves like a running Classroom Empires lobby. */
async function lobbyFixture({ build = 'current', tunnel = { state: 'off' }, onTunnelOn, listenDelay = 0, html = true } = {}) {
  const requests = [];
  const http = createServer((req, res) => {
    const headers = { 'Content-Type': 'text/html' };
    if (build) headers['X-Classroom-Empires-Build'] = build;
    res.writeHead(200, headers);
    res.end(html ? '<html></html>' : 'busy');
  });
  const sockets = new WebSocketServer({ server: http, path: '/ws' });
  const state = { view: tunnel, teachers: new Set() };
  const broadcast = () => {
    for (const ws of state.teachers) ws.send(JSON.stringify({ t: 'tunnel', urls: [], canToggle: true, ...state.view }));
  };
  sockets.on('connection', (ws) => ws.on('message', (raw) => {
    const msg = JSON.parse(raw);
    requests.push(msg);
    if (msg.t === 'teacher') {
      state.teachers.add(ws);
      ws.send(JSON.stringify({ t: 'teacherOk', rooms: [], urls: [] }));
      broadcast();
    } else if (msg.t === 'tunnel' && msg.on) {
      onTunnelOn?.((view) => { state.view = view; broadcast(); });
    }
  }));
  const port = await new Promise((resolve) => {
    const probe = createServer().listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
  const listening = new Promise((resolve) => setTimeout(() => http.listen(port, '127.0.0.1', resolve), listenDelay));
  return {
    origin: 'http://127.0.0.1:' + port,
    requests,
    listening,
    async close() {
      await listening;
      for (const ws of sockets.clients) ws.terminate();
      sockets.close();
      await new Promise((resolve) => http.close(resolve));
    },
  };
}

test('a port held by another program is reported as foreign, not reused', async () => {
  const { inspectRunningServer } = await ops();
  const f = await lobbyFixture({ build: null });
  await f.listening;
  try {
    assert.deepEqual(await inspectRunningServer(f.origin, 'rev'), { kind: 'foreign' });
  } finally { await f.close(); }
});

test('an older running build is detected as stale and the current one as current', async () => {
  const { inspectRunningServer } = await ops();
  const f = await lobbyFixture({ build: 'old-build' });
  await f.listening;
  try {
    assert.deepEqual(await inspectRunningServer(f.origin, 'new-build'), { kind: 'stale', build: 'old-build' });
    assert.deepEqual(await inspectRunningServer(f.origin, 'old-build'), { kind: 'current', build: 'old-build' });
  } finally { await f.close(); }
});

test('a server that is still starting is awaited within a bounded time', async () => {
  const { inspectRunningServer } = await ops();
  const f = await lobbyFixture({ listenDelay: 700 });
  try {
    assert.deepEqual(await inspectRunningServer(f.origin, 'current', { waitMs: 5000 }), { kind: 'current', build: 'current' });
  } finally { await f.close(); }
  await assert.rejects(inspectRunningServer('http://127.0.0.1:9', 'x', { waitMs: 300 }), /did not answer/);
});

test('reopening with the tunnel off asks the running server once and waits for the verified link', async () => {
  const { ensureRunningTunnel } = await ops();
  const f = await lobbyFixture({
    onTunnelOn: (push) => {
      push({ state: 'starting' });
      setTimeout(() => push({ state: 'on', url: 'https://late-link.trycloudflare.com' }), 200);
    },
  });
  await f.listening;
  const seen = [];
  try {
    const view = await ensureRunningTunnel(f.origin, { timeoutMs: 5000, onView: (v) => seen.push(v.state) });
    assert.equal(view.url, 'https://late-link.trycloudflare.com');
    assert.equal(f.requests.filter((m) => m.t === 'tunnel').length, 1);
    assert.deepEqual(f.requests.find((m) => m.t === 'teacher'), { t: 'teacher' });
    assert.ok(seen.includes('starting'));
  } finally { await f.close(); }
});

test('reopening while the link is already verified reuses it without starting another connector', async () => {
  const { ensureRunningTunnel } = await ops();
  const f = await lobbyFixture({ tunnel: { state: 'on', url: 'https://kept.trycloudflare.com' } });
  await f.listening;
  try {
    const view = await ensureRunningTunnel(f.origin, { timeoutMs: 3000 });
    assert.equal(view.url, 'https://kept.trycloudflare.com');
    assert.equal(f.requests.filter((m) => m.t === 'tunnel').length, 0);
  } finally { await f.close(); }
});

test('a running server whose tunnel stopped with an error is restarted once; a second failure is reported', async () => {
  const { ensureRunningTunnel } = await ops();
  const f = await lobbyFixture({
    tunnel: { state: 'error', message: 'The public route stopped answering. Automatic restart limit reached.' },
    onTunnelOn: (push) => setTimeout(() => push({ state: 'missing', message: 'cloudflared is not installed on this computer.' }), 50),
  });
  await f.listening;
  try {
    await assert.rejects(ensureRunningTunnel(f.origin, { timeoutMs: 3000 }), /cloudflared is not installed/);
    assert.equal(f.requests.filter((m) => m.t === 'tunnel').length, 1);
  } finally { await f.close(); }
});

test('the wait for a public link is bounded', async () => {
  const { ensureRunningTunnel } = await ops();
  const f = await lobbyFixture({ onTunnelOn: (push) => push({ state: 'starting' }) });
  await f.listening;
  try {
    await assert.rejects(ensureRunningTunnel(f.origin, { timeoutMs: 300 }), /no verified public link/i);
  } finally { await f.close(); }
});

test('only connectors for this port whose launcher died are orphans', async () => {
  const { findOrphanConnectors } = await ops();
  const processes = [
    { pid: 10, ppid: 1, name: 'cloudflared.exe', commandLine: 'cloudflared tunnel --no-autoupdate --url http://127.0.0.1:8080' },
    { pid: 11, ppid: 2, name: 'cloudflared.exe', commandLine: '"C:/x/cloudflared.exe" tunnel --no-autoupdate --url http://127.0.0.1:8080' },
    { pid: 12, ppid: 3, name: 'cloudflared.exe', commandLine: 'cloudflared tunnel --no-autoupdate --url http://127.0.0.1:18090' },
    { pid: 13, ppid: 4, name: 'cloudflared.exe', commandLine: 'cloudflared tunnel run --token-file C:/secret' },
    { pid: 14, ppid: 5, name: 'node.exe', commandLine: 'node --url http://127.0.0.1:8080' },
  ];
  const alive = new Set([2]);
  assert.deepEqual(findOrphanConnectors(processes, 8080, (pid) => alive.has(pid)), [10]);
});

test('an unexpected launcher close is cleaned on the next start, never touching live owners', async () => {
  const { cleanupOrphanConnectors } = await ops();
  const killed = [];
  const count = await cleanupOrphanConnectors(8080, {
    list: async () => [
      { pid: 21, ppid: 900, name: 'cloudflared.exe', commandLine: 'cloudflared tunnel --no-autoupdate --url http://127.0.0.1:8080' },
      { pid: 22, ppid: 901, name: 'cloudflared.exe', commandLine: 'cloudflared tunnel --no-autoupdate --url http://127.0.0.1:8080' },
    ],
    isAlive: (pid) => pid === 901,
    kill: async (pid) => { killed.push(pid); },
  });
  assert.equal(count, 1);
  assert.deepEqual(killed, [21]);
});

test('a stale build is replaced only after the teacher types RESTART and only if it is the launcher', async () => {
  const { replaceStaleServer } = await ops();
  const killed = [];
  const logged = [];
  const base = {
    port: 8080, build: 'abc1234aaaa-local', revision: 'abc1234aaaa', log: (text) => logged.push(text),
    ownerPid: async () => 4242,
    commandLine: async () => 'node --import tsx scripts/desktop-online.mjs',
    kill: async (pid) => { killed.push(pid); },
    waitFree: async () => true,
  };
  await assert.rejects(replaceStaleServer({ ...base, ask: async () => '' }), /old build is still running/i);
  assert.deepEqual(killed, []);
  assert.match(logged[0], /\(abc1234-local\).*process 4242.*installed version is abc1234\./);
  await assert.rejects(replaceStaleServer({ ...base, ask: async () => 'restart', commandLine: async () => 'python -m http.server' }), /not a Classroom Empires launcher/i);
  assert.deepEqual(killed, []);
  await replaceStaleServer({ ...base, ask: async () => ' restart ' });
  assert.deepEqual(killed, [4242]);
});

test('connector states are explained with the cause and the action to take', async () => {
  const { describeTunnel } = await ops();
  assert.match(describeTunnel({ state: 'missing', message: 'cloudflared is not installed on this computer.' }), /winget install --id Cloudflare\.cloudflared/);
  assert.match(describeTunnel({ state: 'error', message: 'The connector closed unexpectedly. Automatic restart limit reached.' }), /internet connection/i);
  assert.match(describeTunnel({ state: 'starting', message: 'The connector closed unexpectedly.' }), /closed unexpectedly/);
  const first = describeTunnel({ state: 'on', url: 'https://one.trycloudflare.com' });
  assert.match(first, /STUDENTS ONLINE: https:\/\/one\.trycloudflare\.com/);
  assert.doesNotMatch(first, /NEW/);
  assert.match(describeTunnel({ state: 'on', url: 'https://one.trycloudflare.com' }, 'https://one.trycloudflare.com'), /same link/i);
  const changed = describeTunnel({ state: 'on', url: 'https://two.trycloudflare.com' }, 'https://one.trycloudflare.com');
  assert.match(changed, /NEW STUDENT LINK: https:\/\/two\.trycloudflare\.com/);
  assert.match(changed, /one\.trycloudflare\.com no longer works/);
  assert.match(changed, /join again/i);
});

test('public-link probes resolve through public DNS and fall back to the system only when it is blocked', async () => {
  const { createPublicLookup } = await ops();
  const answer = (ips) => async () => ips;
  const missing = async () => { throw Object.assign(new Error('nx'), { code: 'ENOTFOUND' }); };
  const blocked = async () => { throw Object.assign(new Error('timeout'), { code: 'ETIMEOUT' }); };
  const system = (_host, _opts, cb) => cb(null, [{ address: '10.0.0.9', family: 4 }]);
  const run = (lookup, all) => new Promise((resolve) => lookup('x.trycloudflare.com', { all }, (...r) => resolve(r)));

  let [err, addresses] = await run(createPublicLookup(answer(['104.16.1.1']), system), true);
  assert.equal(err, null);
  assert.deepEqual(addresses, [{ address: '104.16.1.1', family: 4 }]);
  let address;
  [err, address] = await run(createPublicLookup(answer(['104.16.1.1']), system), false);
  assert.equal(address, '104.16.1.1');
  [err] = await run(createPublicLookup(missing, system), true);
  assert.equal(err.code, 'ENOTFOUND');
  [err, addresses] = await run(createPublicLookup(blocked, system), true);
  assert.deepEqual(addresses, [{ address: '10.0.0.9', family: 4 }]);
});
