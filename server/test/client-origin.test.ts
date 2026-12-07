import { afterEach, describe, expect, it, vi } from 'vitest';
import { gameServerUrl } from '../../client/src/net.ts';

afterEach(() => vi.unstubAllGlobals());

describe('student client origin', () => {
  function browser(url: string, marked: boolean) {
    const storage = new Map([['server', 'cached-tunnel.trycloudflare.com']]);
    vi.stubGlobal('location', new URL(url));
    vi.stubGlobal('document', { querySelector: () => marked ? {} : null });
    vi.stubGlobal('sessionStorage', {
      getItem: (name: string) => storage.get(name),
      setItem: (name: string, value: string) => storage.set(name, value),
    });
  }

  it('keeps a stamped client on its own server despite an old link or cached host', () => {
    browser('https://current.trycloudflare.com/?server=old-tunnel.trycloudflare.com', true);
    expect(gameServerUrl()).toBe('wss://current.trycloudflare.com/ws');
  });

  it('still accepts and remembers the tunnel address on a Pages client', () => {
    browser('https://raggioil48.github.io/ageempires/?server=class-tunnel.trycloudflare.com', false);
    expect(gameServerUrl()).toBe('wss://class-tunnel.trycloudflare.com/ws');
    vi.stubGlobal('location', new URL('https://raggioil48.github.io/ageempires/'));
    expect(gameServerUrl()).toBe('wss://class-tunnel.trycloudflare.com/ws');
  });
});
