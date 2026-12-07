// Codificación compacta del estado para la red.
// En vez de objetos con nombres ({"id":12,"owner":3,...}) se envían listas de
// números ([12,3,...]): ocupa varias veces menos. Las posiciones van en
// centésimas de casilla (enteros). Servidor y cliente usan estas mismas
// funciones (el servidor entrega el cliente, así que siempre son la misma versión).

import { BUILDING_DEFS, NODE_DEFS, RESOURCE_TYPES, TECH_DEFS, UNIT_DEFS, type BuildingType, type TechId, type UnitType } from './data.ts';
import { FORMATIONS, type BuildingView, type GameEvent, type UnitState, type UnitView } from './protocol.ts';

export const UNIT_TYPES = Object.keys(UNIT_DEFS) as UnitType[];
export const BUILDING_TYPES = Object.keys(BUILDING_DEFS) as BuildingType[];
export const TECH_TYPES = Object.keys(TECH_DEFS) as TechId[];
/** En la cola, las tecnologías van con su número + 100 (las unidades, con el suyo). */
const TECH_OFFSET = 100;
export const NODE_TYPES = Object.keys(NODE_DEFS) as (keyof typeof NODE_DEFS)[];
export const UNIT_STATES: readonly UnitState[] = [
  'idle', 'moving', 'toResource', 'gathering', 'returning', 'toBuild', 'building', 'attacking',
];
const RES = RESOURCE_TYPES;

/** Casilla → entero en centésimas. */
export const q = (v: number): number => Math.round(v * 100);
export const dq = (v: number): number => v / 100;

// ---------- Unidades ----------
// [id, owner, tipo, x, y, vida, estado, camina, tarea, tipoCarga, carga, objetivo, cuadrilla, moral, huye, efecto, espera1, espera2, rango, guardia, aguante, trepa, acoplada, mira, últimoGolpe,
//  regimiento, munición, derribado, muroDeEscudos, destrozado, cohesión, banderasTácticas, formación]
// Los últimos tres (Battle Engine 2.0) son opcionales al decodificar: una tupla de 30 campos sigue valiendo.
export type UnitTuple = number[];
export const U_X = 3;
export const U_Y = 4;
export const TACTICAL_UNIT_TUPLE_LENGTH = 33;

export function encodeUnit(u: UnitView): UnitTuple {
  return [
    u.id,
    u.owner,
    UNIT_TYPES.indexOf(u.type),
    q(u.x),
    q(u.y),
    u.hp,
    UNIT_STATES.indexOf(u.state),
    u.walk ? 1 : 0,
    u.task ? RES.indexOf(u.task) : -1,
    u.carryType ? RES.indexOf(u.carryType) : -1,
    u.carryAmount ?? 0,
    u.targetId ?? 0,
    u.crew ?? 0,
    u.morale ?? 100,
    u.rout ? 1 : 0,
    u.buff ?? 0,
    u.cd ? u.cd[0] : -1,
    u.cd ? u.cd[1] : -1,
    u.rank ?? 0,
    u.guard ? 1 : 0,
    u.st ?? 100,
    u.cl ? 1 : 0,
    u.dk ? 1 : 0,
    u.fc ?? -1,
    u.sk ?? -1,
    u.rg ?? 0,
    u.am ?? -1,
    u.dn ? 1 : 0,
    u.sw ? 1 : 0,
    u.sh ? 1 : 0,
    u.co ?? 100,
    u.tf ?? 0,
    u.fm ? FORMATIONS.indexOf(u.fm) : 0,
  ];
}

export function decodeUnit(t: UnitTuple): UnitView {
  const v: UnitView = {
    id: t[0],
    owner: t[1],
    type: UNIT_TYPES[t[2]],
    x: dq(t[3]),
    y: dq(t[4]),
    hp: t[5],
    state: UNIT_STATES[t[6]],
  };
  if (t[7]) v.walk = 1;
  if (t[8] >= 0) v.task = RES[t[8]];
  if (t[9] >= 0 && t[10] > 0) {
    v.carryType = RES[t[9]];
    v.carryAmount = t[10];
  }
  if (t[11]) v.targetId = t[11];
  if (t[12] > 1) v.crew = t[12];
  if (t[13] < 100) v.morale = t[13];
  if (t[14]) v.rout = 1;
  if (t[15] === 1 || t[15] === 2) v.buff = t[15];
  if (t[16] >= 0) v.cd = [t[16], t[17]];
  if (t[18] > 0) v.rank = t[18];
  if (t[19]) v.guard = 1;
  if (t[20] < 100) v.st = t[20];
  if (t[21]) v.cl = 1;
  if (t[22]) v.dk = 1;
  if (t[23] >= 0) v.fc = t[23];
  if (t[24] >= 0) v.sk = t[24];
  if (t[25]) v.rg = t[25];
  if (t[26] >= 0) v.am = t[26];
  if (t[27]) v.dn = 1;
  if (t[28]) v.sw = 1;
  if (t[29]) v.sh = 1;
  if (t[30] !== undefined && t[30] >= 0 && t[30] < 100) v.co = t[30];
  if (t[31]) v.tf = t[31];
  if (t[32] > 0 && FORMATIONS[t[32]]) v.fm = FORMATIONS[t[32]];
  return v;
}

/** ¿Cambió algo además de la posición? (si no, basta con mandar la posición) */
export function sameExceptPosition(a: UnitTuple, b: UnitTuple): boolean {
  for (let i = 0; i < a.length; i++) if (i !== U_X && i !== U_Y && a[i] !== b[i]) return false;
  return true;
}

// ---------- Edificios ----------
// [id, owner, tipo, tx, ty, vida, progreso‰, reserva, faltanCasas, reunionX, reunionY, (unidad|100+tecnología, progreso%)…]
// Los campos privados (cola, reunión, casas) solo tienen datos para el dueño.
export type BuildingTuple = number[];

export function encodeBuilding(b: BuildingView): BuildingTuple {
  const t = [
    b.id,
    b.owner,
    BUILDING_TYPES.indexOf(b.type),
    b.tx,
    b.ty,
    b.hp,
    Math.round(b.progress * 1000),
    b.stock ?? -1,
    b.needsHouses ? 1 : 0,
    b.rally ? q(b.rally.x) : -1,
    b.rally ? q(b.rally.y) : -1,
  ];
  for (const item of b.queue ?? [])
    t.push(item.tech ? TECH_OFFSET + TECH_TYPES.indexOf(item.tech) : UNIT_TYPES.indexOf(item.unit!), Math.round(item.progress * 100));
  return t;
}

export function decodeBuilding(t: BuildingTuple): BuildingView {
  const v: BuildingView = {
    id: t[0],
    owner: t[1],
    type: BUILDING_TYPES[t[2]],
    tx: t[3],
    ty: t[4],
    hp: t[5],
    progress: t[6] / 1000,
  };
  if (t[7] >= 0) v.stock = t[7];
  if (t[8]) v.needsHouses = 1;
  if (t[9] >= 0) v.rally = { x: dq(t[9]), y: dq(t[10]) };
  if (t.length > 11) {
    v.queue = [];
    for (let i = 11; i + 1 < t.length; i += 2)
      v.queue.push(
        t[i] >= TECH_OFFSET
          ? { tech: TECH_TYPES[t[i] - TECH_OFFSET], progress: t[i + 1] / 100 }
          : { unit: UNIT_TYPES[t[i]], progress: t[i + 1] / 100 },
      );
  }
  return v;
}

export function sameTuple(a: readonly number[] | undefined, b: readonly number[]): boolean {
  if (!a || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

// ---------- Efectos ----------
// shot: [0, x1, y1, x2, y2, estilo] · hit: [1, x, y, carga, flanco] · death: [2, x, y, dirección + 1, brutal] · destroyed: [3, x, y, tamaño]
// gain: [4, x, y, dueño, recurso, cantidad] · ability: [5, x, y, habilidad, radio] · rank: [6, x, y, rango]
export type EventTuple = number[];

export function encodeEvent(e: GameEvent): EventTuple {
  switch (e.k) {
    case 'shot':
      return e.ms ? [0, q(e.x1), q(e.y1), q(e.x2), q(e.y2), e.s ?? 0, Math.round(e.ms / 10)] : [0, q(e.x1), q(e.y1), q(e.x2), q(e.y2), e.s ?? 0];
    case 'hit':
      return e.b ? [1, q(e.x), q(e.y), e.c ?? 0, e.fl ?? 0, 1] : e.fl ? [1, q(e.x), q(e.y), e.c ?? 0, e.fl] : e.c ? [1, q(e.x), q(e.y), 1] : [1, q(e.x), q(e.y)];
    case 'death':
      return e.d === undefined ? [2, q(e.x), q(e.y)] : e.h ? [2, q(e.x), q(e.y), e.d + 1, 1] : [2, q(e.x), q(e.y), e.d + 1];
    case 'destroyed':
      return [3, q(e.x), q(e.y), e.size];
    case 'gain':
      return [4, q(e.x), q(e.y), e.o, e.r, e.n];
    case 'ability':
      return [5, q(e.x), q(e.y), e.a, e.r];
    case 'rank':
      return [6, q(e.x), q(e.y), e.r];
  }
}

export function decodeEvent(t: EventTuple): GameEvent {
  switch (t[0]) {
    case 0:
      return { k: 'shot', x1: dq(t[1]), y1: dq(t[2]), x2: dq(t[3]), y2: dq(t[4]), ...(t[5] ? { s: t[5] } : {}), ...(t[6] ? { ms: t[6] * 10 } : {}) };
    case 1:
    {
      const h: GameEvent = { k: 'hit', x: dq(t[1]), y: dq(t[2]) };
      if (t[3]) h.c = 1;
      if (t[4] === 1 || t[4] === 2) h.fl = t[4];
      if (t[5]) h.b = 1;
      return h;
    }
    case 2:
      return { k: 'death', x: dq(t[1]), y: dq(t[2]), ...(t[3] ? { d: (t[3] - 1) & 15 } : {}), ...(t[4] ? { h: 1 as const } : {}) };
    case 6:
      return { k: 'rank', x: dq(t[1]), y: dq(t[2]), r: t[3] };
    case 5:
      return { k: 'ability', x: dq(t[1]), y: dq(t[2]), a: t[3] === 2 ? 2 : 1, r: t[4] };
    case 4:
      return { k: 'gain', x: dq(t[1]), y: dq(t[2]), o: t[3], r: t[4], n: t[5] };
    default:
      return { k: 'destroyed', x: dq(t[1]), y: dq(t[2]), size: t[3] };
  }
}

