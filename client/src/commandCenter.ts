import {
  BUILDING_DEFS,
  FACTIONS,
  MEDIEVAL_ERA,
  MEDIEVAL_STAGES,
  POP_CAP_MAX,
  TECH_DEFS,
  UNIT_DEFS,
  eraLabel,
  stageLabel,
  uniquesOf,
  type BuildingType,
  type FactionId,
} from '../../shared/data.ts';
import type { BuildingAction } from './input.ts';

export type CommandCategory = 'all' | 'economy' | 'military' | 'defense' | 'technology' | 'civilization';

export const COMMAND_CATEGORIES: readonly { id: CommandCategory; label: string; icon: string }[] = [
  { id: 'all', label: 'All', icon: '✦' },
  { id: 'economy', label: 'Economy', icon: '🌾' },
  { id: 'military', label: 'Military', icon: '⚔' },
  { id: 'defense', label: 'Defense', icon: '🏰' },
  { id: 'technology', label: 'Technology', icon: '⚙' },
  { id: 'civilization', label: 'Civilization', icon: '⚜' },
];

const ECONOMY_BUILDINGS = new Set<BuildingType>(['house', 'storehouse', 'farm', 'quarry', 'mine', 'woodlot', 'market', 'town_center']);
const DEFENSE_BUILDINGS = new Set<BuildingType>(['tower', 'wall', 'gate', 'fortress']);
const TECH_BUILDINGS = new Set<BuildingType>(['tech_center']);
const CIV_BUILDINGS = new Set<BuildingType>(['wonder']);

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

export function categorizeBuildingAction(action: BuildingAction): CommandCategory {
  if (action.kind === 'trade') return 'economy';
  if (action.kind === 'train') return action.unit === 'worker' ? 'economy' : 'military';
  return 'technology';
}

export function categorizeBuildBuilding(type: BuildingType): CommandCategory {
  if (ECONOMY_BUILDINGS.has(type)) return 'economy';
  if (DEFENSE_BUILDINGS.has(type)) return 'defense';
  if (TECH_BUILDINGS.has(type)) return 'technology';
  if (CIV_BUILDINGS.has(type)) return 'civilization';
  return 'military';
}

export function buildTownCenterHeaderHtml(opts: {
  faction: FactionId;
  era: number;
  stage: number;
  pop: number;
  popCap: number;
  idleWorkers: number;
  ageQueuePct?: number | null;
}): string {
  const f = FACTIONS[opts.faction];
  const ageText = opts.era === MEDIEVAL_ERA ? `${eraLabel(opts.era)} · ${stageLabel(opts.stage)}` : eraLabel(opts.era);
  const idleBadge = opts.idleWorkers > 0 ? `<span class="cc-pill warn">Idle workers: <b>${opts.idleWorkers}</b></span>` : '<span class="cc-pill ok">All workers busy</span>';
  const advBadge = opts.ageQueuePct != null ? `<span class="cc-pill adv">Advancing: <b>${Math.round(opts.ageQueuePct * 100)}%</b></span>` : '';
  return `<div class="cc-header">
    <div class="cc-title"><strong>${esc(f.name)} Town Center</strong> <span class="cc-era">${esc(ageText)}</span></div>
    <div class="cc-meta">
      <span class="cc-pill">Pop <b>${opts.pop}/${opts.popCap}</b> <small>(max ${POP_CAP_MAX})</small></span>
      ${idleBadge}${advBadge}
    </div>
  </div>`;
}

export function buildCategoryTabsHtml(
  active: CommandCategory,
  categories: readonly CommandCategory[],
  actionName: 'cc-tab' | 'build-tab',
): string {
  return `<div class="cc-tabs" role="tablist">${categories
    .map((id) => {
      const def = COMMAND_CATEGORIES.find((c) => c.id === id)!;
      const isOn = active === id;
      return `<button type="button" role="tab" aria-selected="${isOn}" class="cc-tab ${isOn ? 'on' : ''}" data-action="${actionName}" data-arg="${id}">${def.icon} ${def.label}</button>`;
    })
    .join('')}</div>`;
}

export function buildDefenseInfoCardHtml(opts: {
  ownedTowers: number;
  ownedWalls: number;
  ownedCastles: number;
  pop: number;
  popCap: number;
}): string {
  return `<div class="cc-info">
    <div class="cc-info-title">Defense &amp; Fortifications Overview</div>
    <div class="cc-info-grid">
      <span>Watch Towers</span><b>${opts.ownedTowers}</b>
      <span>Wall Segments</span><b>${opts.ownedWalls}</b>
      <span>Fortresses / Castles</span><b>${opts.ownedCastles}</b>
      <span>Housing Cap</span><b>${opts.pop} / ${opts.popCap} (max ${POP_CAP_MAX})</b>
    </div>
    <p class="hint">Select a Worker to construct Towers, Stone Walls, Gates, and Fortresses.</p>
  </div>`;
}

export function buildCivilizationInfoCardHtml(opts: {
  faction: FactionId;
  era: number;
  stage: number;
}): string {
  const f = FACTIONS[opts.faction];
  const uq = uniquesOf(opts.faction);
  const uniqUnits = uq.units.map((u) => esc(UNIT_DEFS[u].label)).join(', ') || 'None';
  const uniqBld = uq.building ? esc(BUILDING_DEFS[uq.building].label) : 'None';
  const ageStr = opts.era === MEDIEVAL_ERA ? `${eraLabel(opts.era)} (${MEDIEVAL_STAGES[opts.stage - 1]?.label ?? ''})` : eraLabel(opts.era);
  return `<div class="cc-info">
    <div class="cc-info-title">${esc(f.name)} — <em>${esc(f.motto)}</em></div>
    <div class="cc-info-grid">
      <span>Current Age</span><b>${esc(ageStr)}</b>
      <span>Unique Units</span><b>${uniqUnits}</b>
      <span>Unique Building</span><b>${uniqBld}</b>
    </div>
    <div class="cc-bonuses">${f.strengths.map((s) => `<span class="up">+ ${esc(s)}</span>`).join(' · ')}</div>
    <div class="cc-bonuses muted">${f.abilities.map((a) => `<span>• ${esc(a)}</span>`).join(' ')}</div>
  </div>`;
}
