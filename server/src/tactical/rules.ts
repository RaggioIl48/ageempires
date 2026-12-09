// Tactical Warfare 2.0 — every tunable of the experimental core, in one place.
//
// Constants that already exist for the official engine (unit stats, flank and rear damage,
// elevation damage, fatigue tiers, charge bonus, spear brace damage, cohesion and turn rates) are
// imported from shared/ and reused as they are. Only rules the regiment scale needs live here.
// Rates are per second; morale, stamina and cohesion run from 0 to 100.

export const TICK = 0.1;

export const CONTACT_RULES = {
  /** Gap (tiles) between two regiment rectangles at which they are in melee contact. */
  reach: 0.6,
  /** A face's usable width is sampled every this many tiles against the terrain. */
  sampleStep: 0.5,
} as const;

/** How well a regiment fights back on a face that is not its front (it has to turn men around). */
export const RESPONSE = { front: 1, flank: 0.5, rear: 0.25 } as const;

/**
 * A pinned regiment does not wheel its whole block towards a blow on its flank or rear: the men on
 * that face turn about. Over `seconds` of contact its response there grows to `max` (never a full
 * front: no supporting ranks, and the flank / rear damage multipliers still apply), and fades again
 * at `fadePerSec` once the face is free.
 */
export const FACE_ABOUT = { seconds: 4, max: 0.75, fadePerSec: 0.5 } as const;

/** Rear ranks behind the fighting rank support it (push and replacement). */
export const DEPTH = {
  /** Extra damage per supporting rank behind the fighting one… */
  supportPerRank: 0.08,
  /** …up to this many ranks. */
  maxSupportRanks: 3,
  /** Resolve (morale losses divided by) per supporting rank, same cap. */
  resolvePerRank: 0.08,
  /** Fighting men of a spear formation: the second rank strikes too. */
  spearSecondRank: 0.5,
} as const;

/**
 * Wheeling a regiment. The official TURN rates (120°/s free, 55°/s in melee) are for one soldier; a
 * formed block turns as a body, so the core scales them down (an about-face takes ~4 s for a small
 * regiment, longer for a wide one: rate × min(1, pivotFiles / files)).
 */
export const TURNING = { pivotFiles: 6, regimentScale: 0.375 } as const;

export const MORALE_RULES = {
  /** Morale lost per share of the regiment's starting men lost (instant): 10 % of men = 15 morale. */
  casualtyShock: 150,
  /** Highest morale a regiment recovers to: 100 − ceiling × lost share. */
  casualtyCeiling: 50,
  /** Per second while an enemy fights it on a flank / on its rear. */
  flankPerSec: 2.5,
  rearPerSec: 5,
  /** Per second for each extra engaged enemy fighter per own fighter, capped. Only men in contact count. */
  outnumbered: 1.5,
  outnumberedCap: 3,
  /** Per second per routing friendly regiment within `witnessRadius`, capped. */
  routingFriend: 1.5,
  routingFriendCap: 4.5,
  witnessRadius: 8,
  /** Recovery out of contact: safe (no enemy within `dangerRadius`) / in danger / while routing and safe. */
  regenSafe: 4,
  regenDanger: 0.75,
  regenRouting: 8,
  dangerRadius: 8,
  /**
   * The army's losses (share of its men dead, routing or gone): every regiment's morale ceiling
   * drops by `armyCeiling` × that share, and above `armyFrom` it drains `armyDrain` × (share −
   * armyFrom) per second while the enemy is near. Same rule for both sides.
   */
  armyCeiling: 60,
  armyFrom: 0.25,
  armyDrain: 6,
  /** Charge impact morale on the victim (× momentum × slope × angle). */
  chargeShock: 12,
  /** A general's aura: resolve and recovery for friends within `leaderRadius`; morale lost when he breaks or falls. */
  leaderRadius: 10,
  leaderResolve: 1.35,
  leaderRegen: 1,
  leaderLost: 20,
  leaderLostRadius: 15,
} as const;

export const ROUT_RULES = {
  /** Seconds a rout lasts at least; morale to rally; enemies that must be farther than this to rally. */
  minSeconds: 8,
  rallyMorale: 45,
  rallyClear: 10,
  /** Cohesion a rallied regiment starts with. */
  rallyCohesion: 30,
  /** After this many routs the regiment is shattered and leaves the field. */
  shatterAfter: 2,
  /** Routers run this much faster than their speed. */
  runSpeed: 1.2,
} as const;

export const FATIGUE_RULES = {
  /** Stamina per tile walked / run (× formation fatigue × climb). */
  walkPerTile: 0.3,
  runPerTile: 0.9,
  /** Extra cost per unit of uphill grade (levels per tile). */
  climbPerGrade: 2,
  /** Per second in melee, × share of the regiment actually fighting (deep regiments tire slower)… */
  meleePerSec: 1.6,
  /** …plus this for everyone in a regiment in contact. */
  contactPerSec: 0.15,
  /** Recovery standing out of contact: safe / with the enemy near. */
  restSafe: 2.5,
  restDanger: 0.6,
} as const;

export const COHESION_RULES = {
  /** Lost per second moving on a slope steeper than `steepGrade` (× grade). */
  steepGrade: 0.35,
  steepPerSec: 4,
  /** Lost per second moving through woods. */
  forestPerSec: 5,
  /** Lost once each time the regiment has to narrow its front to fit the ground (per file dropped). */
  squeezePerFile: 4,
  /** Lost per second while fought on a flank / the rear. */
  flankPerSec: 3,
  rearPerSec: 6,
  /** Lost per second running with the enemy within `dangerRadius` (not when charging). */
  runNearEnemy: 6,
  /** Recovery out of contact: standing / moving in order. */
  regenStill: 8,
  regenMoving: 3,
  /** Lost per second while marching through a friendly regiment (both lines mix). */
  throughFriends: 6,
  /** Lost per second by a steady regiment that routing friends run through. */
  routersThrough: 15,
  /** Lost per second fighting while standing on a slope steeper than steepGrade, × grade (footing). */
  footingPerSec: 3,
  /** Changing formation with an enemy in contact. */
  reformUnderPressure: 10,
  /** In woods no formation keeps more than this. */
  forestMax: 70,
} as const;

export const MOVE_RULES = {
  /** Walking pace as a share of running speed. */
  walk: 0.6,
  /** Backing away (withdraw at a walk, front kept to the enemy). */
  backstep: 0.5,
  /** Uphill: speed × max(min, 1 − perGrade × grade). Downhill: × min(downMax, 1 + downPerGrade × grade). */
  uphillPerGrade: 0.45,
  uphillMin: 0.6,
  downhillPerGrade: 0.1,
  downhillMax: 1.15,
  /** Files regained per second when the ground widens again. */
  widenPerSec: 2,
} as const;

export const CHARGE_RULES = {
  /** Tiles of run-up for a full-momentum charge (less room, less impact). */
  runUp: 4,
  /** Least momentum that still counts as a charge. */
  minMomentum: 0.25,
  /** Impact multiplier by the face it lands on — deliberately modest. */
  angle: { front: 1, left: 1.25, right: 1.25, rear: 1.5 },
  /** Seconds in melee after which cycling cavalry pull out to charge again. */
  cycleAfter: 5,
  /** Distance they pull back before turning to charge again. */
  cycleDistance: 7,
  /** …but they keep pressing a blow on a flank or rear, or an enemy whose morale is below this. */
  pressMorale: 35,
  /** On a stopped charge: cohesion and morale the riders lose. */
  stoppedCohesion: 30,
  stoppedMorale: 15,
} as const;

export const RANGED_RULES = {
  /** Shots each archer carries. */
  ammo: 40,
  /** A regiment's sight (tiles) for targeting, from its lead men. */
  sight: 14,
  /** Eye height above the ground (levels) for line-of-sight checks. */
  eye: 0.6,
  /** Woods between shooter and target stop this share of the arrows. */
  forestCover: 0.5,
  /** Hit chance spreads with distance: at max range damage × this. */
  longRange: 0.7,
  /** Melee damage of a shooter caught in contact (a knife). */
  meleeDamage: 3,
} as const;

/** Seeded variation of every contact's damage each second: × (1 ± spread). */
export const LUCK = { spread: 0.15 } as const;

/** Replay: one frame every this many steps. */
export const REPLAY_EVERY = 5;
