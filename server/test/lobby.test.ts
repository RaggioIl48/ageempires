// Phase 3: rooms, teacher, students, reconnection (no network: fake connections).
import { describe, expect, it, vi } from 'vitest';
import { STARTING_UNITS, TILE_WATER } from '../../shared/data.ts';
import { CODE_ALPHABET, parseClientMessage, type ClientMessage, type RoomSettings, type ServerMessage } from '../../shared/protocol.ts';
import type { Conn } from '../src/lobby/conn.ts';
import { Lobby } from '../src/lobby/lobby.ts';
import type { Room } from '../src/lobby/room.ts';
import * as mapgen from '../src/sim/mapgen.ts';

class FakeConn implements Conn {
  role: Conn['role'] = 'none';
  room: Room | null = null;
  pinFails = 0;
  closed = false;
  inbox: ServerMessage[] = [];
  constructor(readonly isLocal = false) {}
  send(msg: ServerMessage): void {
    this.inbox.push(JSON.parse(JSON.stringify(msg)));
  }
  congested(): boolean {
    return false;
  }
  close(): void {
    this.closed = true;
  }
  /** Last received message of that type. */
  last<T extends ServerMessage['t']>(t: T): Extract<ServerMessage, { t: T }> | undefined {
    for (let i = this.inbox.length - 1; i >= 0; i--) if (this.inbox[i].t === t) return this.inbox[i] as Extract<ServerMessage, { t: T }>;
    return undefined;
  }
  all<T extends ServerMessage['t']>(t: T): Extract<ServerMessage, { t: T }>[] {
    return this.inbox.filter((m) => m.t === t) as Extract<ServerMessage, { t: T }>[];
  }
}

const SETTINGS: RoomSettings = { maxPlayers: 4, mapSize: 'normal', durationMin: 0, diplomacy: 'free', chat: true, fog: false, battlePause: 0 };

function setup(settings: RoomSettings = SETTINGS) {
  const lobby = new Lobby({ pin: '4321', urls: () => ['http://192.168.1.20:8080'], seed: () => 77 });
  const teacher = new FakeConn(true);
  const send = (c: Conn, m: ClientMessage) => lobby.handle(c, m);
  send(teacher, { t: 'teacher' });
  send(teacher, { t: 'createRoom', settings });
  const code = [...lobby.rooms.keys()][0];
  const room = lobby.rooms.get(code)!;
  const student = (name: string, token?: string) => {
    const c = new FakeConn();
    send(c, { t: 'join', code, name, token });
    return c;
  };
  return { lobby, teacher, send, code, room, student };
}

describe('teacher', () => {
  it('on the server computer they get in without a PIN; from another one they need the right PIN', () => {
    const lobby = new Lobby({ pin: '4321', urls: () => [] });
    const local = new FakeConn(true);
    lobby.handle(local, { t: 'teacher' });
    expect(local.last('teacherOk')).toBeDefined();
    const remote = new FakeConn(false);
    lobby.handle(remote, { t: 'teacher', pin: '0000' });
    expect(remote.last('error')?.message).toMatch(/Wrong/);
    expect(remote.role).toBe('none');
    lobby.handle(remote, { t: 'teacher', pin: '4321' });
    expect(remote.role).toBe('teacher');
  });

  it('after 5 wrong PINs the connection is cut (no guessing)', () => {
    const lobby = new Lobby({ pin: '4321', urls: () => [] });
    const c = new FakeConn(false);
    for (let i = 0; i < 5; i++) lobby.handle(c, { t: 'teacher', pin: String(1000 + i) });
    expect(c.closed).toBe(true);
  });

  it('testing alone: a "student" on the teacher\'s computer can start their room; one on another computer cannot', () => {
    const { lobby, code, room } = setup();
    const remote = new FakeConn(false);
    lobby.handle(remote, { t: 'join', code, name: 'Remote' });
    expect(remote.last('joined')?.host).toBe(false);
    lobby.handle(remote, { t: 'start', code });
    expect(room.phase).toBe('lobby');
    const local = new FakeConn(true);
    lobby.handle(local, { t: 'join', code, name: 'Teacher testing' });
    expect(local.last('joined')?.host).toBe(true);
    lobby.handle(local, { t: 'start', code });
    expect(room.phase).toBe('playing');
    expect(local.last('welcome')).toBeDefined();
  });

  it('online (another computer): the teacher testing as a student starts with their PIN; a wrong PIN does not work', () => {
    const { lobby, code, room } = setup();
    const t = new FakeConn(false);
    lobby.handle(t, { t: 'join', code, name: 'Teacher' });
    lobby.handle(t, { t: 'start', code, pin: '0000' });
    expect(room.phase).toBe('lobby');
    expect(t.last('error')?.message).toMatch(/PIN/);
    lobby.handle(t, { t: 'start', code });
    expect(room.phase).toBe('lobby');
    lobby.handle(t, { t: 'start', code, pin: '4321' });
    expect(room.phase).toBe('playing');
  });

  it('a local student can only start THEIR room, not someone else\'s', () => {
    const { lobby, teacher, code } = setup();
    lobby.handle(teacher, { t: 'createRoom', settings: SETTINGS });
    const other = [...lobby.rooms.keys()].find((c) => c !== code)!;
    const local = new FakeConn(true);
    lobby.handle(local, { t: 'join', code, name: 'Ana' });
    lobby.handle(local, { t: 'start', code: other });
    expect(lobby.rooms.get(other)!.phase).toBe('lobby');
  });

  it('a student cannot create, start or end games', () => {
    const { send, code, student, room } = setup();
    const s = student('Ana');
    send(s, { t: 'createRoom', settings: SETTINGS });
    expect(s.last('error')?.message).toMatch(/Only the teacher/);
    send(s, { t: 'start', code });
    expect(s.last('error')?.message).toMatch(/Wrong teacher PIN/);
    send(s, { t: 'end', code });
    expect(s.last('error')?.message).toMatch(/Only the teacher/);
    expect(room.phase).toBe('lobby');
  });

  it('creates rooms with an easy code (4 letters, no O/I/L) and sees them in their panel', () => {
    const { teacher, code } = setup();
    expect(code).toHaveLength(4);
    for (const ch of code) expect(CODE_ALPHABET).toContain(ch);
    expect(teacher.last('rooms')?.rooms.map((r) => r.code)).toContain(code);
    expect(teacher.last('teacherOk')?.urls).toEqual(['http://192.168.1.20:8080']);
  });
});

describe('starting a room', () => {
  it('reports a map failure, preserves the lobby and lets the teacher retry while another room keeps playing', () => {
    const { lobby, teacher, send, code, room, student } = setup();
    const departed = student('Departed');
    const ana = student('Ana');
    const bruno = student('Bruno');
    send(departed, { t: 'leave' });
    const waiting = room.view().members;
    expect(waiting.map((member) => member.id)).toEqual([2, 3]);

    send(teacher, { t: 'createRoom', settings: SETTINGS });
    const otherCode = [...lobby.rooms.keys()].find((key) => key !== code)!;
    send(new FakeConn(), { t: 'join', code: otherCode, name: 'Second room student' });
    send(teacher, { t: 'start', code: otherCode });
    const otherGame = lobby.rooms.get(otherCode)!.game!;
    const tickBefore = otherGame.world.tick;

    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const generate = vi.spyOn(mapgen, 'generateWorld').mockImplementationOnce(() => {
      throw new Error('Could not generate a valid map');
    });
    try {
      send(teacher, { t: 'start', code });
      expect(teacher.last('error')?.message).toMatch(/could not create the map/i);
      expect(room.view().members).toEqual(waiting);
      expect(room.phase).toBe('lobby');
      expect(room.game).toBeNull();
      expect(ana.last('welcome')).toBeUndefined();
      expect(bruno.last('welcome')).toBeUndefined();
      expect(log).toHaveBeenCalledOnce();

      lobby.tickAll();
      expect(otherGame.world.tick).toBe(tickBefore + 1);

      send(teacher, { t: 'setSettings', code, settings: { ...SETTINGS, mapSize: 'large' } });
      send(teacher, { t: 'start', code });
      expect(room.phase).toBe('playing');
      expect(ana.last('welcome')?.you).toBe(1);
      expect(bruno.last('welcome')?.you).toBe(2);
    } finally {
      generate.mockRestore();
      log.mockRestore();
    }
  });
});

describe('students in the lobby', () => {
  it('join with name and code; they get a token; a wrong code fails', () => {
    const { send, student, teacher } = setup();
    const ana = student('Ana');
    const joined = ana.last('joined')!;
    expect(joined.token).toMatch(/^[0-9a-f]{32}$/);
    expect(ana.last('room')?.room.members.map((m) => m.name)).toEqual(['Ana']);
    expect(teacher.last('room')?.room.members).toHaveLength(1);
    const lost = new FakeConn();
    send(lost, { t: 'join', code: 'ZZZZ', name: 'Bruno' });
    expect(lost.last('error')?.message).toMatch(/No game exists/);
  });

  it('repeated names get a number, and each one gets a different color', () => {
    const { student } = setup();
    student('Ana');
    const b = student('ana');
    const members = b.last('room')!.room.members;
    expect(members.map((m) => m.name)).toEqual(['Ana', 'ana 2']);
    expect(new Set(members.map((m) => m.color)).size).toBe(2);
  });

  it('they choose faction and color; a color already taken is refused', () => {
    const { send, student } = setup();
    const ana = student('Ana');
    const bruno = student('Bruno');
    send(ana, { t: 'choose', faction: 'mongols', color: '#e0b020' });
    const view = ana.last('room')!.room.members.find((m) => m.name === 'Ana')!;
    expect(view.faction).toBe('mongols');
    expect(view.color).toBe('#e0b020');
    send(bruno, { t: 'choose', color: '#e0b020' });
    expect(bruno.last('error')?.message).toMatch(/color/);
  });

  it('when the room is full nobody else gets in', () => {
    const { student } = setup();
    for (const n of ['A', 'B', 'C', 'D']) student(n);
    expect(student('E').last('error')?.message).toMatch(/full/);
  });

  it('leaving the lobby frees up the spot', () => {
    const { send, student, room } = setup();
    const a = student('A');
    student('B');
    send(a, { t: 'leave' });
    expect(room.view().members.map((m) => m.name)).toEqual(['B']);
  });

  it('the teacher can remove a student from the lobby', () => {
    const { send, student, room, teacher, code } = setup();
    const a = student('A');
    const id = a.last('joined')!.memberId;
    send(teacher, { t: 'kick', code, memberId: id });
    expect(a.last('kicked')).toBeDefined();
    expect(a.closed).toBe(true);
    expect(room.view().members).toHaveLength(0);
  });
});

describe('game', () => {
  function started() {
    const s = setup();
    const ana = s.student('Ana');
    const bruno = s.student('Bruno');
    s.send(ana, { t: 'choose', faction: 'mongols', color: '#e0772a' });
    s.send(bruno, { t: 'choose', faction: 'vikings', color: '#e0b020' });
    s.send(s.teacher, { t: 'start', code: s.code });
    return { ...s, ana, bruno };
  }

  it('on start each student receives the map with their name, faction and color', () => {
    const { ana, bruno, room } = started();
    expect(room.phase).toBe('playing');
    const wa = ana.last('welcome')!, wb = bruno.last('welcome')!;
    expect(wa.you).toBe(1);
    expect(wb.you).toBe(2);
    expect(wa.players.map((p) => [p.name, p.faction, p.color])).toEqual([
      ['Ana', 'mongols', '#e0772a'],
      ['Bruno', 'vikings', '#e0b020'],
    ]);
    expect(ana.last('d')?.u?.length).toBeGreaterThan(0); // first message: the whole state
  });

  it('after starting, orders only move your own units', () => {
    const { room, send, ana, lobby } = started();
    const w = room.game!.world;
    const mine = [...w.units.values()].find((u) => u.owner === 1)!;
    const theirs = [...w.units.values()].find((u) => u.owner === 2)!;
    const before = { x: theirs.x, y: theirs.y };
    const myStart = { x: mine.x, y: mine.y };
    send(ana, { t: 'cmd', cmd: { kind: 'move', unitIds: [mine.id, theirs.id], x: w.size / 2, y: w.size / 2 } });
    for (let i = 0; i < 20; i++) lobby.tickAll();
    expect(Math.hypot(mine.x - myStart.x, mine.y - myStart.y)).toBeGreaterThan(1); // mine moved
    expect({ x: theirs.x, y: theirs.y }).toEqual(before); // theirs did not
  });

  it('reconnection: with their token they return to the SAME player and see everything', () => {
    const { lobby, ana, room, code } = started();
    const token = ana.last('joined')!.token;
    lobby.disconnect(ana);
    expect(room.game!.world.players.get(1)!.connected).toBe(false);
    for (let i = 0; i < 10; i++) lobby.tickAll();
    const again = new FakeConn();
    lobby.handle(again, { t: 'join', code, name: 'Ana', token });
    expect(again.last('welcome')?.you).toBe(1);
    expect(again.last('d')?.u?.length).toBeGreaterThan(0);
    expect(room.game!.world.players.get(1)!.connected).toBe(true);
    expect(room.view().members).toHaveLength(2);
  });

  it('if they open the game in another tab, the old one is closed', () => {
    const { lobby, ana, code } = started();
    const token = ana.last('joined')!.token;
    const tab2 = new FakeConn();
    lobby.handle(tab2, { t: 'join', code, name: 'Ana', token });
    expect(ana.closed).toBe(true);
    expect(tab2.last('welcome')?.you).toBe(1);
  });

  it('a student removed during the game cannot come back with their token', () => {
    const { lobby, ana, teacher, code, room } = started();
    const { token, memberId } = ana.last('joined')!;
    lobby.handle(teacher, { t: 'kick', code, memberId });
    const again = new FakeConn();
    lobby.handle(again, { t: 'join', code, name: 'Ana', token });
    expect(again.last('error')?.message).toMatch(/removed you/);
    expect(room.view().members.map((m) => m.name)).toEqual(['Bruno']);
  });

  it('tactical pause: the game freezes, orders given during it start when it resumes', () => {
    const { lobby, teacher, code, room, ana } = started();
    lobby.handle(teacher, { t: 'pause', code, paused: true });
    expect(ana.last('paused')?.paused).toBe(true);
    const tick = room.game!.world.tick;
    const w = room.game!.world;
    const unit = [...w.units.values()].find((u) => u.owner === 1)!;
    const x0 = unit.x;
    lobby.handle(ana, { t: 'cmd', cmd: { kind: 'move', unitIds: [unit.id], x: unit.x + 5, y: unit.y } });
    for (let i = 0; i < 10; i++) lobby.tickAll();
    expect(room.game!.world.tick).toBe(tick);
    expect(unit.x).toBe(x0); // quieto mientras dura la pausa
    lobby.handle(teacher, { t: 'pause', code, paused: false });
    for (let i = 0; i < 5; i++) lobby.tickAll();
    expect(room.game!.world.tick).toBe(tick + 5);
    expect(unit.x).toBeGreaterThan(x0); // la orden dada en pausa se cumplió
  });

  it('a battle that starts never pauses the game, even if old settings still ask for a battle pause', () => {
    const { lobby, room, ana } = started();
    (room.settings as RoomSettings & { battlePause?: number }).battlePause = 10; // legacy field from an old config
    const w = room.game!.world;
    const tick = w.tick;
    w.battlesOpened++; // as if a battle had just started
    for (let i = 0; i < 3; i++) lobby.tickAll();
    expect(room.paused).toBe(false);
    expect(ana.last('paused')).toBeUndefined();
    expect(w.tick).toBe(tick + 3); // the simulation keeps running in real time
  });

  it('the teacher ends the game: everyone receives the summary', () => {
    const { lobby, teacher, code, ana, bruno } = started();
    lobby.handle(teacher, { t: 'end', code });
    for (const c of [ana, bruno]) {
      const end = c.last('ended')!;
      expect(end.reason).toMatch(/ended/);
      expect(end.summary.map((p) => p.name)).toEqual(['Ana', 'Bruno']);
    }
  });

  it('with a time limit the game ends on its own', () => {
    const s = setup();
    s.send(s.teacher, { t: 'setSettings', code: s.code, settings: { ...SETTINGS, durationMin: 1 } });
    const a = s.student('Ana');
    s.send(s.teacher, { t: 'start', code: s.code });
    for (let i = 0; i < 601; i++) s.lobby.tickAll();
    expect(s.room.phase).toBe('ended');
    expect(a.last('ended')?.reason).toMatch(/Time is up/);
    expect(a.all('d').some((d) => d.clk && d.clk[1] === 60)).toBe(true);
  });

  it('the teacher watches: sees the whole game and the economy of each player', () => {
    const { lobby, teacher, code } = started();
    lobby.handle(teacher, { t: 'watch', code });
    expect(teacher.last('welcome')?.you).toBe(0);
    for (let i = 0; i < 12; i++) lobby.tickAll();
    const withEco = teacher.all('d').filter((d) => d.ecoAll);
    expect(withEco.length).toBeGreaterThan(0);
    expect(Object.keys(withEco[0].ecoAll!)).toEqual(['1', '2']);
    // Stops watching: no more messages arrive.
    lobby.handle(teacher, { t: 'unwatch' });
    const count = teacher.all('d').length;
    for (let i = 0; i < 5; i++) lobby.tickAll();
    expect(teacher.all('d').length).toBe(count);
  });

  it('the teacher cannot give orders to units (only watches)', () => {
    const { lobby, teacher, code, room } = started();
    lobby.handle(teacher, { t: 'watch', code });
    const u = [...room.game!.world.units.values()][0];
    const before = { x: u.x, y: u.y };
    lobby.handle(teacher, { t: 'cmd', cmd: { kind: 'move', unitIds: [u.id], x: 1, y: 1 } });
    for (let i = 0; i < 10; i++) lobby.tickAll();
    expect({ x: u.x, y: u.y }).toEqual(before);
  });

  it('closing the room sends everyone back to the start screen', () => {
    const { lobby, teacher, code, ana } = started();
    lobby.handle(teacher, { t: 'closeRoom', code });
    expect(ana.last('kicked')?.message).toMatch(/closed/);
    expect(lobby.rooms.has(code)).toBe(false);
  });
});

describe('joining an active game', () => {
  function active(settings: Partial<RoomSettings> = {}) {
    const s = setup({ ...SETTINGS, ...settings });
    const ana = s.student('Ana');
    const bruno = s.student('Bruno');
    s.send(s.teacher, { t: 'start', code: s.code });
    expect(s.room.phase).toBe('playing');
    return { ...s, ana, bruno, world: s.room.game!.world };
  }

  it('reports the current room phase without admitting a visitor', () => {
    const s = setup();
    const visitor = new FakeConn();
    s.send(visitor, { t: 'roomLookup', code: s.code });
    expect(visitor.last('roomLookupResult')).toMatchObject({ code: s.code, phase: 'lobby' });
    expect(s.room.view().members).toHaveLength(0);
    s.student('Ana');
    s.send(s.teacher, { t: 'start', code: s.code });
    s.send(visitor, { t: 'roomLookup', code: s.code });
    expect(visitor.last('roomLookupResult')).toMatchObject({ phase: 'playing', allowLateJoin: true });
    expect(visitor.room).toBeNull();
  });

  it('creates a standard Tribal settlement during battle and filters the first frame', () => {
    const s = active({ fog: true, maxEra: 4 });
    const { world } = s;
    const first = world.players.get(1)!;
    const enemy = [...world.units.values()].find((u) => u.owner === 1)!;
    world.battles.push({
      id: 999, attacker: 2, defender: 1, x: first.start.x, y: first.start.y, r: 10,
      startTick: 0, endTick: 100, as: 0, ds: 0, a0: 0, d0: 0,
      aIds: new Set(), dIds: new Set(), siege: false, buildings: new Set(),
    });
    const before = { tick: world.tick, map: world.tiles, units: world.units.size, stock: { ...first.resources } };
    const carla = new FakeConn();
    s.send(carla, { t: 'join', code: s.code, name: 'Carla', faction: 'vikings' });
    const joined = carla.last('joined')!;
    const player = world.players.get(joined.memberId)!;
    expect(joined.token).toMatch(/^[0-9a-f]{32}$/);
    expect(player).toMatchObject({ name: 'Carla', faction: 'vikings', era: 1, techs: first.techs, resources: before.stock, connected: true });
    expect(world.maxEra).toBe(4);
    expect([...world.units.values()].filter((u) => u.owner === player.id).map((u) => u.type)).toEqual(STARTING_UNITS);
    expect([...world.buildings.values()].filter((b) => b.owner === player.id).map((b) => b.type)).toEqual(['town_center']);
    expect(world.units.size).toBe(before.units + STARTING_UNITS.length);
    expect(world.tick).toBe(before.tick);
    expect(world.tiles).toBe(before.map);
    expect(s.room.view().paused).toBe(false);
    expect(world.battles.map((b) => b.id)).toEqual([999]);
    expect(carla.last('welcome')?.you).toBe(player.id);
    expect(carla.last('d')?.u?.some((u) => u[1] === player.id)).toBe(true);
    expect(carla.last('d')?.u?.some((u) => u[0] === enemy.id)).toBe(false);
    s.lobby.disconnect(carla);
    const rejoined = s.student('Carla', joined.token);
    expect(rejoined.last('joined')?.memberId).toBe(player.id);
    expect(rejoined.last('welcome')?.you).toBe(player.id);
    expect(rejoined.last('d')?.u).toEqual(carla.last('d')?.u);
    expect(world.battles.map((b) => b.id)).toEqual([999]);
    expect(s.room.view().paused).toBe(false);
  });

  it('rejects a full room without creating a player', () => {
    const s = active({ maxPlayers: 2 });
    expect(s.student('Carla').last('error')?.message).toMatch(/full/i);
    expect(s.room.view().members).toHaveLength(2);
    expect(s.world.players.size).toBe(2);
    expect(s.room.view().slotsAvailable).toBe(0);
  });

  it('informs the student and teacher if no site is safe and changes no assets', () => {
    const s = active();
    s.world.tiles.fill(TILE_WATER);
    const before = [s.world.players.size, s.world.units.size, s.world.buildings.size, s.world.nodes.size];
    const visitor = s.student('Carla');
    expect(visitor.last('error')?.message).toMatch(/position/i);
    expect(s.teacher.last('lateJoinNotice')).toMatchObject({ code: s.code, message: expect.stringMatching(/position/i) });
    expect(s.room.view().members).toHaveLength(2);
    expect([s.world.players.size, s.world.units.size, s.world.buildings.size, s.world.nodes.size]).toEqual(before);
    expect(visitor.room).toBeNull();
  });

  it.each(['unit', 'building'] as const)('avoids a preferred site occupied by a %s without moving it', (occupant) => {
    const first = active();
    const joined = first.student('Carla').last('joined')!;
    const { start } = first.world.players.get(joined.memberId)!;
    const s = active();
    const unit = occupant === 'unit' ? s.world.addUnit('worker', 1, start.x + 0.5, start.y + 0.5) : null;
    const building = occupant === 'building' ? s.world.addBuilding('house', 1, start.x, start.y) : null;
    if (occupant === 'building') expect(building).not.toBeNull();
    const visitor = s.student('Carla').last('joined')!;
    expect(s.world.players.get(visitor.memberId)!.start).not.toEqual(start);
    if (unit) expect({ x: unit.x, y: unit.y }).toEqual({ x: start.x + 0.5, y: start.y + 0.5 });
    if (building) expect(s.world.buildings.get(building.id)).toBe(building);
  });

  it('gives back-to-back joins distinct sites and binds one member per connection', () => {
    const s = active();
    const carla = s.student('Carla');
    const diego = s.student('Diego');
    s.send(carla, { t: 'join', code: s.code, name: 'Another player' });
    expect(carla.last('error')).toBeDefined();
    const c = s.world.players.get(carla.last('joined')!.memberId)!;
    const d = s.world.players.get(diego.last('joined')!.memberId)!;
    expect(c.id).not.toBe(d.id);
    expect(Math.hypot(c.start.x - d.start.x, c.start.y - d.start.y)).toBeGreaterThanOrEqual(20);
    expect(s.room.view().slotsAvailable).toBe(0);
  });

  it('never treats an invalid token or a reserved name as a new seat', () => {
    const s = active();
    const token = s.ana.last('joined')!.token;
    s.lobby.disconnect(s.ana);
    expect(s.student('Ana').last('error')?.message).toMatch(/session/i);
    expect(s.student('Carla', '0'.repeat(32)).last('error')?.reason).toBe('invalidSession');
    expect(parseClientMessage(JSON.stringify({ t: 'join', code: s.code, name: 'Carla', token: 'broken' }))).toBeNull();
    expect(s.room.view().members).toHaveLength(2);
    expect(s.student('Ana', token).last('welcome')?.you).toBe(1);
  });

  it('uses one controlling socket and preserves the same state while late join is off', () => {
    const s = active();
    const token = s.ana.last('joined')!.token;
    const player = s.world.players.get(1)!;
    player.resources.wood += 17;
    const wood = player.resources.wood;
    s.world.setRelation(1, 2, 'peace');
    const assets = [...s.world.units.values(), ...s.world.buildings.values()].filter((a) => a.owner === 1);
    s.send(s.ana, { t: 'setLateJoin', code: s.code, on: false });
    expect(s.room.view().settings.allowLateJoin).not.toBe(false);
    s.send(s.teacher, { t: 'setLateJoin', code: s.code, on: false });
    expect(s.room.view().settings.allowLateJoin).toBe(false);
    expect(s.student('Carla').last('error')?.message).toMatch(/disabled/i);
    const replacement = s.student('Ana', token);
    expect(s.ana.closed).toBe(true);
    expect(s.ana.last('error')?.reason).toBe('sessionReplaced');
    expect(s.ana.room).toBeNull();
    s.send(s.ana, { t: 'join', code: s.code, name: 'Ana', token });
    expect(replacement.closed).toBe(false);
    const asset = [...s.world.units.values()].find((u) => u.owner === 1)!;
    s.send(s.ana, { t: 'cmd', cmd: { kind: 'stop', unitIds: [asset.id] } });
    expect(s.room.game!.queued()).toBe(0);
    s.lobby.disconnect(s.ana);
    expect(replacement.last('welcome')?.you).toBe(1);
    expect(s.world.players.get(1)).toBe(player);
    expect(player.resources.wood).toBe(wood);
    expect(s.world.relation(1, 2)).toBe('peace');
    expect([...s.world.units.values(), ...s.world.buildings.values()].filter((a) => a.owner === 1)).toEqual(assets);
    s.send(s.teacher, { t: 'setLateJoin', code: s.code, on: true });
    expect(s.student('Carla').last('welcome')).toBeDefined();
  });

  it('reserves a voluntary leaver or defeated player’s original identity without granting more assets', () => {
    const s = active();
    const token = s.ana.last('joined')!.token;
    s.send(s.ana, { t: 'leave' });
    s.send(s.ana, { t: 'join', code: s.code, name: 'Another name' });
    expect(s.ana.last('error')).toBeDefined();
    const player = s.world.players.get(1)!;
    player.defeated = true;
    const before = [s.world.players.size, s.world.units.size, s.world.buildings.size];
    expect(s.student('Ana').last('error')).toBeDefined();
    const spectator = s.student('Ana', token);
    expect(spectator.last('welcome')?.you).toBe(1);
    const unit = [...s.world.units.values()].find((u) => u.owner === 1)!;
    s.send(spectator, { t: 'cmd', cmd: { kind: 'stop', unitIds: [unit.id] } });
    expect(s.room.game!.queued()).toBe(0);
    expect(s.world.players.get(1)).toBe(player);
    expect([s.world.players.size, s.world.units.size, s.world.buildings.size]).toEqual(before);
    s.send(s.teacher, { t: 'end', code: s.code });
    expect(s.student('Carla').last('error')?.message).toMatch(/ended|finished/i);
  });

  it('ignores messages already queued on a replaced connection, regardless of room', () => {
    const s = active();
    const token = s.ana.last('joined')!.token;
    const replacement = s.student('Ana', token);
    expect(s.ana.closed).toBe(true);
    s.send(s.teacher, { t: 'createRoom', settings: SETTINGS });
    const destination = [...s.lobby.rooms.values()].find((room) => room !== s.room)!;
    const originalInboxLength = s.ana.inbox.length;
    s.send(s.ana, { t: 'join', code: destination.code, name: 'Ana' });
    s.lobby.disconnect(s.ana);
    expect(s.ana.inbox).toHaveLength(originalInboxLength);
    expect(destination.view().members).toHaveLength(0);
    expect(replacement.room).toBe(s.room);
    expect(s.world.players.get(1)?.connected).toBe(true);
  });

  it('accepts a seat token only in the room that issued it', () => {
    const s = active();
    s.send(s.teacher, { t: 'createRoom', settings: SETTINGS });
    const destination = [...s.lobby.rooms.values()].find((room) => room !== s.room)!;
    const token = s.ana.last('joined')!.token;
    const visitor = new FakeConn();
    s.send(visitor, { t: 'join', code: destination.code, name: 'Ana', token });
    expect(visitor.last('error')?.reason).toBe('invalidSession');
    expect(visitor.last('joined')).toBeUndefined();
    expect(destination.view().members).toHaveLength(0);
    expect(s.ana.closed).toBe(false);
    expect(s.ana.room).toBe(s.room);
    expect(s.world.players.size).toBe(2);
  });

  it('keeps an existing attachment when a join into a different room is rejected', () => {
    const s = active();
    s.send(s.teacher, { t: 'createRoom', settings: SETTINGS });
    const destination = [...s.lobby.rooms.values()].find((room) => room !== s.room)!;
    s.send(s.ana, { t: 'join', code: destination.code, name: 'Ana', token: '0'.repeat(32) });
    expect(s.ana.last('error')?.reason).toBe('invalidSession');
    expect(s.ana.room).toBe(s.room);
    expect(s.world.players.get(1)?.connected).toBe(true);
    expect(destination.view().members).toHaveLength(0);
  });

  it('continues a worker’s assigned movement after the socket disconnects', () => {
    const s = active();
    const worker = [...s.world.units.values()].find((u) => u.owner === 1 && u.type === 'worker')!;
    const before = { x: worker.x, y: worker.y };
    s.send(s.ana, { t: 'cmd', cmd: { kind: 'move', unitIds: [worker.id], x: s.world.size / 2, y: s.world.size / 2 } });
    s.lobby.disconnect(s.ana);
    for (let i = 0; i < 20; i++) s.lobby.tickAll();
    expect(s.world.players.get(1)?.connected).toBe(false);
    expect(Math.hypot(worker.x - before.x, worker.y - before.y)).toBeGreaterThan(1);
  });

  it('continues an assigned harvest and deposits resources for a disconnected player', () => {
    const s = active();
    const player = s.world.players.get(1)!;
    const worker = [...s.world.units.values()].find((u) => u.owner === 1 && u.type === 'worker')!;
    const berries = [...s.world.nodes.values()].filter((n) => n.type === 'berries')
      .sort((a, b) => Math.hypot(a.tx - worker.x, a.ty - worker.y) - Math.hypot(b.tx - worker.x, b.ty - worker.y))[0];
    const food = player.resources.food;
    s.send(s.ana, { t: 'cmd', cmd: { kind: 'gather', unitIds: [worker.id], targetId: berries.id } });
    s.lobby.disconnect(s.ana);
    for (let i = 0; i < 350 && player.resources.food === food; i++) s.lobby.tickAll();
    expect(player.connected).toBe(false);
    expect(player.resources.food).toBeGreaterThan(food);
    const resumed = s.student('Ana', s.ana.last('joined')!.token);
    expect(resumed.last('welcome')?.you).toBe(1);
    expect(s.world.players.get(1)).toBe(player);
  });

  it('joins the smallest fixed team without changing existing relationships', () => {
    const s = setup({ ...SETTINGS, diplomacy: 'locked', maxPlayers: 6 });
    for (const name of ['Ana', 'Bruno', 'Carla']) s.student(name);
    for (const [memberId, team] of [[1, 1], [2, 1], [3, 2]]) {
      s.send(s.teacher, { t: 'setTeam', code: s.code, memberId, team });
    }
    s.send(s.teacher, { t: 'start', code: s.code });
    const diego = s.student('Diego').last('joined')!;
    const world = s.room.game!.world;
    expect(s.room.view().members.map((m) => m.team)).toEqual([1, 1, 2, 2]);
    expect(world.relation(diego.memberId, 3)).toBe('ally');
    expect(world.relation(diego.memberId, 1)).toBe('war');
    expect(world.relation(1, 2)).toBe('ally');
    expect(world.diploLocked).toBe(true);
  });
});

describe('teams and chat (Phase 4)', () => {
  it('the teacher assigns teams in the lobby; at the start teammates are allies', () => {
    const { lobby, teacher, code, room, student } = setup();
    const [a, b, c] = ['Ana', 'Bruno', 'Carla'].map((n) => student(n));
    const id = (x: FakeConn) => x.last('joined')!.memberId;
    lobby.handle(teacher, { t: 'setTeam', code, memberId: id(a), team: 1 });
    lobby.handle(teacher, { t: 'setTeam', code, memberId: id(b), team: 1 });
    lobby.handle(teacher, { t: 'setTeam', code, memberId: id(c), team: 2 });
    expect(c.last('room')!.room.members.map((m) => m.team)).toEqual([1, 1, 2]);
    lobby.handle(teacher, { t: 'start', code });
    const w = room.game!.world;
    expect(w.relation(1, 2)).toBe('ally');
    expect(w.relation(1, 3)).toBe('war');
    const d = a.all('d').find((m) => m.dip)!;
    expect(d.dip!.r).toEqual([1, 2, 2, 1, 3, 0, 2, 3, 0]);
  });

  it('a student cannot change teams', () => {
    const { lobby, code, room, student } = setup();
    const a = student('Ana');
    lobby.handle(a, { t: 'setTeam', code, memberId: a.last('joined')!.memberId, team: 3 });
    expect(room.view().members[0].team).toBe(0);
  });

  it('chat: "all" reaches everyone; "allies" only the team; the teacher watching sees everything', () => {
    const { lobby, teacher, code, student } = setup();
    const [a, b, c] = ['Ana', 'Bruno', 'Carla'].map((n) => student(n));
    lobby.handle(teacher, { t: 'setTeam', code, memberId: a.last('joined')!.memberId, team: 1 });
    lobby.handle(teacher, { t: 'setTeam', code, memberId: b.last('joined')!.memberId, team: 1 });
    lobby.handle(teacher, { t: 'start', code });
    lobby.handle(teacher, { t: 'watch', code });
    lobby.handle(a, { t: 'chat', text: '¡Hola a todos!', to: 'all' });
    expect(c.last('chat')?.text).toBe('¡Hola a todos!');
    (lobby.rooms.get(code)!.members[0] as { lastChat: number }).lastChat = 0; // no esperar el límite
    lobby.handle(a, { t: 'chat', text: 'Plan secreto', to: 'allies' });
    expect(b.last('chat')?.text).toBe('Plan secreto');
    expect(c.last('chat')?.text).toBe('¡Hola a todos!'); // not an ally: did not receive it
    expect(teacher.last('chat')?.text).toBe('Plan secreto');
  });

  it('chat: limited rhythm, and the teacher can turn it off', () => {
    const { lobby, teacher, code, student } = setup();
    const a = student('Ana');
    lobby.handle(a, { t: 'chat', text: 'uno', to: 'all' });
    lobby.handle(a, { t: 'chat', text: 'dos', to: 'all' });
    expect(a.last('error')?.message).toMatch(/Wait/);
    lobby.handle(teacher, { t: 'setSettings', code, settings: { ...SETTINGS, chat: false } });
    (lobby.rooms.get(code)!.members[0] as { lastChat: number }).lastChat = 0;
    lobby.handle(a, { t: 'chat', text: 'tres', to: 'all' });
    expect(a.last('error')?.message).toMatch(/turned off chat/);
  });
});
