import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import type { EstimateSend } from '@/utils/estimateSends';
import { ESTIMATE_SEND_COLUMNS } from '@/hooks/useEstimateSends';
import { ESTIMATES_OUT_KEY } from '@/hooks/useEstimatesOut';

// estimate_sends and its functions are newer than the generated database types.
type JobSendsClient = {
  from: (table: 'estimate_sends') => {
    select: (columns: string) => {
      eq: (column: 'project_id', id: string) => {
        order: (column: 'sent_at') => PromiseLike<{ data: EstimateSend[] | null; error: Error | null }>;
      };
    };
  };
  rpc: (
    fn: 'estimate_send_set_aside',
    args: { p_send_id: string; p_reason: string | null; p_restore: boolean },
  ) => PromiseLike<{ data: { status: string; rows: number } | null; error: Error | null }>;
};

export interface JobTimelineRow {
  id: string;
  kind: string;
  occurred_at: string;
  summary: string | null;
  body: string | null;
  written_by: string | null;
  metadata: Record<string, unknown> | null;
  /** the person who wrote it, when a signed-in person did */
  author_name: string | null;
}

/** Every send on record for one job, set-aside ones included, oldest first. Admin and manager only (RLS). */
export function useJobEstimateSends(projectId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: ['job-estimate-sends', projectId],
    enabled: !!projectId && enabled,
    staleTime: 60 * 1000,
    queryFn: async (): Promise<EstimateSend[]> => {
      const { data, error } = await (supabase as unknown as JobSendsClient)
        .from('estimate_sends')
        .select(ESTIMATE_SEND_COLUMNS)
        .eq('project_id', projectId!)
        .order('sent_at');
      if (error) throw error;
      return data ?? [];
    },
  });
}

/** What is logged on the job itself (lead_timeline rows with target_type 'job'), newest first. Read only. */
export function useJobTimeline(projectId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: ['job-timeline', projectId],
    enabled: !!projectId && enabled,
    staleTime: 60 * 1000,
    queryFn: async (): Promise<JobTimelineRow[]> => {
      const { data, error } = await supabase
        .from('lead_timeline')
        .select('id, kind, occurred_at, summary, body, written_by, metadata, user_id')
        .eq('target_type', 'job')
        .eq('target_id', projectId!)
        .order('occurred_at', { ascending: false })
        .limit(50);
      if (error) throw error;
      // Names for the rows a person wrote: one more bounded request, only when there are any.
      const ids = [...new Set((data ?? []).map((r) => r.user_id).filter((id): id is string => !!id))];
      let names = new Map<string, string | null>();
      if (ids.length > 0) {
        const { data: profiles, error: pErr } = await supabase.from('profiles').select('id, full_name, email').in('id', ids);
        if (pErr) throw pErr;
        names = new Map((profiles ?? []).map((p) => [p.id, p.full_name || p.email || null]));
      }
      return (data ?? []).map((r) => ({
        id: r.id, kind: r.kind, occurred_at: r.occurred_at, summary: r.summary, body: r.body, written_by: r.written_by,
        metadata: (r.metadata ?? null) as Record<string, unknown> | null,
        author_name: r.user_id ? names.get(r.user_id) ?? null : null,
      }));
    },
  });
}

/**
 * Set one send aside, or put it back. A person's act with a reason (Rule 56): the database function
 * refuses a caller who is not signed in, and logs it on the job. Returns true when it was saved.
 */
export function useSetSendAside(projectId: string | undefined) {
  const queryClient = useQueryClient();
  return async (sendId: string, reason: string | null, restore = false): Promise<boolean> => {
    const { error } = await (supabase as unknown as JobSendsClient).rpc('estimate_send_set_aside', {
      p_send_id: sendId,
      p_reason: reason,
      p_restore: restore,
    });
    if (error) throw error;
    // Every screen that shows a send reads one of these (Gotcha #27).
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['job-estimate-sends', projectId] }),
      queryClient.invalidateQueries({ queryKey: ['job-timeline', projectId] }),
      queryClient.invalidateQueries({ queryKey: ['estimate-sends'] }),
      queryClient.invalidateQueries({ queryKey: ESTIMATES_OUT_KEY }),
    ]);
    return true;
  };
}
