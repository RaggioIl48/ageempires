// Development only (anim-demo.html, never part of the game build): reproducible scenes to compare
// how units move and fight. The real authoritative simulation runs in the page and feeds the real
// client state through the real sync code, so two versions of the client see the very same battle.
// It only uses APIs that already existed before Unit Visual System 2.0, so the same two files can
// be dropped into the baseline checkout (tools/anim-compare.mjs).
import type { FactionId, UnitType } from '../../shared/data.ts';
import type { RoomSettings } from '../../shared/protocol.ts';
import { Game } from '../../server/src/sim/game.ts';
import { World, type Unit } from '../../server/src/sim/world.ts';
import { buildFrame, ClientSync, welcomeMessage } from '../../server/src/net/sync.ts';
import { loadArt, preloadGame } from './art.ts';
import { QUALITY_CONFIGS, type ResolvedQuality } from './graphics.ts';
import { Renderer } from './render.ts';
import { ClientState } from './state.ts';
import { Camera, renderDpr } from './view.ts';

const TICK = 100;
const SETTINGS: RoomSettings = { maxPlayers: 3, mapSize: 'small', durationMin: 0, diplomacy: 'free', chat: false, fog: false };

interface Scene {
  title: string;
  zoom: number;
  center: [number, number];
  factions: [FactionId, FactionId, FactionId];
  setup(s: Stage): void;
  /** Orders given at fixed simulation ticks. */
  script?: Record<number, (s: Stage) => void>;
  /** Ticks during which the connection is down (a reconnect follows). */
  outage?: [number, number];
  /** Ids drawn as selected. */
  select?: (s: Stage) => number[];
}

class Stage {
  readonly groups = new Map<string, Unit[]>();
  constructor(readonly game: Game) {}

  /** A block of soldiers of one regiment, `cols` wide, `gap` tiles apart. */
  block(name: string, owner: number, type: UnitType, n: number, x: number, y: number, cols = 4, gap = 0.7): Unit[] {
    const w = this.game.world;
    const reg = n > 1 ? w.newId() : undefined;
    const men: Unit[] = [];
    for (let i = 0; i < n; i++) {
      const u = w.addUnit(type, owner, x + (i % cols) * gap, y + Math.floor(i / cols) * gap);
      if (reg !== undefined) u.reg = reg;
      men.push(u);
    }
    this.groups.set(name, men);
    return men;
  }

  move(name: string, owner: number, x: number, y: number, opts: { walk?: boolean; amove?: boolean } = {}): void {
    const ids = (this.groups.get(name) ?? []).filter((u) => this.game.world.units.has(u.id)).map((u) => u.id);
    if (ids.length) this.game.enqueue(owner, { kind: 'move', unitIds: ids, x, y, formation: 'line', ...opts });
  }
}

const clash = (s: Stage): void => {
  s.block('swords', 1, 'swordsman', 12, 15, 17);
  s.block('spears', 1, 'spearman', 12, 15, 21);
  s.block('bows', 1, 'archer', 8, 12.5, 19);
  s.block('foeSwords', 2, 'swordsman', 12, 25, 17);
  s.block('foeAxes', 2, 'axe_thrower', 8, 27, 20);
  s.block('foeHorse', 2, 'knight', 6, 27, 14, 3, 1);
  s.block('friends', 3, 'spearman', 8, 17, 26);
};

const charge = (s: Stage): void => {
  s.move('swords', 1, 24, 18, { amove: true });
  s.move('spears', 1, 24, 21, { amove: true });
  s.move('foeSwords', 2, 17, 18, { amove: true });
  s.move('foeHorse', 2, 15, 20, { amove: true });
  s.move('friends', 3, 20, 24, { walk: true });
};

const SCENES: Record<string, Scene> = {
  soldier: {
    title: 'One soldier: eight directions, walking, running and a new order mid-move',
    zoom: 2.6,
    center: [20, 20],
    factions: ['romans', 'germans', 'visigoths'],
    setup: (s) => void s.block('one', 1, 'swordsman', 1, 18, 18),
    script: {
      5: (s) => s.move('one', 1, 22, 18, { walk: true }),
      45: (s) => s.move('one', 1, 22, 22, { walk: true }),
      70: (s) => s.move('one', 1, 18, 18, { walk: true }), // new order in mid-stride
      125: (s) => s.move('one', 1, 22, 18),
      150: (s) => s.move('one', 1, 18, 22),
      180: (s) => s.move('one', 1, 18, 18),
    },
    select: (s) => s.groups.get('one')!.map((u) => u.id),
  },
  ranged: {
    title: 'Missiles: throwing axes, horse archers and bolts',
    zoom: 1.9,
    center: [20, 19],
    factions: ['germans', 'romans', 'mongols'],
    setup: (s) => {
      s.block('axes', 1, 'axe_thrower', 6, 17.6, 17, 2, 0.8);
      s.block('bolts', 1, 'scorpion', 2, 15.5, 21, 2, 1.4);
      s.block('horse', 3, 'horse_archer', 4, 18, 14.2, 2, 1.1);
      s.block('targets', 2, 'spearman', 16, 21.4, 16.5, 2, 0.8);
      for (const u of s.groups.get('targets')!) u.hp = 10_000; // they stay up so the volleys go on
    },
    // Everyone holds position, so the volleys can be watched.
    script: {
      1: (s) => {
        for (const [name, owner] of [['axes', 1], ['bolts', 1], ['horse', 3], ['targets', 2]] as const) {
          s.game.enqueue(owner, { kind: 'stance', unitIds: s.groups.get(name)!.map((u) => u.id), guard: true });
        }
      },
    },
  },
  battle: {
    title: 'Regiments: advance, contact, deaths; an allied regiment alongside',
    zoom: 1.3,
    center: [20, 20],
    factions: ['romans', 'germans', 'visigoths'],
    setup: clash,
    script: { 15: charge },
  },
  retreat: {
    title: 'Battle, then our line is ordered back',
    zoom: 1.3,
    center: [18, 20],
    factions: ['romans', 'germans', 'visigoths'],
    setup: clash,
    script: {
      5: charge,
      75: (s) => {
        s.move('swords', 1, 9, 17);
        s.move('spears', 1, 9, 21);
        s.move('bows', 1, 8, 19);
      },
    },
    select: (s) => s.groups.get('swords')!.map((u) => u.id),
  },
  groups: {
    title: 'Several groups on screen at normal zoom',
    zoom: 0.9,
    center: [20, 20],
    factions: ['romans', 'mongols', 'germans'],
    setup: (s) => {
      for (let i = 0; i < 3; i++) {
        s.block(`inf${i}`, 1, i === 1 ? 'swordsman' : 'spearman', 16, 10 + i * 5, 24);
        s.block(`foe${i}`, 2, i === 1 ? 'horse_archer' : 'knight', i === 1 ? 8 : 6, 11 + i * 6, 10, 4, 1);
        s.block(`ally${i}`, 3, 'warrior', 9, 28, 12 + i * 5, 3);
      }
    },
    script: {
      10: (s) => {
        for (let i = 0; i < 3; i++) {
          s.move(`inf${i}`, 1, 11 + i * 6, 17, { walk: i === 0, amove: true });
          s.move(`foe${i}`, 2, 12 + i * 5, 18, { amove: true });
          s.move(`ally${i}`, 3, 23, 14 + i * 4, { walk: true });
        }
      },
    },
  },
  t3: {
    title: 'T3 next-gen art: Viking Huscarls against Mongol Horse Archers, with Romans alongside',
    zoom: 1.6,
    center: [20, 19],
    factions: ['vikings', 'mongols', 'romans'],
    setup: (s) => {
      s.block('huscarls', 1, 'huscarl', 12, 14, 17, 4, 0.75);
      s.block('riders', 2, 'horse_archer', 8, 25, 16, 4, 1.1);
      s.block('legion', 3, 'legionary', 8, 14, 22, 4, 0.75);
    },
    script: {
      10: (s) => {
        s.move('huscarls', 1, 24, 17, { amove: true });
        s.move('riders', 2, 18, 18, { amove: true });
        s.move('legion', 3, 18, 22, { walk: true });
      },
    },
    select: (s) => s.groups.get('huscarls')!.map((u) => u.id),
  },
  reconnect: {
    title: 'Battle with a 3 s connection loss and reconnection',
    zoom: 1.3,
    center: [20, 20],
    factions: ['romans', 'germans', 'visigoths'],
    setup: clash,
    script: { 5: charge },
    outage: [60, 90],
  },
};

async function main(): Promise<void> {
  const params = new URLSearchParams(location.search);
  const name = params.get('scene') ?? 'battle';
  const scene = SCENES[name] ?? SCENES.battle;
  const label = params.get('label') ?? '';
  const header = document.querySelector('header')!;
  const links = Object.keys(SCENES)
    .map((k) => `<a href="?${new URLSearchParams({ ...Object.fromEntries(params), scene: k })}">${k}</a>`)
    .join(' · ');
  header.innerHTML = `<b></b> <span id="title"></span> <span id="status"></span> <nav>${links}</nav>`;
  header.querySelector('b')!.textContent = label || 'Unit animation demo';
  header.querySelector('#title')!.textContent = scene.title;
  const status = header.querySelector('#status') as HTMLElement;

  const world = new World(40);
  const colors = ['#2f6fd6', '#d63a2f', '#2fa35a'];
  scene.factions.forEach((faction, i) => world.addPlayer(i + 1, `P${i + 1}`, colors[i], { x: 3 + i * 16, y: i === 1 ? 3 : 36 }, faction));
  // A town centre each, far off camera, so nobody counts as defeated.
  world.addBuilding('town_center', 1, 1, 36);
  world.addBuilding('town_center', 2, 36, 1);
  world.addBuilding('town_center', 3, 36, 36);
  world.setRelation(1, 3, 'ally');
  const game = new Game(world);
  const stage = new Stage(game);
  scene.setup(stage);

  await loadArt();
  const state = new ClientState();
  let sync = new ClientSync(1);
  const connect = (now: number) => {
    sync = new ClientSync(1);
    state.apply(welcomeMessage(game, 1, SETTINGS), now);
    state.apply(sync.build(buildFrame(game, 0, true), game), now);
  };
  connect(performance.now());

  const canvas = document.getElementById('c') as HTMLCanvasElement;
  const ctx = canvas.getContext('2d')!;
  await preloadGame([...state.players.values()].map((p) => ({ faction: p.faction, color: p.color })), () => {}, ctx);

  const wanted = params.get('quality') ?? 'high';
  const tiers: ResolvedQuality[] = ['high', 'medium', 'low'];
  let quality: ResolvedQuality = wanted in QUALITY_CONFIGS ? (wanted as ResolvedQuality) : 'high';
  const renderer = new Renderer();
  renderer.setQuality(QUALITY_CONFIGS[quality]);
  renderer.setMap(state);

  const cam = new Camera();
  cam.mapSize = world.size;
  const fit = () => {
    const dpr = renderDpr(QUALITY_CONFIGS[quality].maxDpr);
    cam.width = document.documentElement.clientWidth;
    cam.height = Math.max(240, innerHeight - header.offsetHeight);
    canvas.width = Math.round(cam.width * dpr);
    canvas.height = Math.round(cam.height * dpr);
    canvas.style.width = `${cam.width}px`;
    canvas.style.height = `${cam.height}px`;
    cam.zoom = Number(params.get('zoom')) || scene.zoom;
    cam.centerOn(scene.center[0], scene.center[1]);
    return dpr;
  };
  let dpr = fit();
  addEventListener('resize', () => (dpr = fit()));

  const sel = { units: new Set<number>(scene.select?.(stage) ?? []), building: null, node: null };
  const times: number[] = [];
  const probe = { scene: name, tick: 0, avgMs: 0 };
  (window as unknown as { demo: typeof probe }).demo = probe;

  let last = performance.now();
  let owed = 0;
  let down = false;

  // ?bench=1: frames back to back on a simulated clock (no waiting for the browser), timing only the
  // drawing calls (CPU side; the headless software rasterizer would drown the difference).
  // Result: window.demo.bench.
  if (params.get('bench')) {
    const frames = Number(params.get('frames')) || 600;
    const costs: number[] = [];
    let clock = performance.now();
    for (let i = 0; i < frames + 60; i++) {
      clock += 1000 / 60;
      owed += 1000 / 60;
      while (owed >= TICK) {
        owed -= TICK;
        const tick = world.tick + 1;
        scene.script?.[tick]?.(stage);
        game.step();
        const frame = buildFrame(game, 0);
        sync.collect(frame);
        state.apply(sync.build(frame, game), clock);
      }
      const t0 = performance.now();
      renderer.draw(ctx, dpr, cam, state, sel, [], null, clock, null);
      if (i >= 60) costs.push(performance.now() - t0); // the first second warms caches
    }
    costs.sort((a, b) => a - b);
    const at = (q: number) => Number(costs[Math.min(costs.length - 1, Math.floor(costs.length * q))].toFixed(3));
    const units = state.units.size;
    (window as unknown as { demo: unknown }).demo = { scene: name, tick: world.tick, avgMs: 0, bench: { frames: costs.length, units, medianMs: at(0.5), p95Ms: at(0.95), meanMs: Number((costs.reduce((a, b) => a + b, 0) / costs.length).toFixed(3)) } };
    status.textContent = 'bench done';
    return;
  }

  const loop = (now: number) => {
    owed = Math.min(owed + now - last, 500);
    last = now;
    while (owed >= TICK) {
      owed -= TICK;
      const tick = world.tick + 1;
      scene.script?.[tick]?.(stage);
      game.step();
      const offline = !!scene.outage && tick >= scene.outage[0] && tick < scene.outage[1];
      if (offline) {
        down = true;
        continue;
      }
      if (down) {
        down = false;
        connect(now);
        continue;
      }
      const frame = buildFrame(game, 0);
      sync.collect(frame);
      state.apply(sync.build(frame, game), now);
    }
    if (wanted === 'cycle') {
      const next = tiers[Math.floor(world.tick / 40) % tiers.length];
      if (next !== quality) {
        quality = next;
        renderer.setQuality(QUALITY_CONFIGS[quality]);
        dpr = fit();
      }
    }
    const t0 = performance.now();
    renderer.draw(ctx, dpr, cam, state, sel, [], null, now, null);
    times.push(performance.now() - t0);
    if (times.length > 120) times.shift();
    probe.tick = world.tick;
    probe.avgMs = times.reduce((a, b) => a + b, 0) / times.length;
    status.textContent = `${down ? 'CONNECTION LOST · ' : ''}tick ${world.tick} · quality ${quality}`;
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

void main();
