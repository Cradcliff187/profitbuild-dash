import { useEffect, useRef } from 'react';

/** Runs are spaced at least this far apart unless the caller says otherwise. */
export const DEFAULT_RETURN_GAP_MS = 60_000;

/**
 * The rule behind `useRefreshOnReturn`, kept pure so it can be tested: refresh
 * only when the page is on screen and the last refresh is old enough.
 */
export function shouldRefreshOnReturn(
  now: number,
  lastRunAt: number,
  minGapMs: number,
  visibility: DocumentVisibilityState | string,
): boolean {
  if (visibility !== 'visible') return false;
  return now - lastRunAt >= minGapMs;
}

/**
 * Runs `refresh` when the user comes back to the app or to the window. This is
 * what a list page uses instead of a whole-table live (realtime) listener
 * (Gotcha #94b): reload after your own action, on pull-to-refresh, and on
 * return.
 *
 * Two events, because they cover different cases:
 * - `visibilitychange`: a phone resuming the app, or a browser tab coming back.
 * - window `focus`: a desktop window that sat behind another program. The tab
 *   was never hidden, so `visibilitychange` does not fire for it.
 * Both fire together on a resume, so runs are spaced at least `minGapMs` apart
 * and a resume refreshes once, not twice (Gotcha #90g). The clock starts when
 * the page mounts: it has just loaded, so the first minute needs no refresh.
 *
 * `refresh` must be quiet: no loader, no error toast, keep the rows on screen.
 */
export function useRefreshOnReturn(
  refresh: () => void,
  { minGapMs = DEFAULT_RETURN_GAP_MS, enabled = true }: { minGapMs?: number; enabled?: boolean } = {},
): void {
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;

  useEffect(() => {
    if (!enabled) return;
    let lastRunAt = Date.now();
    const onReturn = () => {
      const now = Date.now();
      if (!shouldRefreshOnReturn(now, lastRunAt, minGapMs, document.visibilityState)) return;
      lastRunAt = now;
      refreshRef.current();
    };
    document.addEventListener('visibilitychange', onReturn);
    window.addEventListener('focus', onReturn);
    return () => {
      document.removeEventListener('visibilitychange', onReturn);
      window.removeEventListener('focus', onReturn);
    };
  }, [minGapMs, enabled]);
}
