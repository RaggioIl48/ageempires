import type { ClientState } from './state.ts';

export type PendingOrderKind = 'move' | 'amove' | 'front' | 'attack' | 'gather' | 'build';

export interface PreviewSpot {
  x: number;
  y: number;
  rank: number;
}

export interface PendingOrder {
  kind: PendingOrderKind;
  x: number;
  y: number;
  targetId?: number;
  face?: { x: number; y: number };
  issuedAt: number;
  spots?: PreviewSpot[];
}

export interface RegimentRoute {
  groupId: number;
  anchorX: number;
  anchorY: number;
  waypoints: PendingOrder[];
}

const MAX_QUEUE_LEN = 8;
const ARRIVE_DIST2 = 1.5 * 1.5;
const IDLE_EXPIRE_MS = 900;

export class OrderTracker {
  private readonly queues = new Map<number, PendingOrder[]>();
  private readonly routeScratch = new Map<number, { xs: number; ys: number; count: number; repId: number }>();
  private readonly routesOut: RegimentRoute[] = [];

  setOrder(unitIds: readonly number[], order: PendingOrder, queue = false): void {
    for (let i = 0; i < unitIds.length; i++) {
      const id = unitIds[i];
      if (!queue) {
        this.queues.set(id, [{ ...order }]);
      } else {
        const list = this.queues.get(id);
        if (!list) this.queues.set(id, [{ ...order }]);
        else if (list.length < MAX_QUEUE_LEN) list.push({ ...order });
      }
    }
  }

  getQueue(unitId: number): readonly PendingOrder[] {
    return this.queues.get(unitId) ?? [];
  }

  clearUnits(unitIds: readonly number[]): void {
    for (let i = 0; i < unitIds.length; i++) this.queues.delete(unitIds[i]);
  }

  clearAll(): void {
    this.queues.clear();
  }

  get size(): number {
    return this.queues.size;
  }

  reconcile(state: Pick<ClientState, 'units' | 'buildings' | 'nodes'>, now: number): void {
    if (this.queues.size === 0) return;
    for (const [id, list] of this.queues) {
      const cu = state.units.get(id);
      if (!cu || list.length === 0 || cu.v.rout) {
        this.queues.delete(id);
        continue;
      }
      const head = list[0];
      if (head.targetId !== undefined) {
        if (head.kind === 'attack') {
          const tu = state.units.get(head.targetId);
          const tb = !tu ? state.buildings.get(head.targetId) : undefined;
          if (tu) {
            head.x = tu.v.x;
            head.y = tu.v.y;
          } else if (tb) {
            head.x = tb.tx + 0.5;
            head.y = tb.ty + 0.5;
          } else if (now - head.issuedAt > 350) {
            list.shift();
          }
        } else if (head.kind === 'build') {
          const tb = state.buildings.get(head.targetId);
          if (!tb || tb.progress >= 1) {
            if (now - head.issuedAt > 350) list.shift();
          }
        } else if (head.kind === 'gather') {
          const tn = state.nodes.get(head.targetId);
          const tb = !tn ? state.buildings.get(head.targetId) : undefined;
          if (!tn && !tb && now - head.issuedAt > 350) list.shift();
        }
      }

      if (list.length > 0 && now - head.issuedAt > 350) {
        const dx = cu.v.x - head.x;
        const dy = cu.v.y - head.y;
        const arrived = head.kind !== 'attack' && head.kind !== 'gather' && head.kind !== 'build' && dx * dx + dy * dy <= ARRIVE_DIST2;
        const idleDone = cu.v.state === 'idle' && now - head.issuedAt > IDLE_EXPIRE_MS;
        if (arrived || idleDone) {
          list.shift();
          if (list.length > 0) list[0].issuedAt = now;
        }
      }

      if (list.length === 0) this.queues.delete(id);
    }
  }

  /** Groups active pending routes for currently selected own units/regiments (zero work when empty). */
  getRegimentRoutes(selUnits: ReadonlySet<number>, state: Pick<ClientState, 'you' | 'units'>): readonly RegimentRoute[] {
    this.routesOut.length = 0;
    if (selUnits.size === 0 || this.queues.size === 0) return this.routesOut;

    this.routeScratch.clear();
    for (const id of selUnits) {
      const cu = state.units.get(id);
      if (!cu || cu.v.owner !== state.you) continue;
      const q = this.queues.get(id);
      if (!q || q.length === 0) continue;
      const key = cu.v.rg ? cu.v.rg : -id;
      let agg = this.routeScratch.get(key);
      if (!agg) {
        agg = { xs: 0, ys: 0, count: 0, repId: id };
        this.routeScratch.set(key, agg);
      }
      agg.xs += cu.v.x;
      agg.ys += cu.v.y;
      agg.count++;
    }

    for (const [key, agg] of this.routeScratch) {
      const waypoints = this.queues.get(agg.repId);
      if (!waypoints || waypoints.length === 0) continue;
      this.routesOut.push({
        groupId: key,
        anchorX: agg.xs / agg.count,
        anchorY: agg.ys / agg.count,
        waypoints,
      });
    }
    return this.routesOut;
  }
}
