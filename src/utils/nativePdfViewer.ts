/**
 * Phones and tablets cannot show a PDF inside a page. An iPhone or iPad draws
 * only the first page of a PDF in a frame, with no scroll and no zoom; Android
 * Chrome draws nothing at all. Their own PDF viewers do it properly, so on
 * those devices a PDF is opened there instead of in a frame.
 *
 * Pure (the caller passes in what the browser reports) so it can be tested.
 */
export function shouldUseNativePdfViewer(env: {
  coarsePointer: boolean;
  userAgent: string;
  platform?: string;
  maxTouchPoints?: number;
}): boolean {
  if (env.coarsePointer) return true;
  if (/Android|iPhone|iPad|iPod/i.test(env.userAgent)) return true;
  // An iPad asking for the desktop site calls itself a Mac. A real Mac has no touch screen.
  if (env.platform === 'MacIntel' && (env.maxTouchPoints ?? 0) > 1) return true;
  return false;
}

/** The same question, asked of the browser the app is running in. */
export function prefersNativePdfViewer(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  return shouldUseNativePdfViewer({
    coarsePointer: window.matchMedia?.('(pointer: coarse)').matches ?? false,
    userAgent: navigator.userAgent || '',
    platform: navigator.platform,
    maxTouchPoints: navigator.maxTouchPoints,
  });
}
