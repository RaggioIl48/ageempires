import { describe, expect, it } from 'vitest';
import { GameAudio } from '../../client/src/audio/gameAudio.ts';
import { mapGameEvents } from '../../client/src/audio/gameEvents.ts';
import { matchAudioListener } from '../../client/src/audio/matchVisibility.ts';
import { ClientState } from '../../client/src/state.ts';
import { worldToPx } from '../../client/src/view.ts';
import type { GameEvent, RoomSettings } from '../../shared/protocol.ts';
import { pointVisible } from '../../shared/vision.ts';
import { buildFrame, ClientSync, welcomeMessage } from '../src/net/sync.ts';
import { updateVision } from '../src/sim/vision.ts';
import { FakeContext, fakeStorage } from './audio-fake.ts';
import { flatGame } from './helpers.ts';

const settings: RoomSettings = {
  maxPlayers: 2, mapSize: 'normal', durationMin: 0, diplomacy: 'free',
  chat: true, fog: true, battlePause: 0,
};
const shot = (x1: number, y1: number, x2: number, y2: number, s?: 1 | 2): GameEvent =>
  ({ k: 'shot', x1, y1, x2, y2, ...(s === undefined ? {} : { s }) });

function match(you = 1) {
  const game = flatGame();
  const state = new ClientState();
  const sync = new ClientSync(you);
  game.enableFog();
  state.apply(welcomeMessage(game, you, settings), 0);
  function apply(now: number, events: GameEvent[] = []) {
    updateVision(game.world);
    game.world.events = events;
    const frame = buildFrame(game, 0);
    sync.collect(frame);
    state.apply(sync.build(frame, game), now);
  }
  function hear() {
    const p = worldToPx(14, 14);
    return matchAudioListener(state, { cx: p.px, cy: p.py, w: 3000, h: 1600 });
  }
  return { state, world: game.world, apply, hear };
}

describe('match audio visibility', () => {
  it('places a permitted arrow at its visible arrival after a previously visible shooter leaves sight', () => {
    const { state, world, apply, hear } = match();
    const scout = world.addUnit('scout', 1, 29.5, 26.5);
    const enemy = world.addUnit('warrior', 2, 30.5, 26.5);
    apply(100);
    state.updateVision(100);
    expect(state.visible[26 * 40 + 30]).toBe(1);
    expect(state.units.has(enemy.id)).toBe(true);

    world.units.delete(scout.id);
    apply(110, [
      shot(30.5, 26.5, 6, 6),
      shot(30.5, 26.5, 6, 6, 1),
      shot(30.5, 26.5, 6, 6, 2),
      { k: 'death', x: 30.5, y: 26.5 },
      shot(30.5, 26.5, 30, 31),
    ]);
    expect(state.units.has(enemy.id)).toBe(false);
    expect(state.visible[26 * 40 + 30]).toBe(1);
    expect(state.explored[26 * 40 + 30]).toBe(1);
    expect(state.lastEvents.map(event => event.k)).toEqual(['shot', 'shot', 'shot']);

    const listener = hear();
    const arrival = mapGameEvents([shot(6, 6, 6, 6)], listener);
    expect(arrival).toHaveLength(1);
    expect(mapGameEvents(state.lastEvents, listener)).toEqual(arrival);
  });

  it('does not expand the server visibility boundary when a unit position rounds across a tile', () => {
    const { state, world, apply, hear } = match();
    const worker = world.addUnit('worker', 1, 19.9951, 20.5);
    apply(100, [shot(24.5, 20.5, 20.5, 20.5), shot(24.5, 20.5, 20.5, 20.5, 1)]);
    expect(state.units.get(worker.id)?.v.x).toBe(20);
    expect(pointVisible(world.size, world.visible.get(1)!, 24.5, 20.5)).toBe(false);
    expect(state.lastEvents).toHaveLength(2);
    state.updateVision(100);
    expect(pointVisible(state.size, state.visible, 24.5, 20.5)).toBe(true);

    const listener = hear();
    expect(listener.isVisible(24.5, 20.5)).toBe(false);
    const arrival = mapGameEvents([shot(20.5, 20.5, 20.5, 20.5)], listener);
    expect(arrival).toHaveLength(1);
    expect(mapGameEvents(state.lastEvents, listener)).toEqual(arrival);
  });

  it('does not promote rounded foundation progress into full building sight', () => {
    const { state, world, apply, hear } = match();
    const tower = world.addBuilding('tower', 1, 20, 20, false)!;
    tower.progress = 0.9998;
    apply(100, [shot(25.5, 20.5, 20.5, 20.5, 2)]);
    expect(state.buildings.get(tower.id)?.progress).toBe(1);
    expect(state.lastEvents).toHaveLength(1);
    expect(pointVisible(world.size, world.visible.get(1)!, 25.5, 20.5)).toBe(false);
    state.updateVision(100);
    expect(pointVisible(state.size, state.visible, 25.5, 20.5)).toBe(true);
    expect(mapGameEvents(state.lastEvents, hear())).toEqual([]);
  });

  it('keeps confirmed nearby gunfire audible under fog', () => {
    const { state, apply, hear } = match();
    apply(100, [shot(7, 7, 6, 6, 1), shot(7, 7, 6, 6, 2)]);
    expect(mapGameEvents(state.lastEvents, hear()).map(cue => cue.cue)).toEqual(['musket', 'cannon']);
  });

  it('keeps an own-city warning and combat music even when the incoming gunfire is silent', async () => {
    const { state, world, apply, hear } = match();
    apply(100);
    const town = [...world.buildings.values()].find(building => building.owner === 1)!;
    town.hp -= 15;
    apply(110, [shot(30.5, 26.5, 6, 6, 1)]);
    expect(state.lastDamaged).toEqual([{ kind: 'city', x: 5.5, y: 5.5 }]);
    expect(mapGameEvents(state.lastEvents, hear())).toEqual([]);

    const context = new FakeContext();
    const audio = new GameAudio({ createContext: () => context.asContext(), storage: fakeStorage() });
    try {
      await audio.unlock();
      audio.startMatch({ you: state.you, civilization: 'romans' });
      audio.onDelta({
        events: state.lastEvents, listener: hear(), damaged: true,
        marches: [], battles: [], pendingWars: [],
      });
      const before = context.nodes.length;
      audio.onAlert(state.lastDamaged[0].kind);
      expect(context.nodes.slice(before).some(node => node.kind === 'oscillator' && node.started)).toBe(true);
      expect(audio.music).toBe('combat');
    } finally {
      await audio.dispose();
    }
  });

  it('keeps projectile audio available to the teacher spectator', () => {
    const { state, apply, hear } = match(0);
    apply(100, [shot(30.5, 26.5, 31, 31, 2)]);
    expect(mapGameEvents(state.lastEvents, hear()).map(cue => cue.cue)).toEqual(['cannon']);
  });
});
