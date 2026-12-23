const ACTIVITY_EVENTS = ['pointermove', 'pointerdown', 'keydown', 'focusin'];

export function attachActivityListeners(target, onActivity) {
  if (!target || typeof target.addEventListener !== 'function') {
    throw new TypeError('Activity event target must support addEventListener');
  }
  for (const type of ACTIVITY_EVENTS) {
    target.addEventListener(type, onActivity, { passive: true });
  }
}
