// Headless Chrome CDP benchmark for /preview.html?scene=1 across 100, 300, 600, 1000 units.
// Uses existing `ws` dependency (zero new packages). Starts and stops Vite + Chrome cleanly.
// Run: node tools/bench-chrome.mjs [--out=path.json] [--shots=dir] [--quality=low|medium|high]

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 5179;
const CDP_PORT = 9229;

async function waitForHttp(url, timeoutMs = 15_000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try {
      const r = await fetch(url);
      if (r.ok) return;
    } catch { /* retry */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Timeout waiting for ${url}`);
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.ready = new Promise((res, rej) => {
      this.ws.once('open', res);
      this.ws.once('error', rej);
    });
    this.ws.on('message', (raw) => {
      const msg = JSON.parse(String(raw));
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

async function main() {
  const args = process.argv.slice(2);
  const outPath = args.find((a) => a.startsWith('--out='))?.slice(6);
  const shotsDir = args.find((a) => a.startsWith('--shots='))?.slice(8);
  const quality = args.find((a) => a.startsWith('--quality='))?.slice(10);

  if (!fs.existsSync(CHROME)) {
    throw new Error(`Chrome not found at ${CHROME}`);
  }

  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'ce-chrome-'));
  const vite = spawn(process.execPath, [path.resolve('node_modules/vite/bin/vite.js'), '--port', String(PORT), '--strictPort'], {
    stdio: 'ignore',
    windowsHide: true,
  });
  let chrome = null;
  let cdp = null;

  try {
    await waitForHttp(`http://127.0.0.1:${PORT}/preview.html`, 20_000);
    chrome = spawn(
      CHROME,
      [
        '--headless=new',
        `--remote-debugging-port=${CDP_PORT}`,
        `--user-data-dir=${userData}`,
        '--window-size=1280,720',
        '--no-first-run',
        '--no-default-browser-check',
        '--enable-precise-memory-info',
        `http://127.0.0.1:${PORT}/preview.html`,
      ],
      { stdio: 'ignore', windowsHide: true },
    );
    await waitForHttp(`http://127.0.0.1:${CDP_PORT}/json`, 15_000);
    const targets = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json`)).json();
    const page = targets.find((t) => t.type === 'page') ?? targets[0];
    cdp = new CdpClient(page.webSocketDebuggerUrl);
    await cdp.call('Page.enable');
    await cdp.call('Runtime.enable');

    const cases = [
      { label: '100-units', units: 100, zoom: 0.85, pan: false },
      { label: '300-units', units: 300, zoom: 0.85, pan: false },
      { label: '600-units', units: 600, zoom: 0.85, pan: false },
      { label: '1000-units', units: 1000, zoom: 0.85, pan: false },
      { label: '600-zoom-in-pan', units: 600, zoom: 1.5, pan: true },
      { label: '600-zoom-out', units: 600, zoom: 0.55, pan: false },
    ];

    const results = [];
    for (const c of cases) {
      const url = `http://127.0.0.1:${PORT}/preview.html?scene=1&units=${c.units}&zoom=${c.zoom}&pan=${c.pan ? 1 : 0}${quality ? `&quality=${quality}` : ''}`;
      await cdp.call('Page.navigate', { url });
      const t0 = Date.now();
      let bench = null;
      while (Date.now() - t0 < 25_000) {
        await new Promise((r) => setTimeout(r, 400));
        bench = await cdp.eval('window.__BENCH__ ?? null');
        if (bench && bench.samples >= 60) break;
      }
      if (!bench) throw new Error(`No __BENCH__ for ${c.label}`);
      results.push({ label: c.label, ...bench });

      if (shotsDir && (c.label === '300-units' || c.label === '600-zoom-in-pan')) {
        fs.mkdirSync(shotsDir, { recursive: true });
        const shot = await cdp.call('Page.captureScreenshot', { format: 'png' });
        fs.writeFileSync(path.join(shotsDir, `${c.label}.png`), Buffer.from(shot.data, 'base64'));
      }
    }

    const payload = { timestamp: new Date().toISOString(), quality: quality ?? 'default', results };
    if (outPath) {
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      fs.writeFileSync(outPath, JSON.stringify(payload, null, 2));
    }
    console.log('Chrome Scenario        | FPS | Avg ms | Med ms | P95 ms | Worst ms | Bake ms | Heap MB');
    for (const r of results) {
      console.log(
        `${r.label.padEnd(22)} | ${String(r.fps).padStart(3)} | ${String(r.avgMs).padStart(6)} | ${String(r.medianMs).padStart(6)} | ${String(r.p95Ms).padStart(6)} | ${String(r.worstMs).padStart(8)} | ${String(r.terrainBakeMs).padStart(7)} | ${String(r.heapMb ?? 'N/A').padStart(7)}`,
      );
    }
  } finally {
    if (cdp) cdp.close();
    if (chrome) try { chrome.kill(); } catch {}
    try { vite.kill(); } catch {}
    try { fs.rmSync(userData, { recursive: true, force: true }); } catch {}
  }
}

void main();
