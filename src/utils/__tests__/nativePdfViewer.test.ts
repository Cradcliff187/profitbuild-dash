import { describe, expect, it } from 'vitest';
import { shouldUseNativePdfViewer } from '../nativePdfViewer';

const desktop = { coarsePointer: false, userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0', platform: 'Win32', maxTouchPoints: 0 };

describe('shouldUseNativePdfViewer', () => {
  it('keeps the in-page preview on a desktop', () => {
    expect(shouldUseNativePdfViewer(desktop)).toBe(false);
    expect(shouldUseNativePdfViewer({ ...desktop, userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15', platform: 'MacIntel' })).toBe(false);
  });

  it('keeps the in-page preview on a touchscreen laptop driven by a mouse', () => {
    expect(shouldUseNativePdfViewer({ ...desktop, maxTouchPoints: 10 })).toBe(false);
  });

  it('uses the phone viewer on a touch-first device', () => {
    expect(shouldUseNativePdfViewer({ ...desktop, coarsePointer: true })).toBe(true);
  });

  it('uses it on phones and tablets even when the pointer is reported as fine', () => {
    expect(shouldUseNativePdfViewer({ coarsePointer: false, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' })).toBe(true);
    expect(shouldUseNativePdfViewer({ coarsePointer: false, userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8)' })).toBe(true);
    expect(shouldUseNativePdfViewer({ coarsePointer: false, userAgent: 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)' })).toBe(true);
  });

  it('spots an iPad that calls itself a Mac', () => {
    expect(
      shouldUseNativePdfViewer({ coarsePointer: false, userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15', platform: 'MacIntel', maxTouchPoints: 5 }),
    ).toBe(true);
  });
});
