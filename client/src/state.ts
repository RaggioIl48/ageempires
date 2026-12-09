// Copia local de lo que el servidor nos cuenta. El cliente nunca la modifica
// por su cuenta: solo la actualiza con mensajes del servidor.
// (Código sin navegador: también lo usan las pruebas del servidor.)

import type { AlertKind } from './alerts.ts';
import { HeightField } from '../../shared/terrain.ts';
import { addExplored, computeVisible, type VisionSource } from '../../shared/vision.ts';
import { setHeightField } from './view.ts';
import { decodeBuilding, decodeEvent, decodeUnit, NODE_TYPES, TACTICAL_UNIT_TUPLE_LENGTH } from '../../shared/codec.ts';
import { BUILDING_DEFS, FACTIONS, RELATIONS, TICK_MS, TILE_GRASS, UNIT_DEFS, type BuildingType, type FactionId, type Relation, type UnitType } from '../../shared/data.ts';
import {
  decodeTiles,
  type BuildingView,
  type BattleResultView,
  type BattleView,
  type VictoryView,
  type DeltaMessage,
  type MarchView,
  type EconomyView,
  type GameEvent,
  type NodeView,
  type PlayerView,
  type RoomSettings,
  type ServerMessage,
  type UnitView,
} from '../../shared/protocol.ts';
import { TickClock, headingDelta, posAt, type TickPos } from './motion.ts';
import type { Gait } from './unitAnim.ts';
import { projectileFor, type ProjectileLook } from './projectiles.ts';
import { NO_TECHS, buildingMaxHp, stageOf, unitLabel, unitStats, type TechMask, type UnitStats } from '../../shared/stats.ts';

/** Cuánto manda el giro de una orden recién dada antes de que el servidor confirme (ms). */
export const AIM_MS = 600;
/** A shot leaves from at most this far (tiles) from where its shooter ended the step. */
const SHOOTER_REACH = 0.6;
/** Beyond this distance (tiles) a melee soldier is not striking its chosen target. */
const MELEE_LOOK_REACH = 2.2;

export interface ClientUnit {
  /** Tactical defaults are known only for tuples that include the tactical fields. */
  v: UnitView & { tacticsKnown?: true };
  /** Posición en el estado anterior del servidor (para la velocidad y hacia dónde camina). */
  prevX: number;
  prevY: number;
  /** Últimas posiciones por paso del servidor (para dibujarla con avance parejo). */
  hist: TickPos[];
  /** Hacia dónde mira (ángulo en pantalla, y hacia abajo; π/2 = hacia la cámara). */
  face: number;
  /** Velocidad real suavizada (casillas/s) y si de verdad está caminando (para animar). */
  speed?: number;
  moving?: boolean;
  /** Ángulo dibujado: gira hacia `face` de a poco (sin saltos). */
  turn?: number;
  /** Cuándo llegó la confirmación de su último golpe (ms, reloj del cliente). */
  hitAt?: number;
  /** Última vez que levantó polvo (ms). */
  dustAt?: number;
  /** Hasta cuándo manda la orden recién dada (el giro previsto) sobre lo que diga el servidor. */
  aimUntil?: number;
  /** Cuándo recibió el último golpe (ms): destello breve al dibujarla. */
  hurtAt?: number;
  /** Cuándo lo derribó una carga (para animar la caída y el levantarse). */
  downAt?: number;
  /** Gait measured on the drawn position (filled in by the renderer). */
  gait?: Gait;
}

/** Unidad recién caída (para animar su muerte unos segundos). */
export interface Corpse {
  /** Tactical defaults are known only for tuples that include the tactical fields. */
  v: UnitView & { tacticsKnown?: true };
  face: number;
  t0: number;
  /** Hacia dónde iba el golpe mortal (radianes en el plano del mapa) y si fue brutal (sale despedido). */
  blow?: number;
  heavy?: boolean;
  /** Ya levantó el polvo al caer. */
  dusted?: boolean;
}

/** Propuesta diplomática pendiente. */
export interface ProposalView {
  from: number;
  to: number;
  kind: 'alliance' | 'peace';
  secondsLeft: number;
}

/** Mensaje de chat recibido. */
export interface ChatLine {
  from: number;
  name: string;
  color: string;
  text: string;
  to: 'all' | 'allies';
  at: number;
}

/** Un efecto visual (flecha, golpe, muerte) con su momento de inicio. */
export interface Effect {
  e: GameEvent;
  t0: number;
  /** Ya soltó sus partículas (polvo, humo). */
  fx?: boolean;
  /** Shots only: how it looks, and who fired it when the shooter is in sight. */
  look?: ProjectileLook;
  by?: { type: UnitType; owner: number };
}

export class ClientState {
  /** Id del jugador propio; 0 = observador (profesor). */
  you = 0;
  size = 0;
  tiles: Uint8Array = new Uint8Array(0);
  /** Relieve (colinas). */
  height = new HeightField(1, new Uint8Array(1));
  /** Niebla de guerra (solo alumnos, si la partida la tiene): lo visible ahora y lo explorado. */
  fog = false;
  visible: Uint8Array = new Uint8Array(0);
  explored: Uint8Array = new Uint8Array(0);
  /** Nivel de niebla de cada casilla (0 se ve, 0.5 explorada, 1 sin explorar), suavizado. */
  fogLevel: Float32Array = new Float32Array(0);
  /** Sube cuando cambia la niebla (para redibujar el minimapa). */
  fogVersion = 0;
  private lastVisionAt = -Infinity;
  settings: RoomSettings | null = null;
  players = new Map<number, PlayerView>();
  nodes = new Map<number, NodeView>();
  /** Índice casilla → id de nodo (para saber qué hay en cada casilla). */
  nodeIndex = new Map<number, number>();
  buildings = new Map<number, BuildingView>();
  units = new Map<number, ClientUnit>();
  economy: EconomyView | null = null;
  /** Solo el profesor: economía de cada jugador. */
  economies = new Map<number, EconomyView>();
  /** Reloj: segundos de partida y límite (0 = sin límite). */
  clock: [number, number] = [0, 0];
  tick = 0;
  lastStateAt = 0;
  /** Tiempo promedio entre estados del servidor (ms). */
  stateGap = TICK_MS;
  /** Qué paso del servidor dibujar en cada momento (absorbe el jitter del wifi). */
  drawClock = new TickClock(TICK_MS);
  /** Sube cada vez que cambian los nodos o edificios (para redibujar el minimapa). */
  nodesVersion = 0;
  effects: Effect[] = [];
  corpses: Corpse[] = [];
  /** Avisos recibidos que la interfaz todavía no mostró. */
  notices: string[] = [];
  /** Own units/buildings that took damage in the latest delta (for client-side alert tracker). */
  lastDamaged: { kind: AlertKind; x: number; y: number }[] = [];
  // Diplomacia (la decide el servidor; aquí solo se muestra).
  private rel = new Map<number, Relation>();
  proposals: ProposalView[] = [];
  pendingWars: { from: number; to: number; secondsLeft: number }[] = [];
  diploLocked = false;
  /** Sube cuando cambia la diplomacia (para redibujar el panel). */
  diploVersion = 0;
  chat: ChatLine[] = [];
  /** Era y tecnologías (máscara) de cada jugador. */
  eras = new Map<number, number>();
  techs = new Map<number, TechMask>();
  /** Sube cuando alguien cambia de era o investiga algo. */
  techVersion = 0;
  private statsCache = new Map<number, Map<UnitType, { faction: FactionId; mask: TechMask; stats: UnitStats }>>();
  private buildingHpCache = new Map<number, Map<BuildingType, { faction: FactionId; mask: TechMask; hp: number }>>();
  /** Precios del Mercado [comida, madera, piedra], en metal por lote. */
  market: number[] = [];
  /** Guerra: ejércitos en marcha, batallas en curso y resultados por mostrar. */
  marches: MarchView[] = [];
  battles: BattleView[] = [];
  /** Eventos del último estado recibido (para el sonido). */
  lastEvents: GameEvent[] = [];
  battleResults: BattleResultView[] = [];
  /** Colina Sagrada e imperios caídos. */
  victory: VictoryView = { defeated: [] };

  /** Relación entre dos jugadores (uno mismo cuenta como aliado). */
  relation(a: number, b: number): Relation {
    if (a === b) return 'ally';
    return this.rel.get(Math.min(a, b) * 1000 + Math.max(a, b)) ?? 'war';
  }

  /** Relación de un jugador con el propio (para colores y órdenes). */
  /** Recalcula lo que se ve (unas 6 veces por segundo): tropas y edificios propios y aliados. */
  updateVision(now: number): void {
    if (!this.fog || now - this.lastVisionAt < 160 || this.size === 0) return;
    this.lastVisionAt = now;
    const team = (o: number) => o === this.you || this.relation(this.you, o) === 'ally';
    const src: VisionSource[] = [];
    for (const cu of this.units.values())
      if (team(cu.v.owner)) src.push({ x: cu.v.x, y: cu.v.y, r: this.statsOf(cu.v.owner, cu.v.type).sight });
    for (const b of this.buildings.values())
      if (team(b.owner)) {
        const d = BUILDING_DEFS[b.type];
        src.push({ x: b.tx + d.size / 2, y: b.ty + d.size / 2, r: (b.progress < 1 ? 2 : d.sight) + d.size / 2 });
      }
    computeVisible(this.size, this.height, src, this.visible);
    addExplored(this.visible, this.explored);
    // Nivel de niebla suavizado con los vecinos (bordes difusos).
    const n = this.size, raw = (x: number, y: number) => {
      if (x < 0 || y < 0 || x >= n || y >= n) return 1;
      const i = y * n + x;
      return this.visible[i] ? 0 : this.explored[i] ? 0.5 : 1;
    };
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        let s = raw(x, y) * 4;
        s += raw(x - 1, y) + raw(x + 1, y) + raw(x, y - 1) + raw(x, y + 1);
        this.fogLevel[y * n + x] = s / 8;
      }
    this.fogVersion++;
  }

  /** ¿Cayó el imperio de este jugador? */
  isDefeated(id: number): boolean {
    return this.victory.defeated.includes(id);
  }

  /** ¿Se ve (o ya se exploró) esta casilla? */
  seen(x: number, y: number): boolean {
    if (!this.fog) return true;
    const tx = Math.floor(x), ty = Math.floor(y);
    return tx >= 0 && ty >= 0 && tx < this.size && ty < this.size && this.explored[ty * this.size + tx] === 1;
  }

  relationTo(playerId: number): Relation | 'own' {
    if (playerId === this.you) return 'own';
    return this.relation(this.you, playerId);
  }

  get spectator(): boolean {
    return this.you === 0;
  }

  apply(msg: ServerMessage, now: number): void {
    switch (msg.t) {
      case 'welcome': {
        this.you = msg.you;
        this.size = msg.map.size;
        this.tiles = decodeTiles(msg.map.tilesRle, msg.map.size);
        this.height = new HeightField(msg.map.size, msg.map.levelsRle ? decodeTiles(msg.map.levelsRle, msg.map.size) : new Uint8Array(msg.map.size ** 2));
        setHeightField(this.height);
        this.fog = msg.settings.fog !== false && msg.you > 0;
        const n2 = msg.map.size ** 2;
        this.visible = new Uint8Array(n2).fill(this.fog ? 0 : 1);
        // Todo el mapa se ve desde el principio (terreno y recursos); la niebla solo oscurece
        // lo que las tropas no ven ahora, y ahí no aparecen las tropas enemigas.
        this.explored = new Uint8Array(n2).fill(1);
        this.fogLevel = new Float32Array(n2);
        this.lastVisionAt = -Infinity;
        this.settings = msg.settings;
        this.players = new Map(msg.players.map((p) => [p.id, p]));
        this.nodes.clear();
        this.nodeIndex.clear();
        const n = msg.nodes;
        for (let i = 0; i + 4 < n.length; i += 5) {
          const node: NodeView = { id: n[i], type: NODE_TYPES[n[i + 1]], tx: n[i + 2], ty: n[i + 3], amount: n[i + 4] };
          this.nodes.set(node.id, node);
          this.nodeIndex.set(node.ty * this.size + node.tx, node.id);
        }
        this.buildings.clear();
        this.units.clear();
        // A new connection or match: the server steps may restart, so the drawing clock does too.
        this.drawClock = new TickClock(TICK_MS);
        this.stateGap = TICK_MS;
        this.lastStateAt = 0;
        this.economy = null;
        this.economies.clear();
        this.effects = [];
        this.corpses = [];
        this.rel.clear();
        this.proposals = [];
        this.pendingWars = [];
        this.chat = [];
        this.eras.clear();
        this.marches = [];
        this.battles = [];
        this.battleResults = [];
        this.techs.clear();
        this.statsCache.clear();
        this.buildingHpCache.clear();
        this.lastDamaged.length = 0;
        this.nodesVersion++;
        break;
      }
      case 'players':
        this.players = new Map(msg.players.map((p) => [p.id, p]));
        break;
      case 'chat':
        this.chat.push({ from: msg.from, name: msg.name, color: msg.color, text: msg.text, to: msg.to, at: now });
        if (this.chat.length > 50) this.chat.shift();
        break;
      case 'd':
        this.applyDelta(msg, now);
        break;
      default:
        break;
    }
  }

  private applyDelta(d: DeltaMessage, now: number): void {
    this.lastDamaged.length = 0;
    /** Units whose hit is new in this step: the only candidates to have fired a shot. */
    const struck = new Set<ClientUnit>();
    // Posición anterior de cada unidad según el servidor (para su velocidad y su rumbo).
    for (const cu of this.units.values()) {
      cu.prevX = cu.v.x;
      cu.prevY = cu.v.y;
    }
    for (const t of d.u ?? []) {
      const v: ClientUnit['v'] = decodeUnit(t);
      if (t.length >= TACTICAL_UNIT_TUPLE_LENGTH) v.tacticsKnown = true;
      const old = this.units.get(v.id);
      const cu = old ?? { v, prevX: v.x, prevY: v.y, hist: [], face: Math.PI / 2 };
      // Golpe nuevo confirmado por el servidor: el instante en que llegó (el paso `sk` fue
      // hace (k − sk) pasos). La animación pone el impacto ahí, a la vez que la vida que baja.
      if (v.sk !== undefined && v.sk !== old?.v.sk) {
        cu.hitAt = now - Math.max(0, d.k - v.sk) * TICK_MS;
        struck.add(cu);
      }
      // The server stops reporting an old hit: the next fight starts on guard, not mid-swing.
      else if (v.sk === undefined) cu.hitAt = undefined;
      if (old && v.hp < old.v.hp) {
        cu.hurtAt = now;
        if (v.owner === this.you) {
          this.lastDamaged.push({ kind: v.type === 'worker' ? 'worker' : 'army', x: v.x, y: v.y });
        }
      }
      if (old) old.v = v;
      else this.units.set(v.id, cu);
    }
    const p = d.p ?? [];
    for (let i = 0; i + 2 < p.length; i += 3) {
      const cu = this.units.get(p[i]);
      if (cu) {
        cu.v.x = p[i + 1] / 100;
        cu.v.y = p[i + 2] / 100;
      }
    }
    // Historial por paso (todas, también las quietas: así se sabe que seguían ahí).
    for (const cu of this.units.values()) {
      const h = cu.hist, last = h[h.length - 1];
      if (last && last.k >= d.k) h.length = 0; // reconexión o paso repetido: se empieza de nuevo
      h.push({ k: d.k, x: cu.v.x, y: cu.v.y });
      if (h.length > 4) h.shift();
    }
    this.drawClock.observe(d.k, now);
    for (const cu of this.units.values()) this.updateFace(cu, now);
    const events = d.e?.length ? d.e.map(decodeEvent) : [];
    this.lastEvents = events;
    const deaths = events.length ? events.filter((e) => e.k === 'death') : [];
    for (const id of d.ur ?? []) {
      const cu = this.units.get(id);
      // Si cayó en combate (hay un evento de muerte donde estaba), queda en el suelo un momento.
      const e = cu && deaths.length ? deaths.find((ev) => Math.abs(ev.x - cu.v.x) < 0.8 && Math.abs(ev.y - cu.v.y) < 0.8) : undefined;
      if (cu && e && e.k === 'death') {
        this.corpses.push({ v: { ...cu.v }, face: cu.turn ?? cu.face, t0: now, ...(e.d !== undefined ? { blow: (e.d / 16) * Math.PI * 2 } : {}), ...(e.h ? { heavy: true } : {}) });
        if (this.corpses.length > 220) this.corpses.shift();
      }
      this.units.delete(id);
    }

    let structural = false;
    for (const t of d.b ?? []) {
      const v = decodeBuilding(t);
      const prevB = this.buildings.get(v.id);
      if (!prevB) structural = true;
      else if (v.hp < prevB.hp && v.owner === this.you) {
        const sz = BUILDING_DEFS[v.type].size;
        this.lastDamaged.push({ kind: 'city', x: v.tx + sz / 2, y: v.ty + sz / 2 });
      }
      this.buildings.set(v.id, v);
    }
    for (const id of d.br ?? []) structural = this.buildings.delete(id) || structural;

    const n = d.n ?? [];
    for (let i = 0; i + 1 < n.length; i += 2) {
      const node = this.nodes.get(n[i]);
      if (node) node.amount = n[i + 1];
    }
    for (const id of d.nr ?? []) {
      const node = this.nodes.get(id);
      if (node) this.nodeIndex.delete(node.ty * this.size + node.tx);
      structural = this.nodes.delete(id) || structural;
    }
    if (structural) this.nodesVersion++;

    for (const e of events) this.effects.push(e.k === 'shot' ? this.shotEffect(e, now, struck) : { e, t0: now });
    if (d.eco) this.economy = d.eco;
    if (d.ecoAll) this.economies = new Map(Object.entries(d.ecoAll).map(([id, e]) => [Number(id), e]));
    if (d.no) this.notices.push(...d.no);
    if (d.clk) this.clock = d.clk;
    if (d.dip) {
      this.rel.clear();
      for (let i = 0; i + 2 < d.dip.r.length; i += 3)
        this.rel.set(Math.min(d.dip.r[i], d.dip.r[i + 1]) * 1000 + Math.max(d.dip.r[i], d.dip.r[i + 1]), RELATIONS[d.dip.r[i + 2]]);
      this.proposals = [];
      for (let i = 0; i + 3 < d.dip.p.length; i += 4)
        this.proposals.push({ from: d.dip.p[i], to: d.dip.p[i + 1], kind: d.dip.p[i + 2] === 0 ? 'alliance' : 'peace', secondsLeft: d.dip.p[i + 3] });
      this.pendingWars = [];
      for (let i = 0; i + 2 < d.dip.w.length; i += 3)
        this.pendingWars.push({ from: d.dip.w[i], to: d.dip.w[i + 1], secondsLeft: d.dip.w[i + 2] });
      this.diploLocked = d.dip.locked;
      this.diploVersion++;
    }
    if (d.mk) this.market = d.mk;
    if (d.war) {
      this.marches = d.war.m;
      this.battles = d.war.b;
    }
    if (d.res) this.battleResults.push(...d.res);
    if (d.vic) {
      this.victory = d.vic;
      // Quien cae deja de tener niebla: mira el resto de la partida.
      if (this.fog && d.vic.defeated.includes(this.you)) {
        this.fog = false;
        this.visible.fill(1);
        this.explored.fill(1);
        this.fogLevel.fill(0);
        this.fogVersion++;
      }
    }
    if (d.pt) {
      for (let i = 0; i + 2 < d.pt.length; i += 3) {
        this.eras.set(Number(d.pt[i]), Number(d.pt[i + 1]));
        this.techs.set(Number(d.pt[i]), String(d.pt[i + 2]));
      }
      this.techVersion++;
    }
    this.tick = d.k;
    // Cada cuánto llegan de verdad los estados (con el wifi a veces se atrasan): promedio suave.
    const gap = now - this.lastStateAt;
    if (this.lastStateAt > 0 && gap > 0 && gap < 1000) this.stateGap = this.stateGap * 0.9 + gap * 0.1;
    this.lastStateAt = now;
  }

  /**
   * The event does not name the shooter: it is the soldier that struck in this step from that spot.
   * He turns toward where the missile goes (unless marching). No match, no guess.
   */
  private shotEffect(e: Extract<GameEvent, { k: 'shot' }>, now: number, struck: Set<ClientUnit>): Effect {
    let shooter: ClientUnit | undefined, best = SHOOTER_REACH;
    for (const cu of struck) {
      if (UNIT_DEFS[cu.v.type].attack.type !== 'ranged') continue;
      const d = Math.hypot(cu.v.x - e.x1, cu.v.y - e.y1);
      if (d <= best) [shooter, best] = [cu, d];
    }
    if (shooter) {
      struck.delete(shooter);
      const dx = e.x2 - e.x1, dy = e.y2 - e.y1;
      if (!shooter.moving && dx * dx + dy * dy > 1e-4) {
        shooter.face = Math.atan2((dx + dy) * 0.5, dx - dy);
        shooter.aimUntil = now + AIM_MS;
      }
    }
    return {
      e,
      t0: now,
      look: projectileFor(shooter?.v.type, e.s),
      ...(shooter ? { by: { type: shooter.v.type, owner: shooter.v.owner } } : {}),
    };
  }

  /**
   * Hacia dónde mira una unidad: hacia donde camina; si pelea o construye, hacia su
   * objetivo; si recolecta, hacia el recurso de al lado.
   */
  /**
   * Orden recién dada: las unidades giran ya hacia el destino, sin esperar al servidor
   * (como en Age of Empires). Por un momento eso manda sobre lo que diga el servidor.
   */
  aimAt(ids: number[], x: number, y: number, now: number): void {
    for (const id of ids) {
      const cu = this.units.get(id);
      if (!cu || cu.v.owner !== this.you) continue;
      const dx = x - cu.v.x, dy = y - cu.v.y;
      if (dx * dx + dy * dy < 0.04) continue;
      cu.face = Math.atan2((dx + dy) * 0.5, dx - dy);
      cu.aimUntil = now + AIM_MS;
    }
  }

  private updateFace(cu: ClientUnit, now: number): void {
    const v = cu.v;
    let dx = v.x - cu.prevX, dy = v.y - cu.prevY;
    // Velocidad real (casillas por segundo, suavizada): los empujoncitos al separarse no cuentan
    // como caminar, y el paso se anima a la velocidad con que de verdad avanza.
    const step = Math.hypot(dx, dy) / (this.drawClock.tickMs / 1000);
    cu.speed = (cu.speed ?? 0) * 0.5 + step * 0.5;
    const moving = (v.walk === 1 && cu.speed > 0.35) || cu.speed > 1.2;
    cu.moving = moving;
    if (!moving) [dx, dy] = [0, 0];
    else if (cu.hist.length > 1) [dx, dy] = headingDelta(cu.hist);
    if (!moving && cu.aimUntil !== undefined && now < cu.aimUntil) return; // sigue mirando adonde se le ordenó
    if (!moving) {
      // Quieto: mira adonde dice el servidor (p. ej. el frente de la formación).
      if (v.fc !== undefined) {
        const a = (v.fc * Math.PI) / 4;
        [dx, dy] = [Math.cos(a), Math.sin(a)];
      }
      let t: { x: number; y: number } | null = null;
      if (v.targetId !== undefined && (v.state === 'attacking' || v.state === 'building')) t = this.targetPos(v.targetId);
      // A melee soldier whose chosen target is far is fighting someone in the way: keep the
      // server's facing instead of looking past the blocker.
      if (t && v.state === 'attacking' && v.fc !== undefined && UNIT_DEFS[v.type].attack.type === 'melee') {
        const b = this.buildings.get(v.targetId!);
        const reach = MELEE_LOOK_REACH + (b ? BUILDING_DEFS[b.type].size / 2 : 0);
        if (Math.hypot(t.x - v.x, t.y - v.y) > reach) t = null;
      }
      else if (v.state === 'gathering') t = this.nodeNear(v.x, v.y);
      if (t) [dx, dy] = [t.x - v.x, t.y - v.y];
    }
    // Casillas → pantalla (isométrica 2:1).
    if (dx * dx + dy * dy > 1e-4) cu.face = Math.atan2((dx + dy) * 0.5, dx - dy);
  }

  private targetPos(id: number): { x: number; y: number } | null {
    const u = this.units.get(id);
    if (u) return { x: u.v.x, y: u.v.y };
    const b = this.buildings.get(id);
    if (!b) return null;
    const s = BUILDING_DEFS[b.type].size;
    return { x: b.tx + s / 2, y: b.ty + s / 2 };
  }

  /** Centro del recurso más cercano en las casillas vecinas. */
  private nodeNear(x: number, y: number): { x: number; y: number } | null {
    let best: { x: number; y: number } | null = null, bd = Infinity;
    const cx = Math.floor(x), cy = Math.floor(y);
    for (let ty = cy - 1; ty <= cy + 1; ty++)
      for (let tx = cx - 1; tx <= cx + 1; tx++) {
        if (tx < 0 || ty < 0 || tx >= this.size || ty >= this.size || !this.nodeIndex.has(ty * this.size + tx)) continue;
        const d = (tx + 0.5 - x) ** 2 + (ty + 0.5 - y) ** 2;
        if (d < bd) [bd, best] = [d, { x: tx + 0.5, y: ty + 0.5 }];
      }
    return best;
  }

  /**
   * Posición dibujada: la del paso que marca el reloj de dibujo (un paso detrás del último, más
   * un margen según el jitter), interpolada entre las posiciones de su historial. Así el avance es
   * parejo aunque los estados lleguen desparejos, y si uno se atrasa la tropa sigue deslizándose.
   */
  unitPos(u: ClientUnit, now: number): { x: number; y: number } {
    if (!u.hist.length) return { x: u.v.x, y: u.v.y };
    return posAt(u.hist, this.drawClock.renderTick(now));
  }

  color(playerId: number): string {
    return this.players.get(playerId)?.color ?? '#888';
  }

  faction(playerId: number): FactionId {
    return this.players.get(playerId)?.faction ?? 'romans';
  }

  eraOf(playerId: number): number {
    return this.eras.get(playerId) ?? 1;
  }

  techsOf(playerId: number): TechMask {
    return this.techs.get(playerId) ?? NO_TECHS;
  }

  /** Etapa de la Edad Media (1 = Alta, 2 = Plena, 3 = Baja). */
  stageOf(playerId: number): number {
    return stageOf(this.techsOf(playerId));
  }

  /** Estadísticas reales de una unidad (facción y tecnologías de su dueño). */
  statsOf(owner: number, type: UnitType): UnitStats {
    const faction = this.faction(owner);
    const mask = this.techsOf(owner);
    let byType = this.statsCache.get(owner);
    const hit = byType?.get(type);
    if (hit && hit.faction === faction && hit.mask === mask) return hit.stats;
    if (!byType) this.statsCache.set(owner, (byType = new Map()));
    const stats = unitStats(faction, type, mask);
    byType.set(type, { faction, mask, stats });
    return stats;
  }

  /** Nombre de una unidad de ese jugador (con sus evoluciones: Piquero, élites…). */
  labelOf(owner: number, type: UnitType): string {
    if (type === 'general') return `${FACTIONS[this.faction(owner)].hero} (General)`;
    return unitLabel(type, this.techsOf(owner));
  }

  maxHpOf(b: BuildingView): number {
    const faction = this.faction(b.owner);
    const mask = this.techsOf(b.owner);
    let byType = this.buildingHpCache.get(b.owner);
    const hit = byType?.get(b.type);
    if (hit && hit.faction === faction && hit.mask === mask) return hit.hp;
    if (!byType) this.buildingHpCache.set(b.owner, (byType = new Map()));
    const hp = buildingMaxHp(faction, b.type, mask);
    byType.set(b.type, { faction, mask, hp });
    return hp;
  }

  tile(x: number, y: number): number {
    return this.tiles[y * this.size + x];
  }

  nodeAt(x: number, y: number): NodeView | undefined {
    const id = this.nodeIndex.get(y * this.size + x);
    return id === undefined ? undefined : this.nodes.get(id);
  }

  buildingAt(x: number, y: number): BuildingView | undefined {
    for (const b of this.buildings.values()) {
      const s = BUILDING_DEFS[b.type].size;
      if (x >= b.tx && y >= b.ty && x < b.tx + s && y < b.ty + s) return b;
    }
    return undefined;
  }

  /**
   * ¿Se puede colocar ahí? (previsualización; el servidor decide de verdad).
   * Mismas reglas que el servidor: dentro del mapa, sobre pasto, sin nada encima.
   */
  canPlace(type: BuildingType, tx: number, ty: number): boolean {
    // Una puerta puede ir sobre una pieza de muralla propia (la reemplaza).
    if (type === 'gate') {
      const b = this.buildingAt(tx, ty);
      if (b && b.owner === this.you && b.type === 'wall') return true;
    }
    const s = BUILDING_DEFS[type].size;
    for (let y = ty; y < ty + s; y++)
      for (let x = tx; x < tx + s; x++) {
        if (x < 0 || y < 0 || x >= this.size || y >= this.size) return false;
        if (this.tile(x, y) !== TILE_GRASS || this.nodeAt(x, y) || this.buildingAt(x, y)) return false;
      }
    return true;
  }
}

