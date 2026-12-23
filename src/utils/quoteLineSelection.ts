import type { QuoteLineItem } from "@/types/quote";

/** The estimate or change-order line a quote line was made from. */
const sourceId = (line: QuoteLineItem) => line.estimateLineItemId ?? line.changeOrderLineItemId;

/**
 * Rebuild a new quote's lines after the ticked line items change, keeping what
 * was already typed.
 *
 * A line that is still ticked keeps its quote line as it is (the cost and
 * quantity the user typed). A newly ticked line starts from its estimate /
 * change-order values. An unticked line is dropped, so ticking it again starts
 * fresh. The result follows the order of `selected`.
 *
 * The form used to rebuild every line from the estimate on each tick, which
 * reset costs already typed on the other lines — a quote could be saved with
 * the estimate's numbers instead of the vendor's.
 */
export function keepTypedQuoteLines<S extends { id: string }>(
  current: QuoteLineItem[],
  selected: S[],
  create: (source: S) => QuoteLineItem,
): QuoteLineItem[] {
  const existing = new Map<string, QuoteLineItem>();
  for (const line of current) {
    const id = sourceId(line);
    if (id && !existing.has(id)) existing.set(id, line);
  }
  return selected.map((source) => existing.get(source.id) ?? create(source));
}
