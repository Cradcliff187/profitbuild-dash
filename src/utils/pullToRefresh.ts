/**
 * Pure rules behind pull-to-refresh. Kept free of React so they can be pinned
 * by unit tests (`src/utils/__tests__/pullToRefresh.test.ts`).
 *
 * The one rule that matters most: a pull may only begin when NOTHING between
 * the finger and the window is scrolled. The app's pages scroll the window on
 * a phone, but dialogs, sheets, tables and the desktop `<main>` scroll on
 * their own — checking a single hard-coded container (or `a || b`) is how the
 * "refresh fires in the middle of a list" bug happened.
 */

/** Finger travel (px) before a downward drag at the top counts as a pull. */
export const PULL_ACTIVATION_SLOP = 10;

/** Pull distance = finger travel past the slop × this. One constant, so the
 *  indicator never jumps (the old two-stage curve snapped 60px back to 30px). */
export const PULL_RESISTANCE = 0.5;

/** Sub-pixel scroll offsets (high-DPR screens) still count as "the top". */
const TOP_TOLERANCE = 1;

/**
 * True when every scroller from `target` up to and including the window is at
 * its top. `scrollTop` is only ever non-zero on an element that really
 * scrolls, so no computed-style lookups are needed.
 */
export function isScrolledToTop(target: EventTarget | null, win: Window = window): boolean {
  if ((win.scrollY ?? 0) > TOP_TOLERANCE) return false;
  const doc = win.document;
  const scrolling = doc.scrollingElement as HTMLElement | null;
  if (scrolling && scrolling.scrollTop > TOP_TOLERANCE) return false;

  let el: Element | null =
    target && typeof (target as Element).closest === 'function' ? (target as Element) : null;
  while (el && el !== doc.documentElement) {
    if (el.scrollTop > TOP_TOLERANCE) return false;
    el = el.parentElement;
  }
  return true;
}

/**
 * Layers that take over the screen: dialogs, sheets, drawers, alert dialogs,
 * dropdown menus, selects and popovers. A pull must not start while one is up.
 *
 * Deliberately NOT `[data-state="open"]` on its own — Radix puts that on
 * expanded cards, accordions and collapsible filter panels too, so an open
 * card used to switch pull-to-refresh off for the whole page.
 */
const BLOCKING_LAYER_SELECTOR = [
  '[role="dialog"]',
  '[role="alertdialog"]',
  '[data-radix-popper-content-wrapper]',
  '[data-vaul-drawer]',
].join(',');

export function hasBlockingLayerOpen(doc: Document = document): boolean {
  return doc.querySelector(BLOCKING_LAYER_SELECTOR) !== null;
}

/**
 * How far the indicator has been pulled for a given downward finger travel.
 * Continuous and monotonic: 0 until the slop is passed, then half the travel,
 * capped at `maxPull`.
 */
export function pullDistanceFor(deltaY: number, maxPull: number): number {
  if (!(deltaY > PULL_ACTIVATION_SLOP)) return 0;
  return Math.min((deltaY - PULL_ACTIVATION_SLOP) * PULL_RESISTANCE, maxPull);
}

export type PullIntent = 'undecided' | 'pull' | 'cancel';

/**
 * Decide what a drag is, from its travel so far. Sideways drags (swipes,
 * horizontal scrollers) and upward drags (ordinary scrolling) cancel the pull
 * for the rest of the gesture.
 */
export function classifyDrag(deltaX: number, deltaY: number): PullIntent {
  const absX = Math.abs(deltaX);
  if (absX > PULL_ACTIVATION_SLOP && absX > Math.abs(deltaY)) return 'cancel';
  if (deltaY < -PULL_ACTIVATION_SLOP) return 'cancel';
  if (deltaY > PULL_ACTIVATION_SLOP) return 'pull';
  return 'undecided';
}
