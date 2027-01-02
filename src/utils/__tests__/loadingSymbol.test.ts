/**
 * The loading symbol (CLAUDE.md Gotcha #101).
 *
 * Three things are pinned here:
 *  1. The loader asks for nothing. Its logo used to be fetched, and on opening
 *     the app it arrived about when the loading was over.
 *  2. The sizes keep the brand rules: the cube is never under 24px tall and
 *     the ring stays a quarter of the cube's height away from it.
 *  3. The start screen in index.html draws the same symbol as the app's
 *     loader (it cannot import the component, so it is written out by hand).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { LOADER_SIZES } from '@/components/ui/loader-sizes';
import {
  RCG_CUBE_ASPECT,
  RCG_CUBE_MIN_HEIGHT,
  RCG_NAVY,
  RCG_ORANGE,
} from '@/components/ui/rcg-cube-mark';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');

const loaderSource = read('src/components/ui/branded-loader.tsx');
const markSource = read('src/components/ui/rcg-cube-mark.tsx');
const startPage = read('index.html');

/** The `d="…"` of every path, in the order written. */
const shapes = (text: string) => [...text.matchAll(/\bd="(M[^"]+)"/g)].map((m) => m[1]);
/** The path data the component holds, by name. */
const face = (name: string) => {
  const found = markSource.match(new RegExp(`const ${name} =\\s*'([^']+)'`));
  if (!found) throw new Error(`${name} not found in rcg-cube-mark.tsx`);
  return found[1];
};

describe('the loading symbol asks for nothing', () => {
  it.each([
    ['branded-loader.tsx', loaderSource],
    ['rcg-cube-mark.tsx', markSource],
  ])('%s has no request, no picture file and no effect', (_name, source) => {
    const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    expect(code).not.toMatch(/supabase|companyBranding|fetch\(|useEffect|useState|<img|https?:\/\/(?!www\.w3\.org)/);
  });
});

describe('the sizes keep the brand rules', () => {
  it.each(Object.entries(LOADER_SIZES))('%s', (_size, { box, ring, mark }) => {
    // Never under the smallest size the cube may be shown at.
    expect(mark).toBeGreaterThanOrEqual(RCG_CUBE_MIN_HEIGHT);
    // The cube is a hexagon whose corners are half its height from its centre,
    // so the nearest the ring's inside edge comes to it is (inside - height) / 2.
    const inside = box - 2 * ring;
    expect((inside - mark) / 2).toBeGreaterThanOrEqual(mark / 4);
  });
});

describe('the cube is the one in the brand kit', () => {
  it('uses navy and orange, and nothing else, for the faces', () => {
    expect(RCG_NAVY).toBe('#1B2B43');
    expect(RCG_ORANGE).toBe('#EF8207');
  });

  it('is not stretched: the frame has the kit artboard proportions', () => {
    const box = markSource.match(/VIEW_BOX = '([^']+)'/)?.[1].split(' ').map(Number);
    expect(box).toHaveLength(4);
    expect(box![2] / box![3]).toBeCloseTo(858.1 / 1000, 3);
    expect(RCG_CUBE_ASPECT).toBeCloseTo(858.1 / 1000, 3);
  });
});

describe('the start screen draws the same symbol', () => {
  const boot = startPage.slice(startPage.indexOf('<div id="boot"'), startPage.indexOf('<script>'));

  it('has the three shapes of the component, unchanged', () => {
    expect(shapes(boot)).toEqual([face('R_FACE'), face('G_FACE'), face('C_FACE')]);
  });

  it('colours them as the light-background version', () => {
    expect(boot).toContain(`<g fill="${RCG_NAVY}" fill-rule="evenodd">`);
    expect(boot).toContain(`<path fill="${RCG_ORANGE}"`);
    expect(boot).toContain(`viewBox="${markSource.match(/VIEW_BOX = '([^']+)'/)?.[1]}"`);
  });

  it('is the size and place of the large loader', () => {
    const { box, ring, mark } = LOADER_SIZES.lg;
    expect(boot).toContain(`width:${box}px;height:${box}px`);
    expect(boot).toContain(`border:${ring}px solid`);
    expect(boot).toContain(`height="${mark}"`);
    const width = Math.round(mark * RCG_CUBE_ASPECT * 100) / 100;
    expect(boot).toContain(`width="${width}"`);
    // Centred in the ring.
    expect(boot).toContain(`top:${(box - mark) / 2}px;left:${Math.round(((box - width) / 2) * 100) / 100}px`);
  });

  it('fetches nothing: no picture, no link, no script of its own', () => {
    expect(boot).not.toMatch(/<img|<link|<script|url\(|href=|src=/);
  });
});
