import React from 'react';
import { cn } from '@/lib/utils';
import { RcgCubeMark, type RcgCubeSurface } from '@/components/ui/rcg-cube-mark';
import { LOADER_SIZES } from '@/components/ui/loader-sizes';

/**
 * The one loading symbol for RCG Work: the RCG cube inside a turning ring.
 *
 * Use it for anything that stands in for content while it loads: a page, a
 * tab, a card, the body of a dialog or sheet, a list.
 *   <BrandedLoader />                       a page (size "lg")
 *   <BrandedLoader size="md" message="…" />  a card or a section
 *   <BrandedLoader size="sm" />              a small box; no words unless given
 *
 * A spinner inside a button while it saves stays a plain `Loader2`.
 *
 * The cube is drawn in the page (RcgCubeMark), so the symbol is complete on
 * its first frame. It used to be a picture fetched from storage after the
 * branding row had been read, which on opening the app arrived about when the
 * loading was over: the ring showed with nothing in it. Do not put a request
 * back in here (CLAUDE.md Gotcha #101).
 *
 * Sizes follow the brand rules: the cube is never under 24px tall, and the
 * ring stays a quarter of the cube's height away from it.
 */

export interface BrandedLoaderProps {
  message?: string;
  size?: 'sm' | 'md' | 'lg';
  /** What the loader sits on. `dark` for a navy or black surface. */
  surface?: RcgCubeSurface;
  className?: string;
}

export const BrandedLoader: React.FC<BrandedLoaderProps> = ({
  message,
  size = 'lg',
  surface = 'auto',
  className,
}) => {
  const config = LOADER_SIZES[size];
  const onDark = surface === 'dark';

  const displayMessage = message !== undefined
    ? message
    : size === 'sm'
      ? undefined
      : 'Loading...';

  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center',
        config.container,
        className
      )}
      role="status"
      aria-label={displayMessage || 'Loading'}
    >
      <div
        className="relative shrink-0"
        style={{ width: config.box, height: config.box }}
      >
        {/* The ring turns; the cube never does. */}
        <div
          className={cn(
            'absolute inset-0 rounded-full branded-spin',
            onDark ? 'border-white/20 border-t-[#EF8207]' : 'border-primary/20 border-t-primary'
          )}
          style={{ borderWidth: config.ring }}
        />
        <RcgCubeMark
          height={config.mark}
          surface={surface}
          className="absolute inset-0 m-auto"
        />
      </div>

      {displayMessage && (
        <span className={cn('font-medium', onDark ? 'text-white/90' : 'text-primary', config.text)}>
          {displayMessage}
        </span>
      )}
    </div>
  );
};
