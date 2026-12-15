import { describe, expect, it } from 'vitest';
import { classifySwipe, startsOnControl } from '@/utils/swipeGesture';

// The photo / video viewer swipe (docs/MOBILE_USABILITY_PLAN.md, sweep S1).

describe('classifySwipe', () => {
  it('a tap is not a swipe (the bug: a tap used to be compared against x=0)', () => {
    expect(classifySwipe({ x: 300, y: 400 }, { x: 300, y: 400 })).toBeNull();
  });

  it('a tap with a few pixels of wobble is not a swipe', () => {
    expect(classifySwipe({ x: 300, y: 400 }, { x: 304, y: 398 })).toBeNull();
  });

  it('a clear drag to the left is "left" (next)', () => {
    expect(classifySwipe({ x: 300, y: 400 }, { x: 180, y: 410 })).toBe('left');
  });

  it('a clear drag to the right is "right" (previous)', () => {
    expect(classifySwipe({ x: 100, y: 400 }, { x: 240, y: 395 })).toBe('right');
  });

  it('a vertical scroll is not a swipe, even with sideways drift past the threshold', () => {
    expect(classifySwipe({ x: 200, y: 600 }, { x: 260, y: 300 })).toBeNull();
  });

  it('a diagonal drag is not a swipe', () => {
    expect(classifySwipe({ x: 100, y: 100 }, { x: 200, y: 190 })).toBeNull();
  });

  it('just under the distance is not a swipe; at the distance it is', () => {
    expect(classifySwipe({ x: 100, y: 0 }, { x: 51, y: 0 })).toBeNull();
    expect(classifySwipe({ x: 100, y: 0 }, { x: 50, y: 0 })).toBe('left');
  });

  it('honours a custom distance', () => {
    expect(classifySwipe({ x: 100, y: 0 }, { x: 40, y: 0 }, 80)).toBeNull();
    expect(classifySwipe({ x: 100, y: 0 }, { x: 10, y: 0 }, 80)).toBe('left');
  });
});

describe('startsOnControl', () => {
  const el = (matches: boolean) => ({ closest: () => (matches ? {} : null) }) as unknown as EventTarget;

  it('is true for a touch that began on (or inside) a control', () => {
    expect(startsOnControl(el(true))).toBe(true);
  });

  it('is false for the photo itself', () => {
    expect(startsOnControl(el(false))).toBe(false);
  });

  it('is false when there is no target', () => {
    expect(startsOnControl(null)).toBe(false);
  });
});
