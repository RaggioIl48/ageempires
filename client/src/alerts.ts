export type AlertKind = 'city' | 'army' | 'worker';

export interface CombatAlert {
  id: number;
  kind: AlertKind;
  x: number;
  y: number;
  label: string;
  createdAt: number;
  expiresAt: number;
}

export interface WorldRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const ALERT_TTL_MS = 7000;
const PING_TTL_MS = 5000;
const COOLDOWN_MS = 12_000;
const DEDUP_TILES2 = 14 * 14;
const MAX_ACTIVE_ALERTS = 2;
const MAX_ACTIVE_PINGS = 4;

const ALERT_LABELS: Record<AlertKind, string> = {
  city: 'City under attack!',
  army: 'Regiments under attack!',
  worker: 'Workers under attack!',
};

export class CombatAlertTracker {
  private alerts: CombatAlert[] = [];
  private pings: CombatAlert[] = [];
  private nextId = 1;
  private lastByKind: Record<AlertKind, number> = { city: -Infinity, army: -Infinity, worker: -Infinity };

  reset(): void {
    this.alerts.length = 0;
    this.pings.length = 0;
    this.nextId = 1;
    this.lastByKind = { city: -Infinity, army: -Infinity, worker: -Infinity };
  }

  /**
   * Records own damage at `(x, y)` and returns the created toast alert if one was emitted.
   * Suppresses alerts already comfortably visible inside `viewPx` (projected via `toScreen` or world bounds).
   */
  recordDamage(
    kind: AlertKind,
    x: number,
    y: number,
    now: number,
    viewWorld?: WorldRect,
  ): CombatAlert | null {
    this.prune(now);

    if (viewWorld) {
      const pad = 3;
      if (x >= viewWorld.x0 + pad && x <= viewWorld.x1 - pad && y >= viewWorld.y0 + pad && y <= viewWorld.y1 - pad) {
        return null;
      }
    }

    // Spatial dedup against active pings
    for (let i = 0; i < this.pings.length; i++) {
      const p = this.pings[i];
      const dx = p.x - x;
      const dy = p.y - y;
      if (p.kind === kind && dx * dx + dy * dy <= DEDUP_TILES2) {
        return null;
      }
    }

    // Keep pings visible on minimap even if toast is on cooldown, unless category cooldown holds for toast
    const ping: CombatAlert = {
      id: this.nextId++,
      kind,
      x,
      y,
      label: ALERT_LABELS[kind],
      createdAt: now,
      expiresAt: now + PING_TTL_MS,
    };
    this.pings.push(ping);
    if (this.pings.length > MAX_ACTIVE_PINGS) this.pings.shift();

    // City alerts bypass general cooldown if last city alert wasn't recent, while each kind throttles separately
    if (now - this.lastByKind[kind] < COOLDOWN_MS) {
      return null;
    }
    this.lastByKind[kind] = now;

    const alert: CombatAlert = {
      ...ping,
      expiresAt: now + ALERT_TTL_MS,
    };
    this.alerts.push(alert);
    if (this.alerts.length > MAX_ACTIVE_ALERTS) this.alerts.shift();
    return alert;
  }

  dismiss(id: number): void {
    this.alerts = this.alerts.filter((a) => a.id !== id);
  }

  activeAlerts(now: number): readonly CombatAlert[] {
    this.prune(now);
    return this.alerts;
  }

  activePings(now: number): readonly CombatAlert[] {
    this.prune(now);
    return this.pings;
  }

  latestAlert(now: number): CombatAlert | null {
    this.prune(now);
    return this.alerts.length > 0 ? this.alerts[this.alerts.length - 1] : this.pings.length > 0 ? this.pings[this.pings.length - 1] : null;
  }

  private prune(now: number): void {
    if (this.alerts.length > 0) this.alerts = this.alerts.filter((a) => a.expiresAt > now);
    if (this.pings.length > 0) this.pings = this.pings.filter((p) => p.expiresAt > now);
  }
}
