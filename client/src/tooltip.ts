/**
 * Custom viewport-clamped floating tooltip for HUD buttons, regiment cards, and icons.
 * Safely no-ops outside browser environments so client logic tests can run in Node.
 */

let attachedRoot: HTMLElement | null = null;
let activeTarget: HTMLElement | null = null;
let lastPointer = { x: 0, y: 0 };

function ensureBox(): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  let box = document.getElementById('ui-tooltip');
  if (!box) {
    box = document.createElement('div');
    box.id = 'ui-tooltip';
    box.className = 'ui-tooltip hidden';
    box.setAttribute('role', 'tooltip');
    document.body.appendChild(box);
  }
  return box;
}

function escapeText(s: string): string {
  return s
    .replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
    .replace(/\n/g, '<br>');
}

function positionBox(box: HTMLElement, x: number, y: number): void {
  if (typeof window === 'undefined') return;
  const pad = 8;
  const gap = 14;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const rect = box.getBoundingClientRect();
  const w = rect.width || 220;
  const h = rect.height || 64;

  let left = x + gap;
  if (left + w + pad > vw) left = x - w - gap;
  left = Math.max(pad, Math.min(vw - w - pad, left));

  let top = y - h - 10;
  if (top < pad) top = y + gap;
  top = Math.max(pad, Math.min(vh - h - pad, top));

  box.style.left = `${Math.round(left)}px`;
  box.style.top = `${Math.round(top)}px`;
}

function showFor(target: HTMLElement, x: number, y: number): void {
  const box = ensureBox();
  if (!box) return;
  const html = target.dataset.tipHtml;
  const plain = target.dataset.tip;
  if (!html && !plain) return hideTooltip();
  activeTarget = target;
  lastPointer = { x, y };
  box.innerHTML = html ?? `<div class="tip-body">${escapeText(plain!)}</div>`;
  box.classList.remove('hidden');
  positionBox(box, x, y);
}

export function hideTooltip(): void {
  activeTarget = null;
  if (typeof document === 'undefined') return;
  document.getElementById('ui-tooltip')?.classList.add('hidden');
}

export function attachTooltipRoot(root: HTMLElement | null): () => void {
  if (!root || typeof document === 'undefined') return () => {};
  if (attachedRoot === root) return () => {};
  attachedRoot = root;

  const onOver = (e: Event) => {
    const target = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-tip-html], [data-tip]');
    if (!target || !root.contains(target)) {
      if (activeTarget) hideTooltip();
      return;
    }
    const pe = e as PointerEvent;
    showFor(target, pe.clientX || lastPointer.x, pe.clientY || lastPointer.y);
  };

  const onMove = (e: PointerEvent) => {
    const box = document.getElementById('ui-tooltip');
    if (!activeTarget || !box || box.classList.contains('hidden')) return;
    lastPointer = { x: e.clientX, y: e.clientY };
    positionBox(box, e.clientX, e.clientY);
  };

  const onOut = (e: PointerEvent) => {
    if (!activeTarget) return;
    const rel = e.relatedTarget as HTMLElement | null;
    if (!rel || !activeTarget.contains(rel)) hideTooltip();
  };

  const onFocus = (e: FocusEvent) => {
    const target = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-tip-html], [data-tip]');
    if (!target || !root.contains(target)) return;
    const rect = target.getBoundingClientRect();
    showFor(target, rect.left + rect.width / 2, rect.top);
  };

  const onBlurOrClick = () => hideTooltip();

  root.addEventListener('pointerover', onOver);
  root.addEventListener('pointermove', onMove);
  root.addEventListener('pointerout', onOut);
  root.addEventListener('focusin', onFocus);
  root.addEventListener('focusout', onBlurOrClick);
  root.addEventListener('pointerdown', onBlurOrClick);

  return () => {
    root.removeEventListener('pointerover', onOver);
    root.removeEventListener('pointermove', onMove);
    root.removeEventListener('pointerout', onOut);
    root.removeEventListener('focusin', onFocus);
    root.removeEventListener('focusout', onBlurOrClick);
    root.removeEventListener('pointerdown', onBlurOrClick);
    if (attachedRoot === root) attachedRoot = null;
    hideTooltip();
  };
}
