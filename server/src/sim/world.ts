// Estado completo de la partida en el servidor. Nada de red aquí: la
// simulación se puede probar sin sockets ni navegador.

import {
  ammoFor,
  BUILDING_DEFS,
  FACTION_ORDER,
  NODE_DEFS,
  POP_CAP_MAX,
  unitLimit,
  RESOURCE_TYPES,
  STARTING_RESOURCES,
  TILE_GRASS,
  TICK_RATE,
  UNIT_DEFS,
  type AbilityId,
  type BuildingType,
  type Cost,
  type FactionId,
  type Relation,
  type NodeType,
  type ResourceType,
  type Resources,
  type TechId,
  type TradeResource,
  type UnitType,
  MARKET_START,
  WALL_LEVELS,
} from '../../../shared/data.ts';
import type { BattleResultView, ChronicleEntry, ChronicleKind, Formation, GameEvent, HistorySample, UnitState } from '../../../shared/protocol.ts';
import type { PendingWar, Proposal } from './diplomacy.ts';
import { HeightField } from '../../../shared/terrain.ts';
import { createRng } from '../../../shared/rng.ts';
import { NO_TECHS, buildingMaxHp, canAfford, stageOf, unitStats, type TechMask, type UnitStats } from '../../../shared/stats.ts';

/** Ejército en marcha forzada: sus soldados salen del mapa y aparecen al llegar. */
export interface March {
  id: number;
  owner: number;
  /** Jugador a cuya ciudad va (en la vuelta, el propio dueño). */
  target: number;
  units: { type: UnitType; hp: number; kills?: number; guard?: boolean; reg?: number }[];
  /** De dónde salió (para desplegarse del lado de donde viene). */
  from: Point;
  arriveTick: number;
  home: boolean;
}

/** Batalla por la ciudad de `defender` (ver war.ts). */
export interface Battle {
  id: number;
  attacker: number;
  defender: number;
  x: number;
  y: number;
  r: number;
  startTick: number;
  endTick: number;
  /** Fuerza actual y la mayor que tuvo cada bando (vida total de sus soldados). */
  as: number;
  ds: number;
  a0: number;
  d0: number;
  /** Soldados y edificios que participaron (para contar las pérdidas). */
  aIds: Set<number>;
  dIds: Set<number>;
  /** Batalla de asedio (la ciudad tiene murallas): se entra rompiendo la muralla o con torres de asedio. */
  siege: boolean;
  buildings: Set<number>;
}

/** Valor de `solid` para las puertas: bloquean solo a quien no es aliado. */
export const GATE = 2;
/** Casilla de muralla: la pisan los soldados de a pie propios o aliados, y los atacantes por la rampa de una torre de asedio. */
export const WALL = 3;

export interface Point {
  x: number;
  y: number;
}

/** Lo que está haciendo una unidad por orden del jugador (o por reacción propia). */
export type Task =
  /** Recolectar de un nodo del mapa o de un campo de trabajo propio: granja, cantera, mina (targetId). */
  | { kind: 'gather'; targetId: number; resource: ResourceType; tx: number; ty: number }
  /** Construir o reparar un edificio propio. */
  | { kind: 'build'; targetId: number }
  /** Atacar. `auto` = lo eligió la unidad sola (no el jugador). */
  | { kind: 'attack'; targetId: number; auto: boolean };

export interface Unit {
  id: number;
  owner: number;
  type: UnitType;
  x: number;
  y: number;
  hp: number;
  state: UnitState;
  path: Point[]; // puntos de paso pendientes (en casillas)
  task: Task | null;
  carryType: ResourceType | null;
  carryAmount: number;
  gatherProgress: number; // fracción acumulada hasta el siguiente punto de recurso
  failedPaths: number; // llegadas seguidas "fuera de alcance"
  cooldown: number; // segundos hasta poder volver a atacar
  /** Hacia dónde apuntaba el último camino de persecución (para no recalcular a cada paso). */
  chaseGoal: Point | null;
  repathIn: number; // pasos hasta poder recalcular la persecución
  /** Paso del último golpe dado (para la carga de caballería). */
  lastStrike: number;
  /** Caballería: impulso (0 = parado, 1 = a toda velocidad). Arranca de a poco y lo pierde al girar. */
  momentum: number;
  /** Caballería: hasta qué paso sigue de largo tras el choque de una carga (atraviesa la línea). */
  passUntil: number;
  /** Trabajadores de su cuadrilla (mismo recurso, cerca), contándolo; 0 si no recolecta. */
  crew: number;
  /** Límite de velocidad mientras marcha en formación (0 = sin límite). */
  speedCap: number;
  /** Moral (0–100) y pasos que le quedan de huida (0 = no huye). Ver morale.ts. */
  morale: number;
  routing: number;
  /** Hacia dónde mira (vector unitario en casillas): para los ataques por el flanco. */
  fx: number;
  fy: number;
  /** Habilidad del General que lo afecta (0 ninguna, 1 Inspire, 2 Hold the Line) y hasta qué paso. */
  buff: 0 | 1 | 2;
  buffUntil: number;
  /** Hacia dónde mirar al terminar de marchar en formación. */
  arriveFace: [number, number] | null;
  /** Bajas que causó (veteranía). */
  kills: number;
  /** Modo guardia: mantiene su puesto (no persigue). */
  guard: boolean;
  /** Mantiene su puesto en la formación a la que llegó (hasta la próxima orden). */
  hold: boolean;
  post: Point | null;
  /** Hostigamiento: paso hasta el que no vuelve a retroceder. */
  skirmishUntil: number;
  /** Pasos en que este tirador se retiró por hostigamiento (para limitar la huida, ver SKIRMISH_MAX). */
  retreats: number[];
  /** Aguante (0–100): baja al correr y pelear, sube descansando. Ver fatigue.ts. */
  stamina: number;
  /** Camina (más lento, casi no se cansa) en vez de correr. */
  walking: boolean;
  /** Pasos que le quedan trepando una muralla enemiga con escalas (0 = ya está arriba o no trepa). */
  climb: number;
  /** Torre de asedio acoplada a una muralla. */
  docked: boolean;
  /** Solo el General: paso desde el que puede volver a usar cada habilidad. */
  ready: Record<AbilityId, number>;
  /** Regimiento al que pertenece (0 = ninguno). Ver regiment.ts. */
  reg: number;
  /** Atacar-moviendo: destino final; pelea con lo que encuentre en el camino y después sigue. */
  amove: Point | null;
  /** Órdenes de movimiento en cola (Shift + clic derecho): se cumplen una tras otra. */
  orders: { x: number; y: number; amove: boolean }[];
  /** Adónde seguía cuando un enemigo cercano lo hizo trabar combate en plena marcha (null = a ningún lado). */
  resume: Point | null;
  /** Pasos que le quedan en el suelo tras ser derribado por una carga (0 = de pie). */
  down: number;
  /** Disparos que le quedan (solo soldados a distancia; Infinity = sin límite). */
  ammo: number;
  /** En muro de escudos (lento, casi inmune a las flechas, más armadura). */
  wall: boolean;
  /** Veces que huyó (desde SHATTER_AFTER queda destrozada). */
  routs: number;
  /** Último golpe recibido: hacia dónde iba (0–15, -1 = ninguno) y si fue brutal (carga, jinete, máquina). */
  hitFrom: number;
  hitHeavy: boolean;
  /** Battle Engine 2.0 (see tactics.ts): formation it was last ordered into. */
  formation: Formation;
  /** Spear brace progress (0–1; 1 = braced against cavalry). */
  brace: number;
  /** Under an ordered withdrawal: moving away from the enemy on a move order (Battle Engine 2.0). */
  withdrawing: boolean;
  /** Cohesion (0–100): how well it keeps its place in the formation. */
  cohesion: number;
}

/** Proyectil en vuelo: el daño se decide al caer, donde esté el objetivo en ese momento. */
export interface Projectile {
  owner: number;
  attackerId: number;
  /** Objetivo apuntado y punto de caída (con el desvío del tiro ya aplicado). */
  targetId: number;
  x: number;
  y: number;
  /** Desde dónde se tiró (para saber si el escudo del objetivo lo cubre). */
  fromX: number;
  fromY: number;
  /** Paso en que cae. */
  at: number;
  damage: number;
}

export interface ResourceNode {
  id: number;
  type: NodeType;
  tx: number;
  ty: number;
  amount: number;
}

/** Algo en la cola de un edificio: una unidad o una tecnología. */
export interface QueueItem {
  unit?: UnitType;
  tech?: TechId;
  progress: number;
  /** Lo que se cobró al encargarla (se devuelve igual si se cancela). */
  paid?: Cost;
}

export interface Building {
  id: number;
  owner: number;
  type: BuildingType;
  tx: number;
  ty: number;
  size: number;
  hp: number;
  maxHp: number;
  /** 0..1; el edificio funciona solo cuando llega a 1. */
  progress: number;
  queue: QueueItem[];
  /** Punto de reunión; targetId = recurso donde las unidades nuevas se ponen a trabajar. */
  rally: { x: number; y: number; targetId: number } | null;
  /** Regimiento que se está llenando con los soldados que salen de acá (0 = ninguno). */
  openReg: number;
  /** Campos de trabajo (granja, cantera, mina): recurso que les queda. */
  stock: number;
  /** Producción detenida por falta de población. */
  needsHouses: boolean;
  cooldown: number; // edificios que disparan
  /** Fracciones de recurso pendientes de cobrar al reparar (se cobra por unidades enteras). */
  repairOwed: Resources;
}

export interface Player {
  id: number;
  name: string;
  color: string;
  faction: FactionId;
  connected: boolean;
  resources: Resources;
  start: Point; // centro de la zona de inicio
  /** Entregas recientes (para calcular producción por minuto). */
  deposits: { tick: number; type: ResourceType; amount: number }[];
  /** Avisos pendientes de enviar a este jugador. */
  notices: string[];
  lastAttackNotice: number; // tick del último "¡Te atacan!"
  /** Desde qué paso hay obreros sin trabajo (-1 = ninguno) y cuándo se avisó por última vez. */
  idleSince: number;
  lastIdleNotice: number;
  /** Estadísticas para el resumen final. */
  gathered: number;
  kills: number;
  /** Victoria: imperio caído, ciudades tomadas, pasos en la Colina Sagrada y último que golpeó su capital. */
  defeated: boolean;
  conquered: number;
  hillTicks: number;
  capitalHitBy: number;
  hadCapital: boolean;
  /** Unidades perdidas (para la historia de la partida). */
  lost: number;
  /** Era actual (1 = Tribal … 4 = Moderna). */
  era: number;
  /** Tecnologías investigadas (máscara en hexadecimal, ver stats.ts). */
  techs: TechMask;
}

export class World {
  readonly size: number;
  readonly tiles: Uint8Array;
  /** Nivel de altura de cada casilla (colinas) y la superficie suave que forman. */
  readonly levels: Uint8Array;
  height: HeightField;
  /** Niebla de guerra (si la partida la tiene): lo que ve cada jugador ahora y lo que ya exploró. */
  fog = false;
  readonly visible = new Map<number, Uint8Array>();
  readonly explored = new Map<number, Uint8Array>();
  /** id del nodo o edificio que ocupa cada casilla (0 = libre). */
  readonly occupant: Int32Array;
  /** 1 = no se puede caminar (nodo o edificio sólido). */
  readonly solid: Uint8Array;
  readonly units = new Map<number, Unit>();
  /** Proyectiles en vuelo. */
  projectiles: Projectile[] = [];
  /** Azar del combate (desvío de los tiros), con semilla: las pruebas se repiten igual. */
  rand: () => number = createRng(0x5eed);
  /** Battle laboratory counters (tests only; null in real games). See combatlog.ts. */
  lab: Map<string, number> | null = null;
  readonly nodes = new Map<number, ResourceNode>();
  readonly buildings = new Map<number, Building>();
  readonly players = new Map<number, Player>();
  tick = 0;
  private nextId = 1;

  // Cambios de nodos desde el último envío (el servidor los manda y los limpia).
  readonly changedNodes = new Set<number>();
  /**
   * Recursos que nacen durante la partida (lo que traen los campos de trabajo, lo que
   * vuelve a crecer y lo extra de las cuadrillas). Sirve para comprobar que nada más los crea.
   */
  readonly created: Resources = { food: 0, wood: 0, stone: 0, metal: 0 };
  readonly removedNodes: number[] = [];
  /** Efectos de este paso (disparos, muertes…). */
  events: GameEvent[] = [];

  // Diplomacia (ver diplomacy.ts). Por defecto, todos en guerra (todos contra todos).
  private readonly relations = new Map<number, Relation>();
  diploLocked = false;
  /** Sube con cada cambio diplomático (para mandarlo a los clientes solo cuando cambia). */
  diploVersion = 0;
  proposals: Proposal[] = [];
  pendingWars: PendingWar[] = [];
  /** Sube cuando algún jugador cambia de era o investiga algo. */
  techVersion = 0;
  /** Guerra (ver war.ts): marchas, batallas en curso y resultados por mandar. */
  marches: March[] = [];
  battles: Battle[] = [];
  battleResults: BattleResultView[] = [];
  warVersion = 0;
  nextWarId = 1;
  /** Precios del Mercado (metal por lote), iguales para todos; y su versión (para la red). */
  market: Record<TradeResource, number> = { ...MARKET_START };
  marketVersion = 0;
  /**
   * Dueño de la unidad que está buscando camino ahora: las puertas dejan pasar
   * a su dueño y a sus aliados (0 = nadie).
   */
  walker = 0;
  /** true si el que camina es un soldado de a pie (puede subir a la muralla). */
  walkerFoot = false;
  /**
   * Quien camina puede pisar murallas propias o aliadas: solo los que van a guarnecerlas (orden de
   * subir a la muralla) o ya están arriba. Para el resto, la muralla es una pared: antes la
   * infantería propia la usaba de pasillo y cruzaba al otro lado.
   */
  walkerWalls = false;

  constructor(size: number) {
    this.size = size;
    this.tiles = new Uint8Array(size * size).fill(TILE_GRASS);
    this.levels = new Uint8Array(size * size);
    this.height = new HeightField(size, this.levels);
    this.occupant = new Int32Array(size * size);
    this.solid = new Uint8Array(size * size);
  }

  newId(): number {
    return this.nextId++;
  }

  inBounds(tx: number, ty: number): boolean {
    return tx >= 0 && ty >= 0 && tx < this.size && ty < this.size;
  }

  /** ¿Puede una unidad terrestre pisar esta casilla? (las puertas dependen de `walker`) */
  isWalkable(tx: number, ty: number): boolean {
    if (!this.inBounds(tx, ty)) return false;
    const i = ty * this.size + tx;
    if (this.tiles[i] !== TILE_GRASS) return false;
    const s = this.solid[i];
    if (s === 0) return true;
    if (s === WALL) {
      if (this.walker === 0 || !this.walkerFoot) return false;
      const wall = this.buildings.get(this.occupant[i]);
      if (!wall) return false;
      // Propia o aliada: solo quien la guarnece. Enemiga: solo por la rampa de una torre de asedio acoplada.
      // Sin ella, la muralla se rompe (arietes, asedio) o se entra por una puerta abierta: no hay escalas.
      if (this.relation(this.walker, wall.owner) === 'ally') return this.walkerWalls;
      return this.rampFor(this.walker, i);
    }
    if (s !== GATE || this.walker === 0) return false;
    const gate = this.buildings.get(this.occupant[i]);
    return !!gate && this.relation(this.walker, gate.owner) === 'ally';
  }

  /** ¿Casilla de pasto sin nada encima? (para colocar cosas) */
  isFree(tx: number, ty: number): boolean {
    if (!this.inBounds(tx, ty)) return false;
    const i = ty * this.size + tx;
    return this.tiles[i] === TILE_GRASS && this.occupant[i] === 0;
  }

  // ---------- Jugadores ----------

  addPlayer(id: number, name: string, color: string, start: Point, faction?: FactionId): Player {
    const p: Player = {
      id,
      name,
      color,
      faction: faction ?? FACTION_ORDER[(id - 1) % FACTION_ORDER.length],
      connected: false,
      resources: { ...STARTING_RESOURCES },
      start,
      deposits: [],
      notices: [],
      lastAttackNotice: -Infinity,
      idleSince: -1,
      lastIdleNotice: -Infinity,
      gathered: 0,
      kills: 0,
      defeated: false,
      conquered: 0,
      hillTicks: 0,
      capitalHitBy: 0,
      hadCapital: false,
      lost: 0,
      era: 1,
      techs: NO_TECHS,
    };
    this.players.set(id, p);
    return p;
  }

  factionOf(playerId: number): FactionId {
    return this.players.get(playerId)?.faction ?? 'romans';
  }

  notify(playerId: number, text: string): void {
    const p = this.players.get(playerId);
    if (p && !p.notices.includes(text)) p.notices.push(text);
  }

  /** Aviso para todos los jugadores (noticias diplomáticas). */
  announce(text: string, kind: ChronicleKind = 'other'): void {
    for (const id of this.players.keys()) this.notify(id, text);
    this.chronicle.push({ t: Math.round(this.tick / TICK_RATE), k: kind, text });
    if (this.chronicle.length > 400) this.chronicle.shift();
    this.news.push(text);
    if (this.news.length > 30) this.news.shift();
    this.newsCount++;
  }
  /** Historia de la partida: fotos cada 30 s y crónica de sucesos (para conversarla en clase). */
  history: HistorySample[] = [];
  chronicle: ChronicleEntry[] = [];
  /** Últimas noticias (para el profesor que mira) y cuántas hubo en total. */
  news: string[] = [];
  newsCount = 0;
  /** Tramos de muralla enemiga con una torre de asedio acoplada: casilla → dueño de la torre. */
  readonly ramps = new Map<number, number>();
  /** Batallas que empezaron en toda la partida (para la pausa táctica). */
  battlesOpened = 0;
  /** Colina Sagrada (centro del mapa), resultado de la partida y versión para la red. */
  hill: { x: number; y: number; holder: number; contested: boolean } | null = null;
  /** Maravillas terminadas: id del edificio → paso en que se terminó. */
  wonders = new Map<number, number>();
  outcome: { winners: number[]; reason: string } | null = null;
  /** Última era a la que se puede avanzar en esta partida (opción del profesor). */
  maxEra = 4;
  victoryVersion = 0;

  relation(a: number, b: number): Relation {
    if (a === b) return 'ally';
    return this.relations.get(Math.min(a, b) * 1000 + Math.max(a, b)) ?? 'war';
  }

  setRelation(a: number, b: number, r: Relation): void {
    if (a === b) return;
    this.relations.set(Math.min(a, b) * 1000 + Math.max(a, b), r);
    this.diploVersion++;
  }

  canAfford(playerId: number, cost: Cost): boolean {
    const p = this.players.get(playerId);
    return !!p && canAfford(p.resources, cost);
  }

  /** Cobra el costo si alcanza. Devuelve false (y no cobra nada) si no alcanza. */
  spend(playerId: number, cost: Cost): boolean {
    const p = this.players.get(playerId);
    if (!p || !canAfford(p.resources, cost)) return false;
    for (const r of RESOURCE_TYPES) p.resources[r] -= cost[r] ?? 0;
    return true;
  }

  refund(playerId: number, cost: Cost): void {
    const p = this.players.get(playerId);
    if (!p) return;
    for (const r of RESOURCE_TYPES) p.resources[r] += cost[r] ?? 0;
  }

  // ---------- Nodos de recursos ----------

  addNode(type: NodeType, tx: number, ty: number): ResourceNode | null {
    if (!this.isFree(tx, ty)) return null;
    const node: ResourceNode = { id: this.newId(), type, tx, ty, amount: NODE_DEFS[type].amount };
    this.nodes.set(node.id, node);
    const i = ty * this.size + tx;
    this.occupant[i] = node.id;
    this.solid[i] = 1;
    return node;
  }

  removeNode(id: number): void {
    const node = this.nodes.get(id);
    if (!node) return;
    this.nodes.delete(id);
    const i = node.ty * this.size + node.tx;
    this.occupant[i] = 0;
    this.solid[i] = 0;
    this.changedNodes.delete(id);
    this.removedNodes.push(id);
  }

  /** Nodo que ocupa la casilla, si hay. */
  nodeAt(tx: number, ty: number): ResourceNode | undefined {
    if (!this.inBounds(tx, ty)) return undefined;
    return this.nodes.get(this.occupant[ty * this.size + tx]);
  }

  // ---------- Edificios ----------

  /** Motivo por el que no se puede colocar ahí, o null si se puede. */
  placementError(type: BuildingType, tx: number, ty: number): string | null {
    const s = BUILDING_DEFS[type].size;
    for (let y = ty; y < ty + s; y++)
      for (let x = tx; x < tx + s; x++) {
        if (!this.inBounds(x, y)) return 'You cannot build outside the map';
        if (!this.isFree(x, y)) return 'You cannot build there';
      }
    return null;
  }

  /** Coloca un edificio (terminado o como cimiento). Aparta a las unidades que estorban. */
  addBuilding(type: BuildingType, owner: number, tx: number, ty: number, built = true): Building | null {
    if (this.placementError(type, tx, ty)) return null;
    const def = BUILDING_DEFS[type];
    const maxHp = buildingMaxHp(this.factionOf(owner), type, this.techsOf(owner));
    const b: Building = {
      id: this.newId(),
      owner,
      type,
      tx,
      ty,
      size: def.size,
      hp: built ? maxHp : 1,
      maxHp,
      progress: built ? 1 : 0,
      queue: [],
      rally: null,
      openReg: 0,
      stock: def.field?.amount ?? 0,
      needsHouses: false,
      cooldown: 0,
      repairOwed: { food: 0, wood: 0, stone: 0, metal: 0 },
    };
    this.buildings.set(b.id, b);
    this.buildingVersion++;
    if (def.field) this.created[def.field.resource] += b.stock;
    for (let y = ty; y < ty + def.size; y++)
      for (let x = tx; x < tx + def.size; x++) {
        this.occupant[y * this.size + x] = b.id;
        if (def.solid) this.solid[y * this.size + x] = type === 'gate' ? GATE : type === 'wall' ? WALL : 1;
      }
    if (def.solid) this.pushUnitsOut(b);
    return b;
  }

  removeBuilding(id: number): void {
    const b = this.buildings.get(id);
    if (!b) return;
    this.buildings.delete(id);
    this.buildingVersion++;
    for (let y = b.ty; y < b.ty + b.size; y++)
      for (let x = b.tx; x < b.tx + b.size; x++) {
        this.occupant[y * this.size + x] = 0;
        this.solid[y * this.size + x] = 0;
      }
  }

  /** Las unidades que quedaron dentro de un edificio nuevo salen a la casilla libre más cercana. */
  private pushUnitsOut(b: Building): void {
    for (const u of this.units.values()) {
      if (this.statsOf(u).flies) continue; // los aviones pasan por encima
      const tx = Math.floor(u.x), ty = Math.floor(u.y);
      if (tx < b.tx || ty < b.ty || tx >= b.tx + b.size || ty >= b.ty + b.size) continue;
      const spot = freeTilesAround(this, tx, ty, 1)[0];
      if (spot) {
        u.x = spot.x + 0.5;
        u.y = spot.y + 0.5;
        // Quien caminaba sigue hacia su destino (si el edificio estorba, el movimiento
        // busca otra ruta); quien tenía una tarea deja que su tarea recalcule el camino.
        const dest = u.path[u.path.length - 1];
        u.path = u.state === 'moving' && dest ? [dest] : [];
        if (u.state === 'moving' && u.path.length === 0) u.state = 'idle';
      }
    }
  }

  // ---------- Unidades ----------

  addUnit(type: UnitType, owner: number, x: number, y: number): Unit {
    const u: Unit = {
      id: this.newId(),
      owner,
      type,
      x,
      y,
      hp: unitStats(this.factionOf(owner), type, this.techsOf(owner)).hp,
      state: 'idle',
      path: [],
      task: null,
      carryType: null,
      carryAmount: 0,
      gatherProgress: 0,
      failedPaths: 0,
      cooldown: 0,
      chaseGoal: null,
      repathIn: 0,
      lastStrike: -Infinity,
      momentum: 0,
      passUntil: 0,
      crew: 0,
      speedCap: 0,
      morale: 100,
      routing: 0,
      fx: Math.SQRT1_2,
      fy: Math.SQRT1_2,
      buff: 0,
      buffUntil: 0,
      arriveFace: null,
      kills: 0,
      guard: false,
      hold: false,
      post: null,
      skirmishUntil: 0,
      retreats: [],
      stamina: 100,
      walking: false,
      climb: 0,
      docked: false,
      ready: { inspire: 0, hold: 0 },
      reg: 0,
      amove: null,
      orders: [],
      resume: null,
      down: 0,
      ammo: ammoFor(type),
      wall: false,
      withdrawing: false,
      routs: 0,
      hitFrom: -1,
      hitHeavy: false,
      formation: 'line',
      brace: 0,
      cohesion: 100,
    };
    this.units.set(u.id, u);
    return u;
  }

/** Quién camina ahora (para murallas y puertas). */
  setWalker(u: { owner: number; type: UnitType; x?: number; y?: number; post?: Point | null; hold?: boolean }): void {
    this.walker = u.owner;
    const c = UNIT_DEFS[u.type].category;
    this.walkerFoot = c === 'infantry' || c === 'ranged';
    const wallAt = (p: { x: number; y: number }) => this.inBounds(Math.floor(p.x), Math.floor(p.y)) && this.solid[Math.floor(p.y) * this.size + Math.floor(p.x)] === WALL;
    this.walkerWalls = this.walkerFoot && ((!!u.hold && !!u.post && wallAt(u.post)) || (u.x !== undefined && u.y !== undefined && wallAt({ x: u.x, y: u.y })));
  }

  /** ¿Está sobre una muralla? 1 = propia o aliada, 2 = enemiga trepando, 3 = enemiga ya arriba, 0 = no. */
  onWall(u: { owner: number; x: number; y: number; climb?: number }): 0 | 1 | 2 | 3 {
    const tx = Math.floor(u.x), ty = Math.floor(u.y);
    if (!this.inBounds(tx, ty)) return 0;
    const i = ty * this.size + tx;
    if (this.solid[i] !== WALL) return 0;
    const wall = this.buildings.get(this.occupant[i]);
    if (!wall) return 0;
    if (this.relation(u.owner, wall.owner) === 'ally') return 1;
    return (u.climb ?? 0) > 0 ? 2 : 3;
  }

  /**
   * Las escaleras de una muralla propia o aliada están del lado de adentro de la ciudad: quien la
   * guarnece sube y baja solo por ese lado. Sin esto, los que estaban arriba bajaban por afuera y la
   * ciudad amurallada se vaciaba sin pasar por la puerta. "Adentro" = el lado del Centro Urbano más
   * cercano del dueño de esa muralla. `from` y `to` son índices de casillas vecinas.
   * El enemigo que trepa con escalas (en una batalla) no tiene esta regla.
   */
  wallStepOk(from: number, to: number): boolean {
    const a = this.solid[from] === WALL, b = this.solid[to] === WALL;
    if (a === b) return true;
    const wi = a ? from : to, gi = a ? to : from;
    const wall = this.buildings.get(this.occupant[wi]);
    if (!wall || this.walker === 0 || this.relation(this.walker, wall.owner) !== 'ally') return true;
    const home = this.homeOfWall(wall);
    if (!home) return true;
    const s = this.size;
    const d2 = (i: number) => ((i % s) + 0.5 - home.x) ** 2 + (Math.floor(i / s) + 0.5 - home.y) ** 2;
    return d2(gi) <= d2(wi) + 0.25;
  }

  /** Centro Urbano (terminado) del dueño más cercano a una muralla, recordado hasta que cambien los edificios. */
  private homeOfWall(wall: Building): Point | null {
    if (this.homeCacheVersion !== this.buildingVersion) {
      this.homeCache.clear();
      this.homeCacheVersion = this.buildingVersion;
    }
    let h = this.homeCache.get(wall.id);
    if (h === undefined) {
      h = null;
      let bd = Infinity;
      for (const b of this.buildings.values()) {
        if (b.type !== 'town_center' || b.owner !== wall.owner || b.progress < 1) continue;
        const c = { x: b.tx + b.size / 2, y: b.ty + b.size / 2 };
        const d = (c.x - wall.tx) ** 2 + (c.y - wall.ty) ** 2;
        if (d < bd) [bd, h] = [d, c];
      }
      this.homeCache.set(wall.id, h);
    }
    return h;
  }
  private homeCache = new Map<number, Point | null>();
  private homeCacheVersion = -1;
  /** Sube al poner o sacar un edificio (para recordar cosas que dependen de dónde están). */
  buildingVersion = 0;

  /** ¿Hay una torre de asedio propia o aliada acoplada a este tramo? */
  rampFor(owner: number, i: number): boolean {
    const o = this.ramps.get(i);
    return o !== undefined && this.relation(owner, o) === 'ally';
  }

  /** Altura de una unidad: el suelo más la muralla, si defiende sobre ella. */
  unitHeight(u: { owner: number; x: number; y: number; climb?: number }): number {
    const w = this.onWall(u);
    return this.heightAt(u.x, u.y) + (w === 1 || w === 3 ? WALL_LEVELS : 0);
  }

  /** Recalcular la superficie después de cambiar `levels` (al generar el mapa). */
  updateHeights(): void {
    this.height = new HeightField(this.size, this.levels);
  }

  /** Altura (niveles) de un punto. */
  heightAt(x: number, y: number): number {
    return this.height.at(x, y);
  }

  /** Estadísticas por jugador y tipo, guardadas mientras no cambien sus tecnologías (se piden miles de veces por paso). */
  private statsMemo = new Map<number, { techs: TechMask; faction: FactionId; byType: Map<UnitType, UnitStats> }>();

  statsOf(u: Unit): UnitStats {
    const techs = this.techsOf(u.owner), faction = this.factionOf(u.owner);
    let m = this.statsMemo.get(u.owner);
    if (!m || m.techs !== techs || m.faction !== faction) this.statsMemo.set(u.owner, (m = { techs, faction, byType: new Map() }));
    let s = m.byType.get(u.type);
    if (!s) m.byType.set(u.type, (s = unitStats(faction, u.type, techs)));
    return s;
  }

  /** Tecnologías investigadas por un jugador (máscara). */
  techsOf(playerId: number): TechMask {
    return this.players.get(playerId)?.techs ?? NO_TECHS;
  }

  eraOf(playerId: number): number {
    return this.players.get(playerId)?.era ?? 1;
  }

  /** Etapa de la Edad Media (1 = Alta, 2 = Plena, 3 = Baja). */
  stageOf(playerId: number): number {
    return stageOf(this.techsOf(playerId));
  }

  // ---------- Economía ----------

  /**
   * Población: cada regimiento ocupa un lugar (aunque tenga 6 soldados) hasta que cae el último;
   * trabajadores, máquinas, monjes y el General, lo suyo. `units` cuenta unidades de verdad, para el
   * tope de seguridad de la partida (`unitCap`, ver unitLimit).
   */
  popOf(playerId: number): { pop: number; popCap: number; units: number; unitCap: number } {
    let pop = 0, units = 0;
    const regs = new Set<number>();
    for (const u of this.units.values()) {
      if (u.owner !== playerId) continue;
      units++;
      if (u.reg) {
        if (regs.has(u.reg)) continue;
        regs.add(u.reg);
      }
      pop += UNIT_DEFS[u.type].pop;
    }
    let popCap = 0;
    for (const b of this.buildings.values())
      if (b.owner === playerId && b.progress >= 1) popCap += BUILDING_DEFS[b.type].popProvided;
    return { pop, popCap: Math.min(popCap, POP_CAP_MAX), units, unitCap: unitLimit(this.players.size) };
  }

  /** Registra una entrega de recursos y la suma al jugador. */
  deposit(playerId: number, type: ResourceType, amount: number): void {
    const p = this.players.get(playerId);
    if (!p || amount <= 0) return;
    p.resources[type] += amount;
    p.gathered += amount;
    p.deposits.push({ tick: this.tick, type, amount });
  }

  /** Recursos entregados en los últimos 60 segundos (descarta las entregas más viejas). */
  perMinute(playerId: number): Resources {
    const out: Resources = { food: 0, wood: 0, stone: 0, metal: 0 };
    const p = this.players.get(playerId);
    if (!p) return out;
    const oldest = this.tick - 60 * TICK_RATE;
    while (p.deposits.length > 0 && p.deposits[0].tick <= oldest) p.deposits.shift();
    for (const d of p.deposits) out[d.type] += d.amount;
    return out;
  }

  /** ¿Tiene el rectángulo alguna casilla libre alrededor? (p. ej. un árbol del borde del bosque) */
  isExposed(tx: number, ty: number, size = 1): boolean {
    for (let y = ty - 1; y <= ty + size; y++)
      for (let x = tx - 1; x <= tx + size; x++) {
        const inside = x >= tx && x < tx + size && y >= ty && y < ty + size;
        if (!inside && this.isWalkable(x, y)) return true;
      }
    return false;
  }
}

/** Distancia desde un punto hasta el rectángulo de un edificio (0 si está dentro). */
export function distanceToRect(x: number, y: number, tx: number, ty: number, size: number): number {
  const dx = Math.max(tx - x, 0, x - (tx + size));
  const dy = Math.max(ty - y, 0, y - (ty + size));
  return Math.hypot(dx, dy);
}

/**
 * Las `count` casillas transitables más cercanas a (cx, cy), en orden de distancia.
 * `accept` permite filtrar más (p. ej. solo casillas alcanzables).
 */
export function freeTilesAround(
  world: World,
  cx: number,
  cy: number,
  count: number,
  accept: (x: number, y: number) => boolean = () => true,
): Point[] {
  const out: Point[] = [];
  for (let r = 0; r < 30 && out.length < count; r++) {
    const ring: Point[] = [];
    for (let y = cy - r; y <= cy + r; y++)
      for (let x = cx - r; x <= cx + r; x++)
        if (Math.max(Math.abs(x - cx), Math.abs(y - cy)) === r && world.isWalkable(x, y) && accept(x, y))
          ring.push({ x, y });
    ring.sort((a, b) => Math.hypot(a.x - cx, a.y - cy) - Math.hypot(b.x - cx, b.y - cy));
    for (const p of ring) if (out.length < count) out.push(p);
  }
  return out;
}
