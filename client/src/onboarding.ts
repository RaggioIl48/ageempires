export type GuideStepId = 'select' | 'move' | 'group' | 'home' | 'idle';

export interface GuideStep {
  id: GuideStepId;
  title: string;
  hint: string;
  done: boolean;
}

const GUIDE_DISMISSED_KEY = 'rts.guide.dismissed';

const BASE_STEPS: readonly Omit<GuideStep, 'done'>[] = [
  { id: 'select', title: 'Select a regiment', hint: 'Click a soldier or drag a box' },
  { id: 'move', title: 'Move or set front', hint: 'Right-click to march, right-drag for formation' },
  { id: 'group', title: 'Save control group', hint: 'Ctrl + 1–9 saves · 1–9 selects (×2 centers)' },
  { id: 'home', title: 'Visit Town Center', hint: 'Press H to train workers & advance age' },
  { id: 'idle', title: 'Find idle troops', hint: 'Press . for idle workers · , for idle regiments' },
];

export class OnboardingGuide {
  dismissed = false;
  private completed = new Set<GuideStepId>();

  constructor() {
    this.dismissed = OnboardingGuide.loadDismissed();
  }

  private static loadDismissed(): boolean {
    try {
      if (typeof localStorage === 'undefined') return false;
      return localStorage.getItem(GUIDE_DISMISSED_KEY) === '1';
    } catch {
      return false;
    }
  }

  private static saveDismissed(v: boolean): void {
    try {
      if (typeof localStorage === 'undefined') return;
      localStorage.setItem(GUIDE_DISMISSED_KEY, v ? '1' : '0');
    } catch {
      /* ignore unavailable storage */
    }
  }

  complete(step: GuideStepId): boolean {
    if (this.completed.has(step)) return false;
    this.completed.add(step);
    return true;
  }

  dismiss(): void {
    this.dismissed = true;
    OnboardingGuide.saveDismissed(true);
  }

  reopen(): void {
    this.dismissed = false;
    OnboardingGuide.saveDismissed(false);
  }

  isVisible(spectating: boolean): boolean {
    return !this.dismissed && !spectating;
  }

  allDone(): boolean {
    return this.completed.size >= BASE_STEPS.length;
  }

  getSteps(): GuideStep[] {
    return BASE_STEPS.map((s) => ({ ...s, done: this.completed.has(s.id) }));
  }

  stateKey(spectating: boolean): string {
    if (!this.isVisible(spectating)) return 'hidden';
    return `${BASE_STEPS.map((s) => (this.completed.has(s.id) ? '1' : '0')).join('')}`;
  }

  renderHtml(): string {
    const steps = this.getSteps();
    const doneCount = steps.filter((s) => s.done).length;
    const rows = steps
      .map(
        (s) =>
          `<li class="qg-step ${s.done ? 'done' : ''}"><span class="qg-chk">${s.done ? '✓' : '○'}</span><div><b>${s.title}</b><small>${s.hint}</small></div></li>`,
      )
      .join('');
    return `<div class="qg-head">
        <strong>Commander Basics <span class="qg-prog">${doneCount}/${steps.length}</span></strong>
        <button type="button" class="qg-close" data-guide="dismiss" aria-label="Hide quick guide" title="Hide (reopen anytime in Settings)">✕</button>
      </div>
      <ul class="qg-list">${rows}</ul>`;
  }
}
