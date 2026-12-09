// Tactical Warfare 2.0 — a self-contained HTML page that replays a battle.
//
// Diagnostic only: the page draws the terrain and the regiments' rectangles frame by frame (no
// official renderer, no assets, no network). Each regiment shows its men, morale, stamina and
// cohesion; the event log and the report's factors sit beside the field.

import type { BattleResult, Replay } from './types.ts';

const escape = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export function replayHtml(replay: Replay, result: BattleResult): string {
  // `</` would close the script element early.
  const data = JSON.stringify({ replay, result }).replace(/<\//g, '<\\/');
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${escape(`${replay.scenario} [${replay.variant}] seed ${replay.seed}`)}</title>
<style>
  body { margin: 0; font: 13px/1.4 system-ui, sans-serif; background: #1d1f21; color: #e6e6e6; display: flex; gap: 16px; padding: 16px; }
  #field { background: #2b2d30; border-radius: 6px; }
  aside { width: 420px; display: flex; flex-direction: column; gap: 10px; }
  h1 { font-size: 15px; margin: 0; }
  .controls { display: flex; gap: 8px; align-items: center; }
  input[type=range] { flex: 1; }
  button { background: #3a3d41; color: inherit; border: 1px solid #555; border-radius: 4px; padding: 4px 10px; cursor: pointer; }
  .box { background: #26282b; border-radius: 6px; padding: 8px 10px; overflow: auto; }
  #log { height: 180px; font-family: ui-monospace, monospace; font-size: 12px; }
  #log .now { color: #ffd479; }
  table { border-collapse: collapse; width: 100%; font-size: 12px; }
  td, th { padding: 2px 4px; text-align: right; }
  td:first-child, th:first-child { text-align: left; }
  .b { color: #7fb2ff; } .r { color: #ff8a80; }
  ul { margin: 0; padding-left: 18px; }
</style>
</head>
<body>
<canvas id="field" width="768" height="768"></canvas>
<aside>
  <h1 id="title"></h1>
  <div class="controls"><button id="play">Play</button><input id="time" type="range" min="0" value="0"><span id="clock"></span></div>
  <div class="controls">Speed <select id="speed"><option>1</option><option selected>4</option><option>10</option><option>25</option></select></div>
  <div class="box"><table id="regs"></table></div>
  <div class="box" id="log"></div>
  <div class="box"><b>Result</b><ul id="factors"></ul></div>
</aside>
<script>
const { replay, result } = ${data};
const STATES = ['ready', 'moving', 'engaged', 'reforming', 'routing', 'shattered', 'destroyed'];
const cv = document.getElementById('field'), g = cv.getContext('2d');
const S = cv.width / replay.size;
const terrain = document.createElement('canvas');
terrain.width = terrain.height = cv.width;
(() => {
  const t = terrain.getContext('2d');
  for (let y = 0; y < replay.size; y++)
    for (let x = 0; x < replay.size; x++) {
      const i = y * replay.size + x, h = replay.heights[i];
      t.fillStyle = replay.blocked[i] ? '#141414' : replay.forest[i] ? 'rgb(40,' + (70 + h * 14) + ',40)' : 'rgb(' + (58 + h * 22) + ',' + (66 + h * 20) + ',' + (50 + h * 12) + ')';
      t.fillRect(x * S, y * S, S + 0.5, S + 0.5);
    }
})();
document.getElementById('title').textContent = replay.scenario + ' [' + replay.variant + '] seed ' + replay.seed;
const slider = document.getElementById('time');
slider.max = replay.frames.length - 1;
document.getElementById('factors').innerHTML = result.factors.map((f) => '<li>' + f.replace(/</g, '&lt;') + '</li>').join('');
const log = document.getElementById('log');
log.innerHTML = replay.events.map((e, i) => '<div data-t="' + e.t + '">' + e.t.toFixed(1) + ' s  ' + e.text.replace(/</g, '&lt;') + '</div>').join('');
function draw(k) {
  const f = replay.frames[k];
  g.drawImage(terrain, 0, 0);
  for (const r of f.regs) {
    const meta = replay.regiments[r[0] - 1], state = STATES[r[8]];
    if (state === 'destroyed' || state === 'shattered' || r[4] === 0) continue;
    const blue = meta.side === 1, a = (r[3] * Math.PI) / 180;
    g.save();
    g.translate(r[1] * S, r[2] * S);
    g.rotate(a);
    g.globalAlpha = state === 'routing' ? 0.35 : 0.55 + 0.45 * (r[7] / 100);
    g.fillStyle = blue ? '#4f8fff' : '#ff5a4f';
    g.fillRect((-r[10] / 2) * S, (-r[9] / 2) * S, r[10] * S, r[9] * S);
    g.globalAlpha = 1;
    g.strokeStyle = state === 'engaged' ? '#ffd479' : '#000';
    g.lineWidth = state === 'engaged' ? 2 : 1;
    g.strokeRect((-r[10] / 2) * S, (-r[9] / 2) * S, r[10] * S, r[9] * S);
    // The front edge.
    g.strokeStyle = '#fff';
    g.beginPath(); g.moveTo((r[10] / 2) * S, (-r[9] / 2) * S); g.lineTo((r[10] / 2) * S, (r[9] / 2) * S); g.stroke();
    g.restore();
    g.fillStyle = '#fff';
    g.font = '10px system-ui';
    g.fillText(meta.id + ' ' + r[4], r[1] * S + 4, r[2] * S - 4);
  }
  document.getElementById('clock').textContent = f.t.toFixed(1) + ' s';
  document.getElementById('regs').innerHTML = '<tr><th>Regiment</th><th>Men</th><th>Morale</th><th>Stamina</th><th>Cohesion</th><th>State</th></tr>' +
    f.regs.map((r) => { const m = replay.regiments[r[0] - 1]; return '<tr class="' + (m.side === 1 ? 'b' : 'r') + '"><td>' + m.id + ' (' + m.type + ')</td><td>' + r[4] + '</td><td>' + r[5] + '</td><td>' + r[6] + '</td><td>' + r[7] + '</td><td>' + STATES[r[8]] + '</td></tr>'; }).join('');
  for (const d of log.children) d.className = Number(d.dataset.t) <= f.t ? 'now' : '';
}
let k = 0, playing = false, last = 0;
slider.oninput = () => { k = Number(slider.value); draw(k); };
document.getElementById('play').onclick = (e) => { playing = !playing; e.target.textContent = playing ? 'Pause' : 'Play'; last = performance.now(); };
function tick(now) {
  if (playing) {
    const dt = (now - last) / 1000, speed = Number(document.getElementById('speed').value);
    last = now;
    const step = replay.frames.length > 1 ? replay.frames[1].t - replay.frames[0].t : 0.5;
    k = Math.min(replay.frames.length - 1, k + (dt * speed) / step);
    slider.value = String(Math.floor(k));
    draw(Math.floor(k));
    if (k >= replay.frames.length - 1) playing = false;
  }
  requestAnimationFrame(tick);
}
draw(0);
requestAnimationFrame(tick);
</script>
</body>
</html>
`;
}
