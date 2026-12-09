// Cloudflare connector lifecycle. A link is shared only after the configured readiness check.

import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import dns from 'node:dns/promises';
import https from 'node:https';
import net from 'node:net';
import type { TunnelView } from '../../../shared/protocol.ts';

/** Dónde puede estar cloudflared: el que trae el paquete portátil (CLOUDFLARED), el PATH o donde lo deja el instalador de Windows. */
const CANDIDATES = [...(process.env.CLOUDFLARED ? [process.env.CLOUDFLARED] : []), 'cloudflared', 'C:/Program Files (x86)/cloudflared/cloudflared.exe', 'C:/Program Files/cloudflared/cloudflared.exe'];
/** Si en este tiempo no dio un enlace, algo anda mal (sin internet, bloqueado por la red). */
const START_TIMEOUT_MS = 90_000;
/**
 * Vigilante: los túneles rápidos gratuitos a veces se caen sin aviso (cloudflared sigue corriendo
 * pero el enlace deja de existir: medido, el panel mostraba "encendido" con un enlace muerto). Cada
 * CHECK_MS se prueba el propio enlace desde aquí; tras CHECK_FAILS fallos seguidos se reabre solo
 * (con un enlace nuevo, que aparece en el panel del profesor).
 */
const CHECK_MS = 30_000;
const CHECK_FAILS = 3;

/**
 * Primera prueba del enlace nuevo recién a los FIRST_CHECK_MS. Un enlace de trycloudflare tarda unos
 * segundos en existir en el DNS; si se pregunta antes, el DNS de la red (el del router o el del
 * proveedor) guarda "no existe" y lo repite por minutos (medido el 2026-10-20 en una red con DNS
 * 10.128.128.128: más de 60 s sin poder abrirlo desde el propio servidor, y el modo online fallaba).
 */
const FIRST_CHECK_MS = 15_000;
/**
 * DNS públicos para probar el enlace sin pasar por el DNS de Windows ni el del router: así este
 * computador nunca guarda el "no existe" (y el navegador del profesor lo puede abrir aquí mismo).
 * Se van rotando: cada uno también recuerda un "no existe" por un rato.
 */
const PUBLIC_DNS = ['1.1.1.1', '8.8.8.8', '9.9.9.9', '1.0.0.1', '8.8.4.4', '149.112.112.112'];
let dnsTurn = 0;

/** Dirección del nombre según un DNS público (o null si no responde ninguno de los que se prueban). */
async function publicLookup(host: string): Promise<{ ip: string } | { missing: true } | null> {
  for (let k = 0; k < 2; k++) {
    const r = new dns.Resolver({ timeout: 3000, tries: 1 });
    r.setServers([PUBLIC_DNS[dnsTurn++ % PUBLIC_DNS.length]]);
    try {
      const [ip] = await r.resolve4(host);
      if (ip) return { ip };
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      // "No existe todavía": se reintenta más tarde con otro DNS (este ya lo recuerda).
      if (code === 'ENOTFOUND' || code === 'ENODATA') return { missing: true };
      // Sin respuesta (la red bloquea los DNS públicos): se prueba el siguiente.
    }
  }
  return null;
}

/** HEAD a una dirección ya resuelta, con el nombre correcto para el certificado (SNI) y el Host. */
function headAt(ip: string, url: URL): Promise<number> {
  return new Promise((resolve, reject) => {
    const req = https.request(
      { host: ip, port: url.port || 443, path: '/', method: 'HEAD', servername: url.hostname, headers: { Host: url.host }, timeout: 10_000 },
      (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      },
    );
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    req.end();
  });
}

/** ¿Responde el enlace público? (desde este computador, saliendo por internet). */
export async function linkAlive(url: string): Promise<boolean> {
  try {
    const u = new URL(url);
    if (u.protocol === 'https:' && !net.isIP(u.hostname)) {
      const found = await publicLookup(u.hostname);
      if (found && 'missing' in found) return false;
      if (found) return (await headAt(found.ip, u)) < 500;
      // La red no deja usar DNS públicos: queda el del sistema (por eso la primera prueba espera).
    }
    const res = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(10_000) });
    return res.status < 500;
  } catch {
    return false;
  }
}

export function findCloudflared(): string | null {
  for (const c of CANDIDATES) {
    try {
      if (spawnSync(c, ['--version'], { encoding: 'utf8', timeout: 5000 }).status === 0) return c;
    } catch {
      // no está ahí
    }
  }
  return null;
}

/** Saca el enlace público de lo que escribe cloudflared. */
export function parseTunnelUrl(text: string): string | null {
  return /https:\/\/[a-z0-9-]+\.trycloudflare\.com(?=$|[\s|])/i.exec(text)?.[0] ?? null;
}

export interface VerifiedTunnel {
  /** Public HTTPS origin assigned to an existing remotely managed tunnel. */
  named?: { origin: string; tokenFile: string };
  /** Reject until this origin serves the expected release and game WebSocket. */
  verify(url: string): Promise<void>;
}

interface Attempt {
  child: ChildProcess;
  retiring: boolean;
  url?: string;
  verified: boolean;
  failures: number;
  successes: number;
  poll?: NodeJS.Timeout;
  deadline?: NodeJS.Timeout;
  probeTimeout?: NodeJS.Timeout;
  retirementTimeout?: NodeJS.Timeout;
}

const MAX_RESTARTS = 3;
const PROBE_TIMEOUT_MS = 30_000;
const RETIREMENT_TIMEOUT_MS = 5_000;

function namedOrigin(origin: string): string | null {
  try {
    const url = new URL(origin);
    if (url.protocol === 'https:' && !url.username && !url.password &&
        url.pathname === '/' && !url.search && !url.hash) return url.origin;
  } catch {
    // A malformed origin must never reach the verifier or be shared.
  }
  return null;
}

export class Tunnel {
  private attempt: Attempt | null = null;
  private wanted = false;
  private restarts = 0;
  private restartTimer: NodeJS.Timeout | null = null;
  private state: TunnelView = { state: 'off' };

  constructor(
    private readonly port: () => number,
    private readonly onChange: (v: TunnelView) => void,
    private readonly find: () => string | null = findCloudflared,
    private readonly alive: (url: string) => Promise<boolean> = linkAlive,
    private readonly checkMs = CHECK_MS,
    private readonly spawner: typeof spawn = spawn,
    private readonly firstCheckMs = Math.min(FIRST_CHECK_MS, checkMs),
    private readonly options?: VerifiedTunnel,
  ) {}

  view(): TunnelView {
    return this.state;
  }

  get url(): string | null {
    return this.state.state === 'on' ? (this.state.url ?? null) : null;
  }

  start(): void {
    if (this.wanted) return;
    if (this.attempt?.retiring && !this.attempt.retirementTimeout) {
      this.set({ state: 'error', message: 'The previous connector is still stopping.' });
      return;
    }
    this.wanted = true;
    this.restarts = 0;
    this.set({ state: 'starting' });
    this.launchIfIdle();
  }

  stop(): void {
    this.wanted = false;
    if (this.restartTimer) clearTimeout(this.restartTimer);
    this.restartTimer = null;
    if (this.attempt) this.retire(this.attempt);
    this.set({ state: 'off' });
  }

  private launchIfIdle(): void {
    if (!this.wanted || this.attempt || this.restartTimer) return;
    const named = this.options?.named;
    const origin = named ? namedOrigin(named.origin) : undefined;
    if (named && (!origin || !named.tokenFile.trim())) {
      this.wanted = false;
      this.set({ state: 'error', message: 'The managed tunnel needs an HTTPS origin and a connector token file.' });
      return;
    }
    const exe = this.find();
    if (!exe) {
      this.wanted = false;
      this.set({ state: 'missing', message: 'cloudflared is not installed on this computer.' });
      return;
    }
    const args = named
      ? ['run', '--token-file', named.tokenFile]
      : ['--url', 'http://127.0.0.1:' + this.port()];
    const env = { ...process.env };
    for (const key of Object.keys(env)) {
      if (/^TUNNEL_TOKEN(?:_FILE)?$/i.test(key)) delete env[key];
    }
    let child: ChildProcess;
    try {
      child = this.spawner(exe, ['tunnel', '--no-autoupdate', ...args], {
        env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
      });
    } catch {
      this.retry('The connector could not start.');
      return;
    }
    const a: Attempt = { child, retiring: false, verified: false, failures: 0, successes: 0 };
    this.attempt = a;
    const finish = () => {
      if (this.attempt !== a) return;
      this.clearChecks(a);
      clearTimeout(a.retirementTimeout);
      this.attempt = null;
      if (!a.retiring && this.wanted) this.retry('The connector closed unexpectedly.');
      else this.launchIfIdle();
    };
    child.once('exit', finish);
    child.once('close', finish);
    child.on('error', () => {
      if (this.attempt !== a || a.retiring) return;
      if (child.pid === undefined) finish();
      else this.replace(a, 'The connector failed.');
    });
    a.deadline = setTimeout(() => {
      if (this.isActive(a)) this.replace(a, 'The public route could not be verified before the startup deadline.');
    }, START_TIMEOUT_MS);
    if (origin) this.confirm(a, origin, Math.min(1000, this.firstCheckMs));
    for (const stream of [child.stdout, child.stderr]) {
      let tail = '';
      stream?.on('data', (chunk: Buffer) => {
        if (origin || !this.isActive(a) || a.url) return;
        tail = (tail + String(chunk)).slice(-1024);
        const url = parseTunnelUrl(tail);
        if (url) this.confirm(a, url, this.firstCheckMs);
      });
    }
  }

  private isActive(a: Attempt): boolean {
    return this.wanted && this.attempt === a && !a.retiring;
  }

  private confirm(a: Attempt, url: string, delay: number): void {
    a.url = url;
    this.scheduleProbe(a, url, delay);
  }

  private scheduleProbe(a: Attempt, url: string, delay: number): void {
    if (!this.isActive(a)) return;
    a.poll = setTimeout(() => {
      let settled = false;
      const finish = (ok: boolean) => {
        if (settled) return;
        settled = true;
        clearTimeout(a.probeTimeout);
        if (this.isActive(a)) this.updateProbe(a, url, ok);
      };
      a.probeTimeout = setTimeout(() => finish(false), PROBE_TIMEOUT_MS);
      void Promise.resolve().then(async () => {
        if (this.options) {
          await this.options.verify(url);
          return true;
        }
        return this.alive(url);
      }).then(finish, () => finish(false));
    }, delay);
    a.poll.unref?.();
  }

  private updateProbe(a: Attempt, url: string, ok: boolean): void {
    if (ok) {
      a.failures = 0;
      if (++a.successes > CHECK_FAILS) this.restarts = 0;
      if (!a.verified) {
        clearTimeout(a.deadline);
        a.verified = true;
      }
      if (this.url !== url) this.set({ state: 'on', url });
      this.scheduleProbe(a, url, this.checkMs);
      return;
    }
    a.successes = 0;
    a.failures++;
    if (a.verified && a.failures >= CHECK_FAILS) {
      this.replace(a, 'The public route stopped answering.');
      return;
    }
    if (a.verified && this.options && this.state.state === 'on') {
      this.set({ state: 'starting', message: 'Checking the public route again.' });
    }
    const delay = a.verified ? this.checkMs : Math.min(this.checkMs, 3000) * Math.min(a.failures, 3);
    this.scheduleProbe(a, url, delay);
  }

  private replace(a: Attempt, message: string): void {
    this.retry(message);
    this.retire(a);
  }

  private retry(message: string): void {
    if (this.restarts >= MAX_RESTARTS) {
      this.wanted = false;
      this.set({ state: 'error', message: message + ' Automatic restart limit reached.' });
      return;
    }
    const delay = Math.min(1000, this.checkMs) * 2 ** this.restarts++;
    this.restartTimer = setTimeout(() => {
      this.restartTimer = null;
      this.launchIfIdle();
    }, delay);
    this.set({ state: 'starting', message });
  }

  private retire(a: Attempt): void {
    if (a.retiring) return;
    a.retiring = true;
    this.clearChecks(a);
    a.retirementTimeout = setTimeout(() => {
      a.retirementTimeout = undefined;
      if (this.attempt === a && this.wanted) {
        this.wanted = false;
        this.set({ state: 'error', message: 'The previous connector did not stop. A replacement was not started.' });
      }
    }, RETIREMENT_TIMEOUT_MS);
    a.retirementTimeout.unref?.();
    try {
      a.child.kill();
    } catch {
      // Keep ownership until the child exits; starting a second connector is unsafe.
    }
  }

  private clearChecks(a: Attempt): void {
    clearTimeout(a.poll);
    clearTimeout(a.probeTimeout);
    clearTimeout(a.deadline);
  }

  private set(v: TunnelView): void {
    this.state = v;
    this.onChange(v);
  }
}
