import { encodeUnit } from '../../shared/codec.ts';
import { TACTICAL_FLAGS } from '../../shared/tactics.ts';
import { describe, expect, it } from 'vitest';
import {
  AutoQualityController,
  DEFAULT_GRAPHICS_PREFS,
  QUALITY_CONFIGS,
  loadGraphicsPrefs,
  normalizePrefs,
  resolveQualityConfig,
  saveGraphicsPrefs,
} from '../../client/src/graphics.ts';
import { Particles, puffAtInto, type PuffSample } from '../../client/src/particles.ts';
import {
  TERRAIN_CHUNK_PX,
  chunksInRect,
  computeChunkGrid,
  markDirtyChunksForWorldRect,
} from '../../client/src/terrainRender.ts';
import { ClientState } from '../../client/src/state.ts';
import { buildRegimentCardData, renderRegimentCardHtml } from '../../client/src/regimentCards.ts';
import {
  buildCategoryTabsHtml,
  buildCivilizationInfoCardHtml,
  buildDefenseInfoCardHtml,
  buildTownCenterHeaderHtml,
  categorizeBuildBuilding,
  categorizeBuildingAction,
} from '../../client/src/commandCenter.ts';
import { ACTION_KEYS } from '../../client/src/input.ts';
import { DebugPanel, formatDebugSnapshot } from '../../client/src/debugPanel.ts';
import type { BuildingView, UnitView } from '../../shared/protocol.ts';

function withMockStorage(fn: (store: Map<string, string>) => void): void {
  const store = new Map<string, string>();
  const prev = (globalThis as Record<string, unknown>).localStorage;
  (globalThis as Record<string, unknown>).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => store.delete(k),
  };
  try {
    fn(store);
  } finally {
    if (prev === undefined) delete (globalThis as Record<string, unknown>).localStorage;
    else (globalThis as Record<string, unknown>).localStorage = prev;
  }
}

describe('Graphics Quality Presets & Auto Controller', () => {
  it('defines distinct Low, Medium, and High configs with identical strategic surface', () => {
    expect(QUALITY_CONFIGS.low.maxDpr).toBeLessThan(QUALITY_CONFIGS.medium.maxDpr);
    expect(QUALITY_CONFIGS.medium.maxDpr).toBeLessThan(QUALITY_CONFIGS.high.maxDpr);
    expect(QUALITY_CONFIGS.low.shadowMode).toBe('simple');
    expect(QUALITY_CONFIGS.medium.shadowMode).toBe('soft');
    expect(QUALITY_CONFIGS.high.shadowMode).toBe('full');
    expect(QUALITY_CONFIGS.low.maxParticles).toBeLessThan(QUALITY_CONFIGS.medium.maxParticles);
    expect(QUALITY_CONFIGS.medium.maxParticles).toBeLessThan(QUALITY_CONFIGS.high.maxParticles);

    for (const cfg of Object.values(QUALITY_CONFIGS)) {
      const record = cfg as unknown as Record<string, unknown>;
      expect(record.fogRadius).toBeUndefined();
      expect(record.disableFog).toBeUndefined();
      expect(record.extraVision).toBeUndefined();
    }
  });

  it('persists and normalizes graphics preferences safely', () => {
    withMockStorage((store) => {
      expect(loadGraphicsPrefs()).toEqual(DEFAULT_GRAPHICS_PREFS);
      const prefs = { ...DEFAULT_GRAPHICS_PREFS, quality: 'high', uiScale: 1.3, highContrast: true, debugPanel: true, showPerformanceIndicator: false } as const;
      saveGraphicsPrefs(prefs);
      expect(loadGraphicsPrefs()).toEqual(prefs);

      store.set('rts.graphics', '{"quality":"ultra","uiScale":4,"highContrast":"yes"}');
      expect(loadGraphicsPrefs()).toEqual(DEFAULT_GRAPHICS_PREFS);
      expect(normalizePrefs(undefined)).toEqual(DEFAULT_GRAPHICS_PREFS);
    });
    expect(resolveQualityConfig('auto', 'low')).toBe(QUALITY_CONFIGS.low);
    expect(resolveQualityConfig('high', 'low')).toBe(QUALITY_CONFIGS.high);
  });

  it('uses hysteresis and cooldown to avoid quality flapping', () => {
    const auto = new AutoQualityController('medium');
    expect(auto.observe(22, 30, 1000)).toBe(false);
    expect(auto.observe(22, 30, 4900)).toBe(false);
    expect(auto.observe(22, 30, 5000)).toBe(true);
    expect(auto.current).toBe('low');

    // Immediate recovery spike during 15s cooldown does not flap back up
    expect(auto.observe(60, 4, 8000)).toBe(false);
    expect(auto.observe(60, 4, 19900)).toBe(false);
    expect(auto.current).toBe('low');

    // Sustained good frames after cooldown + 10s upgrade window
    expect(auto.observe(60, 4, 21000)).toBe(false);
    expect(auto.observe(60, 4, 30999)).toBe(false);
    expect(auto.observe(60, 4, 31000)).toBe(true);
    expect(auto.current).toBe('medium');
  });
});

describe('TerrainChunk Grid, Culling & Regional Invalidation', () => {
  it('divides baked terrain into bounded chunks and culls outside viewport', () => {
    const grid = computeChunkGrid(120, 0.5, TERRAIN_CHUNK_PX);
    expect(grid.chunks.length).toBeGreaterThan(1);
    for (const c of grid.chunks) {
      expect(c.bw).toBeLessThanOrEqual(TERRAIN_CHUNK_PX);
      expect(c.bh).toBeLessThanOrEqual(TERRAIN_CHUNK_PX);
      expect(c.wx1).toBeGreaterThan(c.wx0);
      expect(c.wy1).toBeGreaterThan(c.wy0);
      c.dirty = false;
    }

    const first = grid.chunks[0];
    const visible = chunksInRect(grid.chunks, first.wx0 + 10, first.wy0 + 10, first.wx1 - 10, first.wy1 - 10);
    expect(visible.length).toBe(1);
    expect(visible[0]).toBe(first);

    const marked = markDirtyChunksForWorldRect(grid.chunks, first.wx0 + 5, first.wy0 + 5, first.wx0 + 40, first.wy0 + 40);
    expect(marked).toBe(1);
    expect(first.dirty).toBe(true);
    expect(grid.chunks[grid.chunks.length - 1].dirty).toBe(false);
  });
});

describe('Particles Pool Optimization & Limits', () => {
  it('respects dynamic limit, recycles slots without allocation, and computes puffs in-place', () => {
    const p = new Particles();
    p.setLimit(12);
    for (let i = 0; i < 30; i++) {
      p.emitValues(i, i, 0, 1, 0, 2, 2, 6, 100, 1000, 0.4, 'dust');
    }
    expect(p.pool.length).toBe(12);
    expect(p.activeCount(200)).toBe(12);
    expect(p.activeCount(1500)).toBe(0);

    const sample: PuffSample = { x: 0, y: 0, r: 0, a: 0 };
    puffAtInto(p.pool[0], 300, sample);
    expect(sample.r).toBeGreaterThan(2);
    expect(sample.a).toBeGreaterThan(0);

    p.clear();
    expect(p.activeCount(200)).toBe(0);
  });
});

describe('ClientState Cache & Invalidation', () => {
  it('caches computed statsOf/maxHpOf and refreshes when player techs advance', () => {
    const state = new ClientState();
    state.players.set(1, {
      id: 1,
      name: 'Alex',
      color: '#d8434f',
      faction: 'romans',
      connected: true,
    });
    state.eras.set(1, 1);
    state.techs.set(1, '0');
    const baseSpear = state.statsOf(1, 'spearman');
    expect(state.statsOf(1, 'spearman')).toBe(baseSpear);

    const b: BuildingView = { id: 10, owner: 1, type: 'tower', tx: 4, ty: 4, hp: 500, progress: 1 };
    const maxBefore = state.maxHpOf(b);
    expect(state.maxHpOf(b)).toBe(maxBefore);

    // Enable tech bits so unit/building caches invalidate cleanly when mask changes
    state.techs.set(1, 'ffffffffffff');
    const baseAfter = state.statsOf(1, 'spearman');
    expect(baseAfter).not.toBe(baseSpear);
    expect(state.maxHpOf(b)).toBeGreaterThanOrEqual(maxBefore);
  });
});

describe('Regiment Cards & OptionalCombatStates Contract', () => {
  it('computes regiment summary metrics and renders optional combat states only when present', () => {
    const state = new ClientState();
    state.you = 1;
    state.players.set(1, {
      id: 1,
      name: 'Alex',
      color: '#d8434f',
      faction: 'vikings',
      connected: true,
    });
    state.eras.set(1, 2);

    const units: UnitView[] = [
      { id: 1, owner: 1, type: 'archer', x: 5, y: 5, hp: 40, state: 'attacking', rg: 99, morale: 75, st: 60, am: 80, rank: 2 },
      { id: 2, owner: 1, type: 'archer', x: 5.5, y: 5, hp: 20, state: 'attacking', rg: 99, morale: 45, st: 40, am: 60, rank: 1 },
    ];

    const card = buildRegimentCardData(units, state);
    expect(card.soldiersRemaining).toBe(2);
    expect(card.fatigueFrac).toBeCloseTo(0.5);
    expect(card.ammoFrac).toBeCloseTo(0.7);
    expect(card.rank).toBe(2);
    expect(card.formation).toBeNull();
    expect(card.optional).toBeUndefined();

    const htmlNoOpt = renderRegimentCardHtml(card, '<svg></svg>');
    expect(htmlNoOpt).not.toContain('reg-extra');
    expect(htmlNoOpt).not.toContain('Cohesion');
    expect(htmlNoOpt).not.toContain('Braced');

    const withOpt = buildRegimentCardData(units.map((unit) => ({ ...unit, tacticsKnown: true, co: 80, tf: TACTICAL_FLAGS.braced })), state);
    const htmlWithOpt = renderRegimentCardHtml(withOpt, '<svg></svg>');
    expect(htmlWithOpt).toContain('reg-extra');
    expect(htmlWithOpt).toContain('80%');
    expect(htmlWithOpt).toContain('Braced');
  });
});

describe('Command Center Categorization, Hotkey Fix & Debug Panel', () => {
  it('categorizes actions cleanly with non-interactive info cards and zero fake buttons', () => {
    expect(categorizeBuildingAction({ kind: 'train', unit: 'worker' })).toBe('economy');
    expect(categorizeBuildingAction({ kind: 'train', unit: 'swordsman' })).toBe('military');
    expect(categorizeBuildingAction({ kind: 'trade', resource: 'wood', buy: true })).toBe('economy');
    expect(categorizeBuildingAction({ kind: 'research', tech: 'era2' })).toBe('technology');
    expect(categorizeBuildBuilding('tower')).toBe('defense');
    expect(categorizeBuildBuilding('farm')).toBe('economy');
    expect(categorizeBuildBuilding('barracks')).toBe('military');

    const tcHead = buildTownCenterHeaderHtml({ faction: 'romans', era: 2, stage: 2, pop: 18, popCap: 35, idleWorkers: 2, ageQueuePct: 0.5 });
    expect(tcHead).toContain('Romans Town Center');
    expect(tcHead).toContain('Idle workers: <b>2</b>');

    const tabs = buildCategoryTabsHtml('economy', ['all', 'economy', 'technology', 'defense', 'civilization'], 'cc-tab');
    expect(tabs).toContain('data-action="cc-tab"');
    expect(tabs).toContain('aria-selected="true"');

    const defCard = buildDefenseInfoCardHtml({ ownedTowers: 2, ownedWalls: 6, ownedCastles: 1, pop: 18, popCap: 35 });
    expect(defCard).not.toContain('<button');

    const civCard = buildCivilizationInfoCardHtml({ faction: 'romans', era: 2, stage: 1 });
    expect(civCard).not.toContain('<button');
    expect(civCard).toContain('Romans');
  });

  it('removes M from ACTION_KEYS so Mute Sound does not conflict with building/training hotkeys', () => {
    expect(ACTION_KEYS.includes('M' as unknown as (typeof ACTION_KEYS)[number])).toBe(false);
  });

  it('keeps DebugPanel off by default with zero work when hidden and renders clean stats + N/A heap', () => {
    const dbg = new DebugPanel();
    expect(dbg.isVisible()).toBe(false);
    let called = false;
    dbg.pushFrameSample(12);
    dbg.update(() => {
      called = true;
      throw new Error('should not be evaluated while hidden');
    });
    expect(called).toBe(false);
    expect(dbg.stats()).toEqual({ avgMs: 0, p95Ms: 0 });

    const txt = formatDebugSnapshot({
      fps: 60,
      avgFrameMs: 8.4,
      p95FrameMs: 11.2,
      quality: 'auto',
      effectiveQuality: 'medium',
      visibleUnits: 120,
      clientUnits: 200,
      visibleEntities: 180,
      clientEntities: 420,
      renderedSprites: 165,
      particleCount: 24,
      stuckArrows: 10,
      terrainChunksDrawn: 6,
      terrainChunksTotal: 16,
      terrainBakeMs: 38.5,
      timings: { ground: 1.1, units: 5.2 },
      hudMs: 0.45,
      pingMs: 32,
      serverMs: 4.1,
      heapMb: null,
    });
    expect(txt).toContain('FPS 60');
    expect(txt).toContain('auto (medium)');
    expect(txt).toContain('Heap: N/A');
    expect(txt).not.toContain('fogHidden');
  });
});

describe('Integrated regiment cards', () => {
  it('uses the tactical snapshot and clears transient badges when the refreshed state arrives', () => {
    const state = new ClientState();
    state.you = 1;
    const soldier: UnitView = { id: 1, owner: 1, type: 'spearman', x: 5, y: 5, hp: 30, state: 'idle', rg: 7 };
    const snapshot = (units: UnitView[], k: number) => {
      state.apply({ t: 'd', k, u: units.map(encodeUnit) }, k * 100);
      return buildRegimentCardData([...state.units.values()].map(({ v }) => v), state);
    };
    const other = { ...soldier, id: 2 };
    const card = snapshot([
      { ...soldier, fm: 'column', co: 40, tf: TACTICAL_FLAGS.disrupted | TACTICAL_FLAGS.exhausted },
      { ...other, fm: 'column', tf: TACTICAL_FLAGS.braced },
    ], 10);
    expect(card.formation).toBe('Column');
    expect(card.optional).toEqual({ cohesion: 70, braced: true, disrupted: true, exhausted: true });
    expect(renderRegimentCardHtml(card, '')).toContain('Disrupted');
    const refreshed = snapshot([soldier, other], 20);
    expect(refreshed.formation).toBe('Line');
    expect(refreshed.optional).toEqual({ cohesion: 100 });
    expect(renderRegimentCardHtml(refreshed, '')).not.toContain('Disrupted');
    expect(buildRegimentCardData([soldier], state).formation).toBeNull();
  });
});
