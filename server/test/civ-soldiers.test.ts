// Historical fidelity of each people's soldiers (docs/CIVILIZATIONS_VISUAL_AUDIT.md):
// which 0 A.D. model and weapon each one is drawn from. Art only: statistics are not
// covered here.

import { describe, expect, it } from 'vitest';
// @ts-expect-error art tooling in plain JS (no types)
import { SOLDIERS } from '../../tools/art/soldiers.mjs';

interface Recipe {
  actor: string;
  props?: Record<string, string>;
  rider?: Record<string, string>;
}
const recipe = (id: string): Recipe => SOLDIERS[id];

describe('civilization soldiers', () => {
  it('Vikings are not drawn from Greek hoplite or Athenian models', () => {
    const mine = Object.keys(SOLDIERS).filter((id) => id.startsWith('vikings-'));
    expect(mine.length).toBeGreaterThanOrEqual(11);
    for (const id of mine) expect(recipe(id).actor, id).not.toMatch(/athenians|spartans|hellenes/);
  });

  it('Viking line soldiers and riders carry the round shield and conical helmet', () => {
    for (const id of ['vikings-spearman-3d', 'vikings-swordsman-3d']) {
      expect(recipe(id).props?.shield, id).toMatch(/round/);
      expect(recipe(id).props?.helmet, id).toMatch(/conical/);
    }
    for (const id of ['vikings-scout-3d', 'vikings-knight-3d', 'vikings-general-3d']) expect(recipe(id).rider?.helmet, id).toMatch(/conical/);
  });

  it('units named after an axe hold an axe', () => {
    for (const id of ['vikings-huscarl-3d', 'germans-chosen_axeman-3d', 'germans-axe_thrower-3d']) expect(recipe(id).props?.weapon_R, id).toMatch(/axe/);
    // The thrower must not keep his spare javelins.
    expect(recipe('germans-axe_thrower-3d').props?.ammo).toBe('');
  });

  it('the Ulfhednar ("wolf coats") wear a wolf pelt', () => {
    expect(recipe('vikings-ulfhednar-3d').props?.helmet).toMatch(/wolfskin/);
  });

  it('the Roman tribal warrior is not drawn from the slave volunteer model', () => {
    expect(recipe('romans-warrior-3d').actor).not.toMatch(/servus/);
  });
});
