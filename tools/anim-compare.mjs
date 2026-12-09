// Before/after comparison of unit animation: serves the baseline client and this one side by side,
// both running the same real simulation (client/src/animDemo.ts). Local only, never on port 8080.
//
//   node tools/anim-compare.mjs                       open http://127.0.0.1:5182/anim-compare.html
//   node tools/anim-compare.mjs --capture=<dir>       headless Chrome: screenshots, videos, frame times
//   node tools/anim-compare.mjs --baseline=<commit>   default a73b038
//   ... --capture=<dir> --only=ranged,battle           only those scenes
//   ... --only=ranged --ticks=21,23 --zoom=3           close-ups (no videos)
//   node tools/anim-compare.mjs --bench[=rounds]       frame cost before/after, alternating rounds
//
// The baseline is extracted with `git archive` into .anim-baseline/ (ignored by git, removed on
// exit): inside the checkout, so it finds the same node_modules with its own Vite cache. Needs
// Chrome only for --capture.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';
import WebSocket from 'ws';

const ROOT = path.resolve(import.meta.dirname, '..');
const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const BASELINE = arg('baseline') ?? 'a73b038';
const OUT = arg('capture');
const BEFORE_PORT = 5181, AFTER_PORT = 5182, CDP_PORT = 9231;
const CHROME = process.env.CHROME ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const SIZE = { width: 800, height: 560 };

/** Simulation ticks (10 per second) photographed in each scene. */
const SHOTS = { soldier: [60, 135], ranged: [34], battle: [62, 130], retreat: [100], groups: [60], reconnect: [100] };
const VIDEOS = { soldier: 20, ranged: 8, battle: 14, retreat: 14 };

const ONLY = arg('only')?.split(',');
const picked = (table) => Object.entries(table).filter(([scene]) => !ONLY || ONLY.includes(scene));
const TICKS = arg('ticks')?.split(',').map(Number);
const ZOOM = arg('zoom');
const BENCH = process.argv.find((a) => a === '--bench' || a.startsWith('--bench='));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function extractBaseline() {
  const dir = path.join(ROOT, '.anim-baseline');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir);
  const tar = path.join(dir, 'baseline.tar');
  const git = spawnSync('git', ['archive', '--format=tar', '-o', tar, BASELINE, 'client', 'shared', 'server/src', 'vite.config.ts', 'package.json'], { cwd: ROOT, stdio: 'inherit' });
  if (git.status !== 0) throw new Error(`git archive ${BASELINE} failed`);
  const untar = spawnSync('tar', ['-xf', 'baseline.tar'], { cwd: dir, stdio: 'inherit' });
  if (untar.status !== 0) throw new Error('tar failed');
  fs.rmSync(tar);
  for (const file of ['client/anim-demo.html', 'client/src/animDemo.ts']) fs.copyFileSync(path.join(ROOT, file), path.join(dir, file));
  return dir;
}

function serve(cwd, port) {
  return spawn(process.execPath, [path.join(ROOT, 'node_modules/vite/bin/vite.js'), '--port', String(port), '--strictPort', '--host', '127.0.0.1'], {
    cwd,
    stdio: 'ignore',
    windowsHide: true,
  });
}

async function waitForHttp(url, timeoutMs = 30_000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try {
      if ((await fetch(url)).ok) return;
    } catch { /* not up yet */ }
    await sleep(200);
  }
  throw new Error(`Timeout waiting for ${url}`);
}

class Page {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl, { maxPayload: 256 * 1024 * 1024 });
    this.nextId = 1;
    this.pending = new Map();
    this.errors = [];
    this.ready = new Promise((res, rej) => {
      this.ws.once('open', res);
      this.ws.once('error', rej);
    });
    this.ws.on('message', (raw) => {
      const msg = JSON.parse(String(raw));
      if (msg.method === 'Runtime.exceptionThrown') this.errors.push(msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text);
      const waiting = this.pending.get(msg.id);
      if (!waiting) return;
      this.pending.delete(msg.id);
      if (msg.error) waiting.rej(new Error(msg.error.message));
      else waiting.res(msg.result);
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
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result?.value;
  }
  async open(url) {
    await this.call('Page.navigate', { url });
    await this.until(0);
  }
  /** Waits until the demo's simulation reaches `tick`. */
  async until(tick, timeoutMs = 90_000) {
    const t0 = Date.now();
    while (Date.now() - t0 < timeoutMs) {
      const now = await this.eval('window.demo?.tick ?? -1').catch(() => -1);
      if (now >= tick && now >= 0) return;
      await sleep(50);
    }
    throw new Error(`demo never reached tick ${tick}: ${this.errors.join(' | ')}`);
  }
}

function sideBySide(a, b) {
  const left = PNG.sync.read(a), right = PNG.sync.read(b);
  const gap = 8;
  const out = new PNG({ width: left.width + gap + right.width, height: Math.max(left.height, right.height) });
  out.data.fill(255);
  PNG.bitblt(left, out, 0, 0, left.width, left.height, 0, 0);
  PNG.bitblt(right, out, 0, 0, right.width, right.height, left.width + gap, 0);
  return jpeg.encode(out, 88).data; // JPEG: the pictures are committed as evidence
}

const record = (seconds) => `new Promise((resolve) => {
  const stream = document.getElementById('c').captureStream(30);
  const rec = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp9', videoBitsPerSecond: 2500000 });
  const chunks = [];
  rec.ondataavailable = (e) => chunks.push(e.data);
  rec.onstop = () => { const f = new FileReader(); f.onload = () => resolve(f.result.split(',')[1]); f.readAsDataURL(new Blob(chunks)); };
  rec.start();
  setTimeout(() => rec.stop(), ${seconds * 1000});
})`;

async function capture(dir) {
  const out = path.resolve(dir);
  fs.mkdirSync(out, { recursive: true });
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'ce-anim-chrome-'));
  const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${userData}`, '--no-first-run', '--no-default-browser-check', 'about:blank'], { stdio: 'ignore', windowsHide: true });
  try {
    await waitForHttp(`http://127.0.0.1:${CDP_PORT}/json`);
    const targets = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json`)).json();
    const page = new Page((targets.find((t) => t.type === 'page') ?? targets[0]).webSocketDebuggerUrl);
    await page.call('Page.enable');
    await page.call('Runtime.enable');
    await page.call('Emulation.setDeviceMetricsOverride', { ...SIZE, deviceScaleFactor: 1, mobile: false });
    const sides = [['before', BEFORE_PORT], ['after', AFTER_PORT]];
    const url = (port, scene, side) => `http://127.0.0.1:${port}/anim-demo.html?scene=${scene}&label=${side.toUpperCase()}${ZOOM ? `&zoom=${ZOOM}` : ''}`;
    const frameMs = {};

    for (const [scene, usual] of picked(SHOTS)) {
      const ticks = TICKS ?? usual;
      const shots = {};
      for (const [side, port] of sides) {
        await page.open(url(port, scene, side));
        for (const tick of ticks) {
          await page.until(tick);
          (shots[tick] ??= []).push(Buffer.from((await page.call('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
        }
        (frameMs[scene] ??= {})[side] = Number((await page.eval('window.demo.avgMs')).toFixed(2));
      }
      for (const [tick, [a, b]] of Object.entries(shots)) fs.writeFileSync(path.join(out, `${scene}-t${tick}.jpg`), sideBySide(a, b));
      console.log(`shots ${scene}: ${ticks.join(', ')} · avg draw ms`, frameMs[scene]);
    }

    for (const [scene, seconds] of TICKS ? [] : picked(VIDEOS)) {
      for (const [side, port] of sides) {
        await page.open(url(port, scene, side));
        fs.writeFileSync(path.join(out, `${scene}-${side}.webm`), Buffer.from(await page.eval(record(seconds)), 'base64'));
        console.log(`video ${scene} ${side}`);
      }
    }
    if (!ONLY && !TICKS) fs.writeFileSync(path.join(out, 'frame-times.json'), JSON.stringify(frameMs, null, 2));
    if (page.errors.length) console.log('PAGE ERRORS:', [...new Set(page.errors)]);
    page.ws.close();
  } finally {
    const exited = new Promise((done) => chrome.once('exit', done));
    chrome.kill();
    await Promise.race([exited, sleep(5000)]);
    try {
      fs.rmSync(userData, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
    } catch {
      console.log(`left a temporary Chrome profile behind: ${userData}`); // Windows still holds it
    }
  }
}

/** Median frame cost of each scene and quality, before and after, in alternating rounds. */
async function bench(rounds) {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'ce-anim-chrome-'));
  const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${userData}`, '--no-first-run', '--no-default-browser-check', 'about:blank'], { stdio: 'ignore', windowsHide: true });
  try {
    await waitForHttp(`http://127.0.0.1:${CDP_PORT}/json`);
    const targets = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json`)).json();
    const page = new Page((targets.find((t) => t.type === 'page') ?? targets[0]).webSocketDebuggerUrl);
    await page.call('Page.enable');
    await page.call('Runtime.enable');
    await page.call('Emulation.setDeviceMetricsOverride', { ...SIZE, deviceScaleFactor: 1, mobile: false });
    const sides = [['before', BEFORE_PORT], ['after', AFTER_PORT]];
    const table = [];
    for (const scene of ONLY ?? ['battle', 'groups', 'ranged']) {
      for (const quality of ['high', 'low']) {
        const runs = { before: [], after: [] };
        let units = 0;
        for (let round = 0; round < rounds; round++) {
          for (const [side, port] of round % 2 ? [...sides].reverse() : sides) {
            await page.call('Page.navigate', { url: `http://127.0.0.1:${port}/anim-demo.html?scene=${scene}&quality=${quality}&bench=1` });
            let result = null;
            for (let i = 0; i < 600 && !result; i++) {
              await sleep(100);
              result = await page.eval('window.demo?.bench ?? null').catch(() => null);
            }
            if (!result) throw new Error(`no bench result for ${scene} ${side}: ${page.errors.join(' | ')}`);
            runs[side].push(result);
            units = result.units;
          }
        }
        const median = (list, key) => [...list].map((r) => r[key]).sort((a, b) => a - b)[Math.floor(list.length / 2)];
        const row = { scene, quality, units, beforeMs: median(runs.before, 'medianMs'), afterMs: median(runs.after, 'medianMs'), beforeP95: median(runs.before, 'p95Ms'), afterP95: median(runs.after, 'p95Ms'), rounds };
        row.change = `${(((row.afterMs - row.beforeMs) / row.beforeMs) * 100).toFixed(1)}%`;
        table.push(row);
        console.log(row);
      }
    }
    if (OUT) fs.writeFileSync(path.join(path.resolve(OUT), 'frame-cost.json'), JSON.stringify(table, null, 2));
    page.ws.close();
  } finally {
    const exited = new Promise((done) => chrome.once('exit', done));
    chrome.kill();
    await Promise.race([exited, sleep(5000)]);
    try { fs.rmSync(userData, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch { /* Windows still holds it */ }
  }
}

const baselineDir = extractBaseline();
const servers = [serve(baselineDir, BEFORE_PORT), serve(ROOT, AFTER_PORT)];
const cleanup = async () => {
  await Promise.all(servers.map((s) => new Promise((done) => {
    if (s.exitCode !== null) return done();
    s.once('exit', done);
    s.kill();
  })));
  try {
    fs.rmSync(baselineDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  } catch (e) {
    console.log(`left behind: ${baselineDir} (${e.message})`);
  }
};

try {
  await waitForHttp(`http://127.0.0.1:${BEFORE_PORT}/anim-demo.html`);
  await waitForHttp(`http://127.0.0.1:${AFTER_PORT}/anim-demo.html`);
  if (BENCH) {
    if (OUT) fs.mkdirSync(path.resolve(OUT), { recursive: true });
    await bench(Number(BENCH.split('=')[1]) || 5);
    await cleanup();
  } else if (OUT) {
    await capture(OUT);
    await cleanup();
  } else {
    console.log(`Before (${BASELINE}) and after, side by side: http://127.0.0.1:${AFTER_PORT}/anim-compare.html`);
    console.log('Ctrl+C to stop.');
    for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => void cleanup().then(() => process.exit(0)));
  }
} catch (e) {
  await cleanup();
  throw e;
}
