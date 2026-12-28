import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import type { EstimatesOut } from '@/utils/estimatesOut';

export const ESTIMATES_OUT_KEY = ['estimates-out'] as const;

// sales_estimates_out() is newer than the generated database types; this is the one place that calls it.
type OutRpc = { rpc: (fn: 'sales_estimates_out') => PromiseLike<{ data: EstimatesOut | null; error: Error | null }> };

/**
 * Every job at Estimating with its current send (Rule 56). One request; the database function does
 * the counting. Admin and manager only (the function refuses anyone else). No live listener: it
 * refreshes on return to the page and after a send is set aside.
 */
export function useEstimatesOut(enabled: boolean) {
  return useQuery({
    queryKey: ESTIMATES_OUT_KEY,
    enabled,
    staleTime: 60 * 1000,
    queryFn: async (): Promise<EstimatesOut> => {
      const { data, error } = await (supabase as unknown as OutRpc).rpc('sales_estimates_out');
      if (error) throw error;
      return data ?? { as_of: new Date().toISOString(), quiet_after_days: 14, jobs: [] };
    },
  });
}
