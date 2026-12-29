import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import type { EstimateSend } from '@/utils/estimateSends';

export const ESTIMATE_SEND_COLUMNS =
  'id, project_id, estimate_id, origin, sent_at, sent_by, to_addresses, cc_addresses, subject, attachment_name, gmail_message_id, set_aside_at, set_aside_reason';

// estimate_sends is newer than the generated database types; this is the one place that reads it.
type SendsQuery = {
  from: (table: 'estimate_sends') => {
    select: (columns: string) => {
      in: (column: 'estimate_id', ids: string[]) => {
        order: (column: 'sent_at') => PromiseLike<{ data: EstimateSend[] | null; error: Error | null }>;
      };
    };
  };
};

/**
 * Proof of sending for a set of estimates, keyed by estimate id. One bounded request for the ids
 * on screen. Admin and manager only (row-level security); anyone else gets an empty map.
 */
export function useEstimateSends(ids: string[]) {
  const key = [...ids].sort().join(',');
  return useQuery({
    queryKey: ['estimate-sends', key],
    enabled: ids.length > 0,
    staleTime: 60 * 1000,
    queryFn: async (): Promise<Record<string, EstimateSend[]>> => {
      const { data, error } = await (supabase as unknown as SendsQuery)
        .from('estimate_sends')
        .select(ESTIMATE_SEND_COLUMNS)
        .in('estimate_id', ids)
        .order('sent_at');
      if (error) throw error;
      const map: Record<string, EstimateSend[]> = {};
      for (const row of data ?? []) if (row.estimate_id) (map[row.estimate_id] ??= []).push(row);
      return map;
    },
  });
}
