import { describe, expect, it } from 'vitest';
import { DEFAULT_RETURN_GAP_MS, shouldRefreshOnReturn } from '../useRefreshOnReturn';

describe('shouldRefreshOnReturn', () => {
  const t0 = 1_700_000_000_000;

  it('refreshes when the page is on screen and a minute has passed', () => {
    expect(shouldRefreshOnReturn(t0 + 60_000, t0, DEFAULT_RETURN_GAP_MS, 'visible')).toBe(true);
    expect(shouldRefreshOnReturn(t0 + 10 * 60_000, t0, DEFAULT_RETURN_GAP_MS, 'visible')).toBe(true);
  });

  it('does not refresh again inside the gap (a resume fires two events)', () => {
    expect(shouldRefreshOnReturn(t0 + 5, t0, DEFAULT_RETURN_GAP_MS, 'visible')).toBe(false);
    expect(shouldRefreshOnReturn(t0 + 59_999, t0, DEFAULT_RETURN_GAP_MS, 'visible')).toBe(false);
  });

  it('never refreshes while the page is hidden', () => {
    expect(shouldRefreshOnReturn(t0 + 10 * 60_000, t0, DEFAULT_RETURN_GAP_MS, 'hidden')).toBe(false);
  });

  it('honours a custom gap', () => {
    expect(shouldRefreshOnReturn(t0 + 5_000, t0, 5_000, 'visible')).toBe(true);
    expect(shouldRefreshOnReturn(t0 + 4_999, t0, 5_000, 'visible')).toBe(false);
  });
});
