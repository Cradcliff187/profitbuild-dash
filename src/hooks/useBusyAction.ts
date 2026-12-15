import { useCallback, useRef, useState } from 'react';

/**
 * Stops a button's action from running twice, and lets the button show that
 * it is working.
 *
 * Why not just `useState(false)`: a second tap can arrive before React has
 * re-rendered with the flag set, and both taps then read the stale `false`.
 * The guard is a plain Set that is updated synchronously; the state only
 * exists to re-render the button.
 *
 * `key` identifies the thing being acted on (a row id), so one row can be busy
 * while the others stay live. Use the default key for a single button.
 */
export interface BusyGuard {
  isBusy: (key?: string) => boolean;
  anyBusy: () => boolean;
  /** Runs `fn` unless `key` is already running. Resolves `undefined` when skipped. */
  run: <T>(key: string, fn: () => Promise<T> | T) => Promise<T | undefined>;
}

/** The synchronous core, exported for unit tests. */
export function createBusyGuard(onChange: () => void = () => undefined): BusyGuard {
  const active = new Set<string>();
  return {
    isBusy: (key = '') => active.has(key),
    anyBusy: () => active.size > 0,
    run: async (key, fn) => {
      if (active.has(key)) return undefined;
      active.add(key); // synchronous: the very next tap already sees it
      onChange();
      try {
        return await fn();
      } finally {
        active.delete(key);
        onChange();
      }
    },
  };
}

export function useBusyKeys(): BusyGuard {
  const [, bump] = useState(0);
  const guardRef = useRef<BusyGuard | null>(null);
  if (!guardRef.current) guardRef.current = createBusyGuard(() => bump((n) => n + 1));
  return guardRef.current;
}

/** Single-button form: `const [save, saving] = useBusyAction(doSave)`. */
export function useBusyAction<A extends unknown[], T>(
  action: (...args: A) => Promise<T> | T,
): [(...args: A) => Promise<T | undefined>, boolean] {
  const guard = useBusyKeys();
  const actionRef = useRef(action);
  actionRef.current = action;
  const run = useCallback((...args: A) => guard.run('', () => actionRef.current(...args)), [guard]);
  return [run, guard.isBusy('')];
}
