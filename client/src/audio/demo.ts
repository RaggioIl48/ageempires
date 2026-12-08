// Demo page logic. Drives GameAudio only through its public contract, with a fake "server step".

import { FACTIONS, type FactionId } from '../../../shared/data.ts';
import type { BattleView, Command, GameEvent } from '../../../shared/protocol.ts';
import { worldToPx } from '../view.ts';
import { GameAudio } from './gameAudio.ts';
import { CHANNEL_LABELS, CHANNELS } from './types.ts';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

const audio = new GameAudio({ onSubtitle: (s) => ($('subtitle').textContent = `${FACTIONS[s.civilization].name}: "${s.text}"`) });
audio.bind();

function button(parent: string, label: string, onClick: (b: HTMLButtonElement) => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = label;
  b.addEventListener('click', () => onClick(b));
  $(parent).append(b);
  return b;
}

// Volume
for (const channel of CHANNELS) {
  const row = document.createElement('div');
  row.className = 'channel';
  const label = CHANNEL_LABELS[channel];
  const s = audio.settings.get()[channel];
  row.innerHTML = `<span>${label}</span>
    <input type="range" min="0" max="100" value="${Math.round(s.volume * 100)}" aria-label="${label} volume" />
    <output>${Math.round(s.volume * 100)}%</output>
    <button type="button" aria-pressed="${s.muted}" aria-label="Mute ${label}">Mute</button>`;
  const [slider, output, mute] = [row.querySelector('input')!, row.querySelector('output')!, row.querySelector('button')!];
  slider.addEventListener('input', () => {
    audio.settings.setVolume(channel, Number(slider.value) / 100);
    output.textContent = `${slider.value}%`;
  });
  mute.addEventListener('click', () => {
    const muted = !audio.settings.get()[channel].muted;
    audio.settings.setMuted(channel, muted);
    mute.setAttribute('aria-pressed', String(muted));
  });
  $('channels').append(row);
}

// Match and voices
const civ = $<HTMLSelectElement>('civ');
for (const [id, f] of Object.entries(FACTIONS)) civ.add(new Option(f.name, id));
const start = () => audio.startMatch({ you: 1, civilization: civ.value as FactionId });
civ.addEventListener('change', start);
start();

const ids = Array.from({ length: 40 }, (_, i) => i + 1);
button('orders', 'Select 40 units', () => {
  audio.onSelect([]);
  audio.onSelect(ids);
});
const orders: [string, Command][] = [
  ['Move', { kind: 'move', unitIds: ids, x: 0, y: 0 }],
  ['Attack', { kind: 'attack', unitIds: ids, targetId: 99 }],
  ['Hold', { kind: 'stance', unitIds: ids, guard: true }],
  ['Retreat', { kind: 'retreat', battleId: 1 }],
];
for (const [label, command] of orders) button('orders', label, () => audio.onOrder(command));

// Effects: events are queued and delivered with the next step, as the server does.
let queued: GameEvent[] = [];
const here = () => ({ x: 10 + Number($<HTMLSelectElement>('side').value), y: 10 - Number($<HTMLSelectElement>('side').value) });
const effects: [string, () => GameEvent[]][] = [
  ['Sword clash', () => [{ k: 'hit', ...here() }]],
  ['Shield block', () => [{ k: 'hit', ...here(), b: 1 }]],
  ['Charge', () => [{ k: 'hit', ...here(), c: 1 }]],
  ['Arrow', () => [shot(0)]],
  ['Musket', () => [shot(1)]],
  ['Cannon', () => [shot(2)]],
  ['Death', () => [{ k: 'death', ...here() }]],
  ['Building falls', () => [{ k: 'destroyed', ...here(), size: 3 }]],
  ['General ability', () => [{ k: 'ability', ...here(), a: 1, r: 5 }]],
  ['Promotion', () => [{ k: 'rank', ...here(), r: 1 }]],
  ['Stress: 300 events', () => Array.from({ length: 300 }, (_, i) => (i % 3 === 0 ? shot(0) : i % 3 === 1 ? { k: 'hit' as const, ...here() } : { k: 'death' as const, ...here() }))],
];
function shot(s: number): GameEvent {
  const p = here();
  return { k: 'shot', x1: p.x, y1: p.y, x2: p.x, y2: p.y, s };
}
for (const [label, make] of effects) button('effects', label, () => queued.push(...make()));
button('effects', 'City alert', () => audio.onAlert('city'));
button('effects', 'Army alert', () => audio.onAlert('army'));

// Situation
let situation: 'peace' | 'march' | 'combat' = 'peace';
const battles: BattleView[] = [];
const scenarios = [
  ['peace', 'Peace'],
  ['march', 'Enemy marching on you'],
  ['combat', 'Your units under attack'],
] as const;
const scenarioButtons = scenarios.map(([id, label]) => {
  const b = button('scenario', label, () => {
    situation = id;
    for (const other of scenarioButtons) other.setAttribute('aria-pressed', String(other === b));
  });
  b.setAttribute('aria-pressed', String(id === situation));
  return b;
});
button('scenario', 'New battle (horn)', () => battles.push({ id: battles.length + 1, a: 2, d: 3, x: 0, y: 0, r: 8, left: 60, as: 1, ds: 1, a0: 1, d0: 1, al: 0, dl: 0 }));

// Session
let connected = true;
const pause = $<HTMLButtonElement>('pause');
pause.addEventListener('click', () => {
  const paused = pause.getAttribute('aria-pressed') !== 'true';
  pause.setAttribute('aria-pressed', String(paused));
  audio.setPaused(paused);
});
$('disconnect').addEventListener('click', () => {
  connected = false;
  audio.onDisconnect();
});
$('reconnect').addEventListener('click', () => {
  connected = true;
  pause.setAttribute('aria-pressed', 'false');
  start();
});
$('leave').addEventListener('click', () => {
  connected = false;
  audio.endMatch();
});

// Fake server step, 10 per second.
const centre = worldToPx(10, 10);
setInterval(() => {
  if (!connected) return;
  const visible = $<HTMLInputElement>('visible').checked;
  audio.onDelta({
    events: queued,
    listener: { view: { cx: centre.px, cy: centre.py, w: 1200, h: 800 }, isVisible: () => visible },
    damaged: situation === 'combat',
    marches: situation === 'march' ? [{ id: 1, owner: 2, target: 1, n: 20, left: 30, home: false }] : [],
    battles: [...battles],
    pendingWars: [],
  });
  queued = [];
}, 100);

// Meter and status
let analyser: AnalyserNode | null = null;
const samples = new Float32Array(2048);
setInterval(() => {
  const output = audio.engine.output;
  if (!analyser && output) {
    analyser = output.context.createAnalyser();
    analyser.fftSize = samples.length;
    output.connect(analyser);
  }
  let peak = 0;
  if (analyser) {
    analyser.getFloatTimeDomainData(samples);
    for (const v of samples) peak = Math.max(peak, Math.abs(v));
  }
  $<HTMLMeterElement>('level').value = peak;
  $('level').dataset.peak = peak.toFixed(3);
  $('state').textContent = audio.engine.state;
  $('music').textContent = audio.music;
  $('voices').textContent = String(audio.engine.activeVoices);
}, 100);
