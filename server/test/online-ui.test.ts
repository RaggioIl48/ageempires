import { afterEach, describe, expect, it, vi } from 'vitest';
import { gameServerUrl, connectionNotice } from '../../client/src/net.ts';
import { TeacherScreen } from '../../client/src/screens.ts';
import type { RoomSettings, RoomSummary } from '../../shared/protocol.ts';

afterEach(() => vi.unstubAllGlobals());

describe('online-only student connection', () => {
  function at(url: string) {
    const storage = new Map<string, string>();
    vi.stubGlobal('location', new URL(url));
    vi.stubGlobal('document', { querySelector: () => null });
    vi.stubGlobal('sessionStorage', {
      getItem: (key: string) => storage.get(key),
      setItem: (key: string, value: string) => storage.set(key, value),
    });
  }

  it('uses same-origin WSS on the public game, even if an obsolete query points elsewhere', () => {
    at('https://class.school.example/?server=old.trycloudflare.com');
    expect(gameServerUrl()).toBe('wss://class.school.example/ws');
  });

  it('preserves legacy Cloudflare links on unstamped GitHub Pages, but rejects other hosts', () => {
    at('https://raggioil48.github.io/ageempires/?server=game.trycloudflare.com');
    expect(gameServerUrl()).toBe('wss://game.trycloudflare.com/ws');
    at('https://raggioil48.github.io/ageempires/?server=game.ts.net');
    expect(gameServerUrl()).toBe('wss://raggioil48.github.io/ws');
  });

  it('distinguishes browser offline, server connection loss, and reconnection', () => {
    expect(connectionNotice('connecting', false, false)).toMatch(/device is offline/i);
    expect(connectionNotice('connecting', true, false)).toMatch(/connecting/i);
    expect(connectionNotice('offline', true, true)).toMatch(/connection lost/i);
    expect(connectionNotice('connecting', true, true)).toMatch(/reconnecting/i);
    expect(connectionNotice('online', true, true)).toBe('');
  });
});

describe('teacher sharing', () => {
  it('only shows verified HTTPS links and withdraws room invitations during recovery', () => {
    const createElement = () => ({
      innerHTML: '',
      dataset: {} as Record<string, string>,
      addEventListener() {},
      classList: { add() {}, remove() {} },
    });
    const elements = new Map<string, ReturnType<typeof createElement>>();
    vi.stubGlobal('document', {
      getElementById: (id: string) => {
        if (!elements.has(id)) elements.set(id, createElement());
        return elements.get(id);
      },
    });
    vi.stubGlobal('location', new URL('http://localhost:8080/teacher'));
    const teacher = new TeacherScreen(() => {}, () => {});
    const settings: RoomSettings = { maxPlayers: 16, mapSize: 'normal', durationMin: 0, diplomacy: 'free', chat: true, fog: true };
    const room: RoomSummary = { code: 'ABCD', phase: 'lobby', paused: false, players: 0, connected: 0, settings };
    const urls = ['http://192.168.1.5:8080/', 'https://site.github.io/game/?server=class.trycloudflare.com'];
    const panel = () => elements.get('online-box')!.innerHTML;
    const rooms = () => elements.get('teacher-rooms')!.innerHTML;
    teacher.loggedIn([room]);
    teacher.setRoom({ ...room, members: [] });
    expect(rooms()).not.toMatch(/192\.168|github\.io/);

    teacher.setTunnel({ ...{ urls, canToggle: true }, state: 'starting' });
    expect(panel()).toMatch(/preparing/i);
    expect(panel()).not.toContain('data-copy=');

    teacher.setTunnel({ ...{ urls, canToggle: true }, state: 'on', url: 'https://class.school.example' });
    expect(panel()).toContain('data-copy="https://class.school.example"');
    expect(rooms()).toContain('data-copy="https://class.school.example/?c=ABCD"');
    expect(panel() + rooms()).not.toMatch(/192\.168|github\.io/);

    teacher.setTunnel({ ...{ urls, canToggle: false }, state: 'starting', message: 'Recovering the tunnel.' });
    expect(panel()).toContain('Recovering the tunnel.');
    expect(panel() + rooms()).not.toContain('class.school.example');

    teacher.setTunnel({ ...{ urls, canToggle: false }, state: 'on', url: 'http://localhost:8080' });
    expect(panel() + rooms()).not.toContain('localhost');
  });
});
