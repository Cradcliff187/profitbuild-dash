/**
 * Pure rules for the photo / video viewer swipe (see `useSwipeGesture`).
 * Kept separate so they can be unit-tested.
 */

export interface SwipePoint {
  x: number;
  y: number;
}

export const DEFAULT_MIN_SWIPE_DISTANCE = 50;

/**
 * Is this drag a sideways swipe?
 *
 * - Far enough sideways (`minDistance`).
 * - Clearly more sideways than up/down, so scrolling the comments or dragging
 *   a photo vertically never flips to the next one.
 *
 * `null` = not a swipe (a tap, a vertical scroll, a small wobble).
 */
export function classifySwipe(
  start: SwipePoint,
  end: SwipePoint,
  minDistance: number = DEFAULT_MIN_SWIPE_DISTANCE,
): 'left' | 'right' | null {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  if (Math.abs(dx) < minDistance) return null;
  if (Math.abs(dx) <= Math.abs(dy) * 1.5) return null;
  return dx < 0 ? 'left' : 'right';
}

/** Controls a swipe must never start on — a tap there belongs to the control. */
export const SWIPE_IGNORE_SELECTOR =
  'button, a, input, textarea, select, video, label, [role="button"], [role="menuitem"], [contenteditable="true"], [data-no-swipe]';

/** True when the touch began on something that handles its own taps. */
export function startsOnControl(target: EventTarget | null): boolean {
  return !!(target && typeof (target as Element).closest === 'function' && (target as Element).closest(SWIPE_IGNORE_SELECTOR));
}
