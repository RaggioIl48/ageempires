// Pantalla de juego: lienzo, cámara, dibujo, entrada, interfaz y minimapa.

import { BUILDING_DEFS } from '../../shared/data.ts';
import type { ServerMessage } from '../../shared/protocol.ts';
import { resetMatchArtState } from './art.ts';
import { CombatAlertTracker } from './alerts.ts';
import { ChatBox, DiploPanel } from './diplomacy.ts';
import { DebugPanel, readJsHeapMb } from './debugPanel.ts';
import {
  AutoQualityController,
  loadGraphicsPrefs,
  resolveQualityConfig,
  saveGraphicsPrefs,
  type GraphicsPreferences,
  type QualityConfig,
} from './graphics.ts';
import { WarPanel } from './war.ts';
import { GuidePanel } from './guide.ts';
import { Hud, iconOf } from './hud.ts';
import { Input } from './input.ts';
import { Minimap } from './minimap.ts';
import type { Net, NetStatus } from './net.ts';
import { OnboardingGuide } from './onboarding.ts';
import { Renderer } from './render.ts';
import { SettingsPanel, applyDomAccessibilityPrefs } from './settingsPanel.ts';
import { ClientState } from './state.ts';
import { attachTooltipRoot } from './tooltip.ts';
import { Camera, renderDpr } from './view.ts';
import { formatPerfReadout, PerfMeter, perfVerdict } from './perf.ts';
import { GameAudio } from './audio/gameAudio.ts';
import { createAudioPackLoader } from './audio/loadMatchPacks.ts';
import { matchAudioListener } from './audio/matchVisibility.ts';
import { LoadingScreen } from './loading.ts';

export class GameView {
  readonly state = new ClientState();
  readonly cam = new Camera();
  readonly renderer = new Renderer();
  readonly input: Input;
  readonly hud: Hud;
  private readonly minimap: Minimap;
  readonly diplo: DiploPanel;
  private readonly guide: GuidePanel;
  private readonly chat: ChatBox;
  private readonly war: WarPanel;
  private readonly canvas = document.getElementById('game') as HTMLCanvasElement;
  private readonly ctx = this.canvas.getContext('2d', { alpha: false })!;
  private needCenter = false;
  private last = performance.now();
  private lastMini = 0;
  private lastPing = -Infinity;
  private matchConnectionReady = false;
  private lastPerfUpdate = -Infinity;
  private lastPerfHtml = '';
  private perfOpen = false;
  /** Pantalla de carga en curso (una por bienvenida) y cuánto tardó la última. */
  private readonly loading = new LoadingScreen();
  loadMs = 0;
  private readonly perfBox = document.getElementById('perf')!;
  readonly perf = new PerfMeter();
  private readonly subtitle = document.getElementById('audio-subtitle')!;
  private subtitleTimer = 0;
  readonly audio = new GameAudio({
    baseUrl: `${import.meta.env.BASE_URL}audio/`,
    onSubtitle: ({ text, placeholder }) => {
      this.clearAudioSubtitle();
      this.subtitle.textContent = placeholder ? `Unit command · ${text}` : text;
      this.subtitle.classList.remove('hidden');
      this.subtitleTimer = window.setTimeout(() => this.clearAudioSubtitle(), 2200);
    },
  });
  private readonly loadAudioPacks = createAudioPackLoader(
    `${import.meta.env.BASE_URL}audio/packs/t2a.json`,
    (entry) => this.audio.addPack(entry).pack !== null,
  );
  private prefs: GraphicsPreferences = loadGraphicsPrefs();
  private readonly autoQuality = new AutoQualityController('medium');
  private activeQuality: QualityConfig;
  private readonly settingsPanel: SettingsPanel;
  private readonly debugPanel = new DebugPanel();
  readonly alerts = new CombatAlertTracker();
  readonly onboarding = new OnboardingGuide();
  private readonly groupLookup = (id: number) => this.input.groupOfUnit(id);
  private lastAlertsKey = '';
  private lastGuideKey = '';
  active = false;

  constructor(private readonly net: Net) {
    this.activeQuality = resolveQualityConfig(this.prefs.quality, this.autoQuality.current);
    applyDomAccessibilityPrefs(this.prefs);
    this.input = new Input(this.canvas, this.cam, this.state, net);
    this.hud = new Hud(this.state, this.input);
    this.minimap = new Minimap(document.getElementById('minimap') as HTMLCanvasElement, this.cam, this.state, this.renderer, this.input);
    this.diplo = new DiploPanel(this.state, net);
    this.guide = new GuidePanel(this.state, iconOf);
    this.chat = new ChatBox(this.state, net);
    this.war = new WarPanel(this.state, this.input, this.cam, net);
    this.hud.onMarch = () => this.war.toggleMenu();
    this.input.onSelectionChange = () => {
      if (this.active && this.matchConnectionReady && !this.state.spectator) {
        this.audio.onSelect([...this.input.sel.units].filter((id) => this.state.units.get(id)?.v.owner === this.state.you));
      }
      this.hud.bumpSelection();
      this.hud.update();
    };
    this.input.onUserAction = (step) => {
      if (this.onboarding.complete(step)) this.renderQuickGuide();
    };
    this.input.onJumpAlert = () => {
      const a = this.alerts.latestAlert(performance.now());
      if (a) {
        this.cam.centerOn(a.x, a.y);
        this.alerts.dismiss(a.id);
        this.renderAlerts(performance.now());
      }
    };
    document.getElementById('combat-alerts')?.addEventListener('click', (e) => {
      const item = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-alert-id]');
      if (!item) return;
      const x = Number(item.dataset.x);
      const y = Number(item.dataset.y);
      const id = Number(item.dataset.alertId);
      if (Number.isFinite(x) && Number.isFinite(y)) this.cam.centerOn(x, y);
      this.alerts.dismiss(id);
      this.renderAlerts(performance.now());
    });
    document.getElementById('quick-guide')?.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-guide="dismiss"]');
      if (!btn) return;
      this.onboarding.dismiss();
      this.renderQuickGuide();
      this.settingsPanel.render();
    });
    this.settingsPanel = new SettingsPanel({
      getPrefs: () => this.prefs,
      getEffectiveQuality: () => this.activeQuality.level,
      onPrefsChange: (next) => {
        if (next.showPerformanceIndicator !== this.prefs.showPerformanceIndicator) {
          this.prefs = next;
          this.showPerf(performance.now());
          return;
        }
        const manualQualityChanged = next.quality !== this.prefs.quality;
        this.prefs = next;
        if (next.quality === 'auto' && manualQualityChanged) this.autoQuality.reset(this.activeQuality.level);
        this.applyQuality(manualQualityChanged);
        this.resize();
      },
      audio: this.audio.settings,
      isDebugOpen: () => this.debugPanel.isVisible(),
      onToggleDebug: () => this.toggleDebug(),
      isGuideVisible: () => this.onboarding.isVisible(this.state.spectator),
      onToggleGuide: () => {
        if (this.onboarding.dismissed) this.onboarding.reopen();
        else this.onboarding.dismiss();
        this.renderQuickGuide();
      },
    });
    this.audio.bind();
    attachTooltipRoot(document.getElementById('screen-game'));

    if (this.prefs.debugPanel) {
      this.debugPanel.setVisible(true);
      this.perfOpen = true;
    }

    window.addEventListener('resize', () => this.resize());
    // F3 or perf indicator click toggles debug overlay.
    this.perfBox.addEventListener('click', () => {
      this.toggleDebug();
      this.prefs = { ...this.prefs, debugPanel: this.debugPanel.isVisible() };
      saveGraphicsPrefs(this.prefs);
      this.settingsPanel.render();
    });
    window.addEventListener('keydown', (e) => {
      if (
        e.code === 'KeyM' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey &&
        !(e.target instanceof HTMLElement && (e.target.isContentEditable || e.target.matches('input, textarea, select')))
      ) {
        const settings = this.audio.settings;
        settings.setMuted('master', !settings.get().master.muted);
      }
      if (e.code === 'F3') {
        e.preventDefault();
        this.toggleDebug();
        this.prefs = { ...this.prefs, debugPanel: this.debugPanel.isVisible() };
        saveGraphicsPrefs(this.prefs);
        this.settingsPanel.render();
      }
    });
    this.applyQuality(false);
    this.resize();
    requestAnimationFrame((t) => this.frame(t));
  }

  private toggleDebug(): void {
    const on = this.debugPanel.toggle();
    this.perfOpen = on;
    if (this.active) this.showPerf(performance.now());
  }

  private applyQuality(rebakeTerrain: boolean): void {
    this.activeQuality = resolveQualityConfig(this.prefs.quality, this.autoQuality.current);
    this.renderer.setQuality(this.activeQuality, rebakeTerrain);
    this.minimap.setMaxDpr(this.activeQuality.maxDpr);
    this.settingsPanel.render();
  }

  private clearAudioSubtitle(): void {
    window.clearTimeout(this.subtitleTimer);
    this.subtitle.textContent = '';
    this.subtitle.classList.add('hidden');
  }

  endMatchAudio(): void {
    this.audio.endMatch();
    this.clearAudioSubtitle();
  }

  setConnectionStatus(status: NetStatus): void {
    this.hud.setStatus(status);
    if (status !== 'online') {
      this.matchConnectionReady = false;
      this.perf.resetConnection();
      if (status === 'offline') {
        this.audio.onDisconnect();
        this.clearAudioSubtitle();
      }
    }
    if (this.active) this.showPerf(performance.now());
  }

  private showPerf(now: number): void {
    this.lastPerfUpdate = now;
    const box = this.perfBox;
    box.classList.toggle('hidden', !this.prefs.showPerformanceIndicator);
    if (!this.prefs.showPerformanceIndicator) return;

    const status = this.net.status === 'online' && !this.matchConnectionReady ? 'connecting' : this.net.status;
    const latency = this.perf.latency(now);
    const readout = formatPerfReadout(this.perf.fps, latency, status);
    const s = this.perf.sample(now);
    const v = perfVerdict(s);
    let level = v.level;
    if (status === 'offline') level = 'bad';
    else if (status === 'connecting' || latency === null) level = 'warn';
    if (box.dataset.level !== level) box.dataset.level = level;
    const html = this.perfOpen
      ? `<b>${readout}</b><br>${status === 'online' ? v.text + '<br>' : ''}draw ${s.drawMs.toFixed(1)} ms · server ${s.serverMs.toFixed(1)} ms/step (worst ${Math.round(s.serverMaxMs ?? 0)})<br>worst frame ${Math.round(s.hitchMs ?? 0)} ms · ${this.perf.hitches} stutters · loaded in ${(this.loadMs / 1000).toFixed(1)} s<br>${this.state.units.size} units · ${this.renderer.particles.pool.filter((p) => p.alive).length} puffs<br><small>${Object.entries(this.renderer.timings).map(([k, ms]) => `${k} ${ms.toFixed(1)}`).join(' · ')}</small>`
      : readout;
    if (html !== this.lastPerfHtml) {
      this.lastPerfHtml = html;
      if (this.perfOpen) box.innerHTML = html;
      else box.textContent = html;
    }
  }

  /** Mensajes de la partida (bienvenida, cambios, jugadores). */
  handle(msg: ServerMessage): void {
    const now = performance.now();
    this.state.apply(msg, now);
    if (msg.t === 'd' && this.active) {
      const w = this.cam.width / this.cam.zoom, h = this.cam.height / this.cam.zoom;
      this.audio.onDelta({
        events: this.state.lastEvents,
        listener: matchAudioListener(this.state, { cx: this.cam.cx, cy: this.cam.cy, w, h }),
        damaged: this.state.lastDamaged.length > 0,
        marches: this.state.marches,
        battles: this.state.battles,
        pendingWars: this.state.pendingWars,
      });
      this.input.orders.reconcile(this.state, now);
      if (!this.state.spectator && this.state.lastDamaged.length > 0 && !this.needCenter) {
        const c0 = this.cam.screenToWorld(0, 0);
        const c1 = this.cam.screenToWorld(this.cam.width, 0);
        const c2 = this.cam.screenToWorld(this.cam.width, this.cam.height);
        const c3 = this.cam.screenToWorld(0, this.cam.height);
        const viewWorld = {
          x0: Math.min(c0.x, c1.x, c2.x, c3.x),
          y0: Math.min(c0.y, c1.y, c2.y, c3.y),
          x1: Math.max(c0.x, c1.x, c2.x, c3.x),
          y1: Math.max(c0.y, c1.y, c2.y, c3.y),
        };
        for (let i = 0; i < this.state.lastDamaged.length; i++) {
          const ev = this.state.lastDamaged[i];
          const created = this.alerts.recordDamage(ev.kind, ev.x, ev.y, now, viewWorld);
          if (created) this.audio.onAlert(created.kind);
        }
      }
    }
    if (msg.t === 'welcome') {
      this.perf.resetConnection();
      this.matchConnectionReady = true;
      this.lastPing = -Infinity;
      this.showPerf(now);
      resetMatchArtState();
      this.input.reset();
      this.war.reset();
      this.hud.reset();
      this.diplo.reset();
      this.alerts.reset();
      this.renderAlerts(now);
      this.clearAudioSubtitle();
      this.audio.startMatch({
        you: this.state.you,
        civilization: this.state.spectator ? null : this.state.faction(this.state.you),
      });
      void this.loadAudioPacks();
      if (this.prefs.quality === 'auto') this.autoQuality.reset('medium');
      this.applyQuality(false);
      this.showLoading();
      this.renderer.setMap(this.state);
      this.minimap.reset();
      this.cam.mapSize = this.state.size;
      this.needCenter = true;
      this.renderQuickGuide();
    } else if (msg.t === 'd') {
      if (this.needCenter) this.centerOnStart();
      this.input.prune();
      this.renderAlerts(now);
      this.renderQuickGuide();
    }
    this.hud.update();
    this.diplo.update();
    this.guide.update();
    this.chat.update();
    this.war.update();
  }

  /**
   * Pantalla de carga: tapa la partida mientras se preparan las hojas de los pueblos en juego y sus
   * colores (si no, cada tipo de soldado nuevo traía un tirón). Si tarda (internet lenta), a los 6 s
   * aparece "Jugar ya" y a los 30 s se entra igual: lo que falte se sigue cargando de fondo.
   */
  private showLoading(): void {
    const players = [...this.state.players.values()].map((p) => ({ faction: p.faction, color: p.color }));
    const me = this.state.spectator ? undefined : { faction: this.state.faction(this.state.you), color: this.state.color(this.state.you) };
    this.loading.show({
      players,
      me,
      tick: () => this.state.tick,
      ctx: this.ctx,
      onDone: (ms) => {
        this.loadMs = ms;
        this.perf.resetHitches();
      },
    });
  }

  /** Al empezar: la cámara sobre el Centro Urbano propio (o el centro del mapa si es el profesor). */
  private centerOnStart(): void {
    this.needCenter = false;
    const tc = [...this.state.buildings.values()].find((b) => b.owner === this.state.you && b.type === 'town_center');
    if (tc) {
      const s = BUILDING_DEFS[tc.type].size;
      this.cam.centerOn(tc.tx + s / 2, tc.ty + s / 2 + 2);
    } else {
      this.cam.centerOn(this.state.size / 2, this.state.size / 2);
    }
  }

  resize(): void {
    const dpr = renderDpr(this.activeQuality.maxDpr);
    this.cam.width = window.innerWidth;
    this.cam.height = window.innerHeight;
    this.canvas.width = Math.round(this.cam.width * dpr);
    this.canvas.height = Math.round(this.cam.height * dpr);
    this.canvas.style.width = `${this.cam.width}px`;
    this.canvas.style.height = `${this.cam.height}px`;
  }

  private frame(now: number): void {
    requestAnimationFrame((t) => this.frame(t));
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    if (!this.active || this.state.size === 0) return;
    this.input.update(dt);
    this.state.updateVision(now);
    const dpr = renderDpr(this.activeQuality.maxDpr);
    const ctx = this.ctx;
    const t0 = performance.now();
    this.renderer.draw(
      ctx,
      dpr,
      this.cam,
      this.state,
      this.input.sel,
      this.input.markers,
      this.input.ghost,
      now,
      this.input.frontDrag,
      this.input.orders,
      this.groupLookup,
    );
    const drawMs = performance.now() - t0;
    this.perf.frame(now, drawMs);
    this.debugPanel.pushFrameSample(drawMs);
    if (this.prefs.quality === 'auto' && this.autoQuality.observe(this.perf.fps, this.perf.drawMs, now)) {
      this.applyQuality(false);
      this.resize();
    }
    // Medir la conexión cada 2 s.
    if (this.matchConnectionReady && now - this.lastPing >= 2000) {
      this.lastPing = now;
      this.net.send({ t: 'ping', n: this.perf.ping_(performance.now()) });
    }

    // Rectángulo de selección (en coordenadas de pantalla).
    const box = this.input.dragBox;
    if (box) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1;
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      const x = Math.min(box.x0, box.x1), y = Math.min(box.y0, box.y1);
      const w = Math.abs(box.x1 - box.x0), h = Math.abs(box.y1 - box.y0);
      ctx.fillRect(x, y, w, h);
      ctx.strokeRect(x + 0.5, y + 0.5, w, h);
    }

    // Quitar marcas de órdenes viejas.
    while (this.input.markers.length > 0 && now - this.input.markers[0].t0 > 700) this.input.markers.shift();

    if (this.prefs.showPerformanceIndicator && now - this.lastPerfUpdate >= 500) this.showPerf(now);

    if (now - this.lastMini > this.activeQuality.minimapIntervalMs) {
      this.minimap.draw(now, this.alerts.activePings(now));
      this.renderAlerts(now);
      this.chat.update(); // los mensajes viejos se desvanecen
      this.debugPanel.update(() => {
        const frameStats = this.debugPanel.stats();
        const r = this.renderer.stats;
        return {
          fps: this.perf.fps,
          avgFrameMs: frameStats.avgMs || this.perf.drawMs,
          p95FrameMs: frameStats.p95Ms || this.perf.drawMs,
          quality: this.prefs.quality,
          effectiveQuality: this.activeQuality.level,
          visibleUnits: r.visibleUnits,
          clientUnits: r.totalUnits,
          visibleEntities: r.visibleEntities,
          clientEntities: r.totalEntities,
          renderedSprites: r.renderedSprites,
          particleCount: r.particleCount,
          stuckArrows: r.stuckArrows,
          terrainChunksDrawn: r.terrainChunksDrawn,
          terrainChunksTotal: r.terrainChunksTotal,
          terrainBakeMs: r.terrainBakeMs,
          timings: this.renderer.timings,
          hudMs: this.hud.lastUpdateMs,
          pingMs: this.perf.latency(now),
          serverMs: this.perf.serverMs,
          heapMb: readJsHeapMb(),
        };
      });
      this.lastMini = now;
    }
  }

  private renderAlerts(now: number): void {
    const box = document.getElementById('combat-alerts');
    if (!box) return;
    if (this.state.spectator) {
      if (this.lastAlertsKey !== 'spec') {
        this.lastAlertsKey = 'spec';
        box.innerHTML = '';
      }
      return;
    }
    const list = this.alerts.activeAlerts(now);
    const key = list.map((a) => String(a.id)).join(',');
    if (key === this.lastAlertsKey) return;
    this.lastAlertsKey = key;
    box.innerHTML = list
      .map(
        (a) =>
          `<button type="button" class="combat-alert ${a.kind}" data-alert-id="${a.id}" data-x="${a.x.toFixed(1)}" data-y="${a.y.toFixed(1)}" title="Click or press Space to jump to location">⚠ ${a.label} <small>(Space)</small></button>`,
      )
      .join('');
  }

  private renderQuickGuide(): void {
    const box = document.getElementById('quick-guide');
    if (!box) return;
    const key = this.onboarding.stateKey(this.state.spectator);
    if (key === this.lastGuideKey) return;
    this.lastGuideKey = key;
    const vis = this.onboarding.isVisible(this.state.spectator);
    box.classList.toggle('hidden', !vis);
    if (vis) box.innerHTML = this.onboarding.renderHtml();
  }
}
