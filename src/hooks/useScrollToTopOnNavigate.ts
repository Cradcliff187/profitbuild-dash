import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';

/**
 * Owns where a page is scrolled when the route changes:
 *
 *   - PUSH / REPLACE (you tapped something) → start at the top.
 *   - POP (Back / Forward)                  → put the scroll back where you
 *     left that history entry.
 *
 * Why this exists: pages render inside their own scroll containers
 * (`AppLayout`'s `<main>`, `ProjectDetailView`'s inner scroller) and, on a
 * phone, the window itself scrolls. React Router v6 manages none of them.
 * Tapping Receipts from the bottom of the Time page used to open Receipts
 * scrolled to the same offset; going Back to a long list used to land near the
 * top, because the browser tried to restore the position while the page was
 * still showing its loader (too short to scroll that far).
 *
 * How Back works here: the position of each history entry (`location.key`) is
 * recorded as you scroll. On POP the saved position is re-applied as soon as
 * the page is tall enough — immediately when the list is already cached, or
 * after its data loads — and given up on the first touch, wheel or key press
 * so it never fights the user. The browser's own restoration is switched off
 * (`history.scrollRestoration = 'manual'`) so the two do not compete.
 *
 * The top reset is keyed on pathname + search so `?tab=` sub-pages (field hub)
 * also start at the top. The one exception: a REPLACE that keeps the pathname
 * (day selection on the Time page) does not move the page.
 *
 * A list that scrolls inside its own box (the desktop tables, capped at
 * `calc(100vh - 400px)`) is not reached by any of that. Give the box
 * `data-scroll-restore="some-name"` and it is recorded and put back the same
 * way. Names only need to be unique within one page.
 *
 * `id` keeps two mounted instances apart (AppLayout = "app", which also owns
 * the window; ProjectDetailView = "project").
 */

interface SavedScroll {
  /** scrollTop of the container element */
  el: number;
  /** window.scrollY (only tracked by the instance that owns the window) */
  win: number;
}

const MAX_ENTRIES = 200;
const GIVE_UP_AFTER_MS = 4000;
const RETRY_EVERY_MS = 50;
const positions = new Map<string, SavedScroll>();
/** Key prefix for a named scroll box (`data-scroll-restore="name"`). */
const BOX_PREFIX = 'box:';

function savePosition(key: string, value: SavedScroll): void {
  positions.delete(key);
  positions.set(key, value);
  if (positions.size > MAX_ENTRIES) {
    const oldest = positions.keys().next().value;
    if (oldest !== undefined) positions.delete(oldest);
  }
}

/** Test seam. */
export function clearScrollMemory(): void {
  positions.clear();
}

/**
 * Can `target` be reached yet? Pure, so the "wait until the list is tall
 * enough" rule can be unit-tested.
 */
export function canReach(target: number, scrollHeight: number, viewportHeight: number): boolean {
  if (target <= 0) return true;
  return scrollHeight - viewportHeight >= target - 1;
}

/**
 * The app's main scroll container, registered by the AppLayout instance so
 * `useKeepListScroll` (below) can read and set the same scrollers without
 * every page needing a ref to them.
 */
let appScroller: RefObject<HTMLElement | null> | undefined;

const USER_EVENTS = ['touchstart', 'wheel', 'keydown', 'mousedown'] as const;

/**
 * Scroll back to `saved` as soon as the page is tall enough to reach it.
 * Retries while content is still loading, gives up after a few seconds, and
 * stops the moment the user touches, wheels or types — it must never fight
 * them. Returns a function that cancels the attempt.
 */
function restoreWhenReachable(
  getEl: () => HTMLElement | null,
  saved: SavedScroll,
  includeWindow: boolean,
  onDone?: () => void,
  /** Keep waiting until the element is on the page (a table still loading). */
  requireEl = false,
): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let finished = false;
  const startedAt = Date.now();

  const stop = () => {
    if (finished) return;
    finished = true;
    if (timer) clearTimeout(timer);
    for (const type of USER_EVENTS) window.removeEventListener(type, stop, { capture: true });
    onDone?.();
  };

  const apply = (force: boolean): boolean => {
    const el = getEl();
    const root = document.documentElement;
    const winReady = !includeWindow || canReach(saved.win, root.scrollHeight, window.innerHeight);
    const elReady = el ? canReach(saved.el, el.scrollHeight, el.clientHeight) : !requireEl;
    if (!force && !(winReady && elReady)) return false;
    if (el && saved.el > 0) el.scrollTop = saved.el;
    if (includeWindow && saved.win > 0) window.scrollTo(0, saved.win);
    return true;
  };

  const attempt = () => {
    if (finished) return;
    const expired = Date.now() - startedAt >= GIVE_UP_AFTER_MS;
    if (apply(expired) || expired) {
      stop();
      return;
    }
    timer = setTimeout(attempt, RETRY_EVERY_MS);
  };

  for (const type of USER_EVENTS) window.addEventListener(type, stop, { capture: true, passive: true });
  attempt();
  return stop;
}

function scrollAllToTop(el: HTMLElement | null, includeWindow: boolean): void {
  if (el) {
    try {
      el.scrollTo({ top: 0, left: 0 });
    } catch {
      el.scrollTop = 0;
    }
  }
  if (includeWindow) {
    try {
      window.scrollTo({ top: 0, left: 0 });
    } catch {
      // jsdom / very old browsers
    }
  }
}

interface Options {
  /** Distinguishes instances when more than one is mounted. */
  id?: string;
  /** Also reset/restore the window's own scroll (AppLayout only). */
  includeWindow?: boolean;
}

export function useScrollToTopOnNavigate(
  containerRef?: RefObject<HTMLElement | null>,
  { id = 'app', includeWindow = true }: Options = {},
): void {
  const location = useLocation();
  const navigationType = useNavigationType();
  const routeKey = `${location.pathname}${location.search}`;

  // The instance that owns the window is the app's main scroller.
  useEffect(() => {
    if (!includeWindow || !containerRef) return;
    appScroller = containerRef;
    return () => {
      if (appScroller === containerRef) appScroller = undefined;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [includeWindow]);

  const entryKey = useRef(location.key);
  // Set while a restore is waiting for the page to grow; scroll events are
  // not recorded meanwhile, or the clamped position would overwrite the one
  // we are trying to return to.
  const cancelRestore = useRef<(() => void) | null>(null);

  // Record the position of the current history entry as the user scrolls.
  // Scroll events do not bubble, but they can be captured at the document.
  useEffect(() => {
    try {
      if ('scrollRestoration' in window.history) window.history.scrollRestoration = 'manual';
    } catch {
      // not available — the browser will also try, harmlessly
    }
    const onScroll = (event: Event) => {
      if (cancelRestore.current) return;
      const el = containerRef?.current ?? null;
      const target = event.target;
      const fromWindow = target === document || target === document.documentElement || target === document.body;
      // A list with its own scroll box (desktop tables) opts in by name.
      if (includeWindow && target instanceof HTMLElement && target.dataset.scrollRestore) {
        savePosition(`${entryKey.current}|${BOX_PREFIX}${target.dataset.scrollRestore}`, { el: target.scrollTop, win: 0 });
        return;
      }
      if (!(fromWindow && includeWindow) && target !== el) return;
      savePosition(`${entryKey.current}|${id}`, {
        el: el?.scrollTop ?? 0,
        win: includeWindow ? window.scrollY : 0,
      });
    };
    document.addEventListener('scroll', onScroll, { capture: true, passive: true });
    return () => document.removeEventListener('scroll', onScroll, { capture: true });
    // containerRef is a stable ref object; read lazily on each event.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, includeWindow]);

  // History entry changed. Layout effect, so the new key is in place before
  // any scroll event caused by the new page's content.
  useLayoutEffect(() => {
    entryKey.current = location.key;
    cancelRestore.current?.();
    cancelRestore.current = null;

    if (navigationType !== 'POP') return;
    const saved = positions.get(`${location.key}|${id}`) ?? { el: 0, win: 0 };
    // Named scroll boxes left scrolled on this entry (see `data-scroll-restore`).
    const boxes: Array<{ name: string; top: number }> = [];
    if (includeWindow) {
      const prefix = `${location.key}|${BOX_PREFIX}`;
      for (const [key, value] of positions) {
        if (key.startsWith(prefix) && value.el > 0) boxes.push({ name: key.slice(prefix.length), top: value.el });
      }
    }
    if (saved.el <= 0 && saved.win <= 0 && boxes.length === 0) return;

    // Scroll events are not recorded until every pending restore has
    // finished or been cancelled. Restores can finish synchronously (page
    // already tall enough), hence the counter rather than a flag.
    let pending = 0;
    const stops: Array<() => void> = [];
    const oneDone = () => {
      pending -= 1;
      if (pending <= 0) cancelRestore.current = null;
    };
    const stopAll = () => stops.forEach((stop) => stop());

    pending = 1 + boxes.length;
    cancelRestore.current = stopAll;
    stops.push(restoreWhenReachable(() => containerRef?.current ?? null, saved, includeWindow, oneDone));
    for (const box of boxes) {
      stops.push(
        restoreWhenReachable(
          () => document.querySelector<HTMLElement>(`[data-scroll-restore="${box.name}"]`),
          { el: box.top, win: 0 },
          false,
          oneDone,
          true,
        ),
      );
    }

    return stopAll;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.key]);

  // New page (not Back): start at the top.
  const lastPathname = useRef(location.pathname);
  useEffect(() => {
    const samePage = lastPathname.current === location.pathname;
    lastPathname.current = location.pathname;
    if (navigationType === 'POP') return;
    // A REPLACE that only changes the query string is a state of the page the
    // user is already on (picking a day on the Time page writes ?date=), not a
    // new page — leave the scroll alone. Sub-pages that should start at the
    // top (?tab= on the field hub) use PUSH.
    if (navigationType === 'REPLACE' && samePage) return;
    scrollAllToTop(containerRef?.current ?? null, includeWindow);
    // Intentionally keyed on the route key, not navigationType, so a pure
    // navigationType change never re-fires this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeKey]);
}

/**
 * For pages that swap a list for a detail or form view WITHOUT changing the
 * route (Estimates: list → view / edit / create is component state).
 *
 * Without this, opening a row from far down the list shows the detail view
 * already scrolled part-way down, and coming back to the list lands wherever
 * the detail view was left. With it: the detail view opens at the top and the
 * list comes back where it was.
 *
 * Pass `true` while the list is on screen.
 */
export function useKeepListScroll(showingList: boolean): void {
  const showing = useRef(showingList);
  const listScroll = useRef<SavedScroll>({ el: 0, win: 0 });
  const restoring = useRef<(() => void) | null>(null);

  useEffect(() => {
    const onScroll = (event: Event) => {
      if (!showing.current || restoring.current) return;
      const el = appScroller?.current ?? null;
      const target = event.target;
      const fromWindow = target === document || target === document.documentElement || target === document.body;
      if (!fromWindow && target !== el) return;
      listScroll.current = { el: el?.scrollTop ?? 0, win: window.scrollY };
    };
    document.addEventListener('scroll', onScroll, { capture: true, passive: true });
    return () => document.removeEventListener('scroll', onScroll, { capture: true });
  }, []);

  useLayoutEffect(() => {
    if (showing.current === showingList) return;
    showing.current = showingList;
    restoring.current?.();
    restoring.current = null;

    if (!showingList) {
      scrollAllToTop(appScroller?.current ?? null, true);
      return;
    }
    const saved = listScroll.current;
    if (saved.el <= 0 && saved.win <= 0) return;
    let done = false;
    const stop = restoreWhenReachable(
      () => appScroller?.current ?? null,
      saved,
      true,
      () => {
        done = true;
        restoring.current = null;
      },
    );
    if (!done) restoring.current = stop;
  }, [showingList]);

  useEffect(() => () => restoring.current?.(), []);
}
