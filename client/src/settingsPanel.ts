import type { SettingsStore } from './audio/settings.ts';
import { CHANNELS, CHANNEL_LABELS } from './audio/types.ts';
import {
  saveGraphicsPrefs,
  type GraphicsPreferences,
  type QualityPreset,
  type ResolvedQuality,
  type UiScale,
} from './graphics.ts';

export interface SettingsPanelHooks {
  getPrefs: () => GraphicsPreferences;
  getEffectiveQuality: () => ResolvedQuality;
  onPrefsChange: (next: GraphicsPreferences) => void;
  audio: SettingsStore;
  isDebugOpen: () => boolean;
  onToggleDebug: () => void;
  isGuideVisible?: () => boolean;
  onToggleGuide?: () => void;
}

export function applyDomAccessibilityPrefs(prefs: GraphicsPreferences): void {
  if (typeof document === 'undefined' || !document.body) return;
  document.body.dataset.uiScale = String(prefs.uiScale);
  document.body.classList.toggle('hc-ui', prefs.highContrast);
}

const QUALITY_OPTIONS: readonly { id: QualityPreset; label: string; tip: string }[] = [
  { id: 'auto', label: 'Auto', tip: 'Balances quality and framerate automatically' },
  { id: 'low', label: 'Low', tip: 'Simple shadows, low DPR, reduced particles (school laptops)' },
  { id: 'medium', label: 'Medium', tip: 'Balanced visuals and framerate (default)' },
  { id: 'high', label: 'High', tip: 'Full shadows, high DPR, dense details' },
];

const SCALE_OPTIONS: readonly { value: UiScale; label: string }[] = [
  { value: 1, label: '100%' },
  { value: 1.15, label: '115%' },
  { value: 1.3, label: '130%' },
];

export class SettingsPanel {
  open = false;
  private lastHtml = '';

  constructor(private readonly hooks: SettingsPanelHooks) {
    if (typeof document === 'undefined') return;
    const btn = document.getElementById('btn-settings');
    const panel = document.getElementById('settings-panel');

    btn?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.toggle();
    });

    panel?.addEventListener('input', (e) => {
      const input = e.target;
      if (!(input instanceof HTMLInputElement)) return;
      const channel = CHANNELS.find((id) => id === input.dataset.audioVolume);
      if (channel) this.hooks.audio.setVolume(channel, input.valueAsNumber / 100);
    });
    if (panel) this.hooks.audio.subscribe(() => {
      if (this.open) this.syncAudioControls(panel);
    });

    panel?.addEventListener('click', (e) => {
      const target = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-set]');
      if (!target) return;
      const act = target.dataset.set;
      const val = target.dataset.val ?? '';
      const cur = this.hooks.getPrefs();
      if (act === 'close') {
        this.setOpen(false);
      } else if (act === 'quality') {
        const next: GraphicsPreferences = { ...cur, quality: val as QualityPreset };
        saveGraphicsPrefs(next);
        this.hooks.onPrefsChange(next);
        this.render();
      } else if (act === 'scale') {
        const scale = Number(val) as UiScale;
        const next: GraphicsPreferences = { ...cur, uiScale: scale };
        saveGraphicsPrefs(next);
        applyDomAccessibilityPrefs(next);
        this.hooks.onPrefsChange(next);
        this.render();
      } else if (act === 'hc') {
        const next: GraphicsPreferences = { ...cur, highContrast: !cur.highContrast };
        saveGraphicsPrefs(next);
        applyDomAccessibilityPrefs(next);
        this.hooks.onPrefsChange(next);
        this.render();
      } else if (act === 'mute') {
        const channel = CHANNELS.find((id) => id === val);
        if (channel) this.hooks.audio.setMuted(channel, !this.hooks.audio.get()[channel].muted);
      } else if (act === 'performance') {
        e.stopPropagation();
        const next = { ...cur, showPerformanceIndicator: !cur.showPerformanceIndicator };
        saveGraphicsPrefs(next);
        this.hooks.onPrefsChange(next);
        this.render();
      } else if (act === 'debug') {
        this.hooks.onToggleDebug();
        const next: GraphicsPreferences = { ...cur, debugPanel: this.hooks.isDebugOpen() };
        saveGraphicsPrefs(next);
        this.hooks.onPrefsChange(next);
        this.render();
      } else if (act === 'guide') {
        this.hooks.onToggleGuide?.();
        this.render();
      }
    });

    document.addEventListener('click', (e) => {
      if (!this.open) return;
      const p = document.getElementById('settings-panel');
      const b = document.getElementById('btn-settings');
      const t = e.target as Node | null;
      if (t && !p?.contains(t) && !b?.contains(t)) this.setOpen(false);
    });

    document.addEventListener('keydown', (e) => {
      if (e.code === 'Escape' && this.open) this.setOpen(false);
    });

    applyDomAccessibilityPrefs(this.hooks.getPrefs());
  }

  toggle(): void {
    this.setOpen(!this.open);
  }

  setOpen(next: boolean): void {
    this.open = next;
    if (typeof document === 'undefined') return;
    const panel = document.getElementById('settings-panel');
    const btn = document.getElementById('btn-settings');
    panel?.classList.toggle('hidden', !next);
    btn?.classList.toggle('on', next);
    btn?.setAttribute('aria-expanded', next ? 'true' : 'false');
    if (next) this.render();
  }

  private syncAudioControls(panel: HTMLElement): void {
    const settings = this.hooks.audio.get();
    for (const channel of CHANNELS) {
      const volume = Math.round(settings[channel].volume * 100);
      const slider = panel.querySelector<HTMLInputElement>(`[data-audio-volume="${channel}"]`);
      if (slider) {
        slider.value = String(volume);
        slider.setAttribute('aria-valuetext', `${volume}%`);
      }
      const output = panel.querySelector<HTMLOutputElement>(`[data-audio-value="${channel}"]`);
      if (output) output.value = `${volume}%`;
      const mute = panel.querySelector<HTMLButtonElement>(`[data-set="mute"][data-val="${channel}"]`);
      if (mute) {
        mute.classList.toggle('on', settings[channel].muted);
        mute.setAttribute('aria-pressed', String(settings[channel].muted));
        mute.textContent = settings[channel].muted ? 'Muted' : 'Mute';
      }
    }
  }

  render(): void {
    if (typeof document === 'undefined' || !this.open) return;
    const panel = document.getElementById('settings-panel');
    if (!panel) return;
    const prefs = this.hooks.getPrefs();
    const eff = this.hooks.getEffectiveQuality();
    const dbg = this.hooks.isDebugOpen();
    const showPerformance = prefs.showPerformanceIndicator;
    const guideOn = this.hooks.isGuideVisible?.() ?? false;
    const guideBtn = this.hooks.onToggleGuide
      ? `<button type="button" class="set-toggle ${guideOn ? 'on' : ''}" data-set="guide" aria-pressed="${guideOn}">
          <span>Quick Start Guide</span><b>${guideOn ? 'SHOWN' : 'HIDDEN'}</b>
        </button>`
      : '';

    const qualityBtns = QUALITY_OPTIONS.map((q) => {
      const on = prefs.quality === q.id;
      return `<button type="button" class="set-opt ${on ? 'on' : ''}" data-set="quality" data-val="${q.id}" title="${q.tip}">${q.label}</button>`;
    }).join('');

    const scaleBtns = SCALE_OPTIONS.map((s) => {
      const on = prefs.uiScale === s.value;
      return `<button type="button" class="set-opt ${on ? 'on' : ''}" data-set="scale" data-val="${s.value}">${s.label}</button>`;
    }).join('');

    const audioControls = CHANNELS.map((channel) => `
      <div class="set-audio-channel">
        <label for="volume-${channel}">${CHANNEL_LABELS[channel]}${channel === 'master' ? ' <small>(M)</small>' : ''}</label>
        <output for="volume-${channel}" data-audio-value="${channel}"></output>
        <input id="volume-${channel}" type="range" min="0" max="100" step="1" data-audio-volume="${channel}">
        <button type="button" class="set-toggle" data-set="mute" data-val="${channel}" aria-label="Mute ${CHANNEL_LABELS[channel]}"></button>
      </div>`).join('');

    const html = `
      <div class="set-head">
        <strong>Settings</strong>
        <button type="button" class="set-close" data-set="close" aria-label="Close settings">✕</button>
      </div>
      <div class="set-row">
        <div class="set-lbl">Graphics Quality ${prefs.quality === 'auto' ? `<span class="set-badge">Active: ${eff}</span>` : ''}</div>
        <div class="set-group">${qualityBtns}</div>
      </div>
      <div class="set-row">
        <div class="set-lbl">HUD Scale</div>
        <div class="set-group">${scaleBtns}</div>
      </div>
      <div class="set-row toggles">
        <button type="button" class="set-toggle ${prefs.highContrast ? 'on' : ''}" data-set="hc" aria-pressed="${prefs.highContrast}">
          <span>High Contrast UI</span><b>${prefs.highContrast ? 'ON' : 'OFF'}</b>
        </button>
        <button type="button" class="set-toggle ${showPerformance ? 'on' : ''}" data-set="performance" aria-pressed="${showPerformance}">
          <span>FPS &amp; Latency</span><b>${showPerformance ? 'ON' : 'OFF'}</b>
        </button>
        <button type="button" class="set-toggle ${dbg ? 'on' : ''}" data-set="debug" aria-pressed="${dbg}">
          <span>Performance Overlay <small>(F3)</small></span><b>${dbg ? 'ON' : 'OFF'}</b>
        </button>${guideBtn}
      </div>
      <fieldset class="set-audio">
        <legend>Audio</legend>
        ${audioControls}
      </fieldset>
      <div class="set-note">Quality affects visual detail only; strategic vision &amp; rules stay identical.</div>
    `;

    if (html !== this.lastHtml) {
      this.lastHtml = html;
      panel.innerHTML = html;
      this.syncAudioControls(panel);
    }
  }
}
