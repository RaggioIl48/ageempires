// Conexión WebSocket con reconexión automática. Al volver a conectarse avisa
// (onOpen) para que la aplicación vuelva a entrar a su partida con su token.

import type { ClientMessage, Command, ServerMessage } from '../../shared/protocol.ts';

export type NetStatus = 'connecting' | 'online' | 'offline';

export function connectionNotice(status: NetStatus, browserOnline: boolean, previouslyConnected: boolean): string {
  if (!browserOnline) return 'This device is offline. Check your internet connection.';
  if (status === 'online') return '';
  if (status === 'offline') return previouslyConnected
    ? 'Game server connection lost. Reconnecting…'
    : 'Could not reach the game server. Retrying…';
  return previouslyConnected ? 'Reconnecting to the game server…' : 'Connecting to the game server…';
}

// The official build uses its own origin. Existing GitHub Pages links can still
// point an unstamped client to a Cloudflare Quick Tunnel.
const TUNNEL_HOST = /^[a-z0-9-]+\.trycloudflare\.com$/i;
export function gameServerUrl(): string {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const originSocket = `${proto}://${location.host}/ws`;
  if (!location.hostname?.endsWith('.github.io') ||
      (typeof document !== 'undefined' && document.querySelector('meta[name="classroom-empires-build"]'))) return originSocket;
  let host: string | null = null;
  try {
    const q = new URLSearchParams(location.search).get('server')?.trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
    if (q && TUNNEL_HOST.test(q)) sessionStorage.setItem('server', q);
    host = sessionStorage.getItem('server');
  } catch {
    host = null; // sin sessionStorage (modo privado estricto): el servidor de la página
  }
  if (host && TUNNEL_HOST.test(host)) return `wss://${host}/ws`;
  return originSocket;
}

export class Net {
  private ws: WebSocket | null = null;
  status: NetStatus = 'connecting';
  /** Intentos seguidos fallidos: la espera crece (1,5 s … 10 s) para no saturar al servidor que vuelve. */
  private failures = 0;

  constructor(
    private onMessage: (msg: ServerMessage) => void,
    private onStatus: (s: NetStatus) => void,
    /** Se llama cada vez que la conexión queda lista (la primera y tras reconectar). */
    private onOpen: () => void,
    private onCommand?: (cmd: Command) => void,
  ) {}

  connect(): void {
    const ws = new WebSocket(gameServerUrl());
    this.ws = ws;
    this.setStatus('connecting');
    ws.onopen = () => {
      this.failures = 0;
      this.setStatus('online');
      this.onOpen();
    };
    ws.onmessage = (e) => this.onMessage(JSON.parse(e.data as string) as ServerMessage);
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.setStatus('offline');
      // Con algo de azar: si se reinicia el servidor, no vuelven los 16 alumnos en el mismo instante.
      const wait = Math.min(10_000, 1500 * 1.6 ** this.failures++) * (0.8 + Math.random() * 0.4);
      setTimeout(() => this.connect(), wait);
    };
  }

  private setStatus(s: NetStatus): void {
    this.status = s;
    this.onStatus(s);
  }

  private transmit(msg: ClientMessage): boolean {
    if (this.ws?.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify(msg));
    return true;
  }

  send(msg: ClientMessage): void {
    this.transmit(msg);
  }

  command(cmd: Command): void {
    if (this.transmit({ t: 'cmd', cmd })) this.onCommand?.(cmd);
  }
}
