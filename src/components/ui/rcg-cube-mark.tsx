import * as React from 'react';
import { cn } from '@/lib/utils';

/**
 * The RCG cube, drawn in the page itself.
 *
 * Source: RCG Operations > Brand > Sponsor Kit (approved Sept 28 2026),
 * `rcg-cube-fullcolor` (light backgrounds) and `rcg-cube-fullcolor-reverse`
 * (dark backgrounds). The three shapes below are that file's own path data,
 * untouched; only the wrapper differs (no file, no request, no metadata).
 *
 * Brand Mark Standards, in short:
 * - Navy #1B2B43 for the R and G faces on a light background, white on a dark
 *   one. Orange #EF8207 is the C face only.
 * - Never recolour, stretch, rotate, outline or add a shadow.
 * - Not smaller than 24px tall.
 * - Keep a quarter of its height clear on every side.
 *
 * Do not swap this for a picture file. A loading symbol that has to be fetched
 * arrives after the loading is over (CLAUDE.md Gotcha #101).
 */

/** Width of the mark for a height of 1 (the kit's 858.1 x 1000 artboard). */
export const RCG_CUBE_ASPECT = 0.8581;

export const RCG_NAVY = '#1B2B43';
export const RCG_ORANGE = '#EF8207';

/** The smallest height the brand rules allow for the cube alone. */
export const RCG_CUBE_MIN_HEIGHT = 24;

/**
 * What the mark sits on.
 * - `auto`: navy faces, white when the app's dark theme class is on.
 * - `light`: always navy faces.
 * - `dark`: always white faces.
 */
export type RcgCubeSurface = 'auto' | 'light' | 'dark';

// Path data from the kit, in the kit's own drawing units.
const R_FACE =
  'M1339.37,45.32 L141.51,736.91 L368.53,867.98 L649.38,705.83 L1141.50,989.96 L1141.50,1344.11 L1340.00,1458.71 L1340.00,1120.80 L1630.65,1288.61 L2561.73,751.05 Z M843.79,572.86 L1341.52,285.50 L2130.71,741.14 L1632.98,1028.50 Z';
const C_FACE =
  'M47.50,862.53 L47.50,2368.20 L1261.00,3068.82 L1261.00,2422.12 L1049.00,2299.72 L1049.00,2657.00 L256.00,2199.16 L256.00,1239.52 L1047.00,1696.21 L1047.00,2093.38 L1259.50,2216.07 L1259.50,1562.28 Z';
const G_FACE =
  'M2642.00,874.65 L1439.00,1569.20 L1439.00,3062.28 L2641.50,2368.01 L2641.50,1500.71 L1823.00,1973.27 L1823.00,2222.46 L2436.50,1868.25 L2436.50,2199.47 L1647.50,2655.00 L1647.50,1696.13 L2428.50,1245.21 L2428.50,1430.32 L2642.00,1307.05 Z';

// The kit scales these by 0.330744 onto an 858.1 x 1000 artboard. Framing the
// same area in drawing units gives the same picture with no transform.
const VIEW_BOX = '47.5 45.32 2594.5 3023.5';

export interface RcgCubeMarkProps extends Omit<React.SVGProps<SVGSVGElement>, 'height' | 'width'> {
  /** Height in CSS pixels. The width follows. */
  height: number;
  surface?: RcgCubeSurface;
  /** Name read out by a screen reader. Leave out when the mark is decoration. */
  title?: string;
}

export const RcgCubeMark = React.forwardRef<SVGSVGElement, RcgCubeMarkProps>(
  ({ height, surface = 'auto', title, className, ...props }, ref) => {
    const steel =
      surface === 'light' ? RCG_NAVY : surface === 'dark' ? '#FFFFFF' : undefined;

    return (
      <svg
        ref={ref}
        xmlns="http://www.w3.org/2000/svg"
        viewBox={VIEW_BOX}
        width={Math.round(height * RCG_CUBE_ASPECT * 100) / 100}
        height={height}
        role={title ? 'img' : undefined}
        aria-hidden={title ? undefined : true}
        focusable="false"
        className={cn('block shrink-0', className)}
        {...props}
      >
        {title ? <title>{title}</title> : null}
        <g
          fill={steel}
          fillRule="evenodd"
          className={steel ? undefined : 'fill-[#1B2B43] dark:fill-white'}
        >
          <path d={R_FACE} />
          <path d={G_FACE} />
        </g>
        <path fill={RCG_ORANGE} d={C_FACE} />
      </svg>
    );
  },
);

RcgCubeMark.displayName = 'RcgCubeMark';
