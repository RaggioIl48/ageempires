// Deterministic client CPU & Canvas-call benchmark using real ClientState, Camera, Renderer, and Minimap.
// Run: npx tsx tools/bench-client.mjs [--json] [--quality=low|medium|high]

import fs from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';

const ART_DIR = path.resolve('client/public/art');

function pngSize(buf) {
  if (buf.length >= 24 && buf[0] === 0x89 && buf[1] === 0x50) {
    return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
  }
  return [64, 64];
}

function createCanvasMock(stats) {
  const mkCtx = (canvas) => {
    const t = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
    const stack = [];
    const count = (k) => {
      if (stats.active) stats[k] = (stats[k] ?? 0) + 1;
    };
    return {
      canvas,
      fillStyle: '#000',
      strokeStyle: '#000',
      lineWidth: 1,
      globalAlpha: 1,
      globalCompositeOperation: 'source-over',
      font: '12px sans-serif',
      textAlign: 'start',
      imageSmoothingEnabled: true,
      lineDashOffset: 0,
      setTransform(a, b, c, d, e, f) {
        t.a = a; t.b = b; t.c = c; t.d = d; t.e = e; t.f = f;
      },
      getTransform() {
        count('getTransform');
        return { ...t };
      },
      save() {
        count('save');
        stack.push({ ...t });
      },
      restore() {
        count('restore');
        const prev = stack.pop();
        if (prev) Object.assign(t, prev);
      },
      translate(x, y) { t.e += x * t.a; t.f += y * t.d; },
      scale(sx, sy) { t.a *= sx; t.d *= sy; },
      rotate() {},
      beginPath() { count('beginPath'); },
      closePath() {},
      moveTo() {},
      lineTo() {},
      quadraticCurveTo() {},
      arc() {},
      ellipse() {},
      rect() {},
      clip() {},
      fill() { count('fill'); },
      stroke() { count('stroke'); },
      setLineDash() {},
      fillRect() { count('fillRect'); },
      clearRect() {},
      strokeRect() { count('strokeRect'); },
      fillText() { count('fillText'); },
      strokeText() { count('strokeText'); },
      drawImage() { count('drawImage'); },
      createImageData(w, h) {
        return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
      },
      getImageData(x, y, w, h) {
        return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
      },
      putImageData() { count('putImageData'); },
      createRadialGradient() {
        return { addColorStop() {} };
      },
      createLinearGradient() {
        return { addColorStop() {} };
      },
    };
  };

  class MockCanvas {
    constructor(w = 300, h = 150) {
      this._w = w;
      this._h = h;
      this.style = {};
      this.clientWidth = w;
      this.clientHeight = h;
      this._ctx = null;
    }
    get width() { return this._w; }
    set width(v) { this._w = v; this.clientWidth = v; }
    get height() { return this._h; }
    set height(v) { this._h = v; this.clientHeight = v; }
    getContext() {
      if (!this._ctx) this._ctx = mkCtx(this);
      return this._ctx;
    }
    addEventListener() {}
    getBoundingClientRect() { return { left: 0, top: 0, width: this._w, height: this._h }; }
    toBlob(cb) { cb(null); }
  }

  class MockImage {
    constructor() {
      this.width = 64;
      this.height = 64;
      this.onload = null;
      this.onerror = null;
      this._src = '';
    }
    get src() { return this._src; }
    set src(val) {
      this._src = val;
      const clean = val.replace(/^\/?art\//, '').split('?')[0];
      const full = path.join(ART_DIR, clean);
      try {
        const buf = fs.readFileSync(full);
        const [w, h] = pngSize(buf);
        this.width = w;
        this.height = h;
        queueMicrotask(() => this.onload && this.onload());
      } catch {
        queueMicrotask(() => this.onerror && this.onerror());
      }
    }
  }

  return { MockCanvas, MockImage };
}

function installGlobals(stats) {
  const { MockCanvas, MockImage } = createCanvasMock(stats);
  const store = new Map();
  globalThis.window = {
    devicePixelRatio: 1,
    innerWidth: 1280,
    innerHeight: 720,
    addEventListener() {},
  };
  globalThis.document = {
    createElement(tag) {
      if (tag === 'canvas') return new MockCanvas();
      return { style: {}, classList: { add() {}, remove() {}, toggle() {} }, addEventListener() {} };
    },
    getElementById() { return null; },
  };
  globalThis.localStorage = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, String(v)),
  };
  globalThis.Image = MockImage;
  globalThis.ImageData = class ImageData {
    constructor(w, h) {
      this.width = w;
      this.height = h;
      this.data = new Uint8ClampedArray(w * h * 4);
    }
  };
  globalThis.Path2D = class Path2D {
    moveTo() {} lineTo() {} ellipse() {} quadraticCurveTo() {} closePath() {}
  };
  globalThis.fetch = async (url) => {
    const clean = String(url).replace(/^\/?art\//, '').split('?')[0];
    const full = path.join(ART_DIR, clean);
    if (!fs.existsSync(full)) return { ok: false, status: 404 };
    const text = fs.readFileSync(full, 'utf8');
    return { ok: true, status: 200, json: async () => JSON.parse(text) };
  };
  return { MockCanvas };
}

async function runScenario(mods, MockCanvas, stats, opts) {
  const { units, mapSize = 64, zoom = 0.85, frames = 120, pan = false, fog = true, quality = null } = opts;
  const { buildBenchScene, stepBenchScene, Camera, Renderer, Minimap, loadArt, graphics } = mods;
  await loadArt();
  if (quality && graphics?.QUALITY_CONFIGS && Renderer.prototype.setQuality) {
    // Will be applied on renderer instance below
  }
  const scene = buildBenchScene({ units, mapSize, fog });
  const canvas = new MockCanvas(1280, 720);
  const ctx = canvas.getContext('2d');
  const miniCanvas = new MockCanvas(192, 96);
  const cam = new Camera();
  cam.width = 1280;
  cam.height = 720;
  cam.mapSize = mapSize;
  cam.zoom = zoom;
  cam.centerOn(mapSize / 2, mapSize / 2);

  const renderer = new Renderer();
  if (quality && graphics?.QUALITY_CONFIGS && typeof renderer.setQuality === 'function') {
    renderer.setQuality(graphics.QUALITY_CONFIGS[quality]);
  }
  const tBake0 = performance.now();
  renderer.setMap(scene.state);
  const terrainBakeMs = performance.now() - tBake0;

  const minimap = new Minimap(miniCanvas, cam, scene.state, renderer, { commandAt() {} });
  minimap.reset();

  const sel = {
    units: new Set([...scene.state.units.keys()].slice(0, 12)),
    building: null,
    node: null,
  };

  // Warmup (loads image stubs via microtasks and warms caches)
  let now = 1000;
  for (let i = 0; i < 15; i++) {
    now += 16.67;
    if (i % 6 === 0) stepBenchScene(scene, now);
    renderer.draw(ctx, 1, cam, scene.state, sel, [], null, now, null);
    await new Promise((r) => setTimeout(r, 0));
  }

  for (const k of Object.keys(stats)) if (k !== 'active') delete stats[k];
  stats.active = true;
  const memBefore = process.memoryUsage().heapUsed;
  const times = [];

  for (let i = 0; i < frames; i++) {
    now += 16.67;
    if (i % 6 === 0) stepBenchScene(scene, now);
    if (pan) {
      cam.centerOn(mapSize / 2 + Math.cos(i * 0.08) * 14, mapSize / 2 + Math.sin(i * 0.06) * 12);
    }
    const t0 = performance.now();
    renderer.draw(ctx, 1, cam, scene.state, sel, [], null, now, null);
    if (i % 6 === 0) minimap.draw(now);
    times.push(performance.now() - t0);
  }
  stats.active = false;
  const memAfter = process.memoryUsage().heapUsed;

  const sorted = [...times].sort((a, b) => a - b);
  const avgMs = times.reduce((a, b) => a + b, 0) / times.length;
  const medianMs = sorted[Math.floor(sorted.length * 0.5)];
  const p95Ms = sorted[Math.floor(sorted.length * 0.95)];
  const maxMs = sorted[sorted.length - 1];

  const perFrame = (k) => Math.round(((stats[k] ?? 0) / frames) * 10) / 10;
  return {
    label: opts.label,
    units,
    zoom,
    pan,
    quality: quality ?? 'baseline',
    terrainBakeMs: Number(terrainBakeMs.toFixed(2)),
    avgMs: Number(avgMs.toFixed(3)),
    medianMs: Number(medianMs.toFixed(3)),
    p95Ms: Number(p95Ms.toFixed(3)),
    maxMs: Number(maxMs.toFixed(3)),
    heapDeltaMb: Number(((memAfter - memBefore) / 1048576).toFixed(2)),
    callsPerFrame: {
      drawImage: perFrame('drawImage'),
      fillRect: perFrame('fillRect'),
      stroke: perFrame('stroke'),
      beginPath: perFrame('beginPath'),
      save: perFrame('save'),
      getTransform: perFrame('getTransform'),
    },
    timings: Object.fromEntries(Object.entries(renderer.timings).map(([k, v]) => [k, Number(v.toFixed(3))])),
    ...(renderer.stats ? { rendererStats: { ...renderer.stats } } : {}),
  };
}

async function main() {
  const args = process.argv.slice(2);
  const jsonOut = args.includes('--json');
  const qArg = args.find((a) => a.startsWith('--quality='))?.split('=')[1] ?? null;

  const stats = { active: false };
  const { MockCanvas } = installGlobals(stats);
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  try {
    const [benchScene, renderMod, miniMod, viewMod, artMod] = await Promise.all([
      vite.ssrLoadModule('/src/benchScene.ts'),
      vite.ssrLoadModule('/src/render.ts'),
      vite.ssrLoadModule('/src/minimap.ts'),
      vite.ssrLoadModule('/src/view.ts'),
      vite.ssrLoadModule('/src/art.ts'),
    ]);
    let graphics = null;
    try {
      graphics = await vite.ssrLoadModule('/src/graphics.ts');
    } catch {
      /* baseline before graphics.ts exists */
    }
    const mods = { ...benchScene, ...renderMod, ...miniMod, ...viewMod, ...artMod, graphics };

    const scenarios = [
      { label: '100-units', units: 100, zoom: 0.85, frames: 120 },
      { label: '300-units', units: 300, zoom: 0.85, frames: 120 },
      { label: '600-units', units: 600, zoom: 0.85, frames: 120 },
      { label: '1000-units', units: 1000, zoom: 0.85, frames: 120 },
      { label: '600-zoom-in-pan', units: 600, zoom: 1.5, pan: true, frames: 120 },
      { label: '600-zoom-out', units: 600, zoom: 0.55, frames: 120 },
      { label: '600-sustained-300f', units: 600, zoom: 0.85, pan: true, frames: 300 },
    ];

    const results = [];
    for (const sc of scenarios) {
      results.push(await runScenario(mods, MockCanvas, stats, { ...sc, quality: qArg }));
    }

    if (jsonOut) {
      console.log(JSON.stringify({ timestamp: new Date().toISOString(), node: process.version, results }, null, 2));
    } else {
      console.log('Scenario               | Bake ms | Avg ms | Med ms | P95 ms | drawImage/f | getTransform/f | save/f | Heap dMB');
      for (const r of results) {
        console.log(
          `${r.label.padEnd(22)} | ${String(r.terrainBakeMs).padStart(7)} | ${String(r.avgMs).padStart(6)} | ${String(r.medianMs).padStart(6)} | ${String(r.p95Ms).padStart(6)} | ${String(r.callsPerFrame.drawImage).padStart(11)} | ${String(r.callsPerFrame.getTransform).padStart(14)} | ${String(r.callsPerFrame.save).padStart(6)} | ${String(r.heapDeltaMb).padStart(8)}`,
        );
      }
    }
  } finally {
    await vite.close();
  }
}

void main();
