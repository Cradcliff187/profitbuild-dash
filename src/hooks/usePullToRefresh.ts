import { useState, useCallback, useRef, useEffect } from 'react';
import {
  classifyDrag,
  hasBlockingLayerOpen,
  isScrolledToTop,
  pullDistanceFor,
} from '@/utils/pullToRefresh';

interface UsePullToRefreshOptions {
  onRefresh: () => Promise<void>;
  threshold?: number; // Pull distance that arms a refresh (default 60px)
  maxPull?: number; // Maximum visual pull distance (default 120px)
}

interface UsePullToRefreshReturn {
  isPulling: boolean;
  isRefreshing: boolean;
  pullDistance: number;
  pullProgress: number; // 0-1 for visual indicator
  handlers: {
    onTouchStart: (e: React.TouchEvent) => void;
    onTouchMove: (e: React.TouchEvent) => void;
    onTouchEnd: () => void;
    onTouchCancel: () => void;
  };
}

type Gesture = 'idle' | 'watching' | 'pulling';

const REFRESH_COOLDOWN_MS = 1000;

/**
 * Pull-to-refresh for the mobile PWA.
 *
 * A gesture moves through three states, held in refs so an ordinary scroll
 * never re-renders the page:
 *   idle      → not a candidate (not at the top, a sheet is open, refreshing…)
 *   watching  → touch began at the very top; waiting to see which way it goes
 *   pulling   → finger has moved DOWN past the slop while still at the top
 *
 * Rules (the first three are the ones that used to be wrong):
 * - "At the top" means every scroller between the finger and the window is at
 *   its top — see `isScrolledToTop`. Checked at touch start AND on each move.
 * - Overscroll is locked on the ROOT only once a pull is really under way, and
 *   released when it ends. Locking a wrapper from touch start made the list
 *   unscrollable (the wrapper is a scroll container that never scrolls, so
 *   the lock cut the scroll chain to the window).
 * - A cancelled touch (incoming call, system gesture, a second finger) resets
 *   without refreshing.
 * - Sideways and upward drags cancel the pull for the rest of the gesture.
 * - Only real overlays (dialogs, sheets, menus) block a pull — not expanded
 *   cards or open filter panels.
 * - 1s cooldown between refreshes.
 */
export function usePullToRefresh({
  onRefresh,
  threshold = 60,
  maxPull = 120,
}: UsePullToRefreshOptions): UsePullToRefreshReturn {
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [pullDistance, setPullDistance] = useState(0);

  const gesture = useRef<Gesture>('idle');
  const startX = useRef(0);
  const startY = useRef(0);
  const distance = useRef(0);
  const refreshing = useRef(false);
  const lastRefreshTime = useRef(0);
  const onRefreshRef = useRef(onRefresh);
  onRefreshRef.current = onRefresh;
  const mounted = useRef(true);
  // What the root's inline overscroll-behavior-y was before we locked it;
  // `undefined` means "not locked by us".
  const lockedFrom = useRef<string | undefined>(undefined);

  const lockOverscroll = useCallback(() => {
    if (lockedFrom.current !== undefined) return;
    const root = document.documentElement;
    lockedFrom.current = root.style.overscrollBehaviorY;
    root.style.overscrollBehaviorY = 'contain';
  }, []);

  const unlockOverscroll = useCallback(() => {
    if (lockedFrom.current === undefined) return;
    document.documentElement.style.overscrollBehaviorY = lockedFrom.current;
    lockedFrom.current = undefined;
  }, []);

  const setDistance = useCallback((next: number) => {
    if (distance.current === next) return;
    distance.current = next;
    setPullDistance(next);
  }, []);

  const resetGesture = useCallback(() => {
    gesture.current = 'idle';
    setDistance(0);
    if (!refreshing.current) unlockOverscroll();
  }, [setDistance, unlockOverscroll]);

  const handleTouchStart = useCallback(
    (e: React.TouchEvent) => {
      // A second finger (pinch) ends any pull in progress.
      if (e.touches.length !== 1) {
        resetGesture();
        return;
      }
      if (refreshing.current) return;
      if (Date.now() - lastRefreshTime.current < REFRESH_COOLDOWN_MS) return;
      if (hasBlockingLayerOpen() || !isScrolledToTop(e.target)) {
        gesture.current = 'idle';
        return;
      }
      startX.current = e.touches[0].clientX;
      startY.current = e.touches[0].clientY;
      gesture.current = 'watching';
    },
    [resetGesture],
  );

  const handleTouchMove = useCallback(
    (e: React.TouchEvent) => {
      if (gesture.current === 'idle' || refreshing.current) return;
      if (e.touches.length !== 1) {
        resetGesture();
        return;
      }
      const deltaX = e.touches[0].clientX - startX.current;
      const deltaY = e.touches[0].clientY - startY.current;

      if (gesture.current === 'watching') {
        const intent = classifyDrag(deltaX, deltaY);
        if (intent === 'undecided') return;
        if (intent === 'cancel' || hasBlockingLayerOpen() || !isScrolledToTop(e.target)) {
          resetGesture();
          return;
        }
        gesture.current = 'pulling';
        lockOverscroll();
      } else if (!isScrolledToTop(e.target)) {
        // The page started scrolling under the finger — it is a scroll now.
        resetGesture();
        return;
      }

      setDistance(pullDistanceFor(deltaY, maxPull));
    },
    [lockOverscroll, maxPull, resetGesture, setDistance],
  );

  const handleTouchEnd = useCallback(async () => {
    const wasPulling = gesture.current === 'pulling';
    const shouldRefresh = wasPulling && distance.current >= threshold && !refreshing.current;
    gesture.current = 'idle';

    if (!shouldRefresh) {
      setDistance(0);
      if (!refreshing.current) unlockOverscroll();
      return;
    }

    refreshing.current = true;
    lastRefreshTime.current = Date.now();
    setIsRefreshing(true);
    setDistance(0);
    try {
      await onRefreshRef.current();
    } catch (error) {
      console.error('Pull-to-refresh error:', error);
    } finally {
      refreshing.current = false;
      lastRefreshTime.current = Date.now();
      unlockOverscroll();
      if (mounted.current) setIsRefreshing(false);
    }
  }, [setDistance, threshold, unlockOverscroll]);

  const handleTouchCancel = useCallback(() => {
    resetGesture();
  }, [resetGesture]);

  // Never leave the root locked after the page unmounts mid-pull.
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      unlockOverscroll();
    };
  }, [unlockOverscroll]);

  return {
    isPulling: pullDistance > 0,
    isRefreshing,
    pullDistance,
    pullProgress: Math.min(pullDistance / threshold, 1),
    handlers: {
      onTouchStart: handleTouchStart,
      onTouchMove: handleTouchMove,
      onTouchEnd: handleTouchEnd,
      onTouchCancel: handleTouchCancel,
    },
  };
}
