// Pantallas fuera del juego: inicio (nombre + código), sala de espera
// (facción y color) y panel del profesor.

import { BUILDING_DEFS, FACTIONS, FACTION_ORDER, PLAYER_COLORS, UNIT_DEFS, uniquesOf, type FactionId } from '../../shared/data.ts';
import { artVersion, prefetchFaction, unitPortrait } from './art.ts';
import { flagSvg } from './flags.ts';
import { PEOPLE_HISTORY, parseQuizText } from '../../shared/lessons.ts';
import { CODE_ALPHABET, CODE_LENGTH, type BotLevel, type ClientMessage, type QuizMode, type RoomPhase, type RoomSettings, type RoomSummary, type RoomView, type TunnelView } from '../../shared/protocol.ts';

export function el<T extends HTMLElement = HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

const SCREENS = ['screen-start', 'screen-lobby', 'screen-teacher', 'screen-game'] as const;
export type ScreenId = (typeof SCREENS)[number];

export function showScreen(id: ScreenId): void {
  for (const s of SCREENS) el(s).classList.toggle('hidden', s !== id);
}

/** Enlace para entrar a una sala: la dirección con el código (?c=…), aunque ya traiga otros datos. */
export function joinLink(base: string, code: string): string {
  return base.includes('?') ? `${base}&c=${code}` : `${base.replace(/\/+$/, '')}/?c=${code}`;
}

const MAP_LABEL = { small: 'small', normal: 'normal', large: 'large' } as const;
export function settingsText(s: RoomSettings): string {
  return [
    `up to ${s.maxPlayers} players`,
    `${MAP_LABEL[s.mapSize]} map`,
    s.durationMin ? `${s.durationMin} minutes` : 'no time limit',
    s.diplomacy === 'locked' ? 'fixed teams' : 'free diplomacy',
    s.chat ? 'chat on' : 'no chat',
    s.fog === false ? 'no fog of war' : 'fog of war',
    ...(s.testMode ? ['test mode (resource key on)'] : []),
    s.maxEra === 4 ? 'up to the Modern Age' : 'ends in the Medieval Age',
    s.battlePause ? `${s.battlePause} s tactical pause per battle` : 'no battle pause',
    s.quiz === 'off' ? 'no questions' : s.quiz === 'custom' && s.questions?.length ? `${s.questions.length} teacher questions to advance` : 'history questions to advance',
  ].join(' · ');
}

/** Tarjeta "¿Quiénes fueron?" de un pueblo (historia para estudiantes). */
export function peopleCardHtml(id: FactionId): string {
  const h = PEOPLE_HISTORY[id];
  return `<span class="hist"><b>🕰 When:</b> ${esc(h.when)}</span>
    <span class="hist"><b>🗺 Where:</b> ${esc(h.where)}</span>
    <span class="hist"><b>👑 Famous figure:</b> ${esc(h.leader)}</span>
    <span class="hist"><b>⚔ How they fought:</b> ${esc(h.war)}</span>
    <span class="hist"><b>💡 Did you know?</b> ${esc(h.fact)}</span>
    <span class="hist"><b>🏛 What they left us:</b> ${esc(h.legacy)}</span>`;
}

export function teamText(team: number): string {
  return team > 0 ? `Team ${team}` : 'No team';
}

type Send = (m: ClientMessage) => void;

/** Clave de profesor que se escribió en esta pestaña (o null). */
export function teacherPin(): string | null {
  try {
    return sessionStorage.getItem('rts.pin');
  } catch {
    return null;
  }
}

// ---------- Inicio ----------

export class StartScreen {
  private readonly code = el<HTMLInputElement>('in-code');
  private readonly name = el<HTMLInputElement>('in-name');
  private readonly faction = el<HTMLSelectElement>('join-faction');
  private lookingUp: string | null = null;
  private readyCode: string | null = null;
  private lookupTimer?: number;

  constructor(
    onJoin: (name: string, code: string, faction?: FactionId) => void,
    onLookup: (code: string) => void,
  ) {
    const fromUrl = new URLSearchParams(location.search).get('c');
    if (fromUrl) this.code.value = fromUrl.toUpperCase();
    try {
      this.name.value = localStorage.getItem('rts.name') ?? '';
    } catch {
      /* The form works without browser storage. */
    }
    this.faction.replaceChildren(...FACTION_ORDER.map((id) => new Option(FACTIONS[id].name, id)));
    this.code.addEventListener('input', () => {
      this.code.value = this.code.value.toUpperCase().replace(/[^A-Z]/g, '');
      window.clearTimeout(this.lookupTimer);
      this.lookingUp = null;
      this.readyCode = null;
      this.showDetails(false, false);
      el('join-status').textContent = '';
      this.error('');
    });
    el('form-join').addEventListener('submit', (e) => {
      e.preventDefault();
      const code = this.code.value.trim().toUpperCase();
      if (code.length !== CODE_LENGTH || [...code].some((letter) => !CODE_ALPHABET.includes(letter)))
        return this.error(`Enter the ${CODE_LENGTH}-letter game code from your teacher.`);
      this.error('');
      if (this.readyCode !== code) {
        if (this.lookingUp === code) return;
        this.lookingUp = code;
        el('join-status').textContent = 'Checking the game…';
        // Older servers ignore the additive lookup. Their ordinary join still works.
        this.lookupTimer = window.setTimeout(() => this.roomStatus(code), 900);
        onLookup(code);
        return;
      }
      const name = this.name.value.trim();
      if (!name) return this.error('Type your name.');
      try {
        localStorage.setItem('rts.name', name);
      } catch {
        /* The form works without browser storage. */
      }
      onJoin(name, code, this.faction.disabled ? undefined : this.faction.value as FactionId);
    });
  }

  roomStatus(code: string, phase?: RoomPhase | 'missing', allowLateJoin?: boolean): void {
    if (code !== this.lookingUp && code !== this.readyCode) return;
    window.clearTimeout(this.lookupTimer);
    this.lookingUp = null;
    if (phase === 'missing') {
      this.readyCode = null;
      this.showDetails(false, false);
      el('join-status').textContent = '';
      this.error('No game exists with that code. Check the letters or ask your teacher.');
      return;
    }
    this.readyCode = code;
    const playing = phase === 'playing';
    el('join-status').textContent = playing
      ? allowLateJoin === false
        ? 'Match in progress. Returning players can rejoin. The teacher has disabled late join.'
        : 'Match in progress. Choose your civilization to join, or enter your name to return to your existing seat.'
      : phase === 'ended'
        ? 'This match has ended. Returning players can view their results.'
        : '';
    this.showDetails(true, playing && allowLateJoin !== false);
    this.name.focus();
  }

  private showDetails(show: boolean, chooseFaction: boolean): void {
    el('join-details').classList.toggle('hidden', !show);
    el('join-faction-row').classList.toggle('hidden', !chooseFaction);
    this.name.disabled = !show;
    this.faction.disabled = !chooseFaction;
    el('join-button').textContent = show ? 'Join game' : 'Continue';
  }

  error(text: string): void {
    el('start-error').textContent = text;
  }

  focus(): void {
    this.code.focus();
  }
}

// ---------- Sala de espera ----------

export class LobbyScreen {
  private me = 0;
  private room: RoomView | null = null;

  constructor(private send: Send, onLeave: () => void) {
    el('btn-leave').addEventListener('click', onLeave);
    el('btn-start-host').addEventListener('click', () => {
      if (!this.room) return;
      const pin = teacherPin();
      this.send(pin ? { t: 'start', code: this.room.code, pin } : { t: 'start', code: this.room.code });
    });
    el('host-box').addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-bot]');
      if (!btn || !this.room) return;
      const pin = teacherPin();
      const level = btn.dataset.bot as BotLevel;
      this.send(pin ? { t: 'addBot', code: this.room.code, level, pin } : { t: 'addBot', code: this.room.code, level });
    });
    el('lobby-factions').addEventListener('click', (e) => {
      // Abrir o cerrar los detalles no elige el pueblo.
      if ((e.target as HTMLElement).closest('details')) return;
      const card = (e.target as HTMLElement).closest<HTMLElement>('[data-faction]');
      if (card) this.send({ t: 'choose', faction: card.dataset.faction as FactionId });
    });
    el('lobby-factions').addEventListener('keydown', (e) => {
      const card = (e.target as HTMLElement).closest<HTMLElement>('[data-faction]');
      if (card && (e.key === 'Enter' || e.key === ' ') && !(e.target as HTMLElement).closest('details')) {
        e.preventDefault();
        this.send({ t: 'choose', faction: card.dataset.faction as FactionId });
      }
    });
    el('lobby-colors').addEventListener('click', (e) => {
      const sw = (e.target as HTMLElement).closest<HTMLElement>('[data-color]');
      if (sw && !sw.classList.contains('taken')) this.send({ t: 'choose', color: sw.dataset.color });
    });
  }

  /**
   * `host`: está en el computador del servidor. También ve el botón para iniciar
   * quien ya entró como profesor en este navegador (el servidor revisa la clave).
   */
  setMe(memberId: number, host: boolean): void {
    this.me = memberId;
    const teacher = host || teacherPin() !== null;
    el('host-box').classList.toggle('hidden', !teacher);
    el('host-text').innerHTML = host
      ? 'You are on the <b>teacher computer</b>: when everyone is here, you can start the game from here.'
      : 'You logged in as the <b>teacher</b> in this browser: when everyone is here, you can start the game from here.';
  }

  private factionsKey = '';
  private portraitWait = 0;

  /**
   * Tarjetas de los pueblos: estandarte, el General y el lema. Las ventajas y desventajas
   * quedan guardadas en "Details" para quien quiera leerlas.
   */
  private renderFactions(chosen: FactionId | undefined, color: string): void {
    const box = el('lobby-factions');
    // Los detalles abiertos siguen abiertos al redibujar.
    const open = new Set([...box.querySelectorAll<HTMLElement>('details.fx-more:not(.fx-hist)[open]')].map((d) => d.closest<HTMLElement>('[data-faction]')?.dataset.faction));
    const openHist = new Set([...box.querySelectorAll<HTMLElement>('details.fx-hist[open]')].map((d) => d.closest<HTMLElement>('[data-faction]')?.dataset.faction));
    let missing = false;
    const html = FACTION_ORDER.map((id) => {
      const f = FACTIONS[id];
      const u = uniquesOf(id);
      const portrait = unitPortrait(id, 'general', color, 96);
      if (!portrait) missing = true;
      return `<div class="faction ${chosen === id ? 'chosen' : ''}" data-faction="${id}" role="button" tabindex="0" title="Choose the ${esc(f.name)}">
        <div class="fx-art">${flagSvg(id)}${portrait ? `<img class="fx-general" src="${portrait}" alt="">` : '<span class="fx-general"></span>'}</div>
        <b>${esc(f.name)}</b><span class="fx-hero">General: ${esc(f.hero)}</span><i>«${esc(f.motto)}»</i>
        <details class="fx-more"${open.has(id) ? ' open' : ''}><summary>ℹ Details</summary>
          <span class="up">▲ ${f.strengths.map(esc).join('<br>▲ ')}</span>
          <span class="down">▼ ${f.weaknesses.map(esc).join('<br>▼ ')}</span>
          <span class="abil">✦ ${f.abilities.map(esc).join('<br>✦ ')}</span>
          <span class="uniq">⚜ Medieval Age: <b>${esc(BUILDING_DEFS[u.building!].label)}</b> · ${u.units.map((x) => esc(UNIT_DEFS[x].label)).join(', ')}</span>
        </details>
        <details class="fx-more fx-hist"${openHist.has(id) ? ' open' : ''}><summary>📜 Who were they?</summary>${peopleCardHtml(id)}</details></div>`;
    }).join('');
    const key = html;
    if (key !== this.factionsKey) {
      this.factionsKey = key;
      box.innerHTML = html;
    }
    // Los retratos se preparan de a poco: se vuelve a dibujar cuando están.
    window.clearTimeout(this.portraitWait);
    if (missing) {
      const v = artVersion;
      this.portraitWait = window.setTimeout(() => {
        if (artVersion !== v || missing) this.renderFactions(chosen, color);
      }, 300);
    }
  }

  error(text: string): void {
    el('lobby-error').textContent = text;
  }

  update(room: RoomView): void {
    this.room = room;
    el('lobby-code').textContent = room.code;
    el('lobby-status').textContent =
      room.phase === 'lobby' ? `Waiting for the teacher to start the game… (${settingsText(room.settings)})` : 'The game is starting…';
    const mine = room.members.find((m) => m.id === this.me);
    if (mine && room.phase === 'lobby') prefetchFaction(mine.faction);
    el('lobby-members').innerHTML = room.members
      .map(
        (m) => `<div class="member ${m.connected ? '' : 'off'}"><i style="background:${m.color}"></i>
          <b>${m.bot ? '🤖 ' : ''}${esc(m.name)}</b>${m.id === this.me ? ' (you)' : ''}<span class="muted"> · ${esc(FACTIONS[m.faction].name)}</span>${
            m.team > 0 ? ` <span class="team-tag">${teamText(m.team)}</span>` : ''
          }</div>`,
      )
      .join('');
    this.renderFactions(mine?.faction, mine?.color ?? PLAYER_COLORS[0]);
    el('lobby-colors').innerHTML = PLAYER_COLORS.map((c) => {
      const owner = room.members.find((m) => m.color === c);
      const cls = owner?.id === this.me ? 'chosen' : owner ? 'taken' : '';
      return `<button type="button" class="swatch ${cls}" data-color="${c}" style="background:${c}"
        title="${owner ? esc(owner.name) : 'Free'}"></button>`;
    }).join('');
  }

  get code(): string | null {
    return this.room?.code ?? null;
  }
}

// ---------- Panel del profesor ----------

const PHASE_TEXT = { lobby: 'In the waiting room', playing: 'Playing', ended: 'Finished' } as const;

export class TeacherScreen {
  private rooms = new Map<string, RoomView>();
  private summaries: RoomSummary[] = [];
  private urls: string[] = [];

  constructor(
    private send: Send,
    private onWatch: (code: string) => void,
  ) {
    const max = el<HTMLSelectElement>('in-max');
    max.innerHTML = Array.from({ length: 16 }, (_, i) => `<option value="${i + 1}" ${i === 15 ? 'selected' : ''}>${i + 1}</option>`).join('');
    el('form-room').addEventListener('submit', (e) => {
      e.preventDefault();
      this.send({
        t: 'createRoom',
        settings: {
          maxPlayers: Number(max.value),
          mapSize: el<HTMLSelectElement>('in-map').value as RoomSettings['mapSize'],
          durationMin: Number(el<HTMLSelectElement>('in-duration').value),
          diplomacy: el<HTMLSelectElement>('in-diplo').value as RoomSettings['diplomacy'],
          chat: el<HTMLSelectElement>('in-chat').value === '1',
          fog: el<HTMLSelectElement>('in-fog').value === '1',
          ...(el<HTMLSelectElement>('in-test').value === '1' ? { testMode: true } : {}),
          battlePause: Number(el<HTMLSelectElement>('in-bpause').value),
          maxEra: el<HTMLSelectElement>('in-maxera').value === '4' ? 4 : 2,
          quiz: el<HTMLSelectElement>('in-quiz').value as QuizMode,
          ...(el<HTMLSelectElement>('in-quiz').value === 'custom' ? { questions: parseQuizText(el<HTMLTextAreaElement>('in-questions').value) } : {}),
        },
      });
    });
    // Preguntas propias: se muestran solo si se eligen, y se cuentan las que se entienden.
    const quizSel = el<HTMLSelectElement>('in-quiz');
    const countQuestions = () => {
      const n = parseQuizText(el<HTMLTextAreaElement>('in-questions').value).length;
      el('quiz-count').textContent = n ? `${n} question${n > 1 ? 's' : ''} ready` : 'No questions yet: the built-in history questions will be used.';
    };
    quizSel.addEventListener('change', () => {
      el('quiz-custom').classList.toggle('hidden', quizSel.value !== 'custom');
      countQuestions();
    });
    el('in-questions').addEventListener('input', countQuestions);
    el('form-pin').addEventListener('submit', (e) => {
      e.preventDefault();
      const pin = el<HTMLInputElement>('in-pin').value.trim();
      try {
        sessionStorage.setItem('rts.pin', pin);
      } catch {
        /* sin almacenamiento */
      }
      this.send({ t: 'teacher', pin });
    });
    el('online-box').addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      const toggle = t.closest<HTMLElement>('[data-tunnel]');
      if (toggle) this.send({ t: 'tunnel', on: toggle.dataset.tunnel === '1' });
      const copy = t.closest<HTMLElement>('[data-copy]');
      if (copy) void navigator.clipboard?.writeText(copy.dataset.copy ?? '').then(() => (copy.textContent = '✔ Copied'));
    });
    el('teacher-rooms').addEventListener('change', (e) => {
      const sel = e.target as HTMLInputElement | HTMLSelectElement;
      if (sel instanceof HTMLInputElement && sel.dataset.lateJoin !== undefined) {
        this.send({ t: 'setLateJoin', code: sel.dataset.code!, on: sel.checked });
        return;
      }
      if (sel.dataset.team !== undefined)
        this.send({ t: 'setTeam', code: sel.dataset.code!, memberId: Number(sel.dataset.id), team: Number(sel.value) });
    });
    el('teacher-rooms').addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
      if (!btn) return;
      const code = btn.dataset.code!;
      switch (btn.dataset.act) {
        case 'start':
          return this.send({ t: 'start', code });
        case 'pause':
          return this.send({ t: 'pause', code, paused: btn.dataset.paused !== '1' });
        case 'end':
          if (confirm('End the game for everyone?')) this.send({ t: 'end', code });
          return;
        case 'close':
          if (confirm('Close the room? Everyone will go back to the start screen.')) this.send({ t: 'closeRoom', code });
          return;
        case 'watch':
          return this.onWatch(code);
        case 'try':
          // Abre otra pestaña como si fuera un estudiante (para probar solo en un computador).
          window.open(`/?c=${code}`, '_blank');
          return;
        case 'teams2':
        case 'ffa': {
          // Repartir en 2 equipos alternando (1, 2, 1, 2…) o todos sin equipo.
          const room = this.rooms.get(code);
          room?.members.forEach((m, i) =>
            this.send({ t: 'setTeam', code, memberId: m.id, team: btn.dataset.act === 'ffa' ? 0 : (i % 2) + 1 }),
          );
          return;
        }
        case 'bot':
          return this.send({ t: 'addBot', code, level: btn.dataset.level as BotLevel });
        case 'kick':
          if (confirm(`Remove ${btn.dataset.name} from the game?`)) this.send({ t: 'kick', code, memberId: Number(btn.dataset.id) });
          return;
      }
    });
  }

  /** Pedir entrar como profesor (con la clave guardada, si hay). */
  login(): void {
    let pin: string | undefined;
    try {
      pin = sessionStorage.getItem('rts.pin') ?? undefined;
    } catch {
      /* sin almacenamiento */
    }
    this.send(pin ? { t: 'teacher', pin } : { t: 'teacher' });
  }

  askPin(message: string): void {
    try {
      sessionStorage.removeItem('rts.pin'); // la guardada no sirve
    } catch {
      /* sin almacenamiento */
    }
    el('form-pin').classList.remove('hidden');
    el('teacher-main').classList.add('hidden');
    el('teacher-error').textContent = message;
  }

  /** Modo online: estado del túnel, su enlace y el botón para abrirlo o cerrarlo. */
  setTunnel(v: TunnelView & { urls: string[]; canToggle: boolean }): void {
    this.urls = v.urls;
    const box = el('online-box');
    box.classList.remove('hidden');
    const btn = (on: boolean, label: string, cls = '') => (v.canToggle ? `<button data-tunnel="${on ? 1 : 0}" class="${cls}">${label}</button>` : '');
    const copy = (u: string) => `<code class="big-link">${esc(u)}</code> <button data-copy="${esc(u)}">📋 Copy</button>`;
    const lan = v.urls.filter((u) => u !== v.url && !u.includes('trycloudflare.com'));
    // Para la casa: la copia del juego en GitHub Pages apuntando al túnel (rápida); si no hay, el túnel.
    const home = v.urls.find((u) => u.includes('?server=')) ?? v.url ?? '';
    const classroom = `<div class="join-row">🏫 <b>In the classroom</b> (same Wi-Fi, fastest): ${lan.length ? lan.map(copy).join(' ') : '<span class="muted">no local network found</span>'}</div>`;
    const online: Record<TunnelView['state'], string> = {
      off: `🌐 <b>From home</b> (internet): off. ${btn(true, '🌐 Turn on online play', 'primary')}`,
      starting: '🌐 <b>From home</b>: opening the online link… (a few seconds)',
      on: `🌐 <b>From home</b> (internet): ${copy(home)} ${btn(false, 'Turn off')}
        <div class="muted">The internet link changes every time you turn it on. Keep this computer on while you play.</div>`,
      missing: `🌐 <b>From home</b> needs a free program (cloudflared). Install it once: open a terminal and run
        <code>winget install --id Cloudflare.cloudflared</code>, then ${btn(true, 'Try again')}`,
      error: `🌐 <b>From home</b>: could not start (${esc(v.message ?? '')}). ${btn(true, 'Try again')}`,
    };
    box.innerHTML = `<h3>How students join</h3>${classroom}<div class="join-row">${online[v.state]}</div>`;
    box.dataset.state = v.state;
    this.render();
  }

  loggedIn(urls: string[], rooms: RoomSummary[]): void {
    // Si el panel se abrió por una dirección pública (internet), esa es la que sirve a los estudiantes.
    const here = location.origin;
    const isLocalHost = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
    this.urls = !isLocalHost && !urls.includes(here) ? [here, ...urls] : urls;
    this.summaries = rooms;
    el('form-pin').classList.add('hidden');
    el('teacher-main').classList.remove('hidden');
    el('teacher-error').textContent = '';
    this.render();
  }

  error(text: string): void {
    el('teacher-error').textContent = text;
  }

  setRooms(rooms: RoomSummary[]): void {
    this.summaries = rooms;
    for (const code of this.rooms.keys()) if (!rooms.some((r) => r.code === code)) this.rooms.delete(code);
    this.render();
  }

  setRoom(room: RoomView): void {
    this.rooms.set(room.code, room);
    this.render();
  }

  private render(): void {
    const list = this.summaries
      .map((s) => this.rooms.get(s.code))
      .filter((r): r is RoomView => !!r)
      .reverse(); // la más nueva primero
    el('teacher-rooms').innerHTML =
      list.length === 0 ? '<p class="muted">No games yet. Create one above.</p>' : list.map((r) => this.roomHtml(r)).join('');
  }

  private roomHtml(r: RoomView): string {
    const status = r.phase === 'playing' ? (r.paused ? 'Match in progress · Paused' : 'Match in progress') : PHASE_TEXT[r.phase];
    const people = r.members.filter((member) => !member.bot);
    const connected = people.filter((member) => member.connected).length;
    const admission = r.slotsAvailable === undefined || r.phase === 'ended' ? '' : `
      <p class="muted">Connected players ${connected} · Disconnected players ${people.length - connected}
        · Available player slots ${r.slotsAvailable}</p>
      <label><input type="checkbox" data-late-join data-code="${r.code}" ${r.settings.allowLateJoin !== false ? 'checked' : ''} />
        Allow late join</label>`;
    const links = this.urls.map((u) => `<code>${esc(joinLink(u, r.code))}</code>`).join(' ');
    const members = r.members
      .map(
        (m) => `<div class="member ${m.connected ? '' : 'off'}"><i style="background:${m.color}"></i><b>${m.bot ? '🤖 ' : ''}${esc(m.name)}</b>
          <span class="muted">· ${esc(FACTIONS[m.faction].name)} ${m.connected ? '' : '· disconnected'}</span>
          ${
            r.phase === 'lobby'
              ? `<select class="tiny-select" data-team data-code="${r.code}" data-id="${m.id}" title="Team">${[0, 1, 2, 3, 4]
                  .map((t) => `<option value="${t}" ${t === m.team ? 'selected' : ''}>${teamText(t)}</option>`)
                  .join('')}</select>`
              : m.team > 0
                ? `<span class="team-tag">${teamText(m.team)}</span>`
                : ''
          }
          <button class="tiny" data-act="kick" data-code="${r.code}" data-id="${m.id}" data-name="${esc(m.name)}">Remove</button></div>`,
      )
      .join('');
    const b = (act: string, label: string, extra = '') => `<button data-act="${act}" data-code="${r.code}" ${extra}>${label}</button>`;
    let actions = '';
    if (r.phase === 'lobby')
      actions =
        b('start', '▶ Start game', r.members.length === 0 ? 'disabled title="At least one player must join first"' : 'class="primary"') +
        b('try', '🧪 Try as a student', 'title="Opens a new tab as if you were a student"') +
        b('bot', '🤖 + Computer (Easy)', 'data-level="easy" title="Adds a computer rival that plays slowly"') +
        b('bot', '🤖 + Computer (Normal)', 'data-level="normal" title="Adds a computer rival that counters your army and attacks in waves"') +
        (r.members.length > 1 ? b('teams2', '⚖ Split into 2 teams') + b('ffa', 'Everyone for themselves') : '') +
        b('close', 'Close room');
    else if (r.phase === 'playing')
      actions =
        b('watch', '👁 Watch game', 'class="primary"') +
        b('pause', r.paused ? '▶ Resume' : '⏸ Pause', `data-paused="${r.paused ? 1 : 0}"`) +
        b('end', '■ End');
    else actions = b('watch', '👁 See results') + b('close', 'Close room');
    return `<div class="room">
      <div class="room-head">
        <div><div class="muted">Code</div><div class="code big-code">${r.code}</div></div>
        <div class="room-info"><b>${status}</b> · ${r.members.length} player(s)<br>
          <span class="muted">${settingsText(r.settings)}</span><br>
          <span class="muted">Students join at:</span> ${links}</div>
      </div>
      <div class="members">${members || '<span class="muted">Nobody has joined yet.</span>'}</div>
      ${admission}
      <div class="room-actions">${actions}</div>
    </div>`;
  }
}
