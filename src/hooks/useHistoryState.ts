import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';

/**
 * `useState` that remembers its value for the browser-history entry it was
 * set on — so going Back to a list brings back its search, filters and sort.
 *
 * Why: list pages keep that state in the component, and the component is
 * thrown away the moment you open a row. Coming Back mounts a fresh one with
 * everything reset. Keyed on React Router's `location.key`, which is unique
 * per history entry:
 *   - Back / Forward to an entry (POP)  → the value saved for that entry
 *   - opening the page fresh (PUSH)     → `initial`, exactly as before
 *
 * Memory only: values are kept as-is (Dates, Sets — no serialising) and are
 * gone after a full page load. Pair with `useScrollToTopOnNavigate`, which
 * puts the scroll position back the same way.
 *
 * `name` must be unique per piece of state on a page (e.g. "projects.filters").
 * Pass `null` to switch remembering off — it then behaves exactly like
 * `useState` (for shared hooks where only some callers opt in).
 */

const MAX_ENTRIES = 400;
const store = new Map<string, unknown>();

function remember(key: string, value: unknown): void {
  // Re-insert so the Map's insertion order doubles as "least recently used".
  store.delete(key);
  store.set(key, value);
  if (store.size > MAX_ENTRIES) {
    const overflow = store.size - MAX_ENTRIES;
    let dropped = 0;
    for (const oldest of store.keys()) {
      store.delete(oldest);
      if (++dropped >= overflow) break;
    }
  }
}

/** Test seam. */
export function clearHistoryState(): void {
  store.clear();
}

/** Pure lookup used by the hook (exported for unit tests). */
export function readHistoryState<T>(
  locationKey: string,
  name: string,
  navigationType: string,
): { found: true; value: T } | { found: false } {
  const key = `${locationKey}|${name}`;
  if (navigationType === 'POP' && store.has(key)) {
    return { found: true, value: store.get(key) as T };
  }
  return { found: false };
}

export function writeHistoryState(locationKey: string, name: string, value: unknown): void {
  remember(`${locationKey}|${name}`, value);
}

export function useHistoryState<T>(
  name: string | null,
  initial: T | (() => T),
): [T, Dispatch<SetStateAction<T>>, boolean] {
  const location = useLocation();
  const navigationType = useNavigationType();
  const restoredRef = useRef(false);

  const [value, setValue] = useState<T>(() => {
    if (name !== null) {
      const saved = readHistoryState<T>(location.key, name, navigationType);
      if (saved.found) {
        restoredRef.current = true;
        return saved.value;
      }
    }
    return typeof initial === 'function' ? (initial as () => T)() : initial;
  });

  // Keep the store in step with the CURRENT entry. When the entry changes
  // while the page stays mounted (a tab or query-string change), the value is
  // carried onto the new entry too, so Back to either one finds it.
  useEffect(() => {
    if (name !== null) writeHistoryState(location.key, name, value);
  }, [location.key, name, value]);

  // Third element: true when this mount started from a saved value. Lets a
  // page skip "apply defaults from the URL on mount" logic after a Back.
  return [value, setValue, restoredRef.current];
}
