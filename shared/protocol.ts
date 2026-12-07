// Protocolo cliente <-> servidor: mensajes JSON por WebSocket.
// El servidor es autoritativo: el cliente solo envía INTENCIONES (órdenes) y
// dibuja lo que el servidor le cuenta. Nunca decide recursos, vida ni resultados.

import {
  ABILITY_IDS,
  BUILDING_DEFS,
  CHAT_MAX,
  DIPLO_ACTIONS,
  FACTIONS,
  PLAYER_COLORS,
  TECH_DEFS,
  TRADE_RESOURCES,
  UNIT_DEFS,
  type AbilityId,
  type BuildingType,
  type DiploAction,
  type FactionId,
  type NodeType,
  type ResourceType,
  type Resources,
  type TechId,
  type TradeResource,
  type UnitType,
} from './data.ts';
import type { BuildingTuple, EventTuple, UnitTuple } from './codec.ts';
import { QUIZ_LIMITS, type QuizQuestion } from './lessons.ts';

// ---------- Vistas (lo que el cliente puede saber) ----------

export type UnitState =
  | 'idle'
  | 'moving'
  | 'toResource'
  | 'gathering'
  | 'returning'
  | 'toBuild'
  | 'building'
  | 'attacking';

export interface UnitView {
  id: number;
  owner: number;
  type: UnitType;
  x: number; // posición en casillas (float, centro de la unidad)
  y: number;
  hp: number;
  state: UnitState;
  /** 1 si está caminando (para animar). */
  walk?: 1;
  /** Recurso que está recolectando (tarea actual), si tiene una. */
  task?: ResourceType;
  carryType?: ResourceType;
  carryAmount?: number;
  /** Objetivo de ataque o de construcción. */
  targetId?: number;
  /** Cuadrilla: trabajadores que recogen lo mismo cerca (contándolo), si son 2 o más. */
  crew?: number;
  /** Moral (0–100, de a 10) si no está completa; solo soldados. */
  morale?: number;
  /** 1 si huye (desbandada). */
  rout?: 1;
  /** Efecto de una habilidad del General: 1 = Inspire, 2 = Hold the Line. */
  buff?: 1 | 2;
  /** Solo el General: segundos que faltan para poder usar Inspire y Hold the Line. */
  cd?: [number, number];
  /** Rango de veteranía (1 a 3) y modo guardia. */
  rank?: number;
  guard?: 1;
  /** Aguante (0–100, de a 5) si no está completo. */
  st?: number;
  /** Trepando una muralla con escalas; torre de asedio acoplada. */
  cl?: 1;
  dk?: 1;
  /** Hacia dónde mira según el servidor: 0–7 (octantes, 0 = +x, en sentido de +y). */
  fc?: number;
  /** Paso del servidor en que dio su último golpe (si fue hace poco): para animar el impacto a tiempo. */
  sk?: number;
  /** Regimiento (Total War): los soldados con el mismo número se seleccionan y mandan juntos. */
  rg?: number;
  /** Munición que le queda (0–100 %), solo soldados a distancia con munición limitada. */
  am?: number;
  /** 1 = derribado por una carga (en el suelo un momento). */
  dn?: 1;
  /** 1 = en muro de escudos. */
  sw?: 1;
  /** 1 = destrozado (huyó varias veces: solo se reagrupa en su ciudad). */
  sh?: 1;
  /** Battle Engine 2.0 — cohesion 0–100 in steps of 10 (absent = 100: in perfect order). */
  co?: number;
  /** Battle Engine 2.0 — tactical flags (TACTICAL_FLAGS in shared/tactics.ts: braced, disrupted, exhausted, charging). */
  tf?: number;
  /** Battle Engine 2.0 — formation the regiment keeps (absent = 'line'). */
  fm?: Formation;
  /** Solo en el cliente: velocidad real (casillas/s), para animar el paso. */
  sp?: number;
  /** Solo en el cliente: destello al recibir un golpe (1 = recién golpeado … 0). */
  hf?: number;
  /** Solo en el cliente: cuándo llegó la confirmación del último golpe (ms) y la espera real entre golpes (ms). */
  ha?: number;
  cool?: number;
}

export interface NodeView {
  id: number;
  type: NodeType;
  tx: number;
  ty: number;
  amount: number;
}

/** En la cola: una unidad o una tecnología. */
export interface QueueItemView {
  unit?: UnitType;
  tech?: TechId;
  progress: number; // 0..1, solo avanza el primero
}

export interface BuildingView {
  id: number;
  owner: number;
  type: BuildingType;
  tx: number; // casilla superior izquierda
  ty: number;
  hp: number;
  /** 0..1 mientras está en construcción; 1 = terminado. */
  progress: number;
  /** Campos de trabajo (granja, cantera, mina): recurso que les queda. */
  stock?: number;
  /** Solo para el dueño: cola de producción, punto de reunión y si falta población. */
  queue?: QueueItemView[];
  rally?: { x: number; y: number };
  needsHouses?: 1;
}

export interface PlayerView {
  id: number;
  name: string;
  color: string;
  faction: FactionId;
  connected: boolean;
}

/** Resumen económico: solo lo recibe el dueño (y el profesor). */
export interface EconomyView {
  resources: Resources;
  pop: number;
  popCap: number;
  /** Unidades de verdad (un regimiento cuenta todos sus soldados) y el tope de la partida por jugador. */
  units?: number;
  unitCap?: number;
  /** Trabajadores por tarea. 'idle' = sin nada que hacer. */
  workers: Record<ResourceType | 'idle' | 'other', number>;
  /** Recurso entregado en el último minuto. */
  perMinute: Resources;
}

/** Cosas que pasaron en este paso (para efectos visuales). */
export type GameEvent =
  /** s: 0 flecha, 1 bala, 2 proyectil de cañón. */
  /** ms = tiempo de vuelo (proyectiles que vuelan: el daño llega al caer). */
  | { k: 'shot'; x1: number; y1: number; x2: number; y2: number; s?: number; ms?: number }
  /** c: 1 = golpe de carga (más grande). */
  /** c = carga; fl = flanco (1) o espalda (2); b = el escudo paró el tiro. */
  | { k: 'hit'; x: number; y: number; c?: 1; fl?: 1 | 2; b?: 1 }
  /**
   * d = hacia dónde iba el golpe mortal (0–15, sectores de 22,5° en el plano del mapa);
   * h = golpe brutal (carga, jinete, máquina): el caído sale despedido.
   */
  | { k: 'death'; x: number; y: number; d?: number; h?: 1 }
  /** Entrega con bonificación de cuadrilla: o = dueño, r = recurso (índice), n = cantidad. */
  | { k: 'gain'; x: number; y: number; o: number; r: number; n: number }
  | { k: 'destroyed'; x: number; y: number; size: number }
  /** Una unidad subió de rango (veteranía). */
  | { k: 'rank'; x: number; y: number; r: number }
  /** Un General usó una habilidad (a: 1 Inspire, 2 Hold the Line; r: radio). */
  | { k: 'ability'; x: number; y: number; a: 1 | 2; r: number };

export interface MapView {
  size: number;
  /** Casillas comprimidas por tramos: [valor, cantidad, valor, cantidad, …] fila por fila. */
  tilesRle: number[];
  /** Niveles de altura (colinas), comprimidos igual que las casillas. */
  levelsRle?: number[];
  /** Casillas ya exploradas por este jugador (con niebla de guerra). */
  exploredRle?: number[];
}

// ---------- Salas (lobby) ----------

export type MapSize = 'small' | 'normal' | 'large';

/** Opciones que el profesor elige al crear la partida. */
export interface RoomSettings {
  maxPlayers: number; // 1..16
  mapSize: MapSize;
  /** Duración máxima en minutos (0 = sin límite). */
  durationMin: number;
  /** 'free' = alianzas y guerras pueden cambiar en la partida; 'locked' = los equipos no cambian. */
  diplomacy: 'free' | 'locked';
  /** Chat entre jugadores (el profesor puede apagarlo). */
  chat: boolean;
  /** Defaults to true when absent, including older room settings. */
  allowLateJoin?: boolean;
  /** Modo pruebas: la clave de recursos (ver TEST_KEY en room.ts) funciona para todos. */
  testMode?: boolean;
  /** Niebla de guerra: cada uno ve solo lo que ven sus tropas y las de sus aliados. */
  fog: boolean;
  /**
   * @deprecated Battle Engine 2.0 removed the automatic tactical pause: battles run in real time.
   * Old configs may still send it; the server accepts and ignores it (never stored, never applied).
   */
  battlePause?: number;
  /**
   * Última era de la partida: 2 = la Edad Media (por defecto, donde está la jugabilidad de Total War);
   * 4 = también la Industrial y la Moderna.
   */
  maxEra?: 2 | 4;
  /**
   * Preguntas para avanzar de era: 'off' = no hay; 'history' = las del juego (historia);
   * 'custom' = las que escribió el profesor (`questions`).
   */
  quiz?: QuizMode;
  questions?: QuizQuestion[];
}

export type QuizMode = 'off' | 'history' | 'custom';

/** Nivel del rival de la computadora. */
export type BotLevel = 'easy' | 'normal';
export const BOT_LEVELS: readonly BotLevel[] = ['easy', 'normal'];

export type RoomPhase = 'lobby' | 'playing' | 'ended';

export interface MemberView {
  id: number;
  name: string;
  color: string;
  faction: FactionId;
  connected: boolean;
  /** Equipo asignado por el profesor (0 = sin equipo). */
  team: number;
  /** Rival de la computadora (y su nivel). */
  bot?: BotLevel;
}

export interface RoomView {
  code: string;
  phase: RoomPhase;
  paused: boolean;
  settings: RoomSettings;
  members: MemberView[];
  slotsAvailable?: number;
}

/** Resumen de una sala para la lista del profesor. */
export interface RoomSummary {
  code: string;
  phase: RoomPhase;
  paused: boolean;
  players: number;
  connected: number;
  settings: RoomSettings;
}

/** Resultado de cada jugador al terminar. */
export interface PlayerSummary {
  id: number;
  /** Gloria, ciudades tomadas y si cayó su imperio. */
  glory: number;
  conquered: number;
  defeated: boolean;
  name: string;
  color: string;
  faction: FactionId;
  gathered: number;
  units: number;
  buildings: number;
  kills: number;
  era: number;
  /** Unidades perdidas en toda la partida. */
  lost?: number;
}

/** Foto de un imperio en un momento de la partida (para los gráficos del final). */
export interface HistoryPoint {
  /** Recursos juntados en total. */
  eco: number;
  /** Valor del ejército vivo (suma de lo que costaron sus soldados). */
  army: number;
  workers: number;
  kills: number;
  /** Soldados y trabajadores perdidos en total. */
  lost: number;
  era: number;
}
export interface HistorySample {
  /** Segundos de partida. */
  t: number;
  p: Record<number, HistoryPoint>;
}
/** Qué tipo de suceso es (para marcarlo en los gráficos y la crónica). */
export type ChronicleKind = 'alliance' | 'peace' | 'break' | 'betrayal' | 'war' | 'warStart' | 'battle' | 'battleEnd' | 'conquest' | 'era' | 'fall' | 'other';
export interface ChronicleEntry {
  t: number;
  k: ChronicleKind;
  text: string;
}

// ---------- Cliente -> Servidor ----------

/** Ejército en marcha forzada hacia una ciudad enemiga (o de vuelta a casa). */
export interface MarchView {
  id: number;
  owner: number;
  /** Ciudad (jugador) a la que marcha; en la vuelta, la propia. */
  target: number;
  /** Cantidad de soldados. */
  n: number;
  /** Segundos que faltan para llegar. */
  left: number;
  home: boolean;
}

/** Batalla en curso por una ciudad. a = atacante, d = defensor. */
export interface BattleView {
  /** 1 si es un asedio (ciudad con murallas). */
  siege?: 1;
  id: number;
  a: number;
  d: number;
  /** Centro y radio del campo de batalla (casillas). */
  x: number;
  y: number;
  r: number;
  /** Segundos que le quedan al atacante para tomar la ciudad. */
  left: number;
  /** Fuerza (vida total de los soldados) ahora y la mayor que tuvo cada bando. */
  as: number;
  ds: number;
  a0: number;
  d0: number;
  /** Soldados caídos de cada bando. */
  al: number;
  dl: number;
}

/** Cómo terminó una batalla. */
export type BattleEnd = 'repelled' | 'fallen' | 'time' | 'retreat';

export interface BattleResultView {
  id: number;
  a: number;
  d: number;
  winner: number;
  end: BattleEnd;
  al: number;
  dl: number;
  /** Edificios del defensor destruidos. */
  buildings: number;
  /** Botín que se llevó el atacante (si la ciudad cayó). */
  loot: Partial<Record<ResourceType, number>>;
}

/** Formaciones para mover grupos. */
export const FORMATIONS = ['line', 'column', 'loose'] as const;
/** Frente dibujado arrastrando el clic derecho: hacia dónde mira (vector unitario) y ancho en casillas. */
export interface FrontLine {
  fx: number;
  fy: number;
  width: number;
}

export type Formation = (typeof FORMATIONS)[number];

export type Command =
  /** formation: 'line' = filas (infantería adelante, a distancia detrás, caballería a los lados), 'column' = columna angosta, 'loose' = grupo suelto. */
  | {
      kind: 'move';
      unitIds: number[];
      x: number;
      y: number;
      formation?: Formation;
      front?: FrontLine;
      /** true = los soldados caminan (si falta, corren). */
      walk?: boolean;
      /** true = atacar-moviendo: pelean con lo que encuentren en el camino y siguen. */
      amove?: boolean;
      /** true = se agrega a la cola (Shift): se cumple después de lo que estén haciendo. */
      queue?: boolean;
    }
  /** Marcha forzada de los soldados elegidos hacia la ciudad del jugador `target`. */
  | { kind: 'march'; unitIds: number[]; target: number }
  | { kind: 'ability'; unitIds: number[]; ability: AbilityId }
  | { kind: 'stance'; unitIds: number[]; guard: boolean }
  /** Muro de escudos (solo la infantería con escudo). */
  | { kind: 'shieldwall'; unitIds: number[]; on: boolean }
  /** El atacante se retira de una batalla: sus soldados vuelven a casa. */
  | { kind: 'retreat'; battleId: number }
  | { kind: 'stop'; unitIds: number[] }
  /** Recolectar de un recurso del mapa o de una granja propia. */
  | { kind: 'gather'; unitIds: number[]; targetId: number }
  /** Colocar un edificio nuevo y mandar a construirlo. */
  | { kind: 'build'; unitIds: number[]; building: BuildingType; tx: number; ty: number }
  /** Muralla larga de una sola orden: de (x0, y0) a (x1, y1). */
  | { kind: 'wall'; unitIds: number[]; x0: number; y0: number; x1: number; y1: number }
  /** Ayudar a construir o reparar un edificio propio. */
  | { kind: 'construct'; unitIds: number[]; targetId: number }
  | { kind: 'attack'; unitIds: number[]; targetId: number }
  | { kind: 'train'; buildingId: number; unit: UnitType }
  /** Comprar (buy) o vender un lote de un recurso en el Mercado propio. */
  | { kind: 'trade'; buildingId: number; resource: TradeResource; buy: boolean }
  /** Investigar una tecnología (o avanzar de era). */
  | { kind: 'research'; buildingId: number; tech: TechId }
  | { kind: 'cancelTrain'; buildingId: number; index: number }
  | { kind: 'rally'; buildingId: number; x: number; y: number }
  /** Eliminar unidades o edificios propios. */
  | { kind: 'delete'; ids: number[] }
  /** Diplomacia con otro jugador (proponer alianza, declarar guerra…). */
  | { kind: 'diplo'; action: DiploAction; target: number };

export type ClientMessage =
  // Estudiante
  | { t: 'roomLookup'; code: string }
  | { t: 'join'; code: string; name: string; token?: string; faction?: FactionId }
  | { t: 'leave' }
  | { t: 'choose'; faction?: FactionId; color?: string }
  | { t: 'cmd'; cmd: Command }
  // Profesor
  | { t: 'teacher'; pin?: string }
  | { t: 'createRoom'; settings: RoomSettings }
  | { t: 'setSettings'; code: string; settings: RoomSettings }
  | { t: 'setLateJoin'; code: string; on: boolean }
  | { t: 'kick'; code: string; memberId: number }
  /** `pin`: el profesor probando como estudiante en otro computador (inicia desde la sala de espera). */
  | { t: 'start'; code: string; pin?: string }
  | { t: 'pause'; code: string; paused: boolean }
  | { t: 'end'; code: string }
  | { t: 'closeRoom'; code: string }
  | { t: 'watch'; code: string }
  | { t: 'unwatch' }
  | { t: 'setTeam'; code: string; memberId: number; team: number }
  /** Agregar un rival de la computadora en la sala de espera (profesor, o quien está en el computador del servidor). */
  | { t: 'addBot'; code: string; level: BotLevel; pin?: string }
  | { t: 'chat'; text: string; to: 'all' | 'allies' }
  /** Respuesta a la pregunta para avanzar de era. */
  | { t: 'quizAnswer'; id: number; choice: number }
  /** Medir la conexión (el servidor contesta con un pong). */
  | { t: 'ping'; n: number }
  /** Profesor (en el computador del servidor): abrir o cerrar el modo online (túnel de Cloudflare). */
  | { t: 'tunnel'; on: boolean };

// ---------- Servidor -> Cliente ----------

/**
 * Cambios desde el último mensaje a ESTE cliente (el primero trae todo).
 * Solo van los campos que cambiaron; todos son opcionales.
 */
/** Colina Sagrada: centro, radio, quién la tiene, si está disputada, segundos para ganar y los que más la tuvieron. */
export interface HillView {
  x: number;
  y: number;
  r: number;
  holder: number;
  contested: 0 | 1;
  need: number;
  held: [number, number][];
}

/** Victoria: la Colina Sagrada (si el mapa la tiene) y los imperios caídos. */
/** Modo online (túnel rápido de Cloudflare abierto desde el panel del profesor). */
export interface TunnelView {
  state: 'off' | 'starting' | 'on' | 'missing' | 'error';
  url?: string;
  message?: string;
}

export interface VictoryView {
  hill?: HillView;
  /** Maravillas terminadas: [dueño, segundos que le faltan para ganar]. */
  wonders?: [number, number][];
  defeated: number[];
}

export interface DeltaMessage {
  t: 'd';
  /** Colina Sagrada e imperios caídos (cuando cambian). */
  vic?: VictoryView;
  k: number; // paso de simulación
  /** Unidades nuevas o con cambios además de la posición (tupla completa). */
  u?: UnitTuple[];
  /** Unidades que solo se movieron: [id, x, y, id, x, y, …] en centésimas. */
  p?: number[];
  /** Unidades que desaparecieron. */
  ur?: number[];
  b?: BuildingTuple[];
  br?: number[];
  /** Recursos del mapa que cambiaron: [id, cantidad, id, cantidad, …]. */
  n?: number[];
  nr?: number[];
  e?: EventTuple[];
  eco?: EconomyView;
  /** Profesor: economía de todos los jugadores. */
  ecoAll?: Record<number, EconomyView>;
  no?: string[];
  /** Reloj: [segundos transcurridos, límite en segundos (0 = sin límite)]. */
  clk?: [number, number];
  /** Diplomacia (solo cuando cambia, o cada segundo si hay plazos corriendo). */
  dip?: DiploView;
  /** Era y tecnologías de cada jugador: [id, era, máscara (hexadecimal), …] (cuando cambian). */
  pt?: (number | string)[];
  /** Precios del Mercado [comida, madera, piedra] (cuando cambian). */
  mk?: number[];
  /** Guerra: marchas propias o contra uno, y batallas en curso (cuando cambian y cada segundo). */
  war?: { m: MarchView[]; b: BattleView[] };
  /** Batallas que terminaron (para mostrar el resultado). */
  res?: BattleResultView[];
}

export type ServerMessage =
  | { t: 'error'; message: string; reason?: 'invalidSession' | 'sessionReplaced' }
  | { t: 'roomLookupResult'; code: string; phase: RoomPhase | 'missing'; allowLateJoin?: boolean }
  | { t: 'lateJoinNotice'; code: string; message: string }
  /**
   * El estudiante entró a una sala. Guarda el token para poder volver.
   * `host`: está en el computador del servidor (el del profesor) y puede iniciar la partida.
   */
  | { t: 'joined'; code: string; token: string; memberId: number; host: boolean }
  | { t: 'room'; room: RoomView }
  | { t: 'kicked'; message: string }
  /** Respuesta al profesor: salas existentes y direcciones para los estudiantes. */
  | { t: 'teacherOk'; rooms: RoomSummary[]; urls: string[] }
  /** Estado del modo online y las direcciones para los estudiantes (cambian al abrirlo o cerrarlo). */
  | ({ t: 'tunnel'; urls: string[]; canToggle: boolean } & TunnelView)
  | { t: 'rooms'; rooms: RoomSummary[] }
  | {
      t: 'welcome';
      you: number; // 0 = observador (profesor)
      map: MapView;
      players: PlayerView[];
      /** Recursos del mapa: [id, tipo, tx, ty, cantidad, …] */
      nodes: number[];
      settings: RoomSettings;
    }
  | { t: 'players'; players: PlayerView[] }
  | DeltaMessage
  | { t: 'paused'; paused: boolean; /** @deprecated never sent since the automatic battle pause was removed. */ secs?: number; /** @deprecated never sent (see secs). */ battle?: 1 }
  /** Respuesta a un ping: `ms` = cuánto tarda el servidor en cada paso de esta partida (promedio). */
  | { t: 'pong'; n: number; ms: number; mx?: number }
  /** Pregunta para avanzar de era (las opciones ya vienen mezcladas). */
  | { t: 'quiz'; id: number; era: number; stage?: number; q: string; options: string[] }
  /** Resultado: si acertó, el avance empieza; si no, puede volver a intentar en `wait` segundos. */
  | { t: 'quizResult'; ok: boolean; answer: string; fact?: string; wait?: number }
  | { t: 'ended'; reason: string; summary: PlayerSummary[]; winners: number[]; history?: HistorySample[]; chronicle?: ChronicleEntry[] }
  | { t: 'chat'; from: number; name: string; color: string; text: string; to: 'all' | 'allies' };

/**
 * Estado diplomático (público: todos ven quién está con quién).
 * r: [a, b, relación] por cada par (0 guerra, 1 paz, 2 aliados)
 * p: propuestas que ve este jugador [de, para, tipo (0 alianza, 1 paz), segundos restantes]
 * w: guerras declaradas que aún no empiezan [de, para, segundos restantes]
 */
export interface DiploView {
  r: number[];
  p: number[];
  w: number[];
  /** true = los equipos no pueden cambiar. */
  locked: boolean;
}

// ---------- Validación de mensajes entrantes ----------

/** Máximo de unidades en una sola orden (evita mensajes abusivos). */
export const MAX_UNITS_PER_COMMAND = 200;
export const MAX_NAME_LENGTH = 20;
export const CODE_LENGTH = 4;
/** Letras de los códigos de sala: sin las que se confunden (O/0, I/1, L). */
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ';

function isId(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v > 0 && v < 2 ** 31;
}
function isCoord(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 100_000;
}
function isTile(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && Math.abs(v) < 100_000;
}
function isIdList(v: unknown): v is number[] {
  return Array.isArray(v) && v.length > 0 && v.length <= MAX_UNITS_PER_COMMAND && v.every(isId);
}
function isKey<T extends object>(obj: T, v: unknown): v is keyof T {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(obj, v);
}
function isCode(v: unknown): v is string {
  return typeof v === 'string' && v.length === CODE_LENGTH && [...v].every((c) => CODE_ALPHABET.includes(c));
}

/** Nombre limpio: sin caracteres de control, espacios recortados, largo máximo. */
export function cleanName(v: unknown): string {
  return cleanText(v, MAX_NAME_LENGTH);
}

/** Texto limpio: sin caracteres de control ni < >, espacios recortados, largo máximo. */
export function cleanText(v: unknown, max: number): string {
  if (typeof v !== 'string') return '';
  return v
    .replace(/[\u0000-\u001f\u007f<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function parseSettings(v: unknown): RoomSettings | null {
  if (typeof v !== 'object' || v === null) return null;
  const s = v as Record<string, unknown>;
  if (!Number.isInteger(s.maxPlayers) || (s.maxPlayers as number) < 1 || (s.maxPlayers as number) > 16) return null;
  if (s.mapSize !== 'small' && s.mapSize !== 'normal' && s.mapSize !== 'large') return null;
  if (!Number.isInteger(s.durationMin) || (s.durationMin as number) < 0 || (s.durationMin as number) > 240) return null;
  if (s.diplomacy !== undefined && s.diplomacy !== 'free' && s.diplomacy !== 'locked') return null;
  if (s.chat !== undefined && typeof s.chat !== 'boolean') return null;
  if (s.allowLateJoin !== undefined && typeof s.allowLateJoin !== 'boolean') return null;
  if (s.fog !== undefined && typeof s.fog !== 'boolean') return null;
  if (s.testMode !== undefined && typeof s.testMode !== 'boolean') return null;
  // `battlePause` (legacy tactical pause) is deliberately not validated: any old value is ignored.
  if (s.maxEra !== undefined && s.maxEra !== 2 && s.maxEra !== 4) return null;
  if (s.quiz !== undefined && s.quiz !== 'off' && s.quiz !== 'history' && s.quiz !== 'custom') return null;
  let questions: QuizQuestion[] | undefined;
  if (s.questions !== undefined) {
    if (!Array.isArray(s.questions) || s.questions.length > QUIZ_LIMITS.questions) return null;
    questions = [];
    for (const q of s.questions as unknown[]) {
      const o = q as { q?: unknown; a?: unknown };
      if (typeof o !== 'object' || o === null || typeof o.q !== 'string' || !Array.isArray(o.a)) return null;
      const a = (o.a as unknown[]).filter((x): x is string => typeof x === 'string').map((x) => x.trim().slice(0, QUIZ_LIMITS.a)).filter(Boolean);
      const text = o.q.trim().slice(0, QUIZ_LIMITS.q);
      if (!text || a.length < 2 || a.length > 4) return null;
      questions.push({ q: text, a });
    }
  }
  return {
    maxPlayers: s.maxPlayers as number,
    mapSize: s.mapSize,
    durationMin: s.durationMin as number,
    diplomacy: (s.diplomacy as RoomSettings['diplomacy'] | undefined) ?? 'free',
    chat: (s.chat as boolean | undefined) ?? true,
    fog: (s.fog as boolean | undefined) ?? true,
    maxEra: (s.maxEra as 2 | 4 | undefined) ?? 2,
    quiz: (s.quiz as QuizMode | undefined) ?? 'history',
    ...(s.testMode === true ? { testMode: true } : {}),
    ...(typeof s.allowLateJoin === 'boolean' ? { allowLateJoin: s.allowLateJoin } : {}),
    ...(questions?.length ? { questions } : {}),
  };
}

/**
 * Convierte texto recibido en un ClientMessage válido, o null si es inválido.
 * Solo valida la FORMA; los permisos (¿es tu unidad?, ¿eres el profesor?) los
 * comprueba el servidor.
 */
export function parseClientMessage(raw: string): ClientMessage | null {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof data !== 'object' || data === null) return null;
  const m = data as Record<string, unknown>;
  switch (m.t) {
    case 'cmd': {
      if (typeof m.cmd !== 'object' || m.cmd === null) return null;
      const cmd = parseCommand(m.cmd as Record<string, unknown>);
      return cmd ? { t: 'cmd', cmd } : null;
    }
    case 'join': {
      const name = cleanName(m.name);
      if (!isCode(m.code) || !name) return null;
      const { token, faction } = m;
      if (token !== undefined && (typeof token !== 'string' || !/^[0-9a-f]{32}$/.test(token))) return null;
      if (faction !== undefined && !isKey(FACTIONS, faction)) return null;
      return { t: 'join', code: m.code, name, ...(token !== undefined ? { token } : {}), ...(faction !== undefined ? { faction } : {}) };
    }
    case 'roomLookup':
      return isCode(m.code) ? { t: 'roomLookup', code: m.code } : null;
    case 'setLateJoin':
      return isCode(m.code) && typeof m.on === 'boolean' ? { t: 'setLateJoin', code: m.code, on: m.on } : null;
    case 'leave':
      return { t: 'leave' };
    case 'unwatch':
      return { t: 'unwatch' };
    case 'tunnel':
      return typeof m.on === 'boolean' ? { t: 'tunnel', on: m.on } : null;
    case 'setTeam':
      return isCode(m.code) && isId(m.memberId) && Number.isInteger(m.team) && (m.team as number) >= 0 && (m.team as number) <= 8
        ? { t: 'setTeam', code: m.code, memberId: m.memberId, team: m.team as number }
        : null;
    case 'ping':
      return isId(m.n) ? { t: 'ping', n: m.n } : null;
    case 'quizAnswer':
      return isId(m.id) && Number.isInteger(m.choice) && (m.choice as number) >= 0 && (m.choice as number) < 4
        ? { t: 'quizAnswer', id: m.id, choice: m.choice as number }
        : null;
    case 'chat': {
      const text = cleanText(m.text, CHAT_MAX);
      if (!text || (m.to !== 'all' && m.to !== 'allies')) return null;
      return { t: 'chat', text, to: m.to };
    }
    case 'choose': {
      const out: ClientMessage = { t: 'choose' };
      if (m.faction !== undefined) {
        if (!isKey(FACTIONS, m.faction)) return null;
        out.faction = m.faction;
      }
      if (m.color !== undefined) {
        if (typeof m.color !== 'string' || !PLAYER_COLORS.includes(m.color)) return null;
        out.color = m.color;
      }
      return out;
    }
    case 'teacher':
      return typeof m.pin === 'string' && m.pin.length <= 12 ? { t: 'teacher', pin: m.pin } : { t: 'teacher' };
    case 'createRoom': {
      const settings = parseSettings(m.settings);
      return settings ? { t: 'createRoom', settings } : null;
    }
    case 'setSettings': {
      const settings = parseSettings(m.settings);
      return settings && isCode(m.code) ? { t: 'setSettings', code: m.code, settings } : null;
    }
    case 'kick':
      return isCode(m.code) && isId(m.memberId) ? { t: 'kick', code: m.code, memberId: m.memberId } : null;
    case 'pause':
      return isCode(m.code) && typeof m.paused === 'boolean' ? { t: 'pause', code: m.code, paused: m.paused } : null;
    case 'start':
      if (!isCode(m.code)) return null;
      return typeof m.pin === 'string' && m.pin.length <= 12 ? { t: 'start', code: m.code, pin: m.pin } : { t: 'start', code: m.code };
    case 'addBot':
      if (!isCode(m.code) || !(BOT_LEVELS as readonly unknown[]).includes(m.level)) return null;
      return typeof m.pin === 'string' && m.pin.length <= 12
        ? { t: 'addBot', code: m.code, level: m.level as BotLevel, pin: m.pin }
        : { t: 'addBot', code: m.code, level: m.level as BotLevel };
    case 'end':
    case 'closeRoom':
    case 'watch':
      return isCode(m.code) ? { t: m.t, code: m.code } : null;
    default:
      return null;
  }
}

function parseCommand(c: Record<string, unknown>): Command | null {
  // Órdenes sobre un edificio (no llevan lista de unidades).
  switch (c.kind) {
    case 'train':
      return isId(c.buildingId) && isKey(UNIT_DEFS, c.unit) ? { kind: 'train', buildingId: c.buildingId, unit: c.unit } : null;
    case 'trade':
      return isId(c.buildingId) && typeof c.resource === 'string' && (TRADE_RESOURCES as readonly string[]).includes(c.resource) && typeof c.buy === 'boolean'
        ? { kind: 'trade', buildingId: c.buildingId, resource: c.resource as TradeResource, buy: c.buy }
        : null;
    case 'research':
      return isId(c.buildingId) && isKey(TECH_DEFS, c.tech) ? { kind: 'research', buildingId: c.buildingId, tech: c.tech } : null;
    case 'cancelTrain':
      return isId(c.buildingId) && isTile(c.index) && c.index >= 0
        ? { kind: 'cancelTrain', buildingId: c.buildingId, index: c.index }
        : null;
    case 'rally':
      return isId(c.buildingId) && isCoord(c.x) && isCoord(c.y) ? { kind: 'rally', buildingId: c.buildingId, x: c.x, y: c.y } : null;
    case 'delete':
      return isIdList(c.ids) ? { kind: 'delete', ids: [...new Set(c.ids)] } : null;
    case 'retreat':
      return isId(c.battleId) ? { kind: 'retreat', battleId: c.battleId } : null;
    case 'diplo':
      return typeof c.action === 'string' && (DIPLO_ACTIONS as readonly string[]).includes(c.action) && isId(c.target)
        ? { kind: 'diplo', action: c.action as DiploAction, target: c.target }
        : null;
  }
  // Órdenes sobre unidades.
  if (!isIdList(c.unitIds)) return null;
  const unitIds = [...new Set(c.unitIds)];
  switch (c.kind) {
    case 'move':
      if (!isCoord(c.x) || !isCoord(c.y)) return null;
      {
        const m: Extract<Command, { kind: 'move' }> = (FORMATIONS as readonly unknown[]).includes(c.formation)
          ? { kind: 'move', unitIds, x: c.x, y: c.y, formation: c.formation as Formation }
          : { kind: 'move', unitIds, x: c.x, y: c.y };
        if (c.walk === true) m.walk = true;
        if (c.amove === true) m.amove = true;
        if (c.queue === true) m.queue = true;
        const f = c.front as Record<string, unknown> | undefined;
        if (f && typeof f === 'object' && isCoord(f.fx) && isCoord(f.fy) && isCoord(f.width)) {
          const len = Math.hypot(f.fx, f.fy);
          if (len > 0.1 && f.width >= 0 && f.width <= 60) m.front = { fx: f.fx / len, fy: f.fy / len, width: f.width };
        }
        return m;
      }
    case 'stop':
      return { kind: 'stop', unitIds };
    case 'march':
      return isId(c.target) ? { kind: 'march', unitIds, target: c.target } : null;
    case 'stance':
      return typeof c.guard === 'boolean' ? { kind: 'stance', unitIds, guard: c.guard } : null;
    case 'shieldwall':
      return typeof c.on === 'boolean' ? { kind: 'shieldwall', unitIds, on: c.on } : null;
    case 'ability':
      return (ABILITY_IDS as readonly unknown[]).includes(c.ability) ? { kind: 'ability', unitIds, ability: c.ability as AbilityId } : null;
    case 'gather':
    case 'construct':
    case 'attack':
      return isId(c.targetId) ? { kind: c.kind, unitIds, targetId: c.targetId } : null;
    case 'wall':
      return isTile(c.x0) && isTile(c.y0) && isTile(c.x1) && isTile(c.y1)
        ? { kind: 'wall', unitIds, x0: c.x0, y0: c.y0, x1: c.x1, y1: c.y1 }
        : null;
    case 'build':
      return isKey(BUILDING_DEFS, c.building) && isTile(c.tx) && isTile(c.ty)
        ? { kind: 'build', unitIds, building: c.building, tx: c.tx, ty: c.ty }
        : null;
    default:
      return null;
  }
}

// ---------- Utilidades del mapa ----------

/** Comprime las casillas por tramos iguales (el mapa ocupa ~50 veces menos). */
export function encodeTiles(tiles: ArrayLike<number>): number[] {
  const out: number[] = [];
  for (let i = 0; i < tiles.length; ) {
    let j = i;
    while (j < tiles.length && tiles[j] === tiles[i]) j++;
    out.push(tiles[i], j - i);
    i = j;
  }
  return out;
}

export function decodeTiles(rle: number[], size: number): Uint8Array {
  const out = new Uint8Array(size * size);
  let k = 0;
  for (let i = 0; i + 1 < rle.length; i += 2) {
    out.fill(rle[i], k, Math.min(out.length, k + rle[i + 1]));
    k += rle[i + 1];
  }
  return out;
}
