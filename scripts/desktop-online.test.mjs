import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { test } from 'node:test';
import { WebSocketServer } from 'ws';

const entry = '<script type="module" src="/assets/main.js"></script>';
const asset = Buffer.from('export const build = "candidate";');

async function fixture(response, run) {
  const http = createServer((req, res) => {
    const [type, body] = req.url === '/' ? ['text/html', entry] : response;
    res.writeHead(200, { 'Content-Type': type });
    res.end(body);
  });
  const sockets = new WebSocketServer({ server: http, path: '/ws' });
  sockets.on('connection', (ws) => ws.once('message', (raw) => {
    const { n } = JSON.parse(raw);
    ws.send(JSON.stringify({ t: 'pong', n }));
  }));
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
