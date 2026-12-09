// Discreet battlefield readability: whose soldier is whose, grounded shadows and no clutter.
import { describe, expect, it } from 'vitest';
import { relationMark, shadowStyle, showsRoutFlag } from '../../client/src/unitMarks.ts';

describe('whose soldier is this', () => {
  it('marks only other players, and differently by relation (shape, not only colour)', () => {
    expect(relationMark('own', false)).toBeNull();
    const enemy = relationMark('war', false)!, ally = relationMark('ally', false)!, peace = relationMark('peace', false)!;
    expect(enemy.dash).toEqual([]);
    expect(ally.dash).not.toEqual([]);
    expect(peace.dash).not.toEqual(ally.dash);
    expect(new Set([enemy.color, ally.color, peace.color]).size).toBe(3);
  });

  it('the teacher watching has no side, so nothing is marked', () => {
    expect(relationMark('war', true)).toBeNull();
  });
});

describe('contact with the ground', () => {
  it('only riders get the long shadow of a horse', () => {
    expect(shadowStyle('full', false)).toBe('round');
    expect(shadowStyle('full', true)).toBe('long');
    expect(shadowStyle('soft', true)).toBe('long');
    expect(shadowStyle('soft', false)).toBe('round');
    expect(shadowStyle('simple', true)).toBe('round');
  });
});

describe('routing without a field of white flags', () => {
  it('a lone fugitive and a selected one show it; inside a regiment only some do', () => {
    expect(showsRoutFlag(3, undefined, false)).toBe(true);
    expect(showsRoutFlag(3, 9, true)).toBe(true);
    const shown = [...Array(20).keys()].filter((id) => showsRoutFlag(id, 9, false));
    expect(shown.length).toBe(5);
  });
});
