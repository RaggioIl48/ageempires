// Medidor de fluidez: cuadros por segundo, cuánto tarda en dibujarse cada cuadro, el ping
// con el servidor y cuánto tarda el servidor en cada paso. Responde la pregunta
// "¿va lento por internet o por el juego?" con un veredicto en palabras simples.

import type { NetStatus } from './net.ts';

export interface PerfSample {
  fps: number;
  /** ms que tarda en dibujarse un cuadro en este computador. */
  drawMs: number;
  /** Ida y vuelta al servidor (ms); 0 = todavía no se midió. */
  ping: number;
  /** ms que tarda el servidor en simular un paso (de 100 ms disponibles). */
  serverMs: number;
  /** Tirón más largo de los últimos segundos: el mayor hueco entre dos cuadros (ms). */
  hitchMs?: number;
  /** Paso más lento del servidor en los últimos segundos (ms). */
  serverMaxMs?: number;
}

/** Desde cuántos ms entre dos cuadros se nota un tirón. */
export const HITCH_MS = 150;

export type PerfLevel = 'good' | 'warn' | 'bad';

const RTT_FRESHNESS_MS = 6_000;

export function formatLatency(latency: number | null): string {
  return latency === null ? '-- ms' : `${Math.round(latency)} ms`;
}

export function formatPerfReadout(fps: number, latency: number | null, status: NetStatus): string {
  const frames = fps > 0 ? Math.round(fps) : '--';
  const values = `● ${frames} FPS · ${formatLatency(status === 'online' ? latency : null)}`;
  if (status === 'offline') return `${values} · Disconnected`;
  if (status === 'connecting') return `${values} · Connecting`;
  return values;
}

/** Veredicto: lo peor de las tres causas posibles (red, servidor, este computador). */
export function perfVerdict(s: PerfSample): { level: PerfLevel; text: string } {
  const issues: { level: PerfLevel; text: string }[] = [];
  // Desde la casa (por el túnel) lo normal son 100–150 ms y se juega bien: se avisa recién más arriba.
  if (s.ping > 300) issues.push({ level: 'bad', text: 'Slow connection: the internet or Wi-Fi is the problem' });
  else if (s.ping > 180) issues.push({ level: 'warn', text: 'The connection is a bit slow' });
  if (s.serverMs > 60) issues.push({ level: 'bad', text: 'The server is overloaded (too much for its computer)' });
  else if (s.serverMs > 30) issues.push({ level: 'warn', text: 'The server is busy' });
  if ((s.serverMaxMs ?? 0) > 250) issues.push({ level: 'bad', text: 'The server froze for a moment (a slow step)' });
  if ((s.hitchMs ?? 0) > 400) issues.push({ level: 'warn', text: 'This computer stuttered for a moment' });
  if (s.fps > 0 && s.fps < 25 && s.drawMs > 20) issues.push({ level: 'bad', text: 'This computer struggles to draw the game: zoom in or close other tabs' });
  else if (s.fps > 0 && s.fps < 45) issues.push({ level: 'warn', text: 'This computer draws the game a bit slowly' });
  if (issues.length === 0) return { level: 'good', text: 'Smooth' };
  const level: PerfLevel = issues.some((i) => i.level === 'bad') ? 'bad' : 'warn';
  return { level, text: issues.filter((i) => i.level === level).map((i) => i.text).join(' · ') };
}

/** Promedios suaves de lo medido en cada cuadro y en cada ping. */
export class PerfMeter {
  fps = 0;
  drawMs = 0;
  ping = 0;
  serverMs = 0;
  serverMaxMs = 0;
  /** Tirones (huecos de más de HITCH_MS) desde que empezó la partida. */
  hitches = 0;
  private lastFrame = -1;
  private hitchCur = 0;
  private hitchPrev = 0;
  private hitchSince = 0;
  private frames = 0;
  private since = -1;
  private sentAt = new Map<number, number>();
  private nextPing = 1;
  private lastPongAt = -Infinity;

  /** Llamar cada cuadro con cuánto tardó en dibujarse. */
  frame(now: number, drawMs: number): void {
    this.drawMs = this.drawMs ? this.drawMs * 0.95 + drawMs * 0.05 : drawMs;
    // Tirones: el mayor hueco entre cuadros, en ventanas de 5 s (se muestra la peor de las dos últimas).
    if (this.lastFrame >= 0) {
      const gap = now - this.lastFrame;
      if (gap > HITCH_MS && gap < 60_000) this.hitches++;
      this.hitchCur = Math.max(this.hitchCur, gap < 60_000 ? gap : 0);
    }
    this.lastFrame = now;
    if (now - this.hitchSince >= 5000) {
      this.hitchPrev = this.hitchCur;
      this.hitchCur = 0;
      this.hitchSince = now;
    }
    if (this.since < 0) {
      this.since = now;
      return;
    }
    this.frames++;
    if (now - this.since >= 1000) {
      this.fps = (this.frames * 1000) / (now - this.since);
      this.frames = 0;
      this.since = now;
    }
  }

  /** Número del próximo ping (y recuerda cuándo salió). */
  ping_(now: number): number {
    const n = this.nextPing++;
    this.sentAt.set(n, now);
    if (this.sentAt.size > 20) this.sentAt.delete(this.sentAt.keys().next().value!);
    return n;
  }

  /** Llegó la respuesta: ida y vuelta, y el tiempo de paso que informa el servidor. */
  pong(n: number, serverMs: number, now: number, serverMaxMs = 0): void {
    const t = this.sentAt.get(n);
    if (t === undefined) return;
    this.sentAt.delete(n);
    const rtt = now - t;
    if (rtt >= RTT_FRESHNESS_MS) return;
    const previous = this.latency(now);
    this.ping = previous === null ? rtt : previous * 0.7 + rtt * 0.3;
    this.lastPongAt = now;
    this.serverMs = serverMs;
    this.serverMaxMs = serverMaxMs;
  }

  latency(now: number): number | null {
    return now - this.lastPongAt < RTT_FRESHNESS_MS ? this.ping : null;
  }

  resetConnection(): void {
    this.sentAt.clear();
    this.lastPongAt = -Infinity;
    this.ping = 0;
    this.serverMs = 0;
    this.serverMaxMs = 0;
  }

  /** Empieza a contar tirones de cero (al cerrarse la pantalla de carga: lo de antes era cargar). */
  resetHitches(): void {
    this.hitches = 0;
    this.hitchCur = 0;
    this.hitchPrev = 0;
    this.lastFrame = -1;
  }

  /** Tirón más largo de los últimos 5–10 s (ms). */
  get hitchMs(): number {
    return Math.max(this.hitchCur, this.hitchPrev);
  }

  sample(now: number): PerfSample {
    return {
      fps: this.fps,
      drawMs: this.drawMs,
      ping: this.latency(now) ?? 0,
      serverMs: this.serverMs,
      hitchMs: this.hitchMs,
      serverMaxMs: this.serverMaxMs,
    };
  }
}
