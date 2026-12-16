import { supabase } from "@/integrations/supabase/client";
import type { Quote } from "@/types/quote";

/**
 * The one place a quote is written to the database.
 *
 * The Quotes page (sidebar) and the project pages each had their own copy of
 * this, and they drifted: the project copy could only insert, so "Update Quote"
 * from inside a project wrote nothing, and a new quote made inside a project
 * lost its discount and its change-order line links. Both now call these.
 *
 * Totals are not computed here — `total_amount` is recomputed by the database
 * when the line items land (CLAUDE.md Rule 26).
 */

/** "225-012-QTE-01-02" → 2 */
const sequenceFromNumber = (quoteNumber: string) => parseInt(quoteNumber.split("-").pop() || "1", 10);

const quoteColumns = (quote: Quote) => ({
  project_id: quote.project_id,
  estimate_id: quote.estimate_id,
  payee_id: quote.payee_id,
  quote_number: quote.quoteNumber,
  sequence_number: sequenceFromNumber(quote.quoteNumber),
  date_received: quote.dateReceived.toISOString().split("T")[0],
  status: quote.status,
  accepted_date: quote.accepted_date ? quote.accepted_date.toISOString() : null,
  valid_until: quote.valid_until ? quote.valid_until.toISOString().split("T")[0] : null,
  rejection_reason: quote.rejection_reason,
  estimate_line_item_id: quote.estimate_line_item_id,
  includes_materials: quote.includes_materials,
  includes_labor: quote.includes_labor,
  total_amount: quote.total,
  notes: quote.notes,
  attachment_url: quote.attachment_url,
  discount_type: quote.discount_type ?? null,
  discount_value: quote.discount_value ?? 0,
});

const lineItemRows = (quoteId: string, quote: Quote) =>
  quote.lineItems.map((item) => ({
    quote_id: quoteId,
    estimate_line_item_id: item.estimateLineItemId,
    change_order_line_item_id: item.changeOrderLineItemId || null,
    category: item.category,
    description: item.description,
    quantity: item.quantity,
    rate: item.pricePerUnit,
    cost_per_unit: item.costPerUnit || 0,
    markup_percent: item.markupPercent,
    markup_amount: item.markupAmount,
    sort_order: 0,
  }));

/** Save changes to an existing quote. Throws if any step fails. */
export async function updateQuote(quote: Quote): Promise<void> {
  const { error } = await supabase
    .from("quotes")
    .update({ ...quoteColumns(quote), updated_at: new Date().toISOString() })
    .eq("id", quote.id);
  if (error) throw error;

  // Line items are replaced: delete the old set, insert the new one. If the
  // delete fails, stop — inserting anyway would leave every line on the quote twice.
  const { error: deleteError } = await supabase.from("quote_line_items").delete().eq("quote_id", quote.id);
  if (deleteError) throw deleteError;

  if (quote.lineItems.length > 0) {
    const { error: lineItemsError } = await supabase.from("quote_line_items").insert(lineItemRows(quote.id, quote));
    if (lineItemsError) throw lineItemsError;
  }
}

/**
 * Create a quote. If the quote number is already taken (two people quoting the
 * same estimate at once) a fresh number is generated and the insert is tried
 * once more; `quote.quoteNumber` is updated to the number that was used.
 * Returns the new row's id. Throws if any step fails.
 */
export async function createQuote(quote: Quote): Promise<{ id: string; quoteNumber: string }> {
  let quoteData: { id: string } | null = null;
  let quoteError: { code?: string; message?: string } | null = null;
  let retryAttempt = 0;
  const maxRetries = 1;

  while (retryAttempt <= maxRetries) {
    const insertResult = await supabase.from("quotes").insert(quoteColumns(quote)).select().single();
    quoteData = insertResult.data;
    quoteError = insertResult.error;

    // Duplicate quote number (Postgres 23505): regenerate and retry once.
    if (quoteError && quoteError.code === "23505" && retryAttempt < maxRetries) {
      const { data: newQuoteNumber, error: rpcError } = await supabase.rpc("generate_quote_number", {
        project_number_param: quote.project_number || "",
        project_id_param: quote.project_id,
        estimate_id_param: quote.estimate_id,
      });
      if (rpcError || !newQuoteNumber) throw quoteError;
      quote.quoteNumber = newQuoteNumber;
      retryAttempt++;
      continue;
    }
    break;
  }

  if (quoteError) throw quoteError;
  if (!quoteData) throw new Error("The quote was not saved.");

  if (quote.lineItems.length > 0) {
    const { error: lineItemsError } = await supabase.from("quote_line_items").insert(lineItemRows(quoteData.id, quote));
    if (lineItemsError) throw lineItemsError;
  }

  return { id: quoteData.id, quoteNumber: quote.quoteNumber };
}
