import { STARTING_UNITS, type FactionId } from '../../../shared/data.ts';
import type { Point, World } from './world.ts';

export interface StartingIdentity {
  name: string;
  color: string;
  faction?: FactionId;
}

/** Both original and late players start with the same player and Town Center. */
export function addStartingTown(world: World, id: number, setup: StartingIdentity, pos: Point): boolean {
  const tx = pos.x - 1, ty = pos.y - 1;
  if (world.players.has(id) || world.placementError('town_center', tx, ty)) return false;
  world.addPlayer(id, setup.name, setup.color, pos, setup.faction);
  if (world.addBuilding('town_center', id, tx, ty)) return true;
  world.players.delete(id);
  return false;
}

export function addStartingUnits(world: World, id: number, spots: readonly Point[]): void {
  STARTING_UNITS.forEach((type, k) => {
    const spot = spots[k];
    if (spot) world.addUnit(type, id, spot.x + 0.5, spot.y + 0.5);
  });
}
