/**
 * Capture reproducible before/after comparison screenshots and 1x / 2x biome
 * showcases for World Environment 2.0 using headless Chrome CDP.
 *
 * Uses an ephemeral local HTTP server on port 5191 (never touches port 8080).
 *
 * Usage:
 *   node tools/art/world-environment-v2/capture.mjs
 */

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
const OUT_DIR = path.join(ROOT, 'art-pilots/world-environment-v2/comparisons');
const PORT = 5191;
const CDP_PORT = 9325;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
};

function startStaticServer() {
  const server = http.createServer((req, res) => {
    const cleanUrl = (req.url || '/').split('?')[0];
    const rel = cleanUrl === '/' ? 'art-pilots/world-environment-v2/comparisons/viewer.html' : cleanUrl.replace(/^\/+/, '');
    const abs = path.resolve(ROOT, rel);
    if (!abs.startsWith(ROOT) || !fs.existsSync(abs) || fs.statSync(abs).isDirectory()) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    const ext = path.extname(abs).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    fs.createReadStream(abs).pipe(res);
  });
  return new Promise((resolve) => server.listen(PORT, '127.0.0.1', () => resolve(server)));
}

async function waitForHttp(url, timeoutMs = 15_000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try {
      const r = await fetch(url);
      if (r.ok) return r;
    } catch { /* retry */ }
    await new Promise((r) => setTimeout(r, 120));
  }
  throw new Error(`Timeout waiting for ${url}`);
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.ready = new Promise((res, rej) => {
      this.ws.addEventListener('open', res, { once: true });
      this.ws.addEventListener('error', rej, { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { res, rej } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) rej(new Error(msg.error.message));
        else res(msg.result);
      }
    });
  }
  async call(method, params = {}) {
    await this.ready;
    const id = this.nextId++;
    return new Promise((res, rej) => {
      this.pending.set(id, { res, rej });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expression) {
    const r = await this.call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails));
    return r.result?.value;
  }
  close() {
    try { this.ws.close(); } catch {}
  }
}

async function captureShot(cdp, query, width, height, outName) {
  await cdp.call('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: false,
  });
  const url = `http://127.0.0.1:${PORT}/art-pilots/world-environment-v2/comparisons/viewer.html?${query}&static=1`;
  await cdp.call('Page.navigate', { url });
  const t0 = Date.now();
  let ready = false;
  while (Date.now() - t0 < 20_000) {
    const state = await cdp.eval(`({ ready: !!window.__WE2_READY, err: window.__WE2_ERROR || null, status: document.getElementById('statsPill')?.textContent || '' })`);
    if (state?.err) throw new Error(`Viewer error (${outName}): ${state.err}`);
    if (state?.ready) {
      ready = true;
      break;
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  if (!ready) {
    const diag = await cdp.eval(`({ status: document.getElementById('statsPill')?.textContent, href: location.href })`);
    throw new Error(`Viewer timed out waiting for __WE2_READY (${outName}): ${JSON.stringify(diag)}`);
  }
  await new Promise((r) => setTimeout(r, 120));
  const { data } = await cdp.call('Page.captureScreenshot', { format: 'png' });
  const outPath = path.join(OUT_DIR, outName);
  fs.writeFileSync(outPath, Buffer.from(data, 'base64'));
  console.log(`Captured ${outName} (${width}x${height})`);
}

async function main() {
  if (!fs.existsSync(CHROME)) throw new Error(`Chrome not found at ${CHROME}`);
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const server = await startStaticServer();
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'ce-we2-cmp-'));
  let chrome = null;
  let cdp = null;

  try {
    chrome = spawn(CHROME, [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      `--remote-debugging-port=${CDP_PORT}`,
      `--user-data-dir=${userData}`,
      'about:blank',
    ], { stdio: 'ignore', windowsHide: true });

    const r = await waitForHttp(`http://127.0.0.1:${CDP_PORT}/json/list`);
    const targets = await r.json();
    const pageTarget = targets.find((t) => t.type === 'page') || targets[0];
    if (!pageTarget?.webSocketDebuggerUrl) throw new Error('No Chrome CDP page target found');

    cdp = new CdpClient(pageTarget.webSocketDebuggerUrl);
    await cdp.call('Page.enable');
    await cdp.call('Runtime.enable');

    const shots = [
      ['biome=mountain&mode=split&zoom=1.0&embed=1&split=0.45', 1440, 820, 'compare-mountain-before-after-1x.png'],
      ['biome=temperate&mode=split&zoom=1.0&embed=1&split=0.45', 1440, 820, 'compare-temperate-before-after-1x.png'],
      ['biome=steppe&mode=split&zoom=1.0&embed=1&split=0.45', 1440, 820, 'compare-steppe-before-after-1x.png'],
      ['biome=mountain&mode=v2&zoom=1.0&tactical=1&embed=1', 1280, 760, 'scene-mountain-1x.png'],
      ['biome=mountain&mode=v2&zoom=1.8&embed=1', 1280, 760, 'scene-mountain-closeup-2x.png'],
      ['biome=temperate&mode=v2&zoom=1.0&embed=1', 1280, 760, 'scene-temperate-1x.png'],
      ['biome=temperate&mode=v2&zoom=1.8&embed=1', 1280, 760, 'scene-temperate-closeup-2x.png'],
      ['biome=steppe&mode=v2&zoom=1.0&embed=1', 1280, 760, 'scene-steppe-1x.png'],
      ['biome=steppe&mode=v2&zoom=1.8&embed=1', 1280, 760, 'scene-steppe-closeup-2x.png'],
      ['biome=mountain&mode=catalog&embed=1', 1440, 960, 'catalog-assets-overview.png'],
    ];

    for (const [q, w, h, name] of shots) {
      await captureShot(cdp, q, w, h, name);
    }
  } finally {
    cdp?.close();
    if (chrome) try { chrome.kill('SIGKILL'); } catch {}
    server.close();
    try { fs.rmSync(userData, { recursive: true, force: true }); } catch {}
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
