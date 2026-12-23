import { describe, expect, it } from "vitest";
import { keepTypedQuoteLines } from "@/utils/quoteLineSelection";
import type { QuoteLineItem } from "@/types/quote";

const source = (id: string, cost: number) => ({ id, cost });
const fromSource = (s: { id: string; cost: number }): QuoteLineItem =>
  ({
    id: `q-${s.id}`,
    estimateLineItemId: s.id,
    category: "subcontractors",
    description: s.id,
    quantity: 1,
    pricePerUnit: 0,
    total: 0,
    costPerUnit: s.cost,
    markupPercent: null,
    markupAmount: null,
    totalCost: s.cost,
    totalMarkup: 0,
  }) as QuoteLineItem;

describe("keepTypedQuoteLines", () => {
  it("keeps the cost typed on a line when another line is ticked", () => {
    const typed = { ...fromSource(source("a", 4000)), costPerUnit: 3210, totalCost: 3210 };
    const next = keepTypedQuoteLines([typed], [source("a", 4000), source("b", 3000)], fromSource);
    expect(next).toHaveLength(2);
    expect(next[0]).toBe(typed); // same object: nothing about it was rebuilt
    expect(next[0].costPerUnit).toBe(3210);
    expect(next[1].costPerUnit).toBe(3000); // the new line starts from its source
  });

  it("drops a line that was unticked, and starts it fresh when ticked again", () => {
    const typed = { ...fromSource(source("a", 4000)), costPerUnit: 3210 };
    const without = keepTypedQuoteLines([typed], [], fromSource);
    expect(without).toEqual([]);
    const again = keepTypedQuoteLines(without, [source("a", 4000)], fromSource);
    expect(again[0].costPerUnit).toBe(4000);
  });

  it("follows the order of the ticked lines, not the order they were typed in", () => {
    const b = { ...fromSource(source("b", 3000)), costPerUnit: 1 };
    const a = { ...fromSource(source("a", 4000)), costPerUnit: 2 };
    const next = keepTypedQuoteLines([b, a], [source("a", 4000), source("b", 3000)], fromSource);
    expect(next.map((l) => l.costPerUnit)).toEqual([2, 1]);
  });

  it("matches change-order lines by their change-order line id", () => {
    const co = { ...fromSource(source("x", 0)), estimateLineItemId: undefined, changeOrderLineItemId: "co-1", costPerUnit: 77 } as QuoteLineItem;
    const next = keepTypedQuoteLines([co], [source("co-1", 500)], fromSource);
    expect(next[0].costPerUnit).toBe(77);
  });

  it("builds every line from its source when nothing was typed yet", () => {
    const next = keepTypedQuoteLines([], [source("a", 4000), source("b", 3000)], fromSource);
    expect(next.map((l) => l.costPerUnit)).toEqual([4000, 3000]);
  });
});
