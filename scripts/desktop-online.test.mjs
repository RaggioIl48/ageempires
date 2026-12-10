import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { test } from 'node:test';
import { WebSocketServer } from 'ws';

const entry = '<script type="module" src="/assets/main.js"></script>';
const asset = Buffer.from('export const build = "candidate";');

async function fixture(response, run, identity = {}) {
  const http = createServer((req, res) => {
    const [type, body] = req.url === '/' ? ['text/html', entry + (identity.meta ?? '')] : response;
    res.writeHead(200, { 'Content-Type': type, ...(identity.headers ?? {}) });
    res.end(body);
  });
  const sockets = new WebSocketServer({ server: http, path: '/ws' });
  sockets.on('connection', (ws) => {
    if (identity.ws === false) return ws.close();
    ws.once('message', (raw) => {
      const { n } = JSON.parse(raw);
      ws.send(JSON.stringify({ t: 'pong', n }));
    });
  });
  http.listen(0, '127.0.0.1');
  await once(http, 'listening');
  try {
    await run('http://127.0.0.1:' + http.address().port);
  } finally {
    for (const ws of sockets.clients) ws.terminate();
    sockets.close();
    await new Promise((resolve) => http.close(resolve));
  }
}

test('student URL serves the exact built bundle and responds to a game WebSocket ping', async () => {
  const { verifyStudentUrl } = await import('./desktop-online.mjs');
  await fixture(['text/javascript', asset], (url) =>
    verifyStudentUrl(url, '/assets/main.js', asset));
});

test('HTML fallback and stale JavaScript do not count as a working public client', async () => {
  const { verifyStudentUrl } = await import('./desktop-online.mjs');
  for (const wrong of [['text/html', entry], ['text/javascript', 'export const build = "old";']]) {
    await fixture(wrong, (url) =>
      assert.rejects(verifyStudentUrl(url, '/assets/main.js', asset), /compiled JavaScript/));
  }
});

test('page and bundle checks passing is not enough when the game WebSocket fails', async () => {
  const { verifyStudentUrl } = await import('./desktop-online.mjs');
  await fixture(['text/javascript', asset], (url) =>
    assert.rejects(verifyStudentUrl(url, '/assets/main.js', asset), /WebSocket/), { ws: false });
});

test('the launcher rejects a correct bundle paired with the wrong server revision', async () => {
  const { verifyStudentUrl } = await import('./desktop-online.mjs');
  const revision = 'integrated';
  const meta = '<meta name="classroom-empires-build" content="integrated">';
  const success = { meta, headers: { 'X-Classroom-Empires-Build': revision } };
  const check = (url) => verifyStudentUrl(url, '/assets/main.js', asset, revision);
  await fixture(['text/javascript', asset], check, success);
  await fixture(['text/javascript', asset], (url) =>
    assert.rejects(check(url), /expected release revision/),
  { ...success, headers: { 'X-Classroom-Empires-Build': 'old' } });
  await fixture(['text/javascript', asset], (url) =>
    assert.rejects(check(url), /expected release revision/),
  { ...success, meta: '' });
});


test('the Online launcher uses the official loopback port and validates named mode as one configuration', async () => {
  const { readOnlineSettings } = await import('./desktop-online.mjs');
  assert.deepEqual(readOnlineSettings({}, []), { port: 8080 });
  assert.deepEqual(readOnlineSettings({}, ['--no-auto-tunnel']), { port: 8080, deferTunnel: true });
  assert.deepEqual(readOnlineSettings({ CE_ORIGIN_PORT: '18082' }, []), { port: 18082 });
  assert.throws(() => readOnlineSettings({}, ['--lan']), /Aula/);
  assert.throws(() => readOnlineSettings({ CE_ORIGIN_PORT: '0' }, []), /port/i);
  assert.throws(() => readOnlineSettings({ CE_TUNNEL_ORIGIN: 'https://game.example.org' }, []), /both/i);
  assert.throws(() => readOnlineSettings({ CE_TUNNEL_ORIGIN: 'https://game.example.org/something', CE_TUNNEL_TOKEN_FILE: 'token.txt' }, []), /origin/i);
});

test('the public gate requires HTTPS before probing or sharing a URL', async () => {
  const { verifyPublicStudentUrl } = await import('./desktop-online.mjs');
  await fixture(['text/javascript', asset], (url) =>
    assert.rejects(verifyPublicStudentUrl(url, '/assets/main.js', asset), /HTTPS/));
});

test('reopening a correctly stamped running release reuses it and rejects stale origins', async () => {
  const { verifyRunningRelease } = await import('./desktop-online.mjs');
  const rev = 'release';
  const identity = { meta: '<meta name="classroom-empires-build" content="release">', headers: { 'X-Classroom-Empires-Build': rev } };
  await fixture(['text/javascript', asset], async (url) => {
    await verifyRunningRelease(url, rev);
    await assert.rejects(verifyRunningRelease(url, 'other-release'), /expected release revision/);
  }, identity);
});

test('the development proxy uses the same IPv4 loopback as the origin', async () => {
  const { default: config } = await import('../vite.config.ts');
  assert.equal(config.server.host, '127.0.0.1');
  assert.equal(new URL(config.server.proxy['/ws'].target).hostname, '127.0.0.1');
});
