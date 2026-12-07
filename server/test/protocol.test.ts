import { describe, expect, it } from 'vitest';
import { MAX_UNITS_PER_COMMAND, parseClientMessage } from '../../shared/protocol.ts';

describe('validación de mensajes del cliente', () => {
  it('validates late-join messages and keeps the legacy join shape', () => {
    const parse = (msg: unknown) => parseClientMessage(JSON.stringify(msg));
    const join = { t: 'join', code: 'ABCD', name: 'Ana' };
    expect(parse(join)).toEqual(join);
    expect(parse({ ...join, faction: 'vikings' })).toEqual({ ...join, faction: 'vikings' });
    expect(parse({ ...join, faction: 'constructor' })).toBeNull();
    expect(parse({ ...join, token: null })).toBeNull();
    expect(parse({ t: 'roomLookup', code: 'ABCD' })).toEqual({ t: 'roomLookup', code: 'ABCD' });
    expect(parse({ t: 'roomLookup', code: '?' })).toBeNull();
    expect(parse({ t: 'setLateJoin', code: 'ABCD', on: false })).toEqual({ t: 'setLateJoin', code: 'ABCD', on: false });
    expect(parse({ t: 'setLateJoin', code: 'ABCD', on: 'false' })).toBeNull();
  });

  it('acepta órdenes bien formadas', () => {
    expect(parseClientMessage(JSON.stringify({ t: 'cmd', cmd: { kind: 'move', unitIds: [1, 2], x: 3.5, y: 4 } }))).toEqual({
      t: 'cmd',
      cmd: { kind: 'move', unitIds: [1, 2], x: 3.5, y: 4 },
    });
    expect(parseClientMessage(JSON.stringify({ t: 'cmd', cmd: { kind: 'gather', unitIds: [7], targetId: 9 } }))).not.toBeNull();
    expect(parseClientMessage(JSON.stringify({ t: 'cmd', cmd: { kind: 'stop', unitIds: [7] } }))).not.toBeNull();
  });

  it('quita ids repetidos', () => {
    const m = parseClientMessage(JSON.stringify({ t: 'cmd', cmd: { kind: 'stop', unitIds: [3, 3, 3] } }));
    expect(m?.t === 'cmd' && m.cmd.kind === 'stop' && m.cmd.unitIds).toEqual([3]);
  });

  const bad: [string, unknown][] = [
    ['JSON roto', '{no es json'],
    ['sin tipo', { cmd: { kind: 'stop', unitIds: [1] } }],
    ['orden desconocida', { t: 'cmd', cmd: { kind: 'win', unitIds: [1] } }],
    ['coordenadas no numéricas', { t: 'cmd', cmd: { kind: 'move', unitIds: [1], x: 'a', y: 2 } }],
    ['coordenadas infinitas', { t: 'cmd', cmd: { kind: 'move', unitIds: [1], x: 1e309, y: 2 } }],
    ['ids negativos', { t: 'cmd', cmd: { kind: 'stop', unitIds: [-1] } }],
    ['ids decimales', { t: 'cmd', cmd: { kind: 'stop', unitIds: [1.5] } }],
    ['lista vacía', { t: 'cmd', cmd: { kind: 'stop', unitIds: [] } }],
    ['demasiadas unidades', { t: 'cmd', cmd: { kind: 'stop', unitIds: Array.from({ length: MAX_UNITS_PER_COMMAND + 1 }, (_, i) => i + 1) } }],
    ['recolectar sin objetivo', { t: 'cmd', cmd: { kind: 'gather', unitIds: [1] } }],
    ['null', null],
    ['build an invented building', { t: 'cmd', cmd: { kind: 'build', unitIds: [1], building: 'castle', tx: 1, ty: 1 } }],
    ['build with a __proto__ trick', { t: 'cmd', cmd: { kind: 'build', unitIds: [1], building: '__proto__', tx: 1, ty: 1 } }],
    ['build on a fractional tile', { t: 'cmd', cmd: { kind: 'build', unitIds: [1], building: 'house', tx: 1.5, ty: 1 } }],
    ['train an invented unit', { t: 'cmd', cmd: { kind: 'train', buildingId: 3, unit: 'dragon' } }],
    ['train with toString', { t: 'cmd', cmd: { kind: 'train', buildingId: 3, unit: 'toString' } }],
    ['train with no building', { t: 'cmd', cmd: { kind: 'train', unit: 'worker' } }],
    ['cancel negative index', { t: 'cmd', cmd: { kind: 'cancelTrain', buildingId: 3, index: -1 } }],
    ['rally with no coordinates', { t: 'cmd', cmd: { kind: 'rally', buildingId: 3 } }],
    ['delete with no list', { t: 'cmd', cmd: { kind: 'delete', ids: [] } }],
    ['attack with no target', { t: 'cmd', cmd: { kind: 'attack', unitIds: [1] } }],
  ];

  it('accepts the Phase 2 orders', () => {
    const ok = [
      { kind: 'build', unitIds: [1], building: 'house', tx: 3, ty: 4 },
      { kind: 'construct', unitIds: [1], targetId: 9 },
      { kind: 'attack', unitIds: [1, 2], targetId: 9 },
      { kind: 'train', buildingId: 3, unit: 'warrior' },
      { kind: 'cancelTrain', buildingId: 3, index: 0 },
      { kind: 'rally', buildingId: 3, x: 10.5, y: 4 },
      { kind: 'delete', ids: [5, 5, 6] },
    ];
    for (const cmd of ok) expect(parseClientMessage(JSON.stringify({ t: 'cmd', cmd })), cmd.kind).not.toBeNull();
  });
  for (const [label, value] of bad) {
    it(`rechaza: ${label}`, () => {
      const raw = typeof value === 'string' ? value : JSON.stringify(value);
      expect(parseClientMessage(raw)).toBeNull();
    });
  }
});

describe('Phase 4 messages', () => {
  const parse = (m: unknown) => parseClientMessage(JSON.stringify(m));
  it('valid diplomacy, team and chat', () => {
    expect(parse({ t: 'cmd', cmd: { kind: 'diplo', action: 'declareWar', target: 3 } })).not.toBeNull();
    expect(parse({ t: 'setTeam', code: 'ABCD', memberId: 2, team: 1 })).not.toBeNull();
    expect(parse({ t: 'chat', text: 'hola', to: 'allies' })).not.toBeNull();
  });
  it('rejects invalid things and cleans the chat', () => {
    expect(parse({ t: 'cmd', cmd: { kind: 'diplo', action: 'nuke', target: 3 } })).toBeNull();
    expect(parse({ t: 'cmd', cmd: { kind: 'diplo', action: 'declareWar', target: -1 } })).toBeNull();
    expect(parse({ t: 'setTeam', code: 'ABCD', memberId: 2, team: 99 })).toBeNull();
    expect(parse({ t: 'chat', text: '   ', to: 'all' })).toBeNull();
    expect(parse({ t: 'chat', text: 'hola', to: 'enemigos' })).toBeNull();
    const m = parse({ t: 'chat', text: '<b>hola</b>' + 'x'.repeat(500), to: 'all' });
    expect(m?.t === 'chat' && m.text.includes('<')).toBe(false);
    expect(m?.t === 'chat' && m.text.length).toBe(140);
  });
});

describe('legacy tactical-pause setting (Battle Engine 2.0)', () => {
  const create = (extra: Record<string, unknown>) =>
    parseClientMessage(JSON.stringify({ t: 'createRoom', settings: { maxPlayers: 2, mapSize: 'small', durationMin: 0, ...extra } }));

  it('an old config that still sends battlePause creates the room and the field is ignored', () => {
    for (const battlePause of [0, 15, 60, 999, -3, 'x', 2.5, null]) {
      const m = create({ battlePause });
      expect(m, `battlePause=${String(battlePause)}`).not.toBeNull();
      if (m?.t !== 'createRoom') throw new Error('expected createRoom');
      expect('battlePause' in m.settings).toBe(false);
    }
  });

  it('a config without the field still works', () => {
    const m = create({});
    expect(m?.t).toBe('createRoom');
  });
});
