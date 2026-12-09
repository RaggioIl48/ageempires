// Minimapa en forma de rombo (esquina inferior derecha).
// Clic/arrastre izquierdo = mover la cámara · clic derecho = ordenar movimiento.

import { BUILDING_DEFS, type NodeType } from '../../shared/data.ts';
import { renderDpr } from './view.ts';
import type { Input } from './input.ts';
import { type Renderer } from './render.ts';
import type { ClientState } from './state.ts';
import type { Camera } from './view.ts';

const NODE_DOT: Record<NodeType, string> = {
  tree: '#1f4d22',
  berries: '#d8434f',
  stone: '#c9c9c2',
  metal: '#8fb3d9',
};

export interface MinimapAlertPing {
  x: number;
  y: number;
  kind: 'city' | 'army' | 'worker';
  createdAt: number;
  expiresAt: number;
}

export class Minimap {
  private base = document.createElement('canvas'); // terreno + recursos
  private fog = document.createElement('canvas'); // niebla: 1 px por casilla
  private fogImg: ImageData | null = null;
  private dots = new Map<number, Set<number>>();
  private fogVersion = -1;
  private baseVersion = -1;
  private baseTexture: HTMLCanvasElement | null = null;
  private lastBaseAt = 0;
  private dragging = false;
  private maxDpr = 1.5;

  constructor(
    private canvas: HTMLCanvasElement,
    private cam: Camera,
    private state: ClientState,
    private renderer: Renderer,
    private input: Input,
  ) {
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('mousedown', (e) => {
      const w = this.eventToWorld(e);
      if (e.button === 0) {
        this.dragging = true;
        this.cam.centerOn(w.x, w.y);
      } else if (e.button === 2) {
        this.input.commandAt(w.x, w.y, null);
      }
    });
    window.addEventListener('mousemove', (e) => {
      if (!this.dragging) return;
      const w = this.eventToWorld(e);
      this.cam.centerOn(w.x, w.y);
    });
    window.addEventListener('mouseup', () => (this.dragging = false));
  }

  private get W(): number {
    return this.canvas.clientWidth;
  }
  private get H(): number {
    return this.canvas.clientHeight;
  }
  /** Escala: px del minimapa por casilla (a lo largo de cada eje del rombo). */
  private get s(): number {
    return this.W / (2 * Math.max(1, this.state.size));
  }

  private toMini(x: number, y: number): { mx: number; my: number } {
    return { mx: (x - y) * this.s + this.W / 2, my: ((x + y) * this.s) / 2 };
  }

  private eventToWorld(e: MouseEvent): { x: number; y: number } {
    const r = this.canvas.getBoundingClientRect();
    const mx = e.clientX - r.left - this.W / 2, my = e.clientY - r.top;
    const x = my / this.s + mx / (2 * this.s), y = my / this.s - mx / (2 * this.s);
    const n = this.state.size;
    return { x: Math.min(n, Math.max(0, x)), y: Math.min(n, Math.max(0, y)) };
  }

  private updateFog(): void {
    if (this.fogVersion === this.state.fogVersion) return;
    this.fogVersion = this.state.fogVersion;
    const n = this.state.size;
    if (this.fog.width !== n) {
      this.fog.width = this.fog.height = n;
      this.fogImg = null;
    }
    const ctx = this.fog.getContext('2d')!;
    if (!this.fogImg || this.fogImg.width !== n) this.fogImg = ctx.createImageData(n, n);
    const data = this.fogImg.data;
    for (let i = 0; i < n * n; i++) {
      const f = this.state.fogLevel[i];
      data[i * 4 + 3] = Math.round(255 * Math.min(0.6, f * 1.2));
    }
    ctx.putImageData(this.fogImg, 0, 0);
  }

  setMaxDpr(maxDpr: number): void {
    this.maxDpr = maxDpr;
  }

  /** Llamar al recibir un mapa nuevo: el fondo se redibuja de inmediato. */
  reset(): void {
    this.baseVersion = -1;
    this.fogVersion = -1;
  }

  private rebuildBase(dpr: number): boolean {
    const tex = this.renderer.terrainTexture;
    if (!tex || this.W === 0) return false;
    this.base.width = Math.round(this.W * dpr);
    this.base.height = Math.round(this.H * dpr);
    const ctx = this.base.getContext('2d')!;
    this.baseTexture = tex;
    const s = this.s;
    const texScale = tex.width / Math.max(1, this.state.size);
    ctx.setTransform((dpr * s) / texScale, (dpr * s) / (2 * texScale), (-dpr * s) / texScale, (dpr * s) / (2 * texScale), (dpr * this.W) / 2, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(tex, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    for (const n of this.state.nodes.values()) {
      const p = this.toMini(n.tx + 0.5, n.ty + 0.5);
      ctx.fillStyle = NODE_DOT[n.type];
      ctx.fillRect(p.mx - 1, p.my - 0.75, 2, 1.5);
    }
    return true;
  }

  draw(now: number, pings: readonly MinimapAlertPing[] = []): void {
    const dpr = renderDpr(this.maxDpr);
    const wantW = Math.round(this.W * dpr), wantH = Math.round(this.H * dpr);
    if (this.canvas.width !== wantW || this.canvas.height !== wantH) {
      this.canvas.width = wantW;
      this.canvas.height = wantH;
      this.baseVersion = -1;
    }
    // Los recursos cambian a menudo; basta con redibujarlos una vez por segundo.
    const textureChanged = this.baseTexture !== this.renderer.terrainTexture;
    if (textureChanged || (this.baseVersion !== this.state.nodesVersion &&
      (this.baseVersion === -1 || now - this.lastBaseAt > 1000))) {
      if (this.rebuildBase(dpr)) {
        this.baseVersion = this.state.nodesVersion;
        this.lastBaseAt = now;
      }
    }
    const ctx = this.canvas.getContext('2d')!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.drawImage(this.base, 0, 0);
    if (this.state.fog) {
      this.updateFog();
      const s = this.s;
      ctx.setTransform(dpr * s, (dpr * s) / 2, -dpr * s, (dpr * s) / 2, (dpr * this.W) / 2, 0);
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(this.fog, 0, 0);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const hill = this.state.victory.hill;
    if (hill) {
      const p = this.toMini(hill.x, hill.y);
      ctx.strokeStyle = hill.contested ? '#ff6b5b' : hill.holder ? this.state.color(hill.holder) : '#f0c14b';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.ellipse(p.mx, p.my, hill.r * this.s * 1.4, hill.r * this.s * 0.7, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    for (const b of this.state.buildings.values()) {
      const s = BUILDING_DEFS[b.type].size;
      const p = this.toMini(b.tx + s / 2, b.ty + s / 2);
      ctx.fillStyle = '#000';
      ctx.fillRect(p.mx - 3.5, p.my - 3.5, 7, 7);
      ctx.fillStyle = this.state.color(b.owner);
      ctx.fillRect(p.mx - 2.5, p.my - 2.5, 5, 5);
    }
    // Tropas: un punto por píxel y por jugador, agrupados por color (reutiliza Sets).
    for (const set of this.dots.values()) set.clear();
    for (const u of this.state.units.values()) {
      const p = this.toMini(u.v.x, u.v.y);
      let set = this.dots.get(u.v.owner);
      if (!set) this.dots.set(u.v.owner, (set = new Set()));
      set.add(Math.round(p.my * 2) * 4096 + Math.round(p.mx * 2));
    }
    for (const [owner, set] of this.dots) {
      if (set.size === 0) continue;
      ctx.fillStyle = this.state.color(owner);
      for (const k of set) ctx.fillRect((k % 4096) / 2 - 1.25, Math.floor(k / 4096) / 2 - 1.25, 2.5, 2.5);
    }

    // Batallas: círculo rojo que late.
    for (const b of this.state.battles) {
      const p = this.toMini(b.x, b.y);
      ctx.strokeStyle = `rgba(255,70,60,${0.5 + 0.5 * Math.abs(Math.sin(now / 300))})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(p.mx, p.my, 7, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Combat alert pings: expanding high-visibility ring at damage site.
    for (let i = 0; i < pings.length; i++) {
      const ping = pings[i];
      const p = this.toMini(ping.x, ping.y);
      const pulse = ((now - ping.createdAt) % 1000) / 1000;
      const rad = 3 + pulse * 8;
      ctx.strokeStyle = ping.kind === 'city' ? `rgba(255,82,82,${1 - pulse})` : `rgba(255,190,72,${1 - pulse})`;
      ctx.lineWidth = ping.kind === 'city' ? 2 : 1.5;
      ctx.beginPath();
      ctx.arc(p.mx, p.my, rad, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Lo que muestra la cámara.
    const corners = [
      this.cam.screenToWorld(0, 0),
      this.cam.screenToWorld(this.cam.width, 0),
      this.cam.screenToWorld(this.cam.width, this.cam.height),
      this.cam.screenToWorld(0, this.cam.height),
    ].map((w) => this.toMini(w.x, w.y));
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    corners.forEach((c, i) => (i === 0 ? ctx.moveTo(c.mx, c.my) : ctx.lineTo(c.mx, c.my)));
    ctx.closePath();
    ctx.stroke();
  }
}
