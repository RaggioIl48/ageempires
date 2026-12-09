// Tactical Warfare 2.0 — the scenario library.
//
// Every scenario is plain data (ScenarioSpec). Variants change ONE decision a player could make
// (position, formation, orders, reserves) and never the rules, so comparing variants shows what that
// decision is worth. Nothing here names a winner: the outcome comes from the core's rules.
//
// Map convention: 64 × 64 tiles, y grows southwards. Blue (side 1) holds the north and faces south
// (facing 90); Red (side 2) comes from the south and faces north (facing −90).

import type { UnitType } from '../../../shared/data.ts';
import type { Order, RegimentSpec, ScenarioSpec, ScriptedOrder, Side, TerrainSpec, TFormation } from './types.ts';

const SOUTH = 90, NORTH = -90;
const RETREAT: Record<Side, { x: number; y: number }> = { 1: { x: 32, y: 1 }, 2: { x: 32, y: 63 } };

function reg(id: string, side: Side, type: UnitType, men: number, x: number, y: number, extra: Partial<RegimentSpec> = {}): RegimentSpec {
  return { id, side, type, men, x, y, facing: side === 1 ? SOUTH : NORTH, ...extra };
}

const attack = (target: string | 'nearest', extra: Partial<Extract<Order, { kind: 'attack' }>> = {}): Order => ({ kind: 'attack', target, ...extra });

function scenario(name: string, description: string, terrain: TerrainSpec, regiments: RegimentSpec[], orders: ScriptedOrder[] = [], extra: Partial<ScenarioSpec> = {}): ScenarioSpec {
  return { name, description, terrain, regiments, orders, retreat: RETREAT, maxSeconds: 300, ...extra };
}

// ------------------------------------------------------------------ the reference: 30 against 90

export type Defence = 'rotate' | 'static' | 'forward';
export type Assault = 'frontal' | 'archers' | 'flank' | 'combined';

/**
 * A plateau (level 3) north of y 21; inside the pass the ground drops to the plain between y 21 and
 * 28 (half a level per tile). A ridge from y 18 to 34 leaves one 5-tile pass (x 30–35) and, far to
 * the east, a narrow goat path (x 57–60) up to the plateau.
 */
export function passTerrain(): TerrainSpec {
  return {
    size: 64,
    hills: [{ rect: { x0: 0, y0: 0, x1: 64, y1: 21 }, level: 3 }],
    ramps: [{ rect: { x0: 0, y0: 21, x1: 64, y1: 28 }, axis: 'y', from: 3, to: 0 }],
    blocked: [
      { x0: 0, y0: 18, x1: 30, y1: 34 },
      { x0: 35, y0: 18, x1: 57, y1: 34 },
      { x0: 60, y0: 18, x1: 64, y1: 34 },
    ],
  };
}

/**
 * 30 v 90. Blue: 12 swordsmen across the top of the pass, 12 spearmen in reserve, 6 archers.
 * Red: 45 swordsmen, 30 spearmen and 15 archers in six regiments of 15 on the plain.
 *
 * Defence decisions: `rotate` (shield wall at the top of the pass; the reserve relieves the front
 * when it tires or wavers), `static` (same, never relieved), `forward` (leave the pass and meet
 * them on the plain). Assault decisions: `frontal` (everyone up the pass), `archers` (shoot first,
 * assault at 70 s), `flank` (two regiments pin the pass, two take the goat path to the plateau and
 * strike the rear), `combined` (archers + pin + flank). `open` removes the ridge and the plateau.
 */
export interface PassOptions {
  /** No ridge, no plateau: the same armies on flat open ground. */
  open?: boolean;
  /** Blue's second regiment. */
  reserve?: 'swordsman' | 'spearman';
  /** Red's composition: `balanced` (45 swords, 30 spears, 15 archers) or `spear-heavy` (15 / 60 / 15). */
  redArmy?: 'balanced' | 'spear-heavy';
  /** Red's stamina on arrival (100 fresh; 45 after a forced march). */
  redStamina?: number;
}

export function pass30v90(defence: Defence, assault: Assault, opts: PassOptions = {}): ScenarioSpec {
  const open = opts.open ?? false, reserve = opts.reserve ?? 'swordsman';
  const spearHeavy = opts.redArmy === 'spear-heavy';
  const stamina = opts.redStamina ?? 100;
  const terrain: TerrainSpec = open ? { size: 64 } : passTerrain();
  const forward = defence === 'forward';
  const blue: RegimentSpec[] = [
    reg('B-front', 1, 'swordsman', 12, 32.5, forward ? 36 : 20.5, { files: 5, formation: 'shield_wall' }),
    reg('B-reserve', 1, reserve, 12, 32.5, forward ? 32 : 13, { files: 6, formation: 'line', leader: true }),
    reg('B-archers', 1, 'archer', 6, forward ? 32.5 : 32.5, forward ? 29 : 16, { files: 6, formation: 'loose' }),
  ];
  // Ids name the slot, not the weapon, so the same orders work for both compositions.
  const foot = (slot: number): UnitType => (spearHeavy ? (slot === 1 ? 'swordsman' : 'spearman') : slot <= 3 ? 'swordsman' : 'spearman');
  const red: RegimentSpec[] = [
    reg('R-sword1', 2, foot(1), 15, 26, 46, { stamina }),
    reg('R-sword2', 2, foot(2), 15, 39, 46, { stamina }),
    reg('R-sword3', 2, foot(3), 15, 32.5, 50, { stamina }),
    reg('R-spear1', 2, foot(4), 15, 20, 50, { stamina }),
    reg('R-spear2', 2, foot(5), 15, 45, 50, { leader: true, stamina }),
    reg('R-archers', 2, 'archer', 15, 32.5, 42, { formation: 'loose', stamina }),
  ];
  const orders: ScriptedOrder[] = [];
  // Defence.
  if (defence !== 'forward') {
    if (defence === 'rotate') {
      const relieve: ScriptedOrder[] = [
        { when: { staminaBelow: 40, of: 'B-front' }, to: ['B-front'], order: { kind: 'withdraw', to: { x: 40, y: 12 } }, note: 'Blue relieves its tired front line' },
        { when: { moraleBelow: 35, of: 'B-front' }, to: ['B-front'], order: { kind: 'withdraw', to: { x: 40, y: 12 } }, note: 'Blue relieves its wavering front line' },
        { when: { staminaBelow: 40, of: 'B-front' }, to: ['B-reserve'], order: { kind: 'move', to: [{ x: 32.5, y: 20.5 }] } },
        { when: { moraleBelow: 35, of: 'B-front' }, to: ['B-reserve'], order: { kind: 'move', to: [{ x: 32.5, y: 20.5 }] } },
        { when: { gone: 'B-front' }, to: ['B-reserve'], order: { kind: 'move', to: [{ x: 32.5, y: 20.5 }] } },
        // The rested front goes back in when the reserve tires in turn.
        { when: { staminaBelow: 35, of: 'B-reserve' }, to: ['B-reserve'], order: { kind: 'withdraw', to: { x: 25, y: 12 } }, note: 'Blue rotates its lines again' },
        { when: { staminaBelow: 35, of: 'B-reserve' }, to: ['B-front'], order: { kind: 'move', to: [{ x: 32.5, y: 20.5 }] } },
      ];
      orders.push(...relieve);
    } else orders.push({ when: { gone: 'B-front' }, to: ['B-reserve'], order: { kind: 'move', to: [{ x: 32.5, y: 20.5 }] } });
    // Whoever comes round the goat path is met by the reserve.
    orders.push({ when: { engaged: 'B-archers' }, to: ['B-reserve'], order: attack('nearest') });
  } else {
    orders.push({ when: { at: 0 }, to: ['B-front', 'B-reserve'], order: { kind: 'hold' } });
  }
  // Assault.
  const infantry = ['R-sword1', 'R-sword2', 'R-sword3', 'R-spear1', 'R-spear2'];
  const throughPass = (x: number) => (open ? [] : [{ x, y: 38 }, { x: 32.5, y: 33 }]);
  if (assault === 'frontal') {
    // In the pass everyone must go up the same gap; in the open each regiment attacks from where it stands.
    for (const id of infantry) {
      const x = red.find((r) => r.id === id)!.x;
      orders.push({ when: { at: 0 }, to: [id], order: open ? attack('nearest', { via: [{ x, y: 30 }] }) : attack('B-front', { via: throughPass(32.5) }) });
    }
    orders.push({ when: { at: 0 }, to: ['R-archers'], order: attack('nearest') });
  }
  if (assault === 'archers') {
    orders.push({ when: { at: 0 }, to: ['R-archers'], order: attack('nearest', { via: [{ x: 32.5, y: 33 }] }), note: 'Red archers move up to shoot into the pass' });
    for (const id of infantry) orders.push({ when: { at: 70 }, to: [id], order: attack('B-front', { via: throughPass(32.5) }), note: id === 'R-sword1' ? 'Red infantry assaults after the volleys' : undefined });
  }
  if (assault === 'flank' || assault === 'combined') {
    // Two regiments march round by the goat path and fall on the plateau from the east; the rest
    // wait at the foot of the pass and go up when the flankers engage (or when they are lost).
    const goat = [{ x: 58.5, y: 38 }, { x: 58.5, y: 16 }, { x: 46, y: 12 }];
    orders.push({ when: { at: 0 }, to: ['R-spear2'], order: attack('nearest', { via: goat }), note: 'Red sends two regiments round by the goat path' });
    orders.push({ when: { at: 0 }, to: ['R-sword2'], order: attack('nearest', { via: goat }) });
    orders.push({ when: { at: 0 }, to: ['R-sword1', 'R-spear1'], order: { kind: 'move', to: [{ x: 32.5, y: 37 }] } });
    orders.push({ when: { at: 0 }, to: ['R-sword3'], order: { kind: 'move', to: [{ x: 32.5, y: 42 }] } });
    const pin = attack('B-front', { via: [{ x: 32.5, y: 33 }] });
    for (const when of [{ engaged: 'R-sword2' }, { engaged: 'R-spear2' }, { gone: 'R-sword2' }] as const)
      orders.push({ when, to: ['R-sword1', 'R-spear1', 'R-sword3'], order: pin, group: 'pin', note: 'Red goes up the pass as the flankers strike' });
    orders.push({ when: { at: 0 }, to: ['R-archers'], order: assault === 'combined' ? attack('nearest', { via: [{ x: 32.5, y: 33 }] }) : { kind: 'hold' } });
  }
  const tags = [open ? 'open' : 'pass', defence, assault, reserve === 'spearman' ? 'spear reserve' : '', spearHeavy ? 'Red spear-heavy' : '', stamina < 100 ? `Red stamina ${stamina}` : ''];
  const name = `30v90 ${tags.filter(Boolean).join(' · ')}`;
  return scenario(name, 'The reference: 30 defenders on high ground in a narrow pass against 90 attackers.', terrain, [...blue, ...red], orders, { maxSeconds: 420, defender: 1 });
}

// ------------------------------------------------------------------ the eight required scenarios

/** 1. Infantry against cavalry on an open field: where the riders strike decides it. */
export function infantryVsCavalry(where: 'front' | 'flank' | 'rear'): ScenarioSpec {
  const via = where === 'front' ? [] : where === 'flank' ? [{ x: 14, y: 36 }] : [{ x: 20, y: 52 }, { x: 32, y: 52 }];
  return scenario(
    `1 infantry vs cavalry · charge ${where}`,
    '12 swordsmen holding in line; 8 knights charge their front, flank or rear.',
    { size: 64 },
    [reg('B-sword', 1, 'swordsman', 12, 32, 36, { facing: NORTH, order: { kind: 'hold' } }), reg('R-knights', 2, 'knight', 8, 32, where === 'rear' ? 50 : 18, { facing: SOUTH, order: attack('B-sword', { via, run: true }) })],
  );
}

/** 2. Spearmen against a frontal charge: braced, caught marching, or in a square. */
export function spearsVsCharge(stance: 'braced' | 'marching' | 'square', slope: 'flat' | 'downhill' = 'flat'): ScenarioSpec {
  const terrain: TerrainSpec = slope === 'flat' ? { size: 64 } : { size: 64, hills: [{ rect: { x0: 0, y0: 0, x1: 64, y1: 24 }, level: 3 }], ramps: [{ rect: { x0: 0, y0: 24, x1: 64, y1: 34 }, axis: 'y', from: 3, to: 0 }] };
  const f: TFormation = stance === 'square' ? 'square' : stance === 'braced' ? 'spear_wall' : 'line';
  // Marching: a column crossing the field eastwards, its flank to the riders.
  const order: Order = stance === 'marching' ? { kind: 'move', to: [{ x: 62, y: 40 }] } : { kind: 'hold' };
  return scenario(
    `2 spears vs charge · ${stance}${slope === 'downhill' ? ' · riders downhill' : ''}`,
    '12 spearmen; 8 knights charge straight at them.',
    terrain,
    [reg('B-spears', 1, 'spearman', 12, stance === 'marching' ? 20 : 32, 40, { formation: stance === 'marching' ? 'column' : f, facing: stance === 'marching' ? 0 : NORTH, order }), reg('R-knights', 2, 'knight', 8, 32, 14, { facing: SOUTH, order: attack('B-spears', { run: true }) })],
  );
}

/** 3. Attacking a hill: the same 20 v 20 with the defender on level 2 ground, or on the flat. */
export function highGround(hill: boolean): ScenarioSpec {
  const terrain: TerrainSpec = hill
    ? { size: 64, hills: [{ rect: { x0: 0, y0: 0, x1: 64, y1: 26 }, level: 2 }], ramps: [{ rect: { x0: 0, y0: 26, x1: 64, y1: 34 }, axis: 'y', from: 2, to: 0 }] }
    : { size: 64 };
  return scenario(
    `3 attack on high ground · ${hill ? 'hill' : 'flat'}`,
    '20 swordsmen hold; 20 swordsmen attack them.',
    terrain,
    [reg('B-sword', 1, 'swordsman', 20, 32, 26, { files: 10 }), reg('R-sword', 2, 'swordsman', 20, 32, 46, { files: 10, order: attack('B-sword') })],
    [],
    { defender: 1 },
  );
}

/** 4. A bridge (3 tiles) or a wide ford (10 tiles) across a river held by 12 against 36. */
export function bridge(width: 3 | 10): ScenarioSpec {
  const x0 = 32 - Math.floor(width / 2), x1 = x0 + width;
  return scenario(
    `4 river crossing · ${width === 3 ? 'bridge 3 wide' : 'ford 10 wide'}`,
    '12 swordsmen hold the north bank at the crossing; 36 swordsmen try to force it.',
    { size: 64, blocked: [{ x0: 0, y0: 30, x1: x0, y1: 34 }, { x0: x1, y0: 30, x1: 64, y1: 34 }] },
    [
      reg('B-sword', 1, 'swordsman', 12, 32, 28.5, { files: Math.min(12, width === 3 ? 3 : 12), formation: 'shield_wall' }),
      ...[0, 1, 2].map((i) => reg(`R-sword${i + 1}`, 2, 'swordsman', 12, 22 + i * 10, 44, { order: attack('B-sword', { via: [{ x: 32, y: 37 }] }) })),
    ],
    [],
    { defender: 1 },
  );
}

/** 5. Flanking a defensive formation: 12 spearmen pinned by 12 swordsmen while 6 knights strike. */
export function flankDefence(where: 'front' | 'flank' | 'rear', formation: TFormation = 'spear_wall'): ScenarioSpec {
  const via = where === 'front' ? [{ x: 32, y: 28 }] : where === 'flank' ? [{ x: 10, y: 30 }, { x: 14, y: 38 }] : [{ x: 10, y: 30 }, { x: 14, y: 52 }, { x: 32, y: 52 }];
  return scenario(
    `5 flanking a defence · knights ${where} · ${formation}`,
    '12 spearmen hold; 12 swordsmen attack their front and 6 knights go in where the player sends them.',
    { size: 64 },
    [
      reg('B-spears', 1, 'spearman', 12, 32, 38, { facing: NORTH, formation }),
      reg('R-sword', 2, 'swordsman', 12, 32, 24, { facing: SOUTH, order: attack('B-spears') }),
      reg('R-knights', 2, 'knight', 6, 32, 18, { facing: SOUTH, order: attack('B-spears', { via, run: true }) }),
    ],
    [],
  );
}

/** 6. Rested against fatigued: 15 v 15 swordsmen, Red at the given stamina. */
export function fatigue(redStamina: number): ScenarioSpec {
  return scenario(
    `6 fatigue · Red stamina ${redStamina}`,
    '15 swordsmen each, both attack; only Red\'s stamina changes.',
    { size: 64 },
    [reg('B-sword', 1, 'swordsman', 15, 32, 38, { facing: NORTH, order: attack('R-sword') }), reg('R-sword', 2, 'swordsman', 15, 32, 28, { facing: SOUTH, stamina: redStamina, order: attack('B-sword') })],
  );
}

/**
 * 7. Organised retreat and regroup: a Blue regiment of 12 is attacked by 24; a fresh Blue regiment
 * holds a second line 12 tiles behind. When the front wavers it stays and dies, walks back behind the
 * reserve facing the enemy, or runs back (faster, but its back is turned); a front that got away
 * rejoins once the enemy reaches the reserve.
 */
export function retreat(choice: 'stay' | 'walk' | 'run'): ScenarioSpec {
  const orders: ScriptedOrder[] = [];
  if (choice !== 'stay') {
    // Pull back through the reserve's line, catch breath behind it, and come back in when the enemy
    // reaches the reserve.
    orders.push({ when: { moraleBelow: 55, of: 'B-front' }, to: ['B-front'], order: { kind: 'withdraw', to: { x: 32, y: 12 }, run: choice === 'run' }, note: `Blue front ${choice === 'run' ? 'runs' : 'walks'} back behind the reserve` });
    orders.push({ when: { engaged: 'B-reserve' }, to: ['B-front'], order: { kind: 'attack', target: 'nearest' }, note: 'Blue front rejoins the fight' });
  } else orders.push({ when: { gone: 'B-front' }, to: ['B-reserve'], order: { kind: 'attack', target: 'nearest' } });
  return scenario(
    `7 retreat and regroup · ${choice}`,
    '12 swordsmen face 24; 12 fresh swordsmen hold a second line behind them.',
    { size: 64 },
    [
      reg('B-front', 1, 'swordsman', 12, 32, 32),
      reg('B-reserve', 1, 'swordsman', 12, 32, 20),
      reg('R-sword1', 2, 'swordsman', 12, 27, 44, { order: attack('B-front') }),
      reg('R-sword2', 2, 'swordsman', 12, 38, 44, { order: attack('B-front') }),
    ],
    orders,
  );
}

/** 9. Archers against cavalry: unscreened in loose order, or behind a spear wall. */
export function archersVsCavalry(screen: boolean): ScenarioSpec {
  const regs = [reg('B-archers', 1, 'archer', 12, 32, 40, { facing: NORTH, formation: 'loose' }), reg('R-knights', 2, 'knight', 8, 32, 12, { facing: SOUTH, order: attack('B-archers', { run: true }) })];
  if (screen) regs.push(reg('B-spears', 1, 'spearman', 12, 32, 35, { facing: NORTH, formation: 'spear_wall' }));
  return scenario(`9 archers vs cavalry · ${screen ? 'screened by a spear wall' : 'unscreened'}`, '12 archers shoot at 8 knights that charge them.', { size: 64 }, regs);
}

// ------------------------------------------------------------------ registry

export interface ScenarioEntry {
  description: string;
  /** Variant name → scenario. The first variant is the reference. */
  variants: Record<string, () => ScenarioSpec>;
}

export const SCENARIOS: Record<string, ScenarioEntry> = {
  '30v90': {
    description: 'The reference battle: 30 defenders in a pass on high ground against 90 attackers.',
    variants: {
      'rotate-frontal': () => pass30v90('rotate', 'frontal'),
      'static-frontal': () => pass30v90('static', 'frontal'),
      'spear-reserve-frontal': () => pass30v90('rotate', 'frontal', { reserve: 'spearman' }),
      'forward-frontal': () => pass30v90('forward', 'frontal'),
      'rotate-archers': () => pass30v90('rotate', 'archers'),
      'rotate-flank': () => pass30v90('rotate', 'flank'),
      'rotate-combined': () => pass30v90('rotate', 'combined'),
      'open-frontal': () => pass30v90('rotate', 'frontal', { open: true }),
      'rotate-frontal-tired': () => pass30v90('rotate', 'frontal', { redStamina: 45 }),
      'open-frontal-tired': () => pass30v90('rotate', 'frontal', { open: true, redStamina: 45 }),
      'open-frontal-spearheavy': () => pass30v90('rotate', 'frontal', { open: true, redArmy: 'spear-heavy' }),
      'rotate-frontal-spearheavy': () => pass30v90('rotate', 'frontal', { redArmy: 'spear-heavy' }),
      'rotate-frontal-tired-spearheavy': () => pass30v90('rotate', 'frontal', { redStamina: 45, redArmy: 'spear-heavy' }),
      'open-frontal-tired-spearheavy': () => pass30v90('rotate', 'frontal', { open: true, redStamina: 45, redArmy: 'spear-heavy' }),
    },
  },
  'infantry-cavalry': { description: '1. Infantry against cavalry in the open.', variants: { front: () => infantryVsCavalry('front'), flank: () => infantryVsCavalry('flank'), rear: () => infantryVsCavalry('rear') } },
  'spears-charge': {
    description: '2. Spearmen against a frontal charge.',
    variants: { braced: () => spearsVsCharge('braced'), marching: () => spearsVsCharge('marching'), square: () => spearsVsCharge('square'), 'braced-downhill': () => spearsVsCharge('braced', 'downhill') },
  },
  'high-ground': { description: '3. Attacking a position on high ground.', variants: { hill: () => highGround(true), flat: () => highGround(false) } },
  bridge: { description: '4. Forcing a bridge or a ford.', variants: { bridge: () => bridge(3), ford: () => bridge(10) } },
  'flank-defence': {
    description: '5. Flanking a defensive formation.',
    variants: { front: () => flankDefence('front'), flank: () => flankDefence('flank'), rear: () => flankDefence('rear'), 'square-rear': () => flankDefence('rear', 'square') },
  },
  fatigue: { description: '6. A fatigued army against a rested one.', variants: { rested: () => fatigue(100), tired: () => fatigue(30), exhausted: () => fatigue(5) } },
  retreat: { description: '7. Organised retreat and regroup.', variants: { stay: () => retreat('stay'), walk: () => retreat('walk'), run: () => retreat('run') } },
  'archers-cavalry': { description: '9. Archers caught by cavalry, with and without a screen.', variants: { unscreened: () => archersVsCavalry(false), screened: () => archersVsCavalry(true) } },
};
