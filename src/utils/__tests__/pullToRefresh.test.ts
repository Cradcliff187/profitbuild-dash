import { afterEach, describe, expect, it } from 'vitest';
import {
  PULL_ACTIVATION_SLOP,
  classifyDrag,
  hasBlockingLayerOpen,
  isScrolledToTop,
  pullDistanceFor,
} from '@/utils/pullToRefresh';

/**
 * Pins the pull-to-refresh rules (docs/MOBILE_USABILITY_PLAN.md, findings 1
 * and 6). The bug these guard against: the old "at top" check was
 * `container.scrollTop <= 0 || window.scrollY <= 0` against one hard-coded
 * container that never scrolls, so it was always true and a refresh fired in
 * the middle of a list.
 */

/** A window-shaped object whose scroll position the test controls. */
function fakeWindow(scrollY: number, rootScrollTop = scrollY): Window {
  return {
    scrollY,
    document: {
      documentElement: document.documentElement,
      scrollingElement: { scrollTop: rootScrollTop },
    },
  } as unknown as Window;
}

/** Build `outer > inner > leaf` and return them, attached to the document. */
function nest() {
  const outer = document.createElement('div');
  const inner = document.createElement('div');
  const leaf = document.createElement('button');
  inner.appendChild(leaf);
  outer.appendChild(inner);
  document.body.appendChild(outer);
  return { outer, inner, leaf };
}

const setScrollTop = (el: Element, value: number) =>
  Object.defineProperty(el, 'scrollTop', { value, configurable: true });

afterEach(() => {
  document.body.innerHTML = '';
});

describe('isScrolledToTop', () => {
  it('is true when the window and every ancestor are at the top', () => {
    const { leaf } = nest();
    expect(isScrolledToTop(leaf, fakeWindow(0))).toBe(true);
  });

  it('is false when the WINDOW is scrolled, even though no container is', () => {
    // The phone case: the page wrapper never scrolls, the window does.
    const { leaf } = nest();
    expect(isScrolledToTop(leaf, fakeWindow(4000))).toBe(false);
  });

  it('is false when the root scroller is scrolled but scrollY reads 0', () => {
    const { leaf } = nest();
    expect(isScrolledToTop(leaf, fakeWindow(0, 250))).toBe(false);
  });

  it('is false when an inner scroller between the finger and the window is scrolled', () => {
    // The desktop/tablet case (<main> scrolls) and any table or sheet body.
    const { inner, leaf } = nest();
    setScrollTop(inner, 120);
    expect(isScrolledToTop(leaf, fakeWindow(0))).toBe(false);
  });

  it('is false when an OUTER ancestor is scrolled and the nearer ones are not', () => {
    const { outer, leaf } = nest();
    setScrollTop(outer, 40);
    expect(isScrolledToTop(leaf, fakeWindow(0))).toBe(false);
  });

  it('ignores scrollers that are not ancestors of the touch', () => {
    const { leaf } = nest();
    const elsewhere = document.createElement('div');
    document.body.appendChild(elsewhere);
    setScrollTop(elsewhere, 900);
    expect(isScrolledToTop(leaf, fakeWindow(0))).toBe(true);
  });

  it('treats iOS rubber-band (negative scroll) as the top', () => {
    const { leaf } = nest();
    expect(isScrolledToTop(leaf, fakeWindow(-40))).toBe(true);
  });

  it('treats a sub-pixel offset as the top', () => {
    const { leaf } = nest();
    expect(isScrolledToTop(leaf, fakeWindow(0.5))).toBe(true);
  });

  it('falls back to the window alone when there is no usable target', () => {
    expect(isScrolledToTop(null, fakeWindow(0))).toBe(true);
    expect(isScrolledToTop(null, fakeWindow(10))).toBe(false);
  });
});

describe('hasBlockingLayerOpen', () => {
  it('is false on a plain page', () => {
    document.body.innerHTML = '<main><div>list</div></main>';
    expect(hasBlockingLayerOpen()).toBe(false);
  });

  it('is false for an expanded card, accordion or filter panel', () => {
    // Radix marks these data-state="open" too — they must NOT turn the pull off.
    document.body.innerHTML =
      '<div data-state="open" data-radix-collapsible-root></div><button data-state="open" aria-expanded="true"></button>';
    expect(hasBlockingLayerOpen()).toBe(false);
  });

  it.each([
    ['dialog or sheet', '<div role="dialog" data-state="open"></div>'],
    ['alert dialog', '<div role="alertdialog"></div>'],
    ['dropdown / select / popover', '<div data-radix-popper-content-wrapper></div>'],
    ['drawer', '<div data-vaul-drawer></div>'],
  ])('is true for an open %s', (_name, html) => {
    document.body.innerHTML = html;
    expect(hasBlockingLayerOpen()).toBe(true);
  });
});

describe('pullDistanceFor', () => {
  it('is 0 until the finger has moved past the slop', () => {
    expect(pullDistanceFor(0, 120)).toBe(0);
    expect(pullDistanceFor(PULL_ACTIVATION_SLOP, 120)).toBe(0);
    expect(pullDistanceFor(-50, 120)).toBe(0);
  });

  it('never goes backwards as the finger keeps moving down', () => {
    // The old curve snapped from 60px back to 30px at the threshold.
    let previous = 0;
    for (let travel = 0; travel <= 400; travel++) {
      const d = pullDistanceFor(travel, 120);
      expect(d).toBeGreaterThanOrEqual(previous);
      expect(d - previous).toBeLessThanOrEqual(1);
      previous = d;
    }
  });

  it('caps at maxPull', () => {
    expect(pullDistanceFor(10_000, 120)).toBe(120);
  });

  it('needs a deliberate pull (about 130px of travel) to reach the 60px threshold', () => {
    expect(pullDistanceFor(100, 120)).toBeLessThan(60);
    expect(pullDistanceFor(130, 120)).toBe(60);
  });
});

describe('classifyDrag', () => {
  it('waits while the finger has barely moved', () => {
    expect(classifyDrag(0, 0)).toBe('undecided');
    expect(classifyDrag(3, 8)).toBe('undecided');
  });

  it('is a pull once the finger moves down past the slop', () => {
    expect(classifyDrag(2, 25)).toBe('pull');
  });

  it('cancels on an upward drag (ordinary scrolling)', () => {
    expect(classifyDrag(0, -30)).toBe('cancel');
  });

  it('cancels on a mostly sideways drag (swipe or horizontal scroller)', () => {
    expect(classifyDrag(40, 12)).toBe('cancel');
    expect(classifyDrag(-40, 12)).toBe('cancel');
  });

  it('keeps a diagonal drag that is mostly downward', () => {
    expect(classifyDrag(15, 60)).toBe('pull');
  });
});
