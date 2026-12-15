import { RefreshCw } from 'lucide-react';
import { cn } from '@/lib/utils';

interface PullToRefreshIndicatorProps {
  pullDistance: number;
  pullProgress: number;
  isRefreshing: boolean;
}

/**
 * Visual indicator for pull-to-refresh.
 *
 * Drawn as an overlay hanging off a zero-height anchor, so it never takes
 * space in the page: the list underneath does not move while the finger is
 * down or while the refresh runs. (It used to be an in-flow block up to 80px
 * tall, which shoved the whole page down mid-drag and back up on release.)
 */
export function PullToRefreshIndicator({
  pullDistance,
  pullProgress,
  isRefreshing,
}: PullToRefreshIndicatorProps) {
  // Only show if there's pull distance or refreshing
  if (pullDistance === 0 && !isRefreshing) return null;

  const rotation = isRefreshing ? 0 : pullProgress * 360;
  const scale = isRefreshing ? 1 : Math.min(0.5 + pullProgress * 0.5, 1);
  const opacity = isRefreshing ? 1 : Math.min(pullProgress * 1.5, 1);
  // Travels at most 56px down from the top edge of the page.
  const offset = isRefreshing ? 12 : Math.min(pullDistance * 0.7, 56);

  return (
    <div data-pull-indicator className="pointer-events-none relative z-30 h-0" aria-hidden={!isRefreshing}>
      <div
        className="absolute inset-x-0 top-0 flex justify-center"
        style={{ transform: `translateY(${offset}px)` }}
      >
        <div
          className="flex h-9 w-9 items-center justify-center rounded-full border border-border bg-background shadow-md"
          style={{ transform: `scale(${scale})`, opacity }}
          role={isRefreshing ? 'status' : undefined}
          aria-label={isRefreshing ? 'Refreshing' : undefined}
        >
          <RefreshCw
            className={cn('h-4 w-4 text-primary', isRefreshing && 'animate-spin')}
            style={{ transform: isRefreshing ? undefined : `rotate(${rotation}deg)` }}
          />
        </div>
      </div>
    </div>
  );
}
