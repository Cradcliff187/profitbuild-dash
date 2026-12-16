import { useRef, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * Builds its children the first time `active` is true and then keeps them
 * mounted, hidden, while it is false — so a view you switch away from keeps
 * its search box, filters and loaded rows for when you come back.
 *
 * For hand-rolled view switches (`{view === 'x' && <X />}`). Radix tabs use
 * `useKeepVisitedTabs` instead. Do not put a display class (`flex`, `grid`,
 * `block`) in `className`: it would beat `hidden`.
 */
export function KeepMounted({ active, className, children }: { active: boolean; className?: string; children: ReactNode }) {
  const seen = useRef(false);
  if (active) seen.current = true;
  if (!seen.current) return null;
  return <div className={cn(className, !active && 'hidden')}>{children}</div>;
}
