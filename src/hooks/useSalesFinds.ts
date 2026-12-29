import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { applyAnswer, type FindAnswer, type SalesFind, type SalesFinds } from '@/utils/salesFinds';

export const SALES_FINDS_KEY = ['sales-finds'] as const;

// The finds functions are newer than the generated database types; this file is the one place that calls them.
type FindsRpc = {
  rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: Error | null }>;
};
const rpc = (fn: string, args?: Record<string, unknown>) => (supabase as unknown as FindsRpc).rpc(fn, args);

const EMPTY: SalesFinds = { as_of: '', today: '', no_reasons: [], older_left_out: 0, finds: [] };

/**
 * Every find the scout has made, with where each one stands (Rule 58). One request; the database
 * function works out waiting / later / ran out. Admin and manager only (the function refuses anyone
 * else). No live listener: it reloads on return to the page and after an answer.
 */
export function useSalesFinds(enabled: boolean) {
  return useQuery({
    queryKey: SALES_FINDS_KEY,
    enabled,
    staleTime: 60 * 1000,
    queryFn: async (): Promise<SalesFinds> => {
      const { data, error } = await rpc('sales_list_finds');
      if (error) throw error;
      return (data as SalesFinds | null) ?? { ...EMPTY, as_of: new Date().toISOString() };
    },
  });
}

/**
 * Record a person's answer on one find or on several. A yes is one find at a time, because it makes
 * a lead; the database refuses it for several. Throws on failure so the form keeps what was typed
 * (Gotcha #89). On success the list changes at once and is then reloaded from the database.
 */
export function useAnswerFinds() {
  const queryClient = useQueryClient();

  return async (ids: number[], input: FindAnswer): Promise<{ leadId: string | null }> => {
    if (ids.length === 0) return { leadId: null };
    let leadId: string | null = null;

    if (ids.length === 1) {
      const { data, error } = await rpc('sales_answer_find', {
        p_find_id: ids[0],
        p_answer: input.answer,
        p_reason: input.answer === 'no' ? input.reason : null,
        p_note: input.answer === 'clear' ? null : input.note.trim() || null,
        p_later_until: input.answer === 'later' ? input.until : null,
        p_lead: input.answer === 'yes'
          ? {
              name: input.lead.name.trim(),
              next_step: input.lead.nextStep.trim(),
              next_step_due: input.lead.nextStepDue,
              client_id: input.lead.clientId,
            }
          : null,
        p_written_by: 'app',
      });
      if (error) throw error;
      leadId = (data as { lead_id?: string } | null)?.lead_id ?? null;
    } else {
      if (input.answer === 'yes') throw new Error('A yes is one find at a time.');
      const { error } = await rpc('sales_answer_finds', {
        p_find_ids: ids,
        p_answer: input.answer,
        p_reason: input.answer === 'no' ? input.reason : null,
        p_note: input.answer === 'clear' ? null : input.note.trim() || null,
        p_later_until: input.answer === 'later' ? input.until : null,
        p_written_by: 'app',
      });
      if (error) throw error;
    }

    const now = new Date().toISOString();
    const changed = new Set(ids);
    queryClient.setQueryData<SalesFinds>(SALES_FINDS_KEY, (old) =>
      old
        ? { ...old, finds: old.finds.map((f: SalesFind) => (changed.has(f.id) ? applyAnswer(f, input, now, leadId ?? undefined) : f)) }
        : old);
    void queryClient.invalidateQueries({ queryKey: SALES_FINDS_KEY });
    // a yes made a lead: the Leads page reads these
    if (input.answer === 'yes') void queryClient.invalidateQueries({ queryKey: ['branch-bids'] });
    return { leadId };
  };
}
