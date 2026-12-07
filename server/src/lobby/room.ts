// Una sala: la crea el profesor, los estudiantes entran con su código, eligen
// facción y color, y el profesor inicia la partida. Cada estudiante tiene un
// "token" secreto: si se le cae la conexión, vuelve a su mismo puesto.

import { randomBytes } from 'node:crypto';
import { spawnDemoArmies, spawnDemoWalls } from '../sim/demo.ts';
import { FACTION_ORDER, PLAYER_COLORS, RESOURCE_TYPES, MEDIEVAL_ERA, TECH_DEFS, TICK_RATE, isAdvanceTech, type FactionId } from '../../../shared/data.ts';
import { QUIZ_BANK, STAGE_QUIZ_BANK, type QuizQuestion } from '../../../shared/lessons.ts';
import type {

  BotLevel,
  ChronicleEntry,
  HistorySample,
  Command,
  MemberView,
  PlayerSummary,
  RoomPhase,
  RoomSettings,
  RoomSummary,
  RoomView,
  ServerMessage,
  QuizMode,
} from '../../../shared/protocol.ts';
import { buildFrame, ClientSync, welcomeMessage } from '../net/sync.ts';
import { initRelations } from '../sim/diplomacy.ts';
import { AiPlayer } from '../sim/ai.ts';
import { snapshot } from '../sim/history.ts';
import { Game } from '../sim/game.ts';
import { findLateJoinSite } from '../sim/late-join.ts';
import { addStartingTown, addStartingUnits } from '../sim/starting-settlement.ts';
import { updateVision } from '../sim/vision.ts';
import type { Point } from '../sim/world.ts';
import { decideByGlory } from '../sim/victory.ts';
import type { Conn } from './conn.ts';

/** Un paso que tarda más que esto se anota en la consola del servidor (para encontrar tirones). */
const SLOW_STEP_MS = 150;
export const INVALID_SESSION = 'Your session is no longer valid for this game.';
export const SESSION_REPLACED = 'You opened the game in another window.';
export const NO_STARTING_POSITION = 'No safe starting position is available in this game.';

export interface Member {
  /** En la sala: número de llegada. Al iniciar la partida pasa a ser el id de jugador. */
  id: number;
  name: string;
  token: string;
  color: string;
  faction: FactionId;
  conn: Conn | null;
  kicked: boolean;
  /** Equipo asignado por el profesor (0 = sin equipo). */
  team: number;
  /** Último mensaje de chat (para limitar el ritmo). */
  lastChat: number;
  /** Rival de la computadora (su nivel). */
  bot?: BotLevel;
}

/** Segundos mínimos entre dos mensajes de chat de un mismo estudiante. */
const CHAT_COOLDOWN_MS = 1500;

/**
 * Clave de pruebas: escrita en el chat, deja todos los recursos en TEST_KEY_AMOUNT (para probar
 * unidades y edificios sin juntar recursos). Solo funciona si el profesor activó el modo pruebas
 * o si en la partida hay un único estudiante (contra la computadora); nadie más ve el mensaje.
 */
export const TEST_KEY = 'imperio10mil';
export const TEST_KEY_AMOUNT = 10_000;

/** Segundos de espera después de contestar mal la pregunta de la era. */
export const QUIZ_RETRY_SEC = 20;

/** Pregunta pendiente de un jugador. */
interface PendingQuiz {
  id: number;
  correct: number;
  question: QuizQuestion;
  options: string[];
  cmd: Command;
}

/** Órdenes que se guardan como mucho durante una pausa (protege al servidor). */
const MAX_PAUSED_ORDERS = 3000;

export class Room {
  phase: RoomPhase = 'lobby';
  paused = false;
  /** Fin de una pausa táctica automática (ms; 0 = la reanuda el profesor). */
  private pauseUntil = 0;
  private lastBattles = 0;
  members: Member[] = [];
  game: Game | null = null;
  /** Rivales de la computadora de la partida en curso. */
  private ais: AiPlayer[] = [];
  /** Preguntas para avanzar de era: la pendiente de cada jugador, cuándo puede reintentar y cuáles ya vio. */
  private quizzes = new Map<number, PendingQuiz>();
  private quizWait = new Map<number, number>();
  private quizSeen = new Map<number, Set<string>>();
  private nextQuizId = 1;
  /** Cuánto tarda cada paso (simulación + envío), promedio suave en ms. */
  stepMs = 0;
  /** Paso más lento de los últimos ~10 s (ms): un tirón del servidor se ve aunque el promedio sea bajo. */
  stepMax = 0;
  private stepMaxCur = 0;
  private stepMaxAt = 0;
  /** Profesores mirando la partida. */
  readonly watchers = new Set<Conn>();
  private syncs = new Map<Conn, ClientSync>();
  private nextMemberId = 1;
  private preferredStart?: Point;
  private readonly sessions = new WeakMap<Conn, Member | null>();
  private ended: { reason: string; summary: PlayerSummary[]; winners: number[]; history?: HistorySample[]; chronicle?: ChronicleEntry[] } | null = null;

  constructor(
    readonly code: string,
    public settings: RoomSettings,
    private readonly seed: number,
    /** Avisa al lobby que algo cambió (para refrescar el panel del profesor). */
    private readonly onChange: (room: Room) => void,
  ) {}

  // ---------- Estudiantes ----------

  /** Entrar (o volver) a la sala. Devuelve un mensaje de error o null. */
  join(conn: Conn, name: string, token?: string, faction?: FactionId): string | null {
    const previous = this.sessions.get(conn);
    if (previous === null) return SESSION_REPLACED;
    const known = token === undefined ? undefined : this.members.find((m) => m.token === token);
    if (token !== undefined && !known) return INVALID_SESSION;
    const current = this.memberOf(conn);
    if (current && current !== known) return 'You already joined this game. Use your original session to return.';
    if (known?.kicked) return 'The teacher removed you from this game.';
    if (known) {
      if (this.phase !== 'lobby' && previous && previous !== known) return INVALID_SESSION;
      const old = known.conn;
      if (old && old !== conn) {
        this.sessions.set(old, null);
        this.detach(old);
        old.role = 'none';
        old.send({ t: 'error', message: SESSION_REPLACED, reason: 'sessionReplaced' });
        old.close();
      }
      this.attach(conn, known);
      return null;
    }
    if (this.phase === 'ended') return 'This game has already ended.';
    if (!this.slotsAvailable) return 'The game is full.';
    if (this.phase === 'playing') {
      if (previous || this.members.some((m) => m.name.toLowerCase() === name.toLowerCase()))
        return 'That player already has a seat. Use the original session to return.';
      if (!this.allowsLateJoin) return 'The teacher has disabled late join for this game.';
    }
    const member: Member = {
      id: this.nextMemberId,
      name: this.uniqueName(name),
      token: randomBytes(16).toString('hex'),
      color: PLAYER_COLORS.find((c) => !this.members.some((m) => m.color === c)) ?? PLAYER_COLORS[0],
      faction: faction ?? FACTION_ORDER[this.members.length % FACTION_ORDER.length],
      conn: null,
      kicked: false,
      team: 0,
      lastChat: 0,
    };
    if (this.phase === 'playing' && !this.placeLateMember(member)) return NO_STARTING_POSITION;
    this.nextMemberId++;
    this.members.push(member);
    this.attach(conn, member);
    return null;
  }

  get slotsAvailable(): number {
    return Math.max(0, this.settings.maxPlayers - this.members.length);
  }

  get allowsLateJoin(): boolean {
    return this.settings.allowLateJoin !== false;
  }

  setLateJoin(on: boolean): string | null {
    if (this.phase === 'ended') return 'This game has already ended.';
    this.settings = { ...this.settings, allowLateJoin: on };
    this.changed();
    return null;
  }

  private placeLateMember(member: Member): boolean {
    const world = this.game!.world;
    const site = findLateJoinSite(world, this.preferredStart);
    if (!site || !addStartingTown(world, member.id, member, site.center)) return false;
    addStartingUnits(world, member.id, site.units);
    this.preferredStart = undefined;
    if (world.diploLocked) {
      const teams = new Map<number, number>();
      for (const other of this.members) {
        if (other.team <= 0) continue;
        const active = !other.kicked && !world.players.get(other.id)?.defeated;
        teams.set(other.team, (teams.get(other.team) ?? 0) + Number(active));
      }
      member.team = [...teams].sort(([a, first], [b, second]) => first - second || a - b)[0]?.[0] ?? 0;
    }
    for (const other of this.members)
      world.setRelation(member.id, other.id, member.team > 0 && member.team === other.team ? 'ally' : 'war');
    updateVision(world);
    return true;
  }

  /** Agrega un rival de la computadora (en la sala de espera). */
  addBot(level: BotLevel): string | null {
    if (this.phase !== 'lobby') return 'Computer players are added before the game starts.';
    if (this.members.length >= this.settings.maxPlayers) return 'The game is full: raise the number of players first.';
    const n = this.members.filter((m) => m.bot).length + 1;
    this.members.push({
      id: this.nextMemberId++,
      name: this.uniqueName(`Computer ${n} (${level === 'easy' ? 'Easy' : 'Normal'})`),
      token: randomBytes(16).toString('hex'),
      color: PLAYER_COLORS.find((c) => !this.members.some((m) => m.color === c)) ?? PLAYER_COLORS[0],
      // Un pueblo al azar entre los que nadie eligió.
      faction: FACTION_ORDER[(this.members.length * 3 + this.seed) % FACTION_ORDER.length],
      conn: null,
      kicked: false,
      team: 0,
      lastChat: 0,
      bot: level,
    });
    this.changed();
    return null;
  }

  private uniqueName(name: string): string {
    let candidate = name;
    for (let i = 2; this.members.some((m) => m.name.toLowerCase() === candidate.toLowerCase()); i++) candidate = `${name} ${i}`;
    return candidate;
  }

  private attach(conn: Conn, member: Member): void {
    if (conn.room && conn.room !== this) conn.room.leave(conn);
    this.sessions.set(conn, member);
    member.conn = conn;
    conn.role = 'student';
    conn.room = this;
    conn.send({ t: 'joined', code: this.code, token: member.token, memberId: member.id, host: conn.isLocal });
    if (this.game) {
      const p = this.game.world.players.get(member.id);
      if (p) p.connected = true;
      this.startSync(conn, member.id);
      this.broadcastPlayers();
    }
    if (this.ended) conn.send({ t: 'ended', ...this.ended });
    this.changed();
  }

  /** La conexión se cortó o salió: el puesto queda guardado (se puede volver con el token). */
  detach(conn: Conn): void {
    this.syncs.delete(conn);
    this.watchers.delete(conn);
    const member = this.memberOf(conn);
    if (member) {
      member.conn = null;
      const p = this.game?.world.players.get(member.id);
      if (p) {
        p.connected = false;
        this.broadcastPlayers();
      }
    }
    conn.room = null;
    this.changed();
  }

  /** Salir a propósito: en la sala de espera se libera el lugar; en partida se conserva. */
  leave(conn: Conn): void {
    const member = this.memberOf(conn);
    this.detach(conn);
    if (member && this.phase === 'lobby') {
      this.members = this.members.filter((m) => m !== member);
      this.changed();
    }
  }

  memberOf(conn: Conn): Member | undefined {
    return this.members.find((m) => m.conn === conn);
  }

  choose(conn: Conn, faction?: FactionId, color?: string): string | null {
    const member = this.memberOf(conn);
    if (!member) return null;
    if (this.phase !== 'lobby') return 'The game has already started.';
    if (color && this.members.some((m) => m !== member && m.color === color)) return 'Another player already chose that color.';
    if (faction) member.faction = faction;
    if (color) member.color = color;
    this.changed();
    return null;
  }

  command(conn: Conn, cmd: Command): void {
    const member = this.memberOf(conn);
    if (!member || member.kicked || !this.game || this.phase !== 'playing' || this.game.world.players.get(member.id)?.defeated) return;
    // En pausa (táctica) se pueden dar órdenes: se aplican todas juntas al reanudar.
    if (this.paused && this.game.queued() >= MAX_PAUSED_ORDERS) return;
    // Avanzar de era: antes hay que contestar una pregunta (si la sala las tiene).
    // Lo mismo para las etapas de la Edad Media (Plena y Baja), con preguntas de esa época.
    if (cmd.kind === 'research' && isAdvanceTech(cmd.tech) && this.quizMode() !== 'off') return this.askQuiz(member, cmd);
    this.game.enqueue(member.id, cmd);
  }

  private quizMode(): QuizMode {
    const mode = this.settings.quiz ?? 'off';
    return mode === 'custom' && !this.settings.questions?.length ? 'history' : mode;
  }

  /** Manda una pregunta (una que todavía no vio, si hay) para la era o etapa que quiere alcanzar. */
  private askQuiz(member: Member, cmd: Extract<Command, { kind: 'research' }>): void {
    const conn = member.conn;
    if (!conn) return;
    const wait = Math.ceil(((this.quizWait.get(member.id) ?? 0) - Date.now()) / 1000);
    if (wait > 0) return conn.send({ t: 'error', message: `Think about it for a moment: you can try again in ${wait} s.` });
    const def = TECH_DEFS[cmd.tech];
    const stage = def.advancesStage;
    const era = def.advancesTo ?? MEDIEVAL_ERA;
    const history = stage ? STAGE_QUIZ_BANK[stage] : QUIZ_BANK[era];
    const bank = this.quizMode() === 'custom' ? this.settings.questions! : (history ?? QUIZ_BANK[2]);
    const seen = this.quizSeen.get(member.id) ?? new Set<string>();
    this.quizSeen.set(member.id, seen);
    let pool = bank.filter((q) => !seen.has(q.q));
    if (pool.length === 0) {
      for (const q of bank) seen.delete(q.q);
      pool = bank;
    }
    const question = pool[Math.floor(Math.random() * pool.length)];
    seen.add(question.q);
    // Mezcla las respuestas (la primera del banco es la correcta).
    const order = question.a.map((_, i) => i).sort(() => Math.random() - 0.5);
    const pending: PendingQuiz = { id: this.nextQuizId++, correct: order.indexOf(0), question, options: order.map((i) => question.a[i]), cmd };
    this.quizzes.set(member.id, pending);
    conn.send({ t: 'quiz', id: pending.id, era, ...(stage ? { stage } : {}), q: question.q, options: pending.options });
  }

  /** Respuesta a la pregunta: si acierta, empieza el avance; si no, espera un poco y aprende la respuesta. */
  answerQuiz(conn: Conn, id: number, choice: number): void {
    const member = this.memberOf(conn);
    const pending = member && this.quizzes.get(member.id);
    if (!member || !pending || pending.id !== id || !this.game || this.phase !== 'playing') return;
    this.quizzes.delete(member.id);
    const ok = choice === pending.correct;
    const answer = pending.options[pending.correct];
    const fact = pending.question.fact;
    if (ok) this.game.enqueue(member.id, pending.cmd);
    else this.quizWait.set(member.id, Date.now() + QUIZ_RETRY_SEC * 1000);
    conn.send({ t: 'quizResult', ok, answer, ...(fact ? { fact } : {}), ...(ok ? {} : { wait: QUIZ_RETRY_SEC }) });
  }

  // ---------- Profesor ----------

  setSettings(settings: RoomSettings): string | null {
    if (this.phase !== 'lobby') return 'The game has already started.';
    if (settings.maxPlayers < this.members.length) return `There are already ${this.members.length} players in the room.`;
    this.settings = settings;
    this.changed();
    return null;
  }

  /** El profesor arma los equipos en la sala de espera. */
  setTeam(memberId: number, team: number): string | null {
    if (this.phase !== 'lobby') return 'Teams are set up before the game starts.';
    const member = this.members.find((m) => m.id === memberId);
    if (!member) return null;
    member.team = team;
    this.changed();
    return null;
  }

  /**
   * Chat: a todos o solo a los aliados (en la sala de espera, al propio equipo).
   * El profesor que mira recibe todos los mensajes.
   */
  chat(conn: Conn, text: string, to: 'all' | 'allies'): string | null {
    const member = this.memberOf(conn);
    if (!member || member.kicked) return null;
    if (text.trim().toLowerCase() === TEST_KEY) return this.testKey(member);
    if (!this.settings.chat) return 'The teacher turned off chat in this game.';
    const now = Date.now();
    if (now - member.lastChat < CHAT_COOLDOWN_MS) return 'Wait a moment before sending another message.';
    member.lastChat = now;
    const world = this.game?.world;
    const friend = (m: Member) =>
      m === member || (world ? world.relation(member.id, m.id) === 'ally' : member.team > 0 && m.team === member.team);
    const msg: ServerMessage = { t: 'chat', from: member.id, name: member.name, color: member.color, text, to };
    for (const m of this.members) if (m.conn && !m.kicked && (to === 'all' || friend(m))) m.conn.send(msg);
    for (const w of this.watchers) w.send(msg);
    return null;
  }

  /** La clave de pruebas: todos los recursos del jugador en TEST_KEY_AMOUNT. */
  private testKey(member: Member): string | null {
    const p = this.game?.world.players.get(member.id);
    if (!p || this.phase !== 'playing') return 'The test key only works during a game.';
    const humans = this.members.filter((m) => !m.bot && !m.kicked).length;
    if (!this.settings.testMode && humans > 1) return 'The test key is off: the teacher can turn on test mode when creating the game.';
    for (const r of RESOURCE_TYPES) p.resources[r] = TEST_KEY_AMOUNT;
    this.game!.world.notify(member.id, `Test key: ${TEST_KEY_AMOUNT.toLocaleString('en')} of every resource.`);
    return null;
  }

  kick(memberId: number): void {
    const member = this.members.find((m) => m.id === memberId);
    if (!member) return;
    member.kicked = true;
    this.ais = this.ais.filter((ai) => ai.playerId !== memberId);
    if (member.conn) {
      const conn = member.conn;
      conn.send({ t: 'kicked', message: 'The teacher removed you from the game.' });
      this.detach(conn);
      conn.close();
    }
    // En la sala de espera el lugar se libera; en partida sus unidades quedan quietas.
    if (this.phase === 'lobby') this.members = this.members.filter((m) => m !== member);
    this.changed();
  }

  start(): string | null {
    if (this.phase !== 'lobby') return 'The game has already started.';
    const players = this.members.filter((m) => !m.kicked);
    if (players.length === 0) return 'There are no players in the room.';
    let game: Game;
    try {
      game = new Game({
        slots: players.length,
        seed: this.seed,
        mapSize: this.settings.mapSize,
        players: players.map((m) => ({ name: m.name, color: m.color, faction: m.faction })),
      });
    } catch (error) {
      console.error(`Could not create game for room ${this.code}:`, error);
      return 'Could not create the map for this many players. Try another map size.';
    }
    // Los jugadores quedan numerados 1..n después de generar el mapa.
    players.forEach((m, i) => (m.id = i + 1));
    this.nextMemberId = Math.max(this.nextMemberId, players.length + 1);
    this.members = players;
    this.game = game;
    // Los del mismo equipo empiezan aliados; el resto, en guerra.
    this.game.world.maxEra = this.settings.maxEra ?? 2;
    initRelations(this.game.world, (id) => players.find((m) => m.id === id)?.team ?? 0, this.settings.diplomacy === 'locked');
    // Solo para medir la fluidez (DEMO_ARMY=n): ejércitos listos al empezar.
    spawnDemoArmies(this.game.world, Number(process.env.DEMO_ARMY) || 0);
    if (process.env.DEMO_WALLS) spawnDemoWalls(this.game.world);
    if (this.settings.fog !== false) this.game.enableFog();
    if (this.slotsAvailable && this.allowsLateJoin) this.preferredStart = findLateJoinSite(game.world)?.center;
    this.ais = players.filter((m) => m.bot).map((m) => new AiPlayer(m.id, m.bot!));
    for (const m of players) {
      const p = this.game.world.players.get(m.id)!;
      p.connected = m.conn !== null || !!m.bot;
      if (m.conn) this.startSync(m.conn, m.id);
    }
    for (const w of this.watchers) this.startSync(w, 0);
    this.phase = 'playing';
    this.changed();
    return null;
  }

  setPaused(paused: boolean, secs = 0, battle = false): void {
    if (this.phase !== 'playing' || this.paused === paused) return;
    this.paused = paused;
    this.pauseUntil = paused && secs > 0 ? Date.now() + secs * 1000 : 0;
    this.broadcast(paused && secs > 0 ? { t: 'paused', paused, secs, ...(battle ? { battle: 1 as const } : {}) } : { t: 'paused', paused });
    this.changed();
  }

  end(reason: string, winners?: number[]): void {
    if (this.phase !== 'playing' || !this.game) return;
    // Si la termina el profesor, gana quien tiene más Gloria.
    if (!winners) {
      const r = decideByGlory(this.game.world);
      winners = r.winners;
      const best = winners.length ? this.game.world.players.get(winners[0]) : undefined;
      if (best) reason += ` Most glory: ${best.name}.`;
    }
    this.phase = 'ended';
    this.paused = false;
    const w = this.game.world;
    w.history.push(snapshot(w)); // la foto final
    this.ended = { reason, summary: this.game.summary(), winners, history: w.history, chronicle: w.chronicle };
    this.broadcast({ t: 'ended', ...this.ended });
    this.changed();
  }

  /** Cerrar la sala: todos vuelven a la pantalla de inicio. */
  close(): void {
    for (const m of this.members)
      if (m.conn) {
        m.conn.send({ t: 'kicked', message: 'The teacher closed the game.' });
        m.conn.room = null;
        m.conn.role = 'none';
      }
    for (const w of this.watchers) w.room = null;
    this.members = [];
    this.syncs.clear();
    this.watchers.clear();
  }

  /** El profesor mira la partida (ve todo el mapa y la economía de todos). */
  watch(conn: Conn): void {
    conn.room = this;
    this.watchers.add(conn);
    if (this.game) this.startSync(conn, 0);
    conn.send({ t: 'room', room: this.view() });
    if (this.ended) conn.send({ t: 'ended', ...this.ended });
  }

  unwatch(conn: Conn): void {
    this.watchers.delete(conn);
    this.syncs.delete(conn);
    if (conn.room === this) conn.room = null;
  }

  // ---------- Paso de simulación ----------

  tick(): void {
    // La pausa táctica de una batalla se levanta sola.
    if (this.paused && this.pauseUntil && Date.now() >= this.pauseUntil) this.setPaused(false);
    if (this.phase !== 'playing' || this.paused || !this.game) return;
    const game = this.game;
    const t0 = performance.now();
    for (const ai of this.ais) ai.update(game);
    game.step();
    // Empezó una batalla: pausa táctica para que todos den sus órdenes.
    if (game.world.battlesOpened > this.lastBattles) {
      this.lastBattles = game.world.battlesOpened;
      if (this.settings.battlePause > 0) this.setPaused(true, this.settings.battlePause, true);
    }
    const limit = this.settings.durationMin * 60;
    const frame = buildFrame(game, limit);
    for (const [conn, sync] of this.syncs) {
      sync.collect(frame);
      if (!conn.congested()) conn.send(sync.build(frame, game));
    }
    const ms = performance.now() - t0;
    this.stepMs = this.stepMs ? this.stepMs * 0.9 + ms * 0.1 : ms;
    this.stepMaxCur = Math.max(this.stepMaxCur, ms);
    this.stepMax = Math.max(this.stepMax, ms);
    if (game.world.tick - this.stepMaxAt >= 50) {
      this.stepMax = this.stepMaxCur;
      this.stepMaxCur = 0;
      this.stepMaxAt = game.world.tick;
    }
    if (ms > SLOW_STEP_MS) console.warn(`Slow simulation step: ${ms.toFixed(0)} ms (tick ${game.world.tick}, ${game.world.units.size} units)`);
    const outcome = game.world.outcome;
    if (outcome) this.end(outcome.reason, outcome.winners);
    else if (limit > 0 && game.world.tick >= limit * TICK_RATE) {
      const r = decideByGlory(game.world);
      this.end(r.reason, r.winners);
    }
  }

  /** Empieza a mandar la partida a una conexión: bienvenida + foto completa. */
  private startSync(conn: Conn, playerId: number): void {
    const game = this.game!;
    const sync = new ClientSync(playerId);
    this.syncs.set(conn, sync);
    conn.send(welcomeMessage(game, playerId, this.settings));
    conn.send(sync.build(buildFrame(game, this.settings.durationMin * 60, true), game));
    if (this.paused) conn.send({ t: 'paused', paused: true });
  }

  // ---------- Vistas y avisos ----------

  view(): RoomView {
    return {
      code: this.code,
      phase: this.phase,
      paused: this.paused,
      settings: this.settings,
      slotsAvailable: this.slotsAvailable,
      members: this.members.filter((m) => !m.kicked).map(
        (m): MemberView => ({ id: m.id, name: m.name, color: m.color, faction: m.faction, connected: m.conn !== null || !!m.bot, team: m.team, ...(m.bot ? { bot: m.bot } : {}) }),
      ),
    };
  }

  summary(): RoomSummary {
    const active = this.members.filter((m) => !m.kicked);
    return {
      code: this.code,
      phase: this.phase,
      paused: this.paused,
      players: active.length,
      connected: active.filter((m) => m.conn || m.bot).length,
      settings: this.settings,
    };
  }

  /** Mensaje a todos los que están en la sala (jugadores y profesores mirando). */
  broadcast(msg: ServerMessage): void {
    for (const m of this.members) m.conn?.send(msg);
    for (const w of this.watchers) w.send(msg);
  }

  private broadcastPlayers(): void {
    if (this.game) this.broadcast({ t: 'players', players: this.game.playerViews() });
  }

  private changed(): void {
    const msg: ServerMessage = { t: 'room', room: this.view() };
    for (const m of this.members) m.conn?.send(msg);
    this.onChange(this);
  }
}
