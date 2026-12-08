import { BUILDING_DEFS, VISION_PER_LEVEL } from '../../../shared/data.ts';
import { computeVisible, pointVisible, type VisionSource } from '../../../shared/vision.ts';
import type { ClientState } from '../state.ts';
import type { Listener } from './gameEvents.ts';

type MatchView = Pick<ClientState, 'fog' | 'size' | 'height' | 'you' | 'units' | 'buildings' | 'relation' | 'statsOf'>;

function confirmedVision(state: MatchView): Uint8Array {
  const ownOrAlly = (owner: number) => owner === state.you || state.relation(state.you, owner) === 'ally';
  const sources: VisionSource[] = [];

  for (const { v } of state.units.values()) {
    if (v.hp <= 0 || !ownOrAlly(v.owner)) continue;
    // Trim the mobile radius by one tile. The half-tile raster edge and the wire-position
    // rounding (0.005 tiles per axis) both fit inside that margin.
    // Use only base sight: exact server height and wall bonuses are not needed to prove a tile.
    const elevation = state.height.at(v.x, v.y) * VISION_PER_LEVEL;
    sources.push({ x: v.x, y: v.y, r: state.statsOf(v.owner, v.type).sight - 1 - elevation });
  }
  for (const b of state.buildings.values()) {
    if (!ownOrAlly(b.owner)) continue;
    const def = BUILDING_DEFS[b.type];
    const centre = def.size / 2;
    // A player-built foundation can round to 100% on the wire before its full sight is active.
    const sight = def.buildable || b.progress < 1 ? Math.min(2, def.sight) : def.sight;
    sources.push({ x: b.tx + centre, y: b.ty + centre, r: sight + centre });
  }

  const visible = new Uint8Array(state.size * state.size);
  computeVisible(state.size, state.height, sources, visible);
  return visible;
}

/** Create this after applying the server delta, and use it only for that delta. */
export function matchAudioListener(state: MatchView, view: Listener['view']): Listener {
  if (!state.fog) return { view, isVisible: () => true };

  let visible: Uint8Array | undefined;
  return {
    view,
    isVisible(x, y) {
      // No recomputation on ticks with no positional events. Do not read interpolated or
      // previously explored state, or mutate the renderer's independently throttled visibility map.
      visible ??= confirmedVision(state);
      return pointVisible(state.size, visible, x, y);
    },
  };
}
