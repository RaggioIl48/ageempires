// Browser events -> engine: autoplay unlock, hidden tabs and back/forward cache.

export interface LifecycleTarget {
  unlock(): Promise<void>;
  setHidden(hidden: boolean): Promise<void>;
}

const GESTURES = ['pointerdown', 'keydown', 'touchend'] as const;

/** Returns a function that removes every listener. */
export function bindPageLifecycle(
  target: LifecycleTarget,
  win: EventTarget = window,
  doc: EventTarget & { visibilityState: string } = document,
): () => void {
  const hidden = () => doc.visibilityState === 'hidden';
  // Listeners stay on: browsers can suspend the context again (device change, interruptions).
  const onGesture = () => void target.unlock();
  const onVisibility = () => void target.setHidden(hidden());
  const onPageHide = () => void target.setHidden(true);
  const onPageShow = () => void target.setHidden(hidden());
  for (const type of GESTURES) win.addEventListener(type, onGesture);
  doc.addEventListener('visibilitychange', onVisibility);
  win.addEventListener('pagehide', onPageHide);
  win.addEventListener('pageshow', onPageShow);
  return () => {
    for (const type of GESTURES) win.removeEventListener(type, onGesture);
    doc.removeEventListener('visibilitychange', onVisibility);
    win.removeEventListener('pagehide', onPageHide);
    win.removeEventListener('pageshow', onPageShow);
  };
}
