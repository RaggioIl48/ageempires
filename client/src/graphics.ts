// Graphics quality presets, Auto hysteresis controller, and local preferences.
// All presets display identical strategic information (fog, ranges, health/morale, units).

export type ResolvedQuality = 'low' | 'medium' | 'high';
export type QualityPreset = ResolvedQuality | 'auto';
export type ShadowMode = 'simple' | 'soft' | 'full';
export type UiScale = 1 | 1.15 | 1.3;

export interface QualityConfig {
  level: ResolvedQuality;
  maxDpr: number;
  terrainBakeScale: number;
  terrainTex: number;
  terrainDetails: boolean;
  shadowMode: ShadowMode;
  maxParticles: number;
  maxStuckArrows: number;
  dustPerFrame: number;
  animBlend: boolean;
  animLodZoom: number;
  animLodUnits: number;
  forceLowResSprites: boolean;
  loUntilScale: number;
  smoothTerrain: boolean;
  minimapIntervalMs: number;
}

export const QUALITY_CONFIGS: Record<ResolvedQuality, QualityConfig> = {
  low: {
    level: 'low',
    maxDpr: 1.0,
    terrainBakeScale: 0.375,
    terrainTex: 6,
    terrainDetails: false,
    shadowMode: 'simple',
    maxParticles: 60,
    maxStuckArrows: 60,
    dustPerFrame: 2,
    animBlend: false,
    animLodZoom: 1.1,
    animLodUnits: 120,
    forceLowResSprites: true,
    loUntilScale: 99,
    smoothTerrain: false,
    minimapIntervalMs: 200,
  },
  medium: {
    level: 'medium',
    maxDpr: 1.5,
    terrainBakeScale: 0.5,
    terrainTex: 8,
    terrainDetails: true,
    shadowMode: 'soft',
    maxParticles: 160,
    maxStuckArrows: 180,
    dustPerFrame: 4,
    animBlend: true,
    animLodZoom: 0.7,
    animLodUnits: 300,
    forceLowResSprites: false,
    loUntilScale: 1.05,
    smoothTerrain: false,
    minimapIntervalMs: 100,
  },
  high: {
    level: 'high',
    maxDpr: 2.0,
    terrainBakeScale: 0.65,
    terrainTex: 10,
    terrainDetails: true,
    shadowMode: 'full',
    maxParticles: 280,
    maxStuckArrows: 300,
    dustPerFrame: 6,
    animBlend: true,
    animLodZoom: 0.45,
    animLodUnits: 600,
    forceLowResSprites: false,
    loUntilScale: 0.75,
    smoothTerrain: true,
    minimapIntervalMs: 80,
  },
};

export interface GraphicsPreferences {
  quality: QualityPreset;
  uiScale: UiScale;
  highContrast: boolean;
  debugPanel: boolean;
  showPerformanceIndicator: boolean;
}

export const DEFAULT_GRAPHICS_PREFS: GraphicsPreferences = {
  quality: 'medium',
  uiScale: 1,
  highContrast: false,
  debugPanel: false,
  showPerformanceIndicator: true,
};

const PREFS_KEY = 'rts.graphics';

export function normalizePrefs(raw: Partial<GraphicsPreferences> | null | undefined): GraphicsPreferences {
  const q = raw?.quality;
  const quality: QualityPreset = q === 'low' || q === 'medium' || q === 'high' || q === 'auto' ? q : DEFAULT_GRAPHICS_PREFS.quality;
  const sc = raw?.uiScale;
  const uiScale: UiScale = sc === 1 || sc === 1.15 || sc === 1.3 ? sc : DEFAULT_GRAPHICS_PREFS.uiScale;
  return {
    quality,
    uiScale,
    highContrast: raw?.highContrast === true,
    debugPanel: raw?.debugPanel === true,
    showPerformanceIndicator: raw?.showPerformanceIndicator !== false,
  };
}

export function loadGraphicsPrefs(): GraphicsPreferences {
  try {
    if (typeof localStorage === 'undefined') return { ...DEFAULT_GRAPHICS_PREFS };
    const text = localStorage.getItem(PREFS_KEY);
    if (!text) return { ...DEFAULT_GRAPHICS_PREFS };
    return normalizePrefs(JSON.parse(text) as Partial<GraphicsPreferences>);
  } catch {
    return { ...DEFAULT_GRAPHICS_PREFS };
  }
}

export function saveGraphicsPrefs(prefs: GraphicsPreferences): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(PREFS_KEY, JSON.stringify(normalizePrefs(prefs)));
  } catch {
    /* storage unavailable */
  }
}

const ORDER: readonly ResolvedQuality[] = ['low', 'medium', 'high'];

/**
 * Automatic quality hysteresis controller:
 * - Starts at 'medium'
 * - Downgrades after 4 consecutive seconds of low FPS (< 34) or slow draw (> 22 ms)
 * - Upgrades after 10 consecutive seconds of smooth headroom (FPS > 55 && drawMs < 9)
 * - Enforces a 15-second cooldown between switches to avoid distracting thrashing
 */
export class AutoQualityController {
  current: ResolvedQuality = 'medium';
  private badSince = -1;
  private goodSince = -1;
  private lastSwitchAt = -Infinity;

  constructor(initial: ResolvedQuality = 'medium') {
    this.current = initial;
  }

  reset(level: ResolvedQuality = 'medium'): void {
    this.current = level;
    this.badSince = -1;
    this.goodSince = -1;
    this.lastSwitchAt = -Infinity;
  }

  /** Observe current sample (fps, drawMs) at timestamp `now` (ms). Returns true if tier changed. */
  observe(fps: number, drawMs: number, now: number): boolean {
    if (fps <= 0) return false;
    if (now - this.lastSwitchAt < 15_000) {
      this.badSince = -1;
      this.goodSince = -1;
      return false;
    }

    const idx = ORDER.indexOf(this.current);
    const bad = fps < 34 || drawMs > 22;
    const good = fps > 55 && drawMs < 9;

    if (bad && idx > 0) {
      this.goodSince = -1;
      if (this.badSince < 0) this.badSince = now;
      if (now - this.badSince >= 4000) {
        this.current = ORDER[idx - 1];
        this.lastSwitchAt = now;
        this.badSince = -1;
        return true;
      }
      return false;
    }
    this.badSince = -1;

    if (good && idx < ORDER.length - 1) {
      if (this.goodSince < 0) this.goodSince = now;
      if (now - this.goodSince >= 10_000) {
        this.current = ORDER[idx + 1];
        this.lastSwitchAt = now;
        this.goodSince = -1;
        return true;
      }
      return false;
    }
    this.goodSince = -1;
    return false;
  }
}

export function resolveQualityConfig(preset: QualityPreset, autoTier: ResolvedQuality): QualityConfig {
  return QUALITY_CONFIGS[preset === 'auto' ? autoTier : preset];
}
