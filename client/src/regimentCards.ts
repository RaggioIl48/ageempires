import { CATEGORY_LABELS, RANK_NAMES, UNIT_DEFS, regimentSize, type Category, type FactionId, type UnitType } from '../../shared/data.ts';
import type { ClientUnit } from './state.ts';
import type { UnitStats } from '../../shared/stats.ts';
import { TACTICAL_FLAGS } from '../../shared/tactics.ts';

/** Summary of tactical fields received for the regiment. */
export interface OptionalCombatStates {
  cohesion?: number;
  braced?: boolean;
  disrupted?: boolean;
  exhausted?: boolean;
}

export interface RegimentCardStateSource {
  you: number;
  labelOf(owner: number, type: UnitType): string;
  color(owner: number): string;
  faction(owner: number): FactionId;
  statsOf(owner: number, type: UnitType): Pick<UnitStats, 'hp' | 'category'>;
}

export interface RegimentCardData {
  regimentId: number;
  representativeId: number;
  unitType: UnitType;
  unitName: string;
  unitTypeLabel: string;
  unitCategory: Category;
  owner: number;
  color: string;
  soldiersRemaining: number;
  regimentSize: number;
  hpFrac: number;
  moraleFrac: number;
  fatigueFrac: number | null;
  ammoFrac: number | null;
  formation: string | null;
  rank: number;
  activeState: string;
  warn: boolean;
  routing: boolean;
  shattered: boolean;
  shieldWall: boolean;
  guarding: boolean;
  groupNumber: number | null;
  optional?: OptionalCombatStates;
}

function escHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

function formatFormation(raw?: string): string | null {
  if (!raw) return null;
  switch (raw) {
    case 'line':
      return 'Line';
    case 'column':
      return 'Column';
    case 'wedge':
      return 'Wedge';
    case 'square':
      return 'Square';
    case 'loose':
      return 'Loose';
    default:
      return raw.charAt(0).toUpperCase() + raw.slice(1);
  }
}

export function buildRegimentCardData(
  list: readonly ClientUnit['v'][],
  state: RegimentCardStateSource,
  groupNumber: number | null = null,
): RegimentCardData {
  const first = list[0];
  const st = state.statsOf(first.owner, first.type);
  const maxHp = Math.max(1, st.hp);
  let hpSum = 0;
  let moSum = 0;
  let stSum = 0;
  let stCount = 0;
  let amSum = 0;
  let amCount = 0;
  let routCount = 0;
  let maxRank = 0;
  let shattered = false;
  let shieldWall = false;
  let guarding = false;
  let attacking = false;
  let moving = false;
  let tacticalCount = 0;
  let cohesionSum = 0;
  let flags = 0;
  const firstFormation = first.fm ?? 'line';
  let sameFormation = true;

  for (let i = 0; i < list.length; i++) {
    const m = list[i];
    hpSum += m.hp / maxHp;
    moSum += m.morale ?? 100;
    if (m.st !== undefined) {
      stSum += m.st;
      stCount++;
    }
    if (m.am !== undefined) {
      amSum += m.am;
      amCount++;
    }
    if (m.rout) routCount++;
    if (m.sh) shattered = true;
    if (m.sw) shieldWall = true;
    if (m.guard) guarding = true;
    if (m.rank && m.rank > maxRank) maxRank = m.rank;
    if (m.state === 'attacking') attacking = true;
    else if (m.state === 'moving') moving = true;
    if (m.tacticsKnown) {
      tacticalCount++;
      cohesionSum += m.co ?? 100;
      flags |= m.tf ?? 0;
      if ((m.fm ?? 'line') !== firstFormation) sameFormation = false;
    }
  }

  const n = list.length;
  const hpFrac = Math.max(0, Math.min(1, hpSum / n));
  const moraleFrac = Math.max(0, Math.min(1, moSum / n / 100));
  const fatigueFrac = stCount > 0 ? Math.max(0, Math.min(1, stSum / stCount / 100)) : null;
  const ammoFrac = amCount > 0 ? Math.max(0, Math.min(1, amSum / amCount / 100)) : null;
  const routing = routCount * 2 >= n;

  const activeState = routing
    ? shattered
      ? 'Shattered'
      : 'Routing'
    : moraleFrac < 0.45
      ? 'Wavering'
      : shieldWall
        ? 'Shield wall'
        : guarding
          ? 'Guarding'
          : attacking
            ? 'Engaged'
            : moving
              ? 'Marching'
              : 'Idle';

  const formation = shieldWall
    ? 'Shield Wall'
    : tacticalCount === n
      ? sameFormation ? formatFormation(firstFormation) : 'Mixed'
      : null;
  const optional: OptionalCombatStates = {
    ...(tacticalCount > 0 ? { cohesion: cohesionSum / tacticalCount } : {}),
    ...(flags & TACTICAL_FLAGS.braced ? { braced: true } : {}),
    ...(flags & TACTICAL_FLAGS.disrupted ? { disrupted: true } : {}),
    ...(flags & TACTICAL_FLAGS.exhausted ? { exhausted: true } : {}),
  };

  const unitName = state.labelOf(first.owner, first.type);
  const unitTypeLabel = CATEGORY_LABELS[UNIT_DEFS[first.type].category];

  return {
    regimentId: first.rg ?? first.id,
    representativeId: first.id,
    unitType: first.type,
    unitName,
    unitTypeLabel,
    unitCategory: st.category,
    owner: first.owner,
    color: state.color(first.owner),
    soldiersRemaining: n,
    regimentSize: regimentSize(first.type),
    hpFrac,
    moraleFrac,
    fatigueFrac,
    ammoFrac,
    formation,
    rank: maxRank,
    activeState,
    warn: routing || shattered || moraleFrac < 0.45 || optional.disrupted === true,
    routing,
    shattered,
    shieldWall,
    guarding,
    groupNumber,
    ...(tacticalCount > 0 ? { optional } : {}),
  };
}

function pct(v: number): number {
  return Math.round(Math.max(0, Math.min(1, v)) * 100);
}

function miniBar(cls: string, frac: number): string {
  return `<div class="${cls}"><div style="width:${pct(frac)}%"></div></div>`;
}

export function buildRegimentTooltipHtml(card: RegimentCardData): string {
  const rows: string[] = [
    `<div class="tip-title">${escHtml(card.unitName)} <span class="tip-sub">(${escHtml(card.unitTypeLabel)})</span></div>`,
    `<div class="tip-grid">`,
    `<span>Soldiers</span><b>${card.soldiersRemaining}/${card.regimentSize}</b>`,
    `<span>Health</span><b>${pct(card.hpFrac)}%</b>`,
    `<span>Morale</span><b>${pct(card.moraleFrac)}%</b>`,
  ];
  if (card.fatigueFrac !== null) rows.push(`<span>Fatigue</span><b>${pct(card.fatigueFrac)}%</b>`);
  if (card.ammoFrac !== null) rows.push(`<span>Ammo</span><b>${pct(card.ammoFrac)}%</b>`);
  if (card.formation) rows.push(`<span>Formation</span><b>${escHtml(card.formation)}</b>`);
  rows.push(`<span>Experience</span><b>${card.rank > 0 ? `${'▲'.repeat(card.rank)} ${escHtml(RANK_NAMES[card.rank] ?? `Rank ${card.rank}`)}` : 'Recruit'}</b>`);
  rows.push(`<span>State</span><b>${escHtml(card.activeState)}</b>`);

  if (card.optional) {
    if (card.optional.cohesion !== undefined) rows.push(`<span>Cohesion</span><b>${Math.round(card.optional.cohesion)}%</b>`);
    if (card.optional.braced) rows.push(`<span>Stance</span><b>Braced</b>`);
    if (card.optional.disrupted) rows.push(`<span>Order</span><b>Disrupted</b>`);
    if (card.optional.exhausted) rows.push(`<span>Endurance</span><b>Exhausted</b>`);
  }
  if (card.groupNumber !== null) rows.push(`<span>Control group</span><b>${card.groupNumber}</b>`);
  rows.push(`</div>`);
  return rows.join('');
}

export function renderRegimentCardHtml(card: RegimentCardData, iconHtml: string): string {
  const rankBadges = card.rank > 0 ? `<span class="reg-rank" aria-label="Veteran rank ${card.rank}">${'▲'.repeat(Math.min(3, card.rank))}</span>` : '';
  const grpBadge = card.groupNumber !== null ? `<span class="reg-grp" title="Control group ${card.groupNumber}">${card.groupNumber}</span>` : '';
  const fatigued = card.fatigueFrac !== null && card.fatigueFrac < 0.25;
  const stateIcon = card.shattered
    ? '<span class="reg-badge bad" title="Shattered">✕</span>'
    : card.routing
      ? '<span class="reg-badge bad" title="Routing">!</span>'
      : card.shieldWall
        ? '<span class="reg-badge ok" title="Shield wall">🛡</span>'
        : card.guarding
          ? '<span class="reg-badge ok" title="Guard">⚓</span>'
          : card.moraleFrac < 0.45
            ? '<span class="reg-badge warn" title="Wavering">⚠</span>'
            : fatigued
              ? '<span class="reg-badge warn" title="Low stamina">💧</span>'
              : card.activeState === 'Engaged'
                ? '<span class="reg-badge bad" title="Engaged">⚔</span>'
                : '';

  const optionalBadges: string[] = [];
  if (card.optional) {
    if (card.optional.braced) optionalBadges.push('<span class="reg-extra ok" title="Braced">B</span>');
    if (card.optional.disrupted) optionalBadges.push('<span class="reg-extra bad" title="Disrupted">D</span>');
    if (card.optional.exhausted) optionalBadges.push('<span class="reg-extra warn" title="Exhausted">E</span>');
    if (card.optional.cohesion !== undefined) {
      optionalBadges.push(`<span class="reg-extra" title="Cohesion">${Math.round(card.optional.cohesion)}%</span>`);
    }
  }

  const tipPlain = `${card.unitName} (${card.unitTypeLabel}) · ${card.soldiersRemaining}/${card.regimentSize} · HP ${pct(card.hpFrac)}% · Morale ${pct(card.moraleFrac)}%${card.fatigueFrac !== null ? ` · Fatigue ${pct(card.fatigueFrac)}%` : ''}${card.ammoFrac !== null ? ` · Ammo ${pct(card.ammoFrac)}%` : ''} · ${card.activeState}`;
  const tipHtml = buildRegimentTooltipHtml(card);

  return `<div class="card reg ${card.warn ? 'warn' : ''}" data-id="${card.representativeId}" data-reg="${card.regimentId}" data-tip-html="${escHtml(tipHtml)}" aria-label="${escHtml(tipPlain)}" style="color:${escHtml(card.color)}">
    <div class="reg-head">${iconHtml}<span class="count">${card.soldiersRemaining}<small>/${card.regimentSize}</small></span></div>
    ${rankBadges}${grpBadge}${stateIcon}${optionalBadges.length ? `<div class="reg-extras">${optionalBadges.join('')}</div>` : ''}
    <div class="reg-bars">${miniBar('hp', card.hpFrac)}${miniBar('mo', card.moraleFrac)}${card.fatigueFrac !== null ? miniBar('fa', card.fatigueFrac) : ''}${card.ammoFrac !== null ? miniBar('am', card.ammoFrac) : ''}</div>
  </div>`;
}
