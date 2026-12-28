import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { ESTIMATES_OUT_KEY } from '@/hooks/useEstimatesOut';
import type { JobNextStep } from '@/utils/estimatesOut';
import type { TouchKind } from '@/types/bid';

export interface JobFollowUp {
  /** what to show: the job's own next step, else an open linked lead's, else nothing */
  step: JobNextStep | null;
  /** an open lead linked to the job, when there is one: its follow-up lives on the lead */
  open_lead: { id: string; name: string; stage: string } | null;
}

// The job follow-up functions are newer than the generated database types.
type FollowUpRpc = {
  rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: Error | null }>;
};
const rpc = (fn: string, args: Record<string, unknown>) => (supabase as unknown as FollowUpRpc).rpc(fn, args);

export const jobNextStepKey = (projectId: string | undefined) => ['job-next-step', projectId] as const;

/**
 * Who follows this job up and when (Rule 57). One rule, in the database (sales_job_next_step): the
 * job's own next step, else an open linked lead's. Admin and manager only.
 */
export function useJobNextStep(projectId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: jobNextStepKey(projectId),
    enabled: !!projectId && enabled,
    staleTime: 60 * 1000,
    queryFn: async (): Promise<JobFollowUp> => {
      const { data, error } = await rpc('sales_job_next_step', { p_project_id: projectId });
      if (error) throw error;
      return (data as JobFollowUp | null) ?? { step: null, open_lead: null };
    },
  });
}

export interface JobNextStepInput {
  text: string | null;
  due: string | null;
  ownerUserId: string | null;
}

/**
 * Set, change or clear a job's next step. A person writes every value (Rule 44); all three empty
 * clears it. Throws on failure so the caller keeps what was typed (Gotcha #89).
 */
export function useSetJobNextStep(projectId: string | undefined) {
  const queryClient = useQueryClient();
  return async (input: JobNextStepInput): Promise<void> => {
    if (!projectId) throw new Error('No job');
    const { error } = await rpc('sales_set_job_next_step', {
      p_project_id: projectId,
      p_text: input.text?.trim() || null,
      p_due_date: input.due || null,
      p_owner_user_id: input.ownerUserId || null,
      p_written_by: 'app',
    });
    if (error) throw error;
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: jobNextStepKey(projectId) }),
      queryClient.invalidateQueries({ queryKey: ESTIMATES_OUT_KEY }),
    ]);
  };
}

export interface JobTouchInput {
  kind: TouchKind;
  body: string;
}

/**
 * Log a touch (a call, an e-mail, a meeting) on the job itself, for a job that has no lead. Same table
 * and same shape as a touch on a lead, with the job as its target. Throws on failure.
 */
export function useLogJobTouch(projectId: string | undefined) {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  return async (input: JobTouchInput): Promise<void> => {
    if (!projectId) throw new Error('No job');
    if (!user) throw new Error('Not signed in');
    const { error } = await supabase.from('lead_timeline').insert({
      target_type: 'job',
      target_id: projectId,
      kind: input.kind,
      occurred_at: new Date().toISOString(),
      body: input.body.trim(),
      user_id: user.id,
      written_by: 'app',
    });
    if (error) throw error;
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['job-timeline', projectId] }),
      // "heard from since" and "quiet" on the Estimates out page read these rows
      queryClient.invalidateQueries({ queryKey: ESTIMATES_OUT_KEY }),
    ]);
  };
}
