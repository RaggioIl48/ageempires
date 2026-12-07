import { describe, expect, it } from 'vitest';
import { CombatAlertTracker } from '../../client/src/alerts.ts';
import { Input } from '../../client/src/input.ts';
import type { Net } from '../../client/src/net.ts';
import { OnboardingGuide } from '../../client/src/onboarding.ts';
import { OrderTracker } from '../../client/src/orders.ts';
import { ClientState } from '../../client/src/state.ts';
import { Camera } from '../../client/src/view.ts';
import type { Command, UnitView } from '../../shared/protocol.ts';

function seedArmyState(): ClientState {
  const state = new ClientState();
  state.you = 1;
  state.size = 64;
  state.players.set(1, { id: 1, name: 'Player 1', color: '#3b82f6', faction: 'romans', connected: true });
  state.players.set(2, { id: 2, name: 'Player 2', color: '#ef4444', faction: 'gauls', connected: true });

  const addUnit = (v: UnitView) => {
    state.units.set(v.id, { v, prevX: v.x, prevY: v.y, hist: [], face: 0 });
  };
  // Regiment 101: two spearman at (20, 20)
  addUnit({ id: 1, owner: 1, type: 'spearman', x: 20, y: 20, hp: 55, state: 'idle', rg: 101 });
  addUnit({ id: 2, owner: 1, type: 'spearman', x: 20.8, y: 20, hp: 55, state: 'idle', rg: 101 });
  // Regiment 102: two archers at (26, 20)
  addUnit({ id: 3, owner: 1, type: 'archer', x: 26, y: 20, hp: 35, state: 'idle', rg: 102 });
  addUnit({ id: 4, owner: 1, type: 'archer', x: 26.8, y: 20, hp: 35, state: 'idle', rg: 102 });
  // Worker near spears (inside shared drag box) + routing soldier (ignored for idle military)
  addUnit({ id: 5, owner: 1, type: 'worker', x: 20.4, y: 20.4, hp: 30, state: 'idle' });
  addUnit({ id: 6, owner: 1, type: 'swordsman', x: 32, y: 20, hp: 40, state: 'idle', rg: 103, rout: 1 });
  // Enemy unit
  addUnit({ id: 99, owner: 2, type: 'warrior', x: 40, y: 40, hp: 40, state: 'idle' });

  state.buildings.set(200, { id: 200, owner: 1, type: 'town_center', tx: 10, ty: 10, hp: 800, progress: 1 });
  return state;
}

function createInputHarness(state: ClientState) {
  const sent: Command[] = [];
  const winListeners = new Map<string, ((e: unknown) => void)[]>();
  const canvasListeners = new Map<string, ((e: unknown) => void)[]>();
  const prevWindow = (globalThis as Record<string, unknown>).window;
  (globalThis as Record<string, unknown>).window = {
    addEventListener: (ev: string, fn: (e: unknown) => void) => {
      const list = winListeners.get(ev) ?? [];
      list.push(fn);
      winListeners.set(ev, list);
    },
  };
  const canvas = {
    clientWidth: 1280,
    clientHeight: 720,
    style: { cursor: 'default' },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 720 }),
    addEventListener: (ev: string, fn: (e: unknown) => void) => {
      const list = canvasListeners.get(ev) ?? [];
      list.push(fn);
      canvasListeners.set(ev, list);
    },
  } as unknown as HTMLCanvasElement;

  const cam = new Camera();
  cam.width = 1280;
  cam.height = 720;
  cam.mapSize = state.size;
  cam.centerOn(23, 20);

  const net = { command: (c: Command) => sent.push(c) } as unknown as Net;
  const input = new Input(canvas, cam, state, net);

  const fireKey = (code: string, key: string, opts: { ctrlKey?: boolean; shiftKey?: boolean; altKey?: boolean } = {}) => {
    const ev = {
      code,
      key,
      repeat: false,
      ctrlKey: !!opts.ctrlKey,
      metaKey: false,
      shiftKey: !!opts.shiftKey,
      altKey: !!opts.altKey,
      target: null,
      preventDefault: () => {},
    };
    for (const fn of winListeners.get('keydown') ?? []) fn(ev);
  };

  const cleanup = () => {
    if (prevWindow === undefined) delete (globalThis as Record<string, unknown>).window;
    else (globalThis as Record<string, unknown>).window = prevWindow;
  };

  const fireMouseUp = (x: number, y: number, opts: { button?: number; altKey?: boolean; shiftKey?: boolean } = {}) => {
    const ev = {
      button: opts.button ?? 0,
      clientX: x,
      clientY: y,
      altKey: !!opts.altKey,
      shiftKey: !!opts.shiftKey,
    };
    for (const fn of winListeners.get('mouseup') ?? []) fn(ev);
  };

  return { input, cam, sent, fireKey, fireMouseUp, cleanup };
}

describe('Control Groups, Military-First Selection & Idle Military', () => {
  it('supports Ctrl+1 overwrite, Shift+1 append, double-tap center, and dead pruning', () => {
    const state = seedArmyState();
    const h = createInputHarness(state);
    try {
      // Select unit 1 -> regiment 101 (units 1, 2)
      h.input.selectOnly({ kind: 'unit', id: 1 });
      expect([...h.input.sel.units].sort()).toEqual([1, 2]);
      expect(h.input.groupOfUnit(1)).toBeNull();

      // Ctrl+1 saves regiment 101
      h.fireKey('Digit1', '1', { ctrlKey: true });
      expect(h.input.groups.get(1)?.sort()).toEqual([1, 2]);
      expect(h.input.groupOfUnit(1)).toBe(1);
      expect(h.input.groupOfUnit(2)).toBe(1);

      // Select regiment 102 (units 3, 4) and Shift+1 appends to group 1
      h.input.selectOnly({ kind: 'unit', id: 3 });
      expect([...h.input.sel.units].sort()).toEqual([3, 4]);
      h.fireKey('Digit1', '1', { shiftKey: true });
      expect(h.input.groups.get(1)?.sort()).toEqual([1, 2, 3, 4]);
      expect(h.input.groupOfUnit(3)).toBe(1);

      // Ctrl+2 overwrites group 2 with regiment 102 only
      h.fireKey('Digit2', '2', { ctrlKey: true });
      expect(h.input.groups.get(2)?.sort()).toEqual([3, 4]);
      expect(h.input.groupOfUnit(3)).toBe(1); // lowest group index wins in unitToGroup

      // Recall group 1, then remove a unit and prune
      h.input.selectOnly(null);
      h.fireKey('Digit1', '1');
      expect([...h.input.sel.units].sort()).toEqual([1, 2, 3, 4]);

      state.units.delete(2);
      h.input.prune();
      expect(h.input.groups.get(1)?.sort()).toEqual([1, 3, 4]);
      expect(h.input.groupOfUnit(2)).toBeNull();

      // Shift-toggle on regiment card removes entire regiment 102 from selection
      h.input.toggleUnitSelection(3);
      expect([...h.input.sel.units]).toEqual([1]);
    } finally {
      h.cleanup();
    }
  });

  it('cycles idle combat regiments via Comma hotkey while ignoring workers and routing troops', () => {
    const state = seedArmyState();
    const h = createInputHarness(state);
    try {
      // Idle combat regiments: 101 (units 1,2) and 102 (units 3,4); worker #5 & routing #6 ignored
      expect(h.input.idleMilitaryCount()).toBe(2);

      h.fireKey('Comma', ',');
      expect([...h.input.sel.units].sort()).toEqual([1, 2]);

      h.fireKey('Comma', ',');
      expect([...h.input.sel.units].sort()).toEqual([3, 4]);

      // Shift + Comma grabs all idle combat regiments
      h.fireKey('Comma', ',', { shiftKey: true });
      expect([...h.input.sel.units].sort()).toEqual([1, 2, 3, 4]);
    } finally {
      h.cleanup();
    }
  });

  it('fires Space alert jump callback and records military-first selection cleanly', () => {
    const state = seedArmyState();
    const h = createInputHarness(state);
    try {
      let jumped = 0;
      h.input.onJumpAlert = () => jumped++;
      h.fireKey('Space', ' ');
      expect(jumped).toBe(1);

      // Military-first box selection: box covers spearman (20,20) and worker #5 (20.4,20.4) -> keeps regiment 101 only
      const p0 = h.cam.worldToScreen(19.5, 19.5);
      const p1 = h.cam.worldToScreen(21.5, 21.5);
      (h.input as unknown as { leftDown: { x: number; y: number } }).leftDown = { x: p0.sx, y: p0.sy };
      h.input.dragBox = { x0: Math.min(p0.sx, p1.sx), y0: Math.min(p0.sy, p1.sy), x1: Math.max(p0.sx, p1.sx), y1: Math.max(p0.sy, p1.sy) };
      h.fireMouseUp(p1.sx, p1.sy, { button: 0, altKey: false });
      expect([...h.input.sel.units].sort()).toEqual([1, 2]);
      expect(h.input.sel.units.has(5)).toBe(false);

      // Holding Alt in box selection includes workers alongside combat troops
      (h.input as unknown as { leftDown: { x: number; y: number } }).leftDown = { x: p0.sx, y: p0.sy };
      h.input.dragBox = { x0: Math.min(p0.sx, p1.sx), y0: Math.min(p0.sy, p1.sy), x1: Math.max(p0.sx, p1.sx), y1: Math.max(p0.sy, p1.sy) };
      h.fireMouseUp(p1.sx, p1.sy, { button: 0, altKey: true });
      expect([...h.input.sel.units].sort()).toEqual([1, 2, 5]);
    } finally {
      h.cleanup();
    }
  });
});

describe('OrderTracker Pending Destinations & Queues', () => {
  it('tracks single orders, Shift-queued waypoints, target tracking, arrival pop, and stop clear', () => {
    const state = seedArmyState();
    const orders = new OrderTracker();

    orders.setOrder([1, 2], { kind: 'move', x: 30, y: 20, issuedAt: 1000 }, false);
    orders.setOrder([1, 2], { kind: 'amove', x: 40, y: 25, issuedAt: 1000 }, true);
    expect(orders.getQueue(1).length).toBe(2);

    const routes = orders.getRegimentRoutes(new Set([1, 2]), state);
    expect(routes.length).toBe(1);
    expect(routes[0].groupId).toBe(101);
    expect(routes[0].waypoints.map((w) => w.kind)).toEqual(['move', 'amove']);

    // Simulate units arriving near first waypoint (within 1.5 tiles after 350ms)
    state.units.get(1)!.v.x = 29.8;
    state.units.get(1)!.v.y = 20.1;
    state.units.get(2)!.v.x = 30.1;
    state.units.get(2)!.v.y = 20.1;
    orders.reconcile(state, 1600);
    expect(orders.getQueue(1).map((w) => w.kind)).toEqual(['amove']);

    // Attack order updates destination live while target exists and clears when stopped
    orders.setOrder([1, 2], { kind: 'attack', x: 40, y: 40, targetId: 99, issuedAt: 1600 }, false);
    state.units.get(99)!.v.x = 42;
    orders.reconcile(state, 1700);
    expect(orders.getQueue(1)[0].x).toBe(42);

    orders.clearUnits([1, 2]);
    expect(orders.size).toBe(0);
  });
});

describe('CombatAlertTracker & OnboardingGuide', () => {
  it('suppresses in-viewport damage, deduplicates nearby alerts, expires old alerts, and enforces cooldown', () => {
    const tracker = new CombatAlertTracker();
    const view = { x0: 10, y0: 10, x1: 30, y1: 30 };

    // Inside camera view -> suppressed
    expect(tracker.recordDamage('army', 20, 20, 1000, view)).toBeNull();

    // Off-screen city attack -> alert emitted
    const cityAlert = tracker.recordDamage('city', 50, 50, 1000, view);
    expect(cityAlert?.kind).toBe('city');
    expect(tracker.activeAlerts(2000).length).toBe(1);

    // Nearby duplicate within 14 tiles -> ignored
    expect(tracker.recordDamage('city', 54, 52, 2500, view)).toBeNull();

    // Same category far away before 12s cooldown -> minimap ping updated, toast throttled
    expect(tracker.recordDamage('city', 5, 5, 3000, view)).toBeNull();
    expect(tracker.activePings(3000).length).toBe(2);

    // Different category off-screen -> emits second toast
    const armyAlert = tracker.recordDamage('army', 5, 60, 4000, view);
    expect(armyAlert?.kind).toBe('army');
    expect(tracker.latestAlert(4500)?.id).toBe(armyAlert!.id);

    // Expiry after 7s
    expect(tracker.activeAlerts(12_000).length).toBe(0);
  });

  it('tracks first-time onboarding progress and localStorage dismiss/reopen safely', () => {
    const store = new Map<string, string>();
    const prev = (globalThis as Record<string, unknown>).localStorage;
    (globalThis as Record<string, unknown>).localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, String(v)),
    };
    try {
      const guide = new OnboardingGuide();
      expect(guide.isVisible(false)).toBe(true);
      expect(guide.isVisible(true)).toBe(false);

      expect(guide.complete('select')).toBe(true);
      expect(guide.complete('select')).toBe(false);
      expect(guide.renderHtml()).toContain('1/5');

      guide.dismiss();
      expect(guide.isVisible(false)).toBe(false);
      expect(new OnboardingGuide().isVisible(false)).toBe(false);

      guide.reopen();
      expect(guide.isVisible(false)).toBe(true);
    } finally {
      if (prev === undefined) delete (globalThis as Record<string, unknown>).localStorage;
      else (globalThis as Record<string, unknown>).localStorage = prev;
    }
  });
});
