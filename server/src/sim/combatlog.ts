// Battle laboratory instrumentation (Battle Engine 2.0).
//
// Real games leave `world.lab` as null, so every hook below is a single null check. The battle
// laboratory (server/test/lab) sets it to an empty Map and reads counters such as:
//   dmg.<owner>.melee | ranged | charge | trample | splash   damage dealt by that side
//   charge.<owner>.hit | braced                               charges landed / stopped by braced spears
//   rout.<owner>, rally.<owner>, general.fallen.<owner>       morale events
//   terrain.forestCover, terrain.elevUp, terrain.elevDown     terrain modifiers that changed a hit
//   terrain.chargeDownhill, terrain.chargeUphill              a charge helped or slowed by the slope
//   hit.<owner>.flank | rear                                  melee hits landed on a flank / the back
//   ranged.blocked                                            arrows stopped by a facing shield
//   contact.denied                                            melee strikes refused for lack of a contact slot

import type { World } from './world.ts';

export type CombatLog = Map<string, number>;

/** Adds `n` to a laboratory counter (no-op in real games). */
export function logCombat(world: World, key: string, n = 1): void {
  const lab = world.lab;
  if (lab) lab.set(key, (lab.get(key) ?? 0) + n);
}
