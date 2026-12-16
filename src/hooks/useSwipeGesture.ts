import { useRef } from 'react';
import { classifySwipe, startsOnControl, DEFAULT_MIN_SWIPE_DISTANCE, type SwipePoint } from '@/utils/swipeGesture';

interface SwipeGestureOptions {
  onSwipeLeft?: () => void;
  onSwipeRight?: () => void;
  minSwipeDistance?: number;
}

/**
 * Sideways swipe for the photo / video viewers (next / previous).
 *
 * What it must NOT do — each of these used to happen:
 *  - Treat a tap as a swipe. The end point was only written on `touchmove`, so
 *    a tap (no move) was compared against 0 or the previous drag's position —
 *    over the threshold almost anywhere. Tapping Delete, Edit, a comment box
 *    or the video controls jumped to the next photo first.
 *  - Fire for a vertical drag (scrolling comments).
 *  - Fire for a two-finger pinch, or while the page is pinch-zoomed (panning
 *    a zoomed photo sideways).
 *  - Fire for a touch that started on a button, link, field or the video
 *    element.
 */
export function useSwipeGesture(options: SwipeGestureOptions) {
  const { onSwipeLeft, onSwipeRight, minSwipeDistance = DEFAULT_MIN_SWIPE_DISTANCE } = options;

  const start = useRef<SwipePoint | null>(null);
  const end = useRef<SwipePoint | null>(null);

  const reset = () => {
    start.current = null;
    end.current = null;
  };

  const handleTouchStart = (e: TouchEvent) => {
    if (e.touches.length !== 1 || startsOnControl(e.target)) {
      reset();
      return;
    }
    const point = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    start.current = point;
    // Until the finger moves, the end IS the start — a tap has zero distance.
    end.current = point;
  };

  const handleTouchMove = (e: TouchEvent) => {
    if (!start.current) return;
    if (e.touches.length !== 1) {
      reset(); // a second finger went down: pinch, not swipe
      return;
    }
    end.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  };

  const handleTouchEnd = () => {
    const from = start.current;
    const to = end.current;
    reset();
    if (!from || !to) return;
    // Pinch-zoomed in: a sideways drag is panning the photo.
    if (typeof window !== 'undefined' && (window.visualViewport?.scale ?? 1) > 1.01) return;

    const direction = classifySwipe(from, to, minSwipeDistance);
    if (direction === 'left') onSwipeLeft?.();
    else if (direction === 'right') onSwipeRight?.();
  };

  return {
    handleTouchStart,
    handleTouchMove,
    handleTouchEnd,
    /** Optional: attach to `touchcancel` so an interrupted touch is forgotten. */
    handleTouchCancel: reset,
  };
}
