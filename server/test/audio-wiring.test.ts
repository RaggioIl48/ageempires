import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Command } from '../../shared/protocol.ts';
import { Net } from '../../client/src/net.ts';

afterEach(() => vi.unstubAllGlobals());

describe('the match audio integration', () => {
  it('retries a failed catalog on welcome and registers each pack only once', async () => {
    const { createAudioPackLoader } = await import('../../client/src/audio/loadMatchPacks.ts');
    const music = { id: 'music' };
    const effects = { id: 'effects' };
    const fetchPack = vi.fn()
      .mockRejectedValueOnce(new Error('disconnected'))
      .mockResolvedValueOnce({ ok: true, json: async () => [music, effects] });
    const add = vi.fn(() => true);
    const load = createAudioPackLoader('/preview/audio/packs/t2a.json', add, fetchPack);
    await load();
    expect(add).not.toHaveBeenCalled();
    await Promise.all([load(), load()]);
    await load();
    expect(fetchPack.mock.calls).toEqual([['/preview/audio/packs/t2a.json'], ['/preview/audio/packs/t2a.json']]);
    expect(add.mock.calls).toEqual([[music], [effects]]);
  });

  it('retries a pending catalog failure when welcome arrived during that request', async () => {
    const { createAudioPackLoader } = await import('../../client/src/audio/loadMatchPacks.ts');
    const music = { id: 'music' };
    let failFirst = () => {};
    const pending = new Promise<never>((_resolve, reject) => {
      failFirst = () => reject(new Error('old connection closed'));
    });
    const fetchPack = vi.fn()
      .mockReturnValueOnce(pending)
      .mockResolvedValueOnce({ ok: true, json: async () => [music] });
    const add = vi.fn(() => true);
    const load = createAudioPackLoader('/audio/packs/t2a.json', add, fetchPack);
    const first = load();
    const afterWelcome = load();
    failFirst();
    await Promise.all([first, afterWelcome]);
    expect(fetchPack).toHaveBeenCalledTimes(2);
    expect(add.mock.calls).toEqual([[music]]);
  });

  it('reports a massive command once after sending and stays silent while offline', () => {
    const sent: string[] = [];
    let ws: Socket | undefined;
    class Socket {
      static readonly OPEN = 1;
      readyState = 0;
      onopen?: () => void;
      constructor() { ws = this; }
      send(payload: string) { sent.push(payload); }
    }
    vi.stubGlobal('WebSocket', Socket);
    vi.stubGlobal('location', { protocol: 'http:', host: 'game.test', search: '' });
    const onCommand = vi.fn();
    const net = new Net(() => {}, () => {}, () => {}, onCommand);
    const cmd: Command = { kind: 'move', unitIds: Array.from({ length: 48 }, (_, i) => i + 1), x: 20, y: 21 };
    net.connect();
    net.command(cmd);
    expect(sent).toEqual([]);
    expect(onCommand).not.toHaveBeenCalled();
    ws!.readyState = Socket.OPEN;
    ws!.onopen?.();
    net.command(cmd);
    expect(sent.map((message) => JSON.parse(message))).toEqual([{ t: 'cmd', cmd }]);
    expect(onCommand.mock.calls).toEqual([[cmd]]);
    net.send({ t: 'ping', n: 3 });
    expect(sent).toHaveLength(2);
    expect(onCommand).toHaveBeenCalledTimes(1);
  });
});
