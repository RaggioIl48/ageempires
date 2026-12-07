// Ratón y teclado, como en los RTS clásicos:
//   clic izquierdo = seleccionar · arrastrar = selección múltiple (Mayús suma)
//   doble clic = todas las unidades de ese tipo en pantalla
//   clic derecho = orden según lo que haya debajo: mover, recolectar, atacar,
//                  construir/reparar, o punto de reunión (con un edificio elegido)
//   rueda = zoom · botón central = desplazar · WASD/flechas = cámara
//   H = Centro Urbano · . = trabajador inactivo · Esc = cancelar · Supr = eliminar
//   Q E R T F G Z X C V B N Y U I O P = construir / entrenar / investigar (M silencia el sonido)
//   Muralla: clic y arrastrar dibuja una muralla larga con una sola orden

import {
  ABILITY_IDS,
  BUILDING_DEFS,
  BUILD_MENU,
  type AbilityId,
  TECH_DEFS,
  UNIT_DEFS,
  type Category,
  buildingAvailable,
  unitAvailable,
  type BuildingType,
  type TechId,
  type TradeResource,
  type UnitType,
  MEDIEVAL_ERA,
  stageReached,
  TRADE_RESOURCES, shieldBearer } from '../../shared/data.ts';
import type { BuildingView, Formation, UnitView } from '../../shared/protocol.ts';
import { hasTech } from '../../shared/stats.ts';
import { dragFacing, formationLayout, rankOf } from '../../shared/formation.ts';
import { wallLine } from '../../shared/wall.ts';
import type { Net } from './net.ts';
import type { GuideStepId } from './onboarding.ts';
import { OrderTracker } from './orders.ts';
import type { Ghost, Marker, SceneSelection } from './render.ts';
import { buildingTop, UNIT_LOOK, unitTop } from './sprites.ts';
import type { ClientState } from './state.ts';
import { Camera, worldToPx } from './view.ts';

export type Picked = { kind: 'unit' | 'building' | 'node'; id: number } | null;

const DRAG_THRESHOLD = 5; // px antes de considerar que es un arrastre
const KEY_PAN_SPEED = 900; // px de pantalla por segundo
const DOUBLE_CLICK_MS = 350;
/** Teclas de la cuadrícula de acciones (sin W/A/S/D que mueven la cámara ni M de sonido). */
export const ACTION_KEYS = ['Q', 'E', 'R', 'T', 'F', 'G', 'Z', 'X', 'C', 'V', 'B', 'N', 'Y', 'U', 'I', 'O', 'P'] as const;

/** Categorías para seleccionar de a muchos (barra del ejército). */
export const ARMY_GROUPS = {
  infantry: ['infantry', 'armor'],
  ranged: ['ranged'],
  cavalry: ['cavalry'],
  siege: ['siege', 'air'],
} as const satisfies Record<string, readonly Category[]>;
export type ArmyGroup = keyof typeof ARMY_GROUPS;

/** Lo que se puede hacer con un edificio: entrenar, investigar o comerciar (Mercado). */
export type BuildingAction =
  | { kind: 'train'; unit: UnitType }
  | { kind: 'research'; tech: TechId }
  | { kind: 'trade'; resource: TradeResource; buy: boolean };

/**
 * Qué hay bajo el puntero. Entre todo lo que se toca, gana lo más cercano al puntero (no lo
 * primero que aparece). Con `command` (clic derecho para dar una orden), las unidades propias y
 * aliadas no tapan: así se puede ordenar recolectar unas bayas aunque haya trabajadores al lado.
 */
export function pick(state: ClientState, cam: Camera, sx: number, sy: number, now: number, command = false): Picked {
  const { px, py } = cam.screenToPx(sx, sy);
  let best: Picked = null;
  let bestScore = Infinity;
  const offer = (p: Picked, score: number) => {
    if (score < bestScore) {
      bestScore = score;
      best = p;
    }
  };
  for (const cu of state.units.values()) {
    if (command && state.relationTo(cu.v.owner) !== 'war' && state.relationTo(cu.v.owner) !== 'peace') continue;
    const p = state.unitPos(cu, now);
    const w = worldToPx(p.x, p.y);
    const { half } = UNIT_LOOK[cu.v.type];
    const top = unitTop(cu.v.type, state.faction(cu.v.owner));
    if (px < w.px - half - 3 || px > w.px + half + 3 || py < w.py - top - 3 || py > w.py + 6) continue;
    // Distancia al centro de la figura; las unidades tienen un poco de ventaja (son chicas).
    offer({ kind: 'unit', id: cu.v.id }, Math.hypot(px - w.px, py - (w.py - top / 2)) - 6 - (cu.v.type === 'airplane' ? 100 : 0));
  }
  const world = cam.screenToWorld(sx, sy);
  for (const b of state.buildings.values()) {
    const s = BUILDING_DEFS[b.type].size;
    const L = worldToPx(b.tx, b.ty + s), R = worldToPx(b.tx + s, b.ty), T = worldToPx(b.tx, b.ty), B = worldToPx(b.tx + s, b.ty + s);
    const insideFootprint = world.x >= b.tx && world.x < b.tx + s && world.y >= b.ty && world.y < b.ty + s;
    const inBox = b.type !== 'farm' && px >= L.px && px <= R.px && py >= T.py - buildingTop(b, state.faction(b.owner)) + 10 && py <= B.py;
    if (!insideFootprint && !inBox) continue;
    const c = worldToPx(b.tx + s / 2, b.ty + s / 2);
    // Los edificios son grandes: puntaje por la distancia al centro, repartida en su tamaño.
    offer({ kind: 'building', id: b.id }, Math.hypot(px - c.px, py - c.py) / Math.max(1, s * 0.7) + 8);
  }
  for (const n of state.nodes.values()) {
    if (!state.seen(n.tx + 0.5, n.ty + 0.5)) continue;
    const w = worldToPx(n.tx + 0.5, n.ty + 0.5);
    const tree = n.type === 'tree';
    const top = tree ? 46 : 24, side = tree ? 16 : 19;
    if (px < w.px - side || px > w.px + side || py < w.py - top || py > w.py + 10) continue;
    offer({ kind: 'node', id: n.id }, Math.hypot(px - w.px, py - (w.py - top / 3)));
  }
  return best;
}

export class Input {
  readonly sel: SceneSelection = { units: new Set(), building: null, node: null };
  readonly markers: Marker[] = [];
  readonly orders = new OrderTracker();
  /** Rectángulo de selección en pantalla mientras se arrastra. */
  dragBox: { x0: number; y0: number; x1: number; y1: number } | null = null;
  /** Edificio que se está por colocar. */
  ghost: Ghost | null = null;
  onSelectionChange: () => void = () => {};
  onJumpAlert: () => void = () => {};
  onUserAction: (step: GuideStepId) => void = () => {};

  private keys = new Set<string>();
  private leftDown: { x: number; y: number } | null = null;
  private panFrom: { x: number; y: number } | null = null;
  private lastClick = { time: 0, id: 0 };
  private idleCursor = 0;
  private idleArmyCursor = 0;
  private mouse = { x: 0, y: 0 };
  /** Casilla donde empezó a arrastrarse una muralla. */
  private wallStart: { tx: number; ty: number } | null = null;
  /** true mientras se arrastra con el botón apretado (si se suelta en la misma casilla, se espera el segundo clic). */
  private wallDragging = false;
  /** Formación con que marchan los grupos de soldados. */
  formation: Formation = 'line';
  /** Paso de marcha por defecto de los soldados (Total War): caminar o correr. Doble clic derecho = correr esa vez. */
  pace: 'walk' | 'run' = 'walk';
  private lastRight = { time: 0, x: 0, y: 0 };
  /** Clic derecho apretado (para saber si es un clic o un arrastre de formación). */
  private rightDown: { x: number; y: number } | null = null;
  /** Frente que se está dibujando con el clic derecho (Total War): extremos, hacia dónde mira y puestos. */
  frontDrag: {
    a: { x: number; y: number };
    b: { x: number; y: number };
    face: { x: number; y: number };
    formation: Formation;
    mode: 'move' | 'amove';
    running: boolean;
    spots: { x: number; y: number; rank: number }[];
  } | null = null;
  /** Control groups saved via Ctrl+1..9 or appended via Shift+1..9. */
  readonly groups = new Map<number, number[]>();
  private readonly unitToGroup = new Map<number, number>();
  private lastGroupKey = { n: 0, time: 0 };

  constructor(
    private canvas: HTMLCanvasElement,
    private cam: Camera,
    private state: ClientState,
    private net: Net,
  ) {
    canvas.addEventListener('mousedown', (e) => this.onMouseDown(e));
    window.addEventListener('mousemove', (e) => this.onMouseMove(e));
    window.addEventListener('mouseup', (e) => this.onMouseUp(e));
    canvas.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
    window.addEventListener('keydown', (e) => this.onKeyDown(e));
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
  }

  /** Limpia selección, grupos y previsualizaciones al empezar una nueva partida. */
  reset(): void {
    this.sel.units.clear();
    this.sel.building = null;
    this.sel.node = null;
    this.markers.length = 0;
    this.orders.clearAll();
    this.groups.clear();
    this.unitToGroup.clear();
    this.dragBox = null;
    this.ghost = null;
    this.leftDown = null;
    this.rightDown = null;
    this.panFrom = null;
    this.frontDrag = null;
    this.wallStart = null;
    this.wallDragging = false;
    this.attackMove = false;
    this.lastClick = { time: 0, id: 0 };
    this.lastGroupKey = { n: 0, time: 0 };
    this.idleCursor = 0;
    this.idleArmyCursor = 0;
    this.onSelectionChange();
  }

  /** Llamar cada fotograma: cámara con teclado y posición de la previsualización. */
  update(dt: number): void {
    let dx = 0, dy = 0;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) dx -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) dx += 1;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) dy -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) dy += 1;
    if (dx || dy) this.cam.pan(dx * KEY_PAN_SPEED * dt, dy * KEY_PAN_SPEED * dt);
    this.cam.update(dt);
    if (this.ghost) this.moveGhost();
  }

  // ---------- Selección ----------

  /** Unidades seleccionadas que son del jugador (solo a esas se les dan órdenes). */
  ownSelected(): number[] {
    return [...this.sel.units].filter((id) => this.state.units.get(id)?.v.owner === this.state.you);
  }

  ownWorkersSelected(): number[] {
    return this.ownSelected().filter((id) => this.state.units.get(id)?.v.type === 'worker');
  }

  /** Edificio propio seleccionado (terminado o no). */
  ownBuilding() {
    const b = this.sel.building !== null ? this.state.buildings.get(this.sel.building) : undefined;
    return b && b.owner === this.state.you ? b : undefined;
  }

  selectOnly(p: Picked): void {
    this.sel.units.clear();
    this.sel.building = null;
    this.sel.node = null;
    if (p?.kind === 'unit') {
      this.sel.units.add(p.id);
      this.expandRegiments();
      if (this.state.units.get(p.id)?.v.owner === this.state.you) this.onUserAction('select');
    } else if (p?.kind === 'building') this.sel.building = p.id;
    else if (p?.kind === 'node') this.sel.node = p.id;
    this.ghost = null;
    this.onSelectionChange();
  }

  /** Toggles the unit's full regiment in/out of the active selection (used by Shift+click on regiment cards). */
  toggleUnitSelection(id: number): void {
    const cu = this.state.units.get(id);
    if (!cu || cu.v.owner !== this.state.you) return;
    const rg = cu.v.rg;
    const ids = rg
      ? [...this.state.units.values()].filter((u) => u.v.owner === this.state.you && u.v.rg === rg).map((u) => u.v.id)
      : [id];
    const allIn = ids.every((uid) => this.sel.units.has(uid));
    if (allIn) for (const uid of ids) this.sel.units.delete(uid);
    else for (const uid of ids) this.sel.units.add(uid);
    this.sel.building = null;
    this.sel.node = null;
    this.ghost = null;
    this.onSelectionChange();
  }

  /** Centers camera on a unit (or its regiment centroid). */
  centerOnUnit(id: number): void {
    const cu = this.state.units.get(id);
    if (!cu) return;
    if (cu.v.rg) {
      let xs = 0;
      let ys = 0;
      let n = 0;
      for (const u of this.state.units.values()) {
        if (u.v.owner === cu.v.owner && u.v.rg === cu.v.rg) {
          xs += u.v.x;
          ys += u.v.y;
          n++;
        }
      }
      if (n > 0) {
        this.cam.centerOn(xs / n, ys / n);
        return;
      }
    }
    this.cam.centerOn(cu.v.x, cu.v.y);
  }

  /** Quita de la selección lo que ya no existe (recurso agotado, unidad muerta…). */
  prune(): void {
    let changed = false;
    for (const id of this.sel.units)
      if (!this.state.units.has(id)) {
        this.sel.units.delete(id);
        changed = true;
      }
    let groupChanged = false;
    for (const [n, ids] of this.groups) {
      const alive = ids.filter((id) => this.state.units.has(id));
      if (alive.length !== ids.length) {
        groupChanged = true;
        if (alive.length === 0) this.groups.delete(n);
        else this.groups.set(n, alive);
      }
    }
    if (groupChanged) this.rebuildGroupIndex();
    if (this.sel.node !== null && !this.state.nodes.has(this.sel.node)) {
      this.sel.node = null;
      changed = true;
    }
    if (this.sel.building !== null && !this.state.buildings.has(this.sel.building)) {
      this.sel.building = null;
      changed = true;
    }
    if (this.ghost && this.ownWorkersSelected().length === 0) this.ghost = null;
    if (changed || groupChanged) this.onSelectionChange();
  }

  // ---------- Acciones (botones y teclas) ----------

  stopSelected(): void {
    const ids = this.ownSelected();
    if (ids.length > 0) {
      this.net.command({ kind: 'stop', unitIds: ids });
      this.orders.clearUnits(ids);
    }
  }

  deleteSelected(): void {
    const ids = this.ownSelected();
    const b = this.ownBuilding();
    if (b) ids.push(b.id);
    if (ids.length > 0) this.net.command({ kind: 'delete', ids });
  }

  /** Empieza a colocar un edificio (sigue al ratón hasta hacer clic). */
  startPlacing(type: BuildingType): void {
    if (this.ownWorkersSelected().length === 0) return;
    this.ghost = { type, tx: 0, ty: 0, ok: false };
    this.moveGhost();
    this.onSelectionChange();
  }

  /** Edificios que se pueden construir en la era actual (incluye el edificio único del propio pueblo). */
  buildMenu(): BuildingType[] {
    const s = this.state;
    return BUILD_MENU.filter((t) => buildingAvailable(t, s.eraOf(s.you), s.faction(s.you), s.stageOf(s.you)));
  }

  /** Unidades y tecnologías disponibles ahora en un edificio propio. */
  buildingActions(b: BuildingView): BuildingAction[] {
    const s = this.state;
    const era = s.eraOf(s.you), mask = s.techsOf(s.you), stage = s.stageOf(s.you);
    const def = BUILDING_DEFS[b.type];
    const out: BuildingAction[] = def.trains.filter((u) => unitAvailable(u, era, s.faction(s.you), stage)).map((unit) => ({ kind: 'train', unit }));
    const queued = new Set<TechId>();
    for (const o of s.buildings.values()) if (o.owner === s.you) for (const q of o.queue ?? []) if (q.tech) queued.add(q.tech);
    for (const tech of def.researches) {
      const t = TECH_DEFS[tech];
      if (hasTech(mask, tech) || queued.has(tech)) continue;
      if (t.faction && t.faction !== s.faction(s.you)) continue;
      if (t.advancesTo !== undefined ? t.advancesTo !== era + 1 : era < t.era) continue;
      if (t.advancesTo !== undefined && t.advancesTo > (s.settings?.maxEra ?? 4)) continue; // la partida termina antes
      // Etapas de la Edad Media: solo la siguiente, y lo de una etapa posterior queda oculto hasta llegar.
      if (t.advancesStage !== undefined && (era !== MEDIEVAL_ERA || t.advancesStage !== stage + 1)) continue;
      if (!stageReached(t.stage, era, stage)) continue;
      out.push({ kind: 'research', tech });
    }
    if (def.market) for (const resource of TRADE_RESOURCES) for (const buy of [true, false]) out.push({ kind: 'trade', resource, buy });
    return out;
  }

  /** ¿Tiene el jugador un edificio terminado de este tipo? (requisito de algunas tecnologías) */
  hasFinished(type: BuildingType): boolean {
    for (const b of this.state.buildings.values()) if (b.owner === this.state.you && b.type === type && b.progress >= 1) return true;
    return false;
  }

  /** Modo guardia (Total War): si alguno no lo tiene, se activa para todos; si todos lo tienen, se quita. */
  toggleGuard(): void {
    const ids = this.ownSoldiers();
    if (!ids.length) return;
    const all = ids.every((id) => this.state.units.get(id)?.v.guard);
    this.net.command({ kind: 'stance', unitIds: ids, guard: !all });
  }

  /** Soldados propios elegidos que llevan escudo (pueden formar el muro de escudos). */
  ownShields(): number[] {
    return this.ownSelected().filter((id) => {
      const t = this.state.units.get(id)?.v.type;
      return t !== undefined && shieldBearer(t);
    });
  }

  /** Muro de escudos (F): lo forman o lo deshacen los que llevan escudo. */
  toggleShieldWall(): void {
    const ids = this.ownShields();
    if (!ids.length) return;
    const all = ids.every((id) => this.state.units.get(id)?.v.sw);
    this.net.command({ kind: 'shieldwall', unitIds: ids, on: !all });
  }

  /** Generales propios seleccionados. */
  ownGenerals(): number[] {
    return this.ownSelected().filter((id) => this.state.units.get(id)?.v.type === 'general');
  }

  /** Habilidad del General (Inspire / Hold the Line). */
  ability(a: AbilityId): void {
    const ids = this.ownGenerals();
    if (ids.length) this.net.command({ kind: 'ability', unitIds: ids, ability: a });
  }

  /** Botón número `index` del edificio elegido: entrenar o investigar. */
  act(index: number): void {
    const b = this.ownBuilding();
    if (!b || b.progress < 1) return;
    const a = this.buildingActions(b)[index];
    // Soldados: cada encargo es un regimiento entero (sale formado). Shift: cinco encargos seguidos.
    if (a?.kind === 'train') {
      const shift = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
      for (let k = 0; k < (shift ? 5 : 1); k++) this.net.command({ kind: 'train', buildingId: b.id, unit: a.unit });
    }
    else if (a?.kind === 'research') this.net.command({ kind: 'research', buildingId: b.id, tech: a.tech });
    else if (a?.kind === 'trade') this.net.command({ kind: 'trade', buildingId: b.id, resource: a.resource, buy: a.buy });
  }

  cancelTrain(index: number): void {
    const b = this.ownBuilding();
    if (b) this.net.command({ kind: 'cancelTrain', buildingId: b.id, index });
  }

  /** Selecciona el siguiente trabajador inactivo y centra la cámara en él. */
  nextIdleWorker(): void {
    const idle = [...this.state.units.values()].filter((u) => u.v.owner === this.state.you && u.v.state === 'idle' && u.v.type === 'worker');
    if (idle.length === 0) return;
    const u = idle[this.idleCursor++ % idle.length];
    this.selectOnly({ kind: 'unit', id: u.v.id });
    this.cam.centerOn(u.v.x, u.v.y);
    this.onUserAction('idle');
  }

  /** Groups own idle non-routing combat troops by regiment ID (or negative unit ID for solos). */
  idleMilitaryGroups(): UnitView[][] {
    const map = new Map<number, UnitView[]>();
    for (const cu of this.state.units.values()) {
      const v = cu.v;
      if (v.owner !== this.state.you || v.type === 'worker' || v.state !== 'idle' || v.rout) continue;
      const key = v.rg ? v.rg : -v.id;
      let bucket = map.get(key);
      if (!bucket) {
        bucket = [];
        map.set(key, bucket);
      }
      bucket.push(v);
    }
    return [...map.entries()].sort((a, b) => a[0] - b[0]).map((e) => e[1]);
  }

  idleMilitaryCount(): number {
    return this.idleMilitaryGroups().length;
  }

  /** Cycles through idle combat regiments (or selects all idle combat units when `selectAll` is true). */
  nextIdleMilitary(selectAll = false): void {
    const groups = this.idleMilitaryGroups();
    if (groups.length === 0) return;
    this.sel.units.clear();
    this.sel.building = null;
    this.sel.node = null;
    this.ghost = null;

    let focus: UnitView[];
    if (selectAll) {
      for (const grp of groups) for (const u of grp) this.sel.units.add(u.id);
      focus = groups[0];
    } else {
      focus = groups[this.idleArmyCursor++ % groups.length];
      for (const u of focus) this.sel.units.add(u.id);
    }
    const cx = focus.reduce((s, u) => s + u.x, 0) / focus.length;
    const cy = focus.reduce((s, u) => s + u.y, 0) / focus.length;
    this.cam.centerOn(cx, cy);
    this.onUserAction('idle');
    this.onSelectionChange();
  }

  goHome(): void {
    const tc = [...this.state.buildings.values()].find((b) => b.owner === this.state.you && b.type === 'town_center');
    if (!tc) return;
    const s = BUILDING_DEFS[tc.type].size;
    this.selectOnly({ kind: 'building', id: tc.id });
    this.cam.centerOn(tc.tx + s / 2, tc.ty + s / 2);
    this.onUserAction('home');
  }

  /** Orden contextual en un punto del mundo (clic derecho en el mapa o minimapa). */
  commandAt(x: number, y: number, target: Picked): void {
    const now = performance.now();
    const ids = this.ownSelected();
    const workers = this.ownWorkersSelected();
    const mark = (mx: number, my: number, color: string, kind?: Marker['kind']) => this.markers.push({ x: mx, y: my, color, t0: now, kind });

    // Solo un edificio propio elegido: clic derecho = punto de reunión.
    if (ids.length === 0) {
      const b = this.ownBuilding();
      if (b && BUILDING_DEFS[b.type].trains.length > 0) {
        // Sobre un recurso: se apunta a SU casilla (el dibujo sobresale hacia arriba
        // y el punto bajo el ratón puede caer en la casilla de atrás).
        const n = target?.kind === 'node' ? this.state.nodes.get(target.id) : undefined;
        const rx = n ? n.tx + 0.5 : x, ry = n ? n.ty + 0.5 : y;
        this.net.command({ kind: 'rally', buildingId: b.id, x: rx, y: ry });
        mark(rx, ry, '#ffffff', 'rally');
      }
      return;
    }
    // Respuesta inmediata: giran hacia donde se hizo clic (el servidor confirma enseguida).
    this.state.aimAt(ids, x, y, now);
    const extra = this.orderFlags();
    const queued = !!extra.queue;
    const amove = !!extra.amove;

    if (target?.kind === 'unit' || target?.kind === 'building') {
      const owner =
        target.kind === 'unit' ? this.state.units.get(target.id)?.v.owner : this.state.buildings.get(target.id)?.owner;
      if (owner !== undefined && owner !== this.state.you && this.state.relation(this.state.you, owner) === 'war') {
        this.net.command({ kind: 'attack', unitIds: ids, targetId: target.id });
        this.orders.setOrder(ids, { kind: 'attack', x, y, targetId: target.id, issuedAt: now }, queued);
        mark(x, y, '#ff5252', 'attack');
        this.onUserAction('move');
        return;
      }
      if (target.kind === 'building' && workers.length > 0) {
        const b = this.state.buildings.get(target.id)!;
        const s = BUILDING_DEFS[b.type].size;
        const damaged = b.hp < this.state.maxHpOf(b);
        if (b.progress < 1 || damaged) {
          this.net.command({ kind: 'construct', unitIds: workers, targetId: b.id });
          this.orders.setOrder(workers, { kind: 'build', x: b.tx + s / 2, y: b.ty + s / 2, targetId: b.id, issuedAt: now }, queued);
          mark(b.tx + s / 2, b.ty + s / 2, '#5ab0ff', 'build');
          this.onUserAction('move');
          return;
        }
        if (BUILDING_DEFS[b.type].field) {
          this.net.command({ kind: 'gather', unitIds: workers, targetId: b.id });
          this.orders.setOrder(workers, { kind: 'gather', x: b.tx + s / 2, y: b.ty + s / 2, targetId: b.id, issuedAt: now }, queued);
          mark(b.tx + s / 2, b.ty + s / 2, '#ffe27a', 'gather');
          this.onUserAction('move');
          return;
        }
      }
    }
    if (target?.kind === 'node' && workers.length > 0) {
      const n = this.state.nodes.get(target.id)!;
      this.net.command({ kind: 'gather', unitIds: workers, targetId: target.id });
      this.orders.setOrder(workers, { kind: 'gather', x: n.tx + 0.5, y: n.ty + 0.5, targetId: target.id, issuedAt: now }, queued);
      mark(n.tx + 0.5, n.ty + 0.5, '#ffe27a', 'gather');
      this.onUserAction('move');
      return;
    }
    // Muralla propia o aliada: los soldados de a pie suben y se reparten por ella.
    if (target?.kind === 'building') {
      const b = this.state.buildings.get(target.id);
      if (b && (b.type === 'wall' || b.type === 'gate') && this.state.relation(this.state.you, b.owner) === 'ally' && workers.length === 0) {
        this.net.command({ kind: 'move', unitIds: ids, x: b.tx + 0.5, y: b.ty + 0.5 });
        this.orders.setOrder(ids, { kind: 'move', x: b.tx + 0.5, y: b.ty + 0.5, issuedAt: now }, queued);
        mark(b.tx + 0.5, b.ty + 0.5, '#7dff8a', 'move');
        this.onUserAction('move');
        return;
      }
    }
    // Los soldados marchan en la formación elegida; los trabajadores, sueltos.
    const soldiers = ids.filter((id) => this.state.units.get(id)?.v.type !== 'worker').length;
    const formation = soldiers >= 2 ? this.formation : 'loose';
    this.net.command({ kind: 'move', unitIds: ids, x, y, formation, ...(this.runNow() ? {} : { walk: true }), ...extra });
    this.orders.setOrder(ids, { kind: amove ? 'amove' : 'move', x, y, issuedAt: now }, queued);
    mark(x, y, amove ? '#ff9f43' : queued ? '#b8f5c0' : '#7dff8a', amove ? 'amove' : 'move');
    this.onUserAction('move');
  }

  /** Atacar-moviendo (Ctrl, o el botón ⚔ de la barra) y cola de órdenes (Shift). El botón se usa una vez. */
  attackMove = false;
  private orderFlags(): { amove?: true; queue?: true } {
    const ctrl = this.keys.has('ControlLeft') || this.keys.has('ControlRight');
    const shift = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    const amove = ctrl || this.attackMove;
    if (this.attackMove) {
      this.attackMove = false;
      this.onSelectionChange();
    }
    return { ...(amove ? { amove: true as const } : {}), ...(shift ? { queue: true as const } : {}) };
  }

  /** Arma (o desarma) el atacar-moviendo para el próximo clic derecho. */
  toggleAttackMove(): void {
    this.attackMove = !this.attackMove;
    this.onSelectionChange();
  }

  /** Regimientos: si hay un soldado propio elegido, se elige todo su regimiento. */
  private expandRegiments(): void {
    const regs = new Set<number>();
    for (const id of this.sel.units) {
      const v = this.state.units.get(id)?.v;
      if (v && v.owner === this.state.you && v.rg) regs.add(v.rg);
    }
    if (!regs.size) return;
    for (const cu of this.state.units.values()) if (cu.v.owner === this.state.you && cu.v.rg && regs.has(cu.v.rg)) this.sel.units.add(cu.v.id);
  }

  // ---------- Frente de formación (arrastrar con el clic derecho) ----------

/** ¿Esta orden va corriendo? Si el paso es "correr", o si fue un doble clic derecho. */
  private runNow(): boolean {
    const now = performance.now();
    const double = now - this.lastRight.time < 400 && Math.hypot(this.mouse.x - this.lastRight.x, this.mouse.y - this.lastRight.y) < 24;
    this.lastRight = { time: now, x: this.mouse.x, y: this.mouse.y };
    return this.pace === 'run' || double;
  }

  /** Cambia el paso por defecto (R). */
  togglePace(): void {
    this.pace = this.pace === 'walk' ? 'run' : 'walk';
    this.onSelectionChange();
  }

  /** Soldados propios elegidos (sin trabajadores). */
  ownSoldiers(): number[] {
    return this.ownSelected().filter((id) => {
      const t = this.state.units.get(id)?.v.type;
      return t !== undefined && t !== 'worker';
    });
  }

  private frontFormation(): Formation {
    return this.formation === 'loose' ? 'line' : this.formation;
  }

  /** Recalcula la vista previa del frente mientras se arrastra. */
  private updateFront(p: { x: number; y: number }): void {
    const down = this.rightDown!;
    const a = this.cam.screenToWorld(down.x, down.y), b = this.cam.screenToWorld(p.x, p.y);
    const units = this.ownSelected().map((id) => this.state.units.get(id)?.v).filter((u) => u !== undefined);
    if (units.length === 0) return;
    const from = { x: units.reduce((s, u) => s + u.x, 0) / units.length, y: units.reduce((s, u) => s + u.y, 0) / units.length };
    const face = dragFacing(a, b, from);
    const formation = this.frontFormation();
    const counts = new Map<number, number>();
    for (const u of units) {
      const r = rankOf(UNIT_DEFS[u.type].category, formation);
      counts.set(r, (counts.get(r) ?? 0) + 1);
    }
    const width = Math.hypot(b.x - a.x, b.y - a.y);
    const layout = formationLayout(counts, (a.x + b.x) / 2, (a.y + b.y) / 2, face.x, face.y, formation, width);
    const spots: { x: number; y: number; rank: number }[] = [];
    for (const [rank, pts] of layout) {
      for (const pt of pts) spots.push({ x: pt.x, y: pt.y, rank });
    }
    const mode = this.attackMove || this.keys.has('ControlLeft') || this.keys.has('ControlRight') ? 'amove' : 'move';
    this.frontDrag = { a, b, face, formation, mode, running: this.pace === 'run', spots };
  }

  /** Suelta el arrastre: todos van a sus puestos y al llegar miran al frente. */
  private sendFront(): void {
    const f = this.frontDrag!;
    this.frontDrag = null;
    const ids = this.ownSelected();
    const x = (f.a.x + f.b.x) / 2, y = (f.a.y + f.b.y) / 2;
    const extra = this.orderFlags();
    const queued = !!extra.queue;
    this.net.command({
      kind: 'move',
      unitIds: ids,
      x,
      y,
      formation: f.formation,
      front: { fx: f.face.x, fy: f.face.y, width: Math.hypot(f.b.x - f.a.x, f.b.y - f.a.y) },
      ...(this.runNow() ? {} : { walk: true }),
      ...extra,
    });
    const now = performance.now();
    this.state.aimAt(ids, x, y, now);
    this.orders.setOrder(ids, { kind: 'front', x, y, face: f.face, issuedAt: now, spots: f.spots }, queued);
    for (const s of f.spots) this.markers.push({ x: s.x, y: s.y, color: extra.amove ? '#ff9f43' : '#7dff8a', t0: now, kind: 'front' });
    this.onUserAction('move');
  }

  // ---------- Grupos ----------

  private rebuildGroupIndex(): void {
    this.unitToGroup.clear();
    const nums = [...this.groups.keys()].sort((a, b) => a - b);
    for (const n of nums) {
      for (const id of this.groups.get(n) ?? []) {
        if (!this.unitToGroup.has(id)) this.unitToGroup.set(id, n);
      }
    }
  }

  private expandIdsWithRegiments(ids: readonly number[]): number[] {
    const out = new Set<number>(ids);
    const regs = new Set<number>();
    for (const id of ids) {
      const v = this.state.units.get(id)?.v;
      if (v && v.owner === this.state.you && v.rg) regs.add(v.rg);
    }
    if (regs.size > 0) {
      for (const cu of this.state.units.values()) {
        if (cu.v.owner === this.state.you && cu.v.rg && regs.has(cu.v.rg)) out.add(cu.v.id);
      }
    }
    return [...out];
  }

  groupOfUnit(id: number): number | null {
    return this.unitToGroup.get(id) ?? null;
  }

  /** Todas las unidades propias de una categoría (en todo el mapa). Shift: se suman a la selección. */
  selectArmy(group: ArmyGroup | 'all', additive = false): void {
    const cats: readonly Category[] = group === 'all' ? Object.values(ARMY_GROUPS).flat() : ARMY_GROUPS[group];
    if (!additive) this.sel.units.clear();
    this.sel.building = null;
    this.sel.node = null;
    this.ghost = null;
    for (const cu of this.state.units.values())
      if (cu.v.owner === this.state.you && cats.includes(UNIT_DEFS[cu.v.type].category)) this.sel.units.add(cu.v.id);
    if (this.sel.units.size > 0) this.onUserAction('select');
    this.onSelectionChange();
  }

  /** Deja en la selección solo las unidades de un tipo. */
  keepOnly(type: UnitType): void {
    for (const id of [...this.sel.units]) if (this.state.units.get(id)?.v.type !== type) this.sel.units.delete(id);
    this.onSelectionChange();
  }

  /** Overwrites control group `n` (1..9) with the currently selected own units/regiments (`Ctrl + 1..9`). */
  saveGroup(n: number): void {
    const ids = this.expandIdsWithRegiments(this.ownSelected());
    if (ids.length === 0) this.groups.delete(n);
    else this.groups.set(n, ids);
    this.rebuildGroupIndex();
    if (ids.length > 0) this.onUserAction('group');
    this.onSelectionChange();
  }

  /** Appends currently selected own units/regiments into existing control group `n` (`Shift + 1..9`). */
  addToGroup(n: number): void {
    const cur = (this.groups.get(n) ?? []).filter((id) => this.state.units.has(id));
    const merged = new Set<number>(cur);
    for (const id of this.expandIdsWithRegiments(this.ownSelected())) merged.add(id);
    if (merged.size === 0) this.groups.delete(n);
    else this.groups.set(n, [...merged]);
    this.rebuildGroupIndex();
    if (merged.size > 0) this.onUserAction('group');
    this.onSelectionChange();
  }

  /** Selects group `n` (double-tap centers camera; `additive` preserves existing selection). */
  recallGroup(n: number, now = performance.now(), additive = false): void {
    const ids = (this.groups.get(n) ?? []).filter((id) => this.state.units.has(id));
    if (ids.length === 0) {
      this.groups.delete(n);
      this.rebuildGroupIndex();
      return;
    }
    this.groups.set(n, ids);
    this.rebuildGroupIndex();
    if (!additive) this.sel.units.clear();
    for (const id of ids) this.sel.units.add(id);
    this.expandRegiments();
    this.sel.building = null;
    this.sel.node = null;
    this.ghost = null;
    if (this.lastGroupKey.n === n && now - this.lastGroupKey.time < DOUBLE_CLICK_MS) {
      const us = ids.map((id) => this.state.units.get(id)!.v);
      this.cam.centerOn(us.reduce((s, u) => s + u.x, 0) / us.length, us.reduce((s, u) => s + u.y, 0) / us.length);
    }
    this.lastGroupKey = { n, time: now };
    this.onUserAction('select');
    this.onSelectionChange();
  }

  // ---------- Eventos ----------

  private local(e: MouseEvent): { x: number; y: number } {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private moveGhost(): void {
    if (!this.ghost) return;
    const s = BUILDING_DEFS[this.ghost.type].size;
    const w = this.cam.screenToWorld(this.mouse.x, this.mouse.y);
    this.ghost.tx = Math.round(w.x - s / 2);
    this.ghost.ty = Math.round(w.y - s / 2);
    this.ghost.ok = this.state.canPlace(this.ghost.type, this.ghost.tx, this.ghost.ty);
    if (this.wallStart) this.updateWallLine();
  }

  private onMouseDown(e: MouseEvent): void {
    const p = this.local(e);
    this.mouse = p;
    if (this.ghost) {
      if (e.button === 0 && this.ghost.type === 'wall') {
        // Muralla como en AoE: primer clic = inicio, segundo clic = final (o arrastrar y soltar).
        this.moveGhost();
        if (this.wallStart) return this.finishWall(e.shiftKey);
        this.wallStart = { tx: this.ghost.tx, ty: this.ghost.ty };
        this.wallDragging = true;
        this.updateWallLine();
        this.onSelectionChange();
        return;
      }
      if (e.button === 0) this.placeGhost(e.shiftKey);
      else if (e.button === 2) {
        this.ghost = null; // clic derecho cancela
        this.wallStart = null;
      }
      this.onSelectionChange();
      return;
    }
    if (e.button === 0) this.leftDown = p;
    else if (e.button === 1) {
      e.preventDefault(); // evita el desplazamiento automático del navegador
      this.panFrom = { x: e.clientX, y: e.clientY };
    } else if (e.button === 2) {
      // Con soldados elegidos, se espera a soltar: arrastrar dibuja el frente de la formación.
      if (this.ownSoldiers().length > 0) this.rightDown = p;
      else {
        const w = this.cam.screenToWorld(p.x, p.y);
        this.commandAt(w.x, w.y, pick(this.state, this.cam, p.x, p.y, performance.now(), true));
      }
    }
  }

  /** Coloca el edificio de la previsualización. Con Mayús se pueden poner varios seguidos. */
  private placeGhost(keepPlacing: boolean): void {
    const g = this.ghost!;
    this.moveGhost();
    if (!g.ok) return;
    const workers = this.ownWorkersSelected();
    this.net.command({ kind: 'build', unitIds: workers, building: g.type, tx: g.tx, ty: g.ty });
    const s = BUILDING_DEFS[g.type].size;
    this.markers.push({ x: g.tx + s / 2, y: g.ty + s / 2, color: '#5ab0ff', t0: performance.now(), kind: 'build' });
    if (!keepPlacing) this.ghost = null;
  }

  private onMouseMove(e: MouseEvent): void {
    if (this.panFrom) {
      this.cam.pan(this.panFrom.x - e.clientX, this.panFrom.y - e.clientY);
      this.panFrom = { x: e.clientX, y: e.clientY };
    }
    const p = this.local(e);
    this.mouse = p;
    if (this.rightDown && (this.frontDrag || Math.hypot(p.x - this.rightDown.x, p.y - this.rightDown.y) > DRAG_THRESHOLD * 3)) this.updateFront(p);
    if (this.leftDown) {
      if (this.dragBox || Math.hypot(p.x - this.leftDown.x, p.y - this.leftDown.y) > DRAG_THRESHOLD)
        this.dragBox = { x0: this.leftDown.x, y0: this.leftDown.y, x1: p.x, y1: p.y };
    }
    this.updateCursor(p);
  }

  /** Cursor según lo que haría el clic derecho: espada (atacar), mano (trabajar). */
  private updateCursor(p: { x: number; y: number }): void {
    if (isOutsideCanvas(p, this.canvas)) return;
    let cursor = 'default';
    if (this.ghost) cursor = 'copy';
    else if (this.ownSelected().length > 0) {
      const t = pick(this.state, this.cam, p.x, p.y, performance.now(), true);
      const owner = t?.kind === 'unit' ? this.state.units.get(t.id)?.v.owner : t?.kind === 'building' ? this.state.buildings.get(t.id)?.owner : undefined;
      if (owner !== undefined && owner !== this.state.you && this.state.relation(this.state.you, owner) === 'war') cursor = 'crosshair';
      else if (t && this.ownWorkersSelected().length > 0 && t.kind !== 'unit') cursor = 'pointer';
    }
    if (this.canvas.style.cursor !== cursor) this.canvas.style.cursor = cursor;
  }

  /** ¿Ya se marcó el inicio de una muralla y falta el final? */
  get wallPending(): boolean {
    return this.wallStart !== null;
  }

  /** Recalcula la línea de muralla desde donde empezó hasta el ratón. */
  private updateWallLine(): void {
    const g = this.ghost;
    if (!g || !this.wallStart) return;
    g.line = wallLine(this.wallStart.tx, this.wallStart.ty, g.tx, g.ty).map((t) => ({
      ...t,
      ok: this.state.canPlace('wall', t.x, t.y),
    }));
  }

  /** Suelta el botón: una sola orden para toda la muralla. */
  private finishWall(keepPlacing: boolean): void {
    const g = this.ghost!, start = this.wallStart!;
    this.wallStart = null;
    this.wallDragging = false;
    this.moveGhost();
    const workers = this.ownWorkersSelected();
    if (workers.length > 0 && g.line?.some((t) => t.ok)) {
      this.net.command({ kind: 'wall', unitIds: workers, x0: start.tx, y0: start.ty, x1: g.tx, y1: g.ty });
      const now = performance.now();
      for (const t of g.line) if (t.ok) this.markers.push({ x: t.x + 0.5, y: t.y + 0.5, color: '#5ab0ff', t0: now, kind: 'build' });
    }
    g.line = undefined;
    if (!keepPlacing) this.ghost = null;
    this.onSelectionChange();
  }

  private onMouseUp(e: MouseEvent): void {
    if (e.button === 0 && this.wallDragging && this.wallStart && this.ghost) {
      this.wallDragging = false;
      this.moveGhost();
      // Soltó en otra casilla: fue un arrastre y la muralla se construye ya.
      // Soltó en la misma: fue el primer clic, se espera el segundo.
      if (this.ghost.tx !== this.wallStart.tx || this.ghost.ty !== this.wallStart.ty) this.finishWall(e.shiftKey);
      return;
    }
    if (e.button === 1) this.panFrom = null;
    if (e.button === 2 && this.rightDown) {
      const down = this.rightDown;
      this.rightDown = null;
      if (this.frontDrag) this.sendFront();
      else {
        const w = this.cam.screenToWorld(down.x, down.y);
        this.commandAt(w.x, w.y, pick(this.state, this.cam, down.x, down.y, performance.now(), true));
      }
      return;
    }
    if (e.button !== 0 || !this.leftDown) return;
    const p = this.local(e);
    const now = performance.now();
    if (this.dragBox) this.boxSelect(this.dragBox, e.shiftKey, now, e.altKey);
    else this.clickSelect(p.x, p.y, e.shiftKey, now, e.ctrlKey || e.metaKey);
    this.dragBox = null;
    this.leftDown = null;
  }

  private clickSelect(sx: number, sy: number, additive: boolean, now: number, selectTypeOnscreen = false): void {
    const target = pick(this.state, this.cam, sx, sy, now);
    const isDouble = target?.kind === 'unit' && this.lastClick.id === target.id && now - this.lastClick.time < DOUBLE_CLICK_MS;
    this.lastClick = { time: now, id: target?.id ?? 0 };

    if ((isDouble || selectTypeOnscreen) && target?.kind === 'unit' && this.state.units.get(target.id)?.v.owner === this.state.you) {
      // Double-click or Ctrl+click selects all visible own units of that type.
      const type = this.state.units.get(target.id)!.v.type;
      if (!additive) this.sel.units.clear();
      this.sel.building = null;
      this.sel.node = null;
      this.ghost = null;
      for (const cu of this.state.units.values()) {
        if (cu.v.owner !== this.state.you || cu.v.type !== type) continue;
        const s = this.cam.worldToScreen(cu.v.x, cu.v.y);
        if (s.sx >= 0 && s.sy >= 0 && s.sx <= this.cam.width && s.sy <= this.cam.height) this.sel.units.add(cu.v.id);
      }
      this.expandRegiments();
      this.onUserAction('select');
      this.onSelectionChange();
      return;
    }
    if (additive && target?.kind === 'unit' && this.state.units.get(target.id)?.v.owner === this.state.you) {
      // Con Shift se suma o se quita el regimiento entero.
      const rg = this.state.units.get(target.id)!.v.rg;
      const ids = rg ? [...this.state.units.values()].filter((cu) => cu.v.owner === this.state.you && cu.v.rg === rg).map((cu) => cu.v.id) : [target.id];
      if (this.sel.units.has(target.id)) for (const id of ids) this.sel.units.delete(id);
      else for (const id of ids) this.sel.units.add(id);
      this.sel.building = null;
      this.sel.node = null;
      if (this.sel.units.size > 0) this.onUserAction('select');
      this.onSelectionChange();
      return;
    }
    this.selectOnly(target);
  }

  private boxSelect(box: { x0: number; y0: number; x1: number; y1: number }, additive: boolean, now: number, includeWorkersWithSoldiers = false): void {
    const x0 = Math.min(box.x0, box.x1), x1 = Math.max(box.x0, box.x1);
    const y0 = Math.min(box.y0, box.y1), y1 = Math.max(box.y0, box.y1);
    if (!additive) this.sel.units.clear();
    this.sel.building = null;
    this.sel.node = null;
    const soldiers: number[] = [];
    const workers: number[] = [];
    for (const cu of this.state.units.values()) {
      if (cu.v.owner !== this.state.you) continue;
      const p = this.state.unitPos(cu, now);
      const s = this.cam.worldToScreen(p.x, p.y);
      // Se usa el centro del cuerpo, no los pies.
      const cy = s.sy - 10 * this.cam.zoom;
      if (s.sx >= x0 && s.sx <= x1 && cy >= y0 && cy <= y1) {
        if (cu.v.type === 'worker') workers.push(cu.v.id);
        else soldiers.push(cu.v.id);
      }
    }
    // Military-first box selection: keep combat troops ahead of stray workers unless Alt is held.
    if (soldiers.length > 0 && !includeWorkersWithSoldiers) {
      for (const id of soldiers) this.sel.units.add(id);
    } else {
      for (const id of soldiers) this.sel.units.add(id);
      for (const id of workers) this.sel.units.add(id);
    }
    this.expandRegiments();
    if (this.sel.units.size > 0) this.onUserAction('select');
    this.onSelectionChange();
  }

  private onWheel(e: WheelEvent): void {
    e.preventDefault();
    const p = this.local(e);
    this.cam.zoomSmooth(p.x, p.y, Math.exp(-e.deltaY * 0.0015));
  }

  private onKeyDown(e: KeyboardEvent): void {
    if (
      (typeof HTMLInputElement !== 'undefined' && e.target instanceof HTMLInputElement) ||
      (typeof HTMLTextAreaElement !== 'undefined' && e.target instanceof HTMLTextAreaElement) ||
      (typeof HTMLSelectElement !== 'undefined' && e.target instanceof HTMLSelectElement)
    ) {
      return;
    }
    this.keys.add(e.code);
    if (e.repeat) return;
    switch (e.code) {
      case 'Escape':
        if (this.ghost) {
          this.ghost = null;
          this.wallStart = null;
          this.onSelectionChange();
        } else this.selectOnly(null);
        return;
      case 'KeyH':
        this.goHome();
        return;
      case 'Period':
      case 'NumpadDecimal':
        this.nextIdleWorker();
        return;
      case 'Comma':
        this.nextIdleMilitary(e.shiftKey);
        return;
      case 'Space':
        if (!e.ctrlKey && !e.metaKey && !e.altKey) {
          e.preventDefault();
          this.onJumpAlert();
        }
        return;
      case 'Delete':
        this.deleteSelected();
        return;
    }
    // Control groups: Ctrl+1..9 saves (overwrite), Shift+1..9 appends, 1..9 recalls (double-tap centers camera).
    const digit = /^Digit([1-9])$/.exec(e.code);
    if (digit) {
      e.preventDefault();
      const num = Number(digit[1]);
      if (e.ctrlKey || e.metaKey) this.saveGroup(num);
      else if (e.shiftKey) this.addToGroup(num);
      else this.recallGroup(num, performance.now(), e.altKey);
      return;
    }
    // R: caminar / correr.
    if (e.code === 'KeyR' && this.ownWorkersSelected().length === 0 && !this.ownBuilding() && this.ownSoldiers().length > 0) {
      this.togglePace();
      return;
    }
    // F: muro de escudos de la infantería con escudo elegida.
    if (e.code === 'KeyF' && this.ownWorkersSelected().length === 0 && !this.ownBuilding() && this.ownShields().length > 0) {
      this.toggleShieldWall();
      return;
    }
    // G: modo guardia de los soldados elegidos.
    if (e.code === 'KeyG' && this.ownWorkersSelected().length === 0 && !this.ownBuilding() && this.ownSoldiers().length > 0) {
      this.toggleGuard();
      return;
    }
    // Cuadrícula de acciones: construir con trabajadores, entrenar o investigar con un edificio.
    const slot = ACTION_KEYS.indexOf(e.key.toUpperCase() as (typeof ACTION_KEYS)[number]);
    if (slot < 0) return;
    if (this.ownWorkersSelected().length > 0) {
      const type = this.buildMenu()[slot];
      if (type) this.startPlacing(type);
    } else if (this.ownBuilding()) {
      this.act(slot);
    } else if (this.ownGenerals().length > 0 && slot < ABILITY_IDS.length) {
      this.ability(ABILITY_IDS[slot]);
    }
  }
}

/** ¿El puntero está fuera del lienzo del mapa (sobre la interfaz)? */
function isOutsideCanvas(p: { x: number; y: number }, canvas: HTMLCanvasElement): boolean {
  return p.x < 0 || p.y < 0 || p.x > canvas.clientWidth || p.y > canvas.clientHeight;
}
