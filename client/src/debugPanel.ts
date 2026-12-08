import type { QualityPreset, ResolvedQuality } from './graphics.ts';
import { formatLatency } from './perf.ts';

export interface DebugSnapshot {
  fps: number;
  avgFrameMs: number;
  p95FrameMs: number;
  quality: QualityPreset;
  effectiveQuality: ResolvedQuality;
  visibleUnits: number;
  clientUnits: number;
  visibleEntities: number;
  clientEntities: number;
  renderedSprites: number;
  particleCount: number;
  stuckArrows: number;
  terrainChunksDrawn: number;
  terrainChunksTotal: number;
  terrainBakeMs: number;
  timings: Record<string, number>;
  hudMs: number;
  pingMs: number | null;
  serverMs: number;
  heapMb: number | null;
}

export function formatDebugSnapshot(s: DebugSnapshot): string {
  const heapText = s.heapMb !== null ? `${s.heapMb.toFixed(1)} MB` : 'N/A';
  const qualityText = s.quality === 'auto' ? `auto (${s.effectiveQuality})` : s.quality;
  const stageText = Object.entries(s.timings)
    .map(([k, v]) => `${k} ${v.toFixed(1)}ms`)
    .join(' · ');

  return [
    `FPS ${Math.round(s.fps)} · Frame avg ${s.avgFrameMs.toFixed(1)}ms · p95 ${s.p95FrameMs.toFixed(1)}ms`,
    `Quality: ${qualityText} · Heap: ${heapText}`,
    `Visible units: ${s.visibleUnits}/${s.clientUnits} · Entities: ${s.visibleEntities}/${s.clientEntities}`,
    `Sprites: ${s.renderedSprites} · Particles: ${s.particleCount} · Arrows: ${s.stuckArrows}`,
    `Terrain chunks: ${s.terrainChunksDrawn}/${s.terrainChunksTotal} (bake ${s.terrainBakeMs.toFixed(1)}ms)`,
    `HUD: ${s.hudMs.toFixed(2)}ms · Ping: ${formatLatency(s.pingMs)} · Server step: ${s.serverMs.toFixed(1)}ms`,
    ...(stageText ? [`Stages: ${stageText}`] : []),
  ].join('\n');
}

const SAMPLE_CAP = 60;

export class DebugPanel {
  private visible = false;
  private samples = new Float64Array(SAMPLE_CAP);
  private sampleCount = 0;
  private sampleCursor = 0;
  private sortedScratch = new Float64Array(SAMPLE_CAP);
  private lastText = '';

  isVisible(): boolean {
    return this.visible;
  }

  setVisible(next: boolean): void {
    if (this.visible === next) return;
    this.visible = next;
    if (!next) {
      this.sampleCount = 0;
      this.sampleCursor = 0;
      this.lastText = '';
    }
    if (typeof document !== 'undefined') {
      document.getElementById('debug-panel')?.classList.toggle('hidden', !next);
    }
  }

  toggle(): boolean {
    this.setVisible(!this.visible);
    return this.visible;
  }

  /** Records frame draw duration only while overlay is visible (zero overhead when off). */
  pushFrameSample(drawMs: number): void {
    if (!this.visible) return;
    this.samples[this.sampleCursor] = drawMs;
    this.sampleCursor = (this.sampleCursor + 1) % SAMPLE_CAP;
    if (this.sampleCount < SAMPLE_CAP) this.sampleCount++;
  }

  stats(): { avgMs: number; p95Ms: number } {
    if (!this.visible || this.sampleCount === 0) return { avgMs: 0, p95Ms: 0 };
    let sum = 0;
    for (let i = 0; i < this.sampleCount; i++) {
      const v = this.samples[i];
      sum += v;
      this.sortedScratch[i] = v;
    }
    const view = this.sortedScratch.subarray(0, this.sampleCount);
    view.sort();
    const p95Idx = Math.min(this.sampleCount - 1, Math.floor((this.sampleCount - 1) * 0.95));
    return { avgMs: sum / this.sampleCount, p95Ms: view[p95Idx] };
  }

  /** Renders debug text only when enabled; immediately returns with zero work when hidden. */
  update(provider: () => DebugSnapshot): void {
    if (!this.visible || typeof document === 'undefined') return;
    const panel = document.getElementById('debug-panel');
    if (!panel) return;
    const text = formatDebugSnapshot(provider());
    if (text !== this.lastText) {
      this.lastText = text;
      panel.textContent = text;
    }
  }
}

export function readJsHeapMb(): number | null {
  const perf = typeof performance !== 'undefined' ? (performance as unknown as { memory?: { usedJSHeapSize?: number } }) : undefined;
  const used = perf?.memory?.usedJSHeapSize;
  return typeof used === 'number' && Number.isFinite(used) ? used / (1024 * 1024) : null;
}
