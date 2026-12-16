import { useRef } from 'react';

/**
 * Keeps a tab's content alive after you have looked at it once.
 *
 * Radix `TabsContent` throws a tab's content away the moment another tab is
 * selected, so its search box, filters, sort and scroll-loaded rows reset
 * every time you glance at a neighbouring tab. Spread the props this returns
 * onto each `TabsContent`:
 *
 *   const keepTab = useKeepVisitedTabs(activeTab);
 *   <TabsContent value="list" {...keepTab('list')}>…</TabsContent>
 *
 * A tab is built the first time it is opened (nothing loads for tabs never
 * visited) and from then on stays mounted and hidden while another tab is
 * showing. `forceMount` alone would leave it visible, hence the class.
 * Pass any classes of your own as the second argument.
 */
export function useKeepVisitedTabs(active: string) {
  const visited = useRef(new Set<string>());
  visited.current.add(active);
  return (value: string, className = '') => ({
    forceMount: (visited.current.has(value) ? true : undefined) as true | undefined,
    className: `${className} data-[state=inactive]:hidden`.trim(),
  });
}
