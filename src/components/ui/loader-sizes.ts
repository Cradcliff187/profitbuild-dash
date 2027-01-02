/**
 * The three sizes, in CSS pixels: the ring's outer size, the ring's line and
 * the cube's height. Numbers, so the brand rules can be checked in a test
 * (src/utils/__tests__/loadingSymbol.test.ts). The start screen in index.html
 * is the "lg" row written out by hand.
 */
export const LOADER_SIZES = {
  sm: { box: 40, ring: 2, mark: 24, container: 'gap-2 py-4', text: 'text-xs' },
  md: { box: 56, ring: 3, mark: 32, container: 'gap-3 py-6', text: 'text-xs' },
  lg: { box: 80, ring: 4, mark: 44, container: 'gap-4 py-8', text: 'text-sm' },
} as const;
