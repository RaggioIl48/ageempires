// Tactical Warfare 2.0 — command-line laboratory for the experimental regiment core.
//
//   npx tsx scripts/tactical.ts list
//   npx tsx scripts/tactical.ts run <scenario> [variant] [--seed N] [--replay file.html] [--json file.json]
//   npx tsx scripts/tactical.ts compare <scenario> [--seeds N] [--variants a,b,c]
//   npx tsx scripts/tactical.ts file <scenario.json> [--seed N] [--replay file.html]
//   npx tsx scripts/tactical.ts bench [--sizes 10,20,40] [--men 20]
//   npx tsx scripts/tactical.ts report [--seeds N] [--out docs/tactical-v2]
//
// Nothing here touches the official server, match or data: it only runs the isolated core.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { runBattle, TacticalBattle } from '../server/src/tactical/battle.ts';
import { bench, type BenchRow } from '../server/src/tactical/bench.ts';
import { oneLine } from '../server/src/tactical/report.ts';
import { replayHtml } from '../server/src/tactical/replay-html.ts';
import { SCENARIOS } from '../server/src/tactical/scenarios.ts';
import type { BattleResult, ScenarioSpec, Side } from '../server/src/tactical/types.ts';

const args = process.argv.slice(2);
const flag = (name: string, fallback?: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const positional = args.filter((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--')));

function write(path: string, text: string) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  console.log(`wrote ${path}`);
}

function fail(msg: string): never {
  console.error(msg);
  process.exit(1);
}

function variantOf(scenario: string, variant?: string) {
  const entry = SCENARIOS[scenario] ?? fail(`Unknown scenario "${scenario}". Try: list`);
  const name = variant ?? Object.keys(entry.variants)[0];
  const make = entry.variants[name] ?? fail(`Unknown variant "${name}" of ${scenario}: ${Object.keys(entry.variants).join(', ')}`);
  return { name, make };
}

function runOne(spec: ScenarioSpec, variant: string, seed: number) {
  const b = new TacticalBattle(spec, seed, { variant, replay: Boolean(flag('replay')) });
  const res = b.run();
  console.log(oneLine(res));
  console.log(res.factors.map((f) => `  - ${f}`).join('\n'));
  const replay = flag('replay');
  if (replay && b.replay) write(replay, replayHtml(b.replay, res));
  const json = flag('json');
  if (json) write(json, JSON.stringify(res, null, 2));
}

export interface VariantSummary {
  variant: string;
  seeds: number;
  wins: Record<'blue' | 'red' | 'none', number>;
  seconds: number;
  dead: Record<'blue' | 'red', number>;
  start: Record<'blue' | 'red', number>;
  participation: Record<'blue' | 'red', number>;
  /** Report of the first seed, as an example of what decided it. */
  factors: string[];
}

function summarise(scenario: string, variant: string, seeds: number): VariantSummary {
  const runs: BattleResult[] = [];
  for (let s = 1; s <= seeds; s++) runs.push(runBattle(SCENARIOS[scenario].variants[variant](), s, { variant }));
  const avg = (f: (r: BattleResult) => number) => Math.round((runs.reduce((a, r) => a + f(r), 0) / runs.length) * 10) / 10;
  const side = (s: Side) => (s === 1 ? 'blue' : 'red');
  const wins = { blue: 0, red: 0, none: 0 };
  for (const r of runs) wins[r.winner ? side(r.winner) : 'none']++;
  return {
    variant,
    seeds,
    wins,
    seconds: avg((r) => r.seconds),
    dead: { blue: avg((r) => r.sides[1].dead), red: avg((r) => r.sides[2].dead) },
    start: { blue: runs[0].sides[1].start, red: runs[0].sides[2].start },
    participation: { blue: avg((r) => r.sides[1].participation * 100), red: avg((r) => r.sides[2].participation * 100) },
    factors: runs[0].factors,
  };
}

function table(scenario: string, rows: VariantSummary[]): string {
  const head = `| Variant | Blue wins | Red wins | Draws | Seconds | Blue dead / start | Red dead / start | Fighting at once (B / R) |\n|---|---|---|---|---|---|---|---|`;
  const body = rows
    .map((r) => `| ${r.variant} | ${r.wins.blue}/${r.seeds} | ${r.wins.red}/${r.seeds} | ${r.wins.none} | ${r.seconds} | ${r.dead.blue} / ${r.start.blue} | ${r.dead.red} / ${r.start.red} | ${r.participation.blue}% / ${r.participation.red}% |`)
    .join('\n');
  return `### ${scenario} — ${SCENARIOS[scenario].description}\n\n${head}\n${body}\n`;
}

function compare(scenario: string, seeds: number, only?: string[]): VariantSummary[] {
  const names = Object.keys((SCENARIOS[scenario] ?? fail(`Unknown scenario "${scenario}"`)).variants).filter((v) => !only || only.includes(v));
  return names.map((v) => summarise(scenario, v, seeds));
}

function benchRows(sizes: number[], menPer: number): BenchRow[] {
  return sizes.map((n) => {
    const row = bench(n, 1, menPer);
    console.log(`${String(row.regiments).padStart(4)} regiments (${row.men} men): ${row.msPerSimSecond} ms per simulated second, worst step ${row.worstStepMs} ms, ${row.simSeconds} s simulated`);
    return row;
  });
}

const [cmd, a1, a2] = positional;
switch (cmd) {
  case 'list':
    for (const [k, e] of Object.entries(SCENARIOS)) console.log(`${k.padEnd(18)} ${e.description}\n${' '.repeat(18)} variants: ${Object.keys(e.variants).join(', ')}`);
    break;
  case 'run': {
    const { name, make } = variantOf(a1 ?? fail('run <scenario> [variant]'), a2);
    runOne(make(), name, Number(flag('seed', '1')));
    break;
  }
  case 'file': {
    const spec = JSON.parse(readFileSync(a1 ?? fail('file <scenario.json>'), 'utf8')) as ScenarioSpec;
    runOne(spec, 'file', Number(flag('seed', '1')));
    break;
  }
  case 'compare': {
    const rows = compare(a1 ?? fail('compare <scenario>'), Number(flag('seeds', '10')), flag('variants')?.split(','));
    console.log(table(a1, rows));
    for (const r of rows) console.log(`${r.variant} (seed 1):\n${r.factors.slice(0, 4).map((f) => `  - ${f}`).join('\n')}`);
    break;
  }
  case 'bench':
    benchRows((flag('sizes', '5,10,20,40,80,160') ?? '').split(',').map(Number), Number(flag('men', '20')));
    break;
  case 'report': {
    const seeds = Number(flag('seeds', '20'));
    const out = flag('out', 'docs/tactical-v2')!;
    const all: Record<string, VariantSummary[]> = {};
    let md = `# Tactical Warfare 2.0 — scenario results\n\nGenerated by \`npx tsx scripts/tactical.ts report --seeds ${seeds}\`. Each row is ${seeds} seeds (1–${seeds}) of the same scenario; dead and seconds are means. Replays of seed 1 of every variant are written to \`replays/\` (only a showcase set is committed).\n\n`;
    for (const k of Object.keys(SCENARIOS)) {
      all[k] = compare(k, seeds);
      md += `${table(k, all[k])}\n`;
      for (const v of Object.keys(SCENARIOS[k].variants)) {
        const b = new TacticalBattle(SCENARIOS[k].variants[v](), 1, { variant: v, replay: true });
        const res = b.run();
        writeFileSync(join(mkdirOut(join(out, 'replays')), `${k}--${v}.html`), replayHtml(b.replay!, res));
      }
      console.log(`${k}: ${all[k].length} variants`);
    }
    md += `## Performance\n\n| Regiments | Men | ms per simulated second | Worst step (ms) |\n|---|---|---|---|\n`;
    const rows = benchRows([5, 10, 20, 40, 80, 160], 20);
    md += rows.map((r) => `| ${r.regiments} | ${r.men} | ${r.msPerSimSecond} | ${r.worstStepMs} |`).join('\n') + '\n';
    write(join(out, 'results.md'), md);
    write(join(out, 'results.json'), JSON.stringify({ seeds, scenarios: all, bench: rows }, null, 2));
    break;
  }
  default:
    console.log(readFileSync(new URL(import.meta.url), 'utf8').split('\n').slice(2, 10).map((l) => l.replace(/^\/\/ ?/, '')).join('\n'));
}

function mkdirOut(dir: string): string {
  mkdirSync(dir, { recursive: true });
  return dir;
}
