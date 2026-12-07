// Partículas livianas (polvo y humo) para dar volumen a la escena 2D: el polvo que levanta
// la caballería, el humo de los cañonazos y de los derrumbes. Hay un tope fijo y los
// objetos se reciclan, así nunca frenan la partida aunque haya una gran batalla.

export type PuffKind = 'dust' | 'smoke';

export interface Puff {
  /** Posición en px del mundo (en el suelo) y altura sobre el suelo (px). */
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Tamaño inicial y final (radio en px). */
  r0: number;
  r1: number;
  t0: number;
  life: number;
  alpha: number;
  kind: PuffKind;
  alive: boolean;
}

export interface PuffSample {
  x: number;
  y: number;
  r: number;
  a: number;
}

/** Como mucho estas partículas a la vez (las más viejas se reemplazan). */
export const MAX_PUFFS = 240;

export class Particles {
  readonly pool: Puff[] = [];
  private next = 0;
  maxPuffs = MAX_PUFFS;

  /** Ajusta el tope activo (según calidad gráfica), desactivando sobrantes al reducirlo. */
  setLimit(limit: number): void {
    const cap = Math.max(8, Math.floor(limit));
    this.maxPuffs = cap;
    if (this.pool.length > cap) {
      this.pool.length = cap;
      if (this.next >= cap) this.next = 0;
    }
  }

  /** Desactiva todas las partículas sin descartar la memoria reservada del pool. */
  clear(): void {
    for (let i = 0; i < this.pool.length; i++) this.pool[i].alive = false;
    this.next = 0;
  }

  /** Agrega una partícula sin crear objetos temporales en bucles calientes. */
  emitValues(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    r0: number,
    r1: number,
    t0: number,
    life: number,
    alpha: number,
    kind: PuffKind,
  ): void {
    const cap = this.maxPuffs;
    let slot: Puff;
    if (this.pool.length < cap) {
      slot = { x, y, z, vx, vy, vz, r0, r1, t0, life, alpha, kind, alive: true };
      this.pool.push(slot);
      return;
    }
    slot = this.pool[this.next];
    this.next = (this.next + 1) % cap;
    slot.x = x;
    slot.y = y;
    slot.z = z;
    slot.vx = vx;
    slot.vy = vy;
    slot.vz = vz;
    slot.r0 = r0;
    slot.r1 = r1;
    slot.t0 = t0;
    slot.life = life;
    slot.alpha = alpha;
    slot.kind = kind;
    slot.alive = true;
  }

  /** Agrega una partícula (si el tope está lleno, recicla la más vieja). */
  emit(p: Omit<Puff, 'alive'>): void {
    this.emitValues(p.x, p.y, p.z, p.vx, p.vy, p.vz, p.r0, p.r1, p.t0, p.life, p.alpha, p.kind);
  }

  /** Una nube de `n` partículas que se abren desde un punto. */
  burst(x: number, y: number, n: number, kind: PuffKind, now: number, size = 1): void {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + Math.random() * 0.6;
      const sp = (8 + Math.random() * 14) * size;
      this.emitValues(
        x,
        y,
        2,
        Math.cos(a) * sp,
        Math.sin(a) * sp * 0.5,
        (6 + Math.random() * 10) * size,
        3 * size,
        (9 + Math.random() * 6) * size,
        now,
        700 + Math.random() * 500,
        kind === 'smoke' ? 0.55 : 0.45,
        kind,
      );
    }
  }

  /** Partículas vivas ahora (y apaga las vencidas). */
  *live(now: number): Generator<Puff> {
    for (let i = 0; i < this.pool.length; i++) {
      const p = this.pool[i];
      if (!p.alive) continue;
      if (now - p.t0 >= p.life) {
        p.alive = false;
        continue;
      }
      yield p;
    }
  }

  /** Cuenta partículas activas sin asignar generador ni arreglo. */
  activeCount(now: number): number {
    let n = 0;
    for (let i = 0; i < this.pool.length; i++) {
      const p = this.pool[i];
      if (!p.alive) continue;
      if (now - p.t0 >= p.life) {
        p.alive = false;
        continue;
      }
      n++;
    }
    return n;
  }

  count(now: number): number {
    return this.activeCount(now);
  }
}

/** Escribe el estado de una partícula en `out` sin asignar un objeto nuevo. */
export function puffAtInto(p: Puff, now: number, out: PuffSample): void {
  const k = Math.min(1, (now - p.t0) / p.life);
  const t = (now - p.t0) / 1000;
  const drag = 1 - Math.exp(-t * 2.2);
  const rise = p.kind === 'smoke' ? p.vz * t * 1.4 : p.vz * drag * 0.5;
  out.x = p.x + (p.vx / 2.2) * drag;
  out.y = p.y + (p.vy / 2.2) * drag - p.z - rise;
  out.r = p.r0 + (p.r1 - p.r0) * Math.sqrt(k);
  out.a = p.alpha * (1 - k) * (1 - k * 0.3);
}

/** Estado de una partícula en el instante `now`: dónde dibujarla, de qué tamaño y cuán visible. */
export function puffAt(p: Puff, now: number): PuffSample {
  const out = { x: 0, y: 0, r: 0, a: 0 };
  puffAtInto(p, now, out);
  return out;
}
