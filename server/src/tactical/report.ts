// Tactical Warfare 2.0 — turning a battle's measurements into readable reasons.
//
// Only facts the simulation measured are stated: participation, the elevation multiplier actually
// applied, flank and rear damage, charges, what drained morale, and whether the loser broke or
// was destroyed. The list is ordered by how strongly each factor shows in the numbers.

import type { BattleResult, Side, SideStats } from './types.ts';

const pct = (x: number) => `${Math.round(x * 100)}%`;
const NAME: Record<Side, string> = { 1: 'Blue', 2: 'Red' };

/** Mean elevation multiplier over all damage dealt (1 = flat). */
export const meanElevation = (s: SideStats): number => {
  const d = s.dealt.melee + s.dealt.ranged;
  return d > 0 ? s.dealt.elevWeighted / d : 1;
};

export const totalDealt = (s: SideStats): number => s.dealt.melee + s.dealt.ranged + s.dealt.charge;

export function explain(r: BattleResult): string[] {
  const out: { weight: number; text: string }[] = [];
  const sides = [1, 2] as Side[];
  const w = r.winner;
  if (w && r.end === 'held') {
    const l = (3 - w) as Side, L = r.sides[l];
    out.push({ weight: 10, text: `${NAME[w]} held its position until time ran out (${r.seconds} s): ${NAME[l]} lost ${L.dead} of ${L.start} and gave up the attack.` });
  } else if (w) {
    const l = (3 - w) as Side, L = r.sides[l];
    const share = L.start ? L.alive / L.start : 0;
    out.push({
      weight: 10,
      text: `${NAME[w]} won in ${r.seconds} s: ${NAME[l]} ${L.routing > 0 || L.shattered > 0 ? `broke with ${pct(share)} of its men still alive` : `was cut down to ${pct(share)}`} (${L.routs} routs).`,
    });
  } else out.push({ weight: 10, text: r.end === 'time' ? `No decision after ${r.seconds} s.` : `Both armies broke at ${r.seconds} s.` });
  for (const s of sides) {
    const S = r.sides[s];
    out.push({ weight: 8 * (1 - S.participation), text: `${NAME[s]} fought with ${pct(S.participation)} of its living men at a time on average (peak ${S.peakFighting} of ${S.start}).` });
    const e = meanElevation(S);
    if (Math.abs(e - 1) >= 0.03) out.push({ weight: 30 * Math.abs(e - 1), text: `${NAME[s]} ${e > 1 ? 'struck from above' : 'struck uphill'}: damage ×${e.toFixed(2)} on average.` });
    const dealt = totalDealt(S);
    const fr = dealt > 0 ? (S.dealt.flank + S.dealt.rear) / dealt : 0;
    if (fr >= 0.05) out.push({ weight: 12 * fr, text: `${pct(fr)} of ${NAME[s]}'s damage landed on enemy flanks or rears.` });
    if (S.dealt.ranged > 0) out.push({ weight: 6 * (dealt ? S.dealt.ranged / dealt : 0), text: `${pct(dealt ? S.dealt.ranged / dealt : 0)} of ${NAME[s]}'s damage came from missiles.` });
    if (S.chargesLanded + S.chargesStopped > 0)
      out.push({ weight: 3 + S.chargesStopped * 2, text: `${NAME[s]}: ${S.chargesLanded} charges landed, ${S.chargesStopped} stopped by braced spears.` });
    const causes = Object.entries(S.moraleLoss).sort((a, b) => b[1] - a[1]);
    const total = causes.reduce((a, [, v]) => a + v, 0);
    if (total > 0) {
      const top = causes.filter(([, v]) => v / total >= 0.15).map(([k, v]) => `${k} ${pct(v / total)}`);
      out.push({ weight: 4, text: `${NAME[s]} morale drained by: ${top.join(', ')}.` });
    }
    if (S.staminaEnd < 45) out.push({ weight: (45 - S.staminaEnd) / 8, text: `${NAME[s]} ended ${S.staminaEnd < 20 ? 'exhausted' : 'tired'} (stamina ${S.staminaEnd}).` });
  }
  const k = (s: Side) => (r.sides[(3 - s) as Side].dead || 0) / Math.max(1, r.sides[s].dead);
  for (const s of sides) if (r.sides[s].dead + r.sides[(3 - s) as Side].dead > 0 && k(s) >= 1.5) out.push({ weight: 5, text: `${NAME[s]} killed ${k(s).toFixed(1)} enemies for each man it lost.` });
  return out.sort((a, b) => b.weight - a.weight).map((x) => x.text);
}

/** A one-line, comparable summary of a result. */
export function oneLine(r: BattleResult): string {
  const s = (x: SideStats) => `${x.alive}/${x.start} alive, ${x.steady} steady, ${x.routs} routs, part ${pct(x.participation)}`;
  return `${r.scenario} [${r.variant}] seed ${r.seed}: ${r.seconds}s, winner ${r.winner ? NAME[r.winner] : 'none'} (${r.end}) | Blue ${s(r.sides[1])} | Red ${s(r.sides[2])}`;
}
