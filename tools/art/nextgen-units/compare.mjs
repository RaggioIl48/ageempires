/**
 * Capture Next-Generation Units (T3) visual validation & comparison PNGs
 * inside headless Google Chrome via CDP on port 5189.
 * Also optionally builds animated GIF previews if ffmpeg is available.
 *
 * Usage:
 *   node tools/art/nextgen-units/compare.mjs
 */

import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 5189;
const CDP_PORT = 9233;

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
const OUT_DIR = path.join(ROOT, 'art-pilots/nextgen-units/comparisons');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.js': 'application/javascript; charset=utf-8',
};

function startStaticServer() {
  const server = http.createServer((req, res) => {
    const cleanUrl = (req.url || '/').split('?')[0];
    const rel = cleanUrl === '/' ? 'art-pilots/nextgen-units/viewer/index.html' : cleanUrl.replace(/^\/+/, '');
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
    await new Promise((r) => setTimeout(r, 150));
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

async function captureMode(cdp, mode, width, height, outName) {
  await cdp.call('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: false,
  });
  const url = `http://127.0.0.1:${PORT}/art-pilots/nextgen-units/viewer/index.html?mode=${mode}`;
  await cdp.call('Page.navigate', { url });
  const t0 = Date.now();
  while (Date.now() - t0 < 15_000) {
    const state = await cdp.eval(`({ ready: !!window.__COMPARE_READY, err: window.__COMPARE_ERROR || null })`);
    if (state?.err) throw new Error(`Viewer capture error (${mode}): ${state.err}`);
    if (state?.ready) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  await new Promise((r) => setTimeout(r, 140));
  const { data } = await cdp.call('Page.captureScreenshot', { format: 'png' });
  const outPath = path.join(OUT_DIR, outName);
  fs.writeFileSync(outPath, Buffer.from(data, 'base64'));
  console.log(`Captured ${outName} (${width}x${height})`);
}

async function captureAnimatedGif(cdp, unitKey, animName, dirIdx, fps, nFrames, outGifName) {
  const width = 480;
  const height = 360;
  await cdp.call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  const url = `http://127.0.0.1:${PORT}/art-pilots/nextgen-units/viewer/index.html`;
  await cdp.call('Page.navigate', { url });
  await new Promise((r) => setTimeout(r, 450));

  // Hide sidebar and freeze playback to step cleanly frame-by-frame
  await cdp.eval(`
    document.body.classList.add('capture-mode');
    document.getElementById('unit-select').value = '${unitKey}';
    document.getElementById('unit-select').dispatchEvent(new Event('change'));
  `);
  await new Promise((r) => setTimeout(r, 150));

  const tmpFrames = fs.mkdtempSync(path.join(os.tmpdir(), `ce-gif-${unitKey}-`));
  try {
    await cdp.eval(`
      const animBtn = [...document.querySelectorAll('#anim-btns button')].find(b => b.textContent === '${animName}');
      if (animBtn) animBtn.click();
      const dirBtn = document.querySelectorAll('#dir-btns button')[${dirIdx}];
      if (dirBtn) dirBtn.click();
      const pb = document.getElementById('play-btn');
      if (pb && pb.textContent === 'Pause') pb.click();
    `);
    await new Promise((r) => setTimeout(r, 80));

    for (let f = 0; f < nFrames; f++) {
      await new Promise((r) => setTimeout(r, 45));
      const { data } = await cdp.call('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(tmpFrames, `frame_${String(f).padStart(3, '0')}.png`), Buffer.from(data, 'base64'));
      await cdp.eval(`document.getElementById('next-frame').click();`);
    }

    const gifPath = path.join(OUT_DIR, outGifName);
    execFileSync('ffmpeg', [
      '-y', '-framerate', String(fps),
      '-i', path.join(tmpFrames, 'frame_%03d.png'),
      '-vf', 'split[s0][s1];[s0]palettegen=max_colors=128[p];[s1][p]paletteuse=dither=bayer',
      gifPath,
    ], { stdio: 'ignore' });
    console.log(`Generated animated GIF ${outGifName}`);
  } catch (err) {
    console.warn(`Skipped animated GIF ${outGifName}: ${err.message}`);
  } finally {
    try { fs.rmSync(tmpFrames, { recursive: true, force: true }); } catch {}
  }
}

async function main() {
  if (!fs.existsSync(CHROME)) throw new Error(`Chrome not found at ${CHROME}`);
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const server = await startStaticServer();
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'ce-nextgen-cmp-'));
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

    await captureMode(cdp, 'huscarl', 1320, 940, '01-huscarl-turnaround-and-anims.png');
    await captureMode(cdp, 'horse_archer', 1380, 980, '02-horse-archer-turnaround-and-anims.png');
    await captureMode(cdp, 'scene1x', 1280, 760, '03-ingame-1x-regiment-and-romans.png');
    await captureMode(cdp, 'terrains', 1280, 820, '04-team-colors-and-terrains.png');

    await captureAnimatedGif(cdp, 'nextgen-huscarl', 'attack', 1, 10, 8, 'huscarl-attack-preview.gif');
    await captureAnimatedGif(cdp, 'nextgen-horse_archer', 'charge', 2, 12, 12, 'horse-archer-charge-preview.gif');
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
