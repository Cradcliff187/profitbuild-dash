/**
 * Estimates out (Rule 56): every job at Estimating, with its current send. The list and every number
 * on it come from the database function sales_estimates_out(); nothing here decides what is "out" or
 * "quiet". These helpers only count, filter and order what that function returned.
 */
/**
 * Who follows a job up, and when (Rule 57). The job's own next step when it has one, otherwise the
 * next step of an open lead linked to it (`on: 'lead'`). `state` is derived in the database from the
 * due date; the app does not work it out again.
 */
export interface JobNextStep {
  text: string | null;
  due: string | null;
  owner_user_id: string | null;
  owner_name: string | null;
  on: 'job' | 'lead';
  state: 'overdue' | 'due_today' | null;
}

export interface EstimateOutJob {
  project_id: string;
  project_number: string;
  project_name: string | null;
  client_name: string | null;
  job_created_at: string;
  /** the newest send not set aside; null when the job has no send on record */
  send_id: string | null;
  sent_at: string | null;
  sent_by: string | null;
  files: string[];
  to: string[] | null;
  cc: string[] | null;
  subject: string | null;
  /** how many messages carried it (two files in one message are one) */
  sends: number;
  first_sent_at: string | null;
  /** calendar days since the current send */
  days_out: number | null;
  /** the newest contact logged after the current send (a reply, a call, a meeting); null when none is logged */
  heard_at: string | null;
  /** days since the later of the current send and heard_at */
  quiet_days: number | null;
  quiet: boolean;
  lead: { id: string; name: string; stage: string } | null;
  /** absent from a database older than Rule 57 */
  next_step?: JobNextStep | null;
}

export interface EstimatesOut {
  as_of: string;
  /** the one number behind "quiet"; it lives in the database function */
  quiet_after_days: number;
  jobs: EstimateOutJob[];
}

export type OutView = 'out' | 'quiet' | 'heard' | 'due' | 'no_send';
export type OutSort = 'longest' | 'newest' | 'due' | 'job';

export interface OutFilters {
  searchText: string;
  clientName: string[];
  sentBy: string[];
}

export const DEFAULT_OUT_FILTERS: OutFilters = { searchText: '', clientName: [], sentBy: [] };

export interface OutCounts {
  /** jobs at Estimating with a send on record */
  out: number;
  quiet: number;
  heard: number;
  /** out, with a follow-up that is overdue or due today */
  due: number;
  /** jobs at Estimating with no send on record */
  noSend: number;
}

/** A follow-up that is overdue or due today. The database says which; this only reads it. */
export const followUpDue = (job: EstimateOutJob): boolean => !!job.next_step?.state;

export function summarizeEstimatesOut(jobs: EstimateOutJob[] | undefined | null): OutCounts {
  const all = jobs ?? [];
  return {
    out: all.filter((j) => j.sent_at).length,
    quiet: all.filter((j) => j.sent_at && j.quiet).length,
    heard: all.filter((j) => j.sent_at && j.heard_at).length,
    due: all.filter((j) => j.sent_at && followUpDue(j)).length,
    noSend: all.filter((j) => !j.sent_at).length,
  };
}

export function inOutView(job: EstimateOutJob, view: OutView): boolean {
  if (view === 'no_send') return !job.sent_at;
  if (!job.sent_at) return false;
  if (view === 'quiet') return job.quiet;
  if (view === 'heard') return !!job.heard_at;
  if (view === 'due') return followUpDue(job);
  return true;
}

const has = (text: string | null | undefined, needle: string) => (text ?? '').toLowerCase().includes(needle);

export function matchesOutFilters(job: EstimateOutJob, filters: OutFilters): boolean {
  const needle = filters.searchText.trim().toLowerCase();
  if (needle && !(has(job.project_number, needle) || has(job.project_name, needle) || has(job.client_name, needle)
    || job.files.some((f) => has(f, needle)) || (job.to ?? []).some((a) => has(a, needle)))) return false;
  if (filters.clientName.length > 0 && !filters.clientName.includes(job.client_name ?? '')) return false;
  if (filters.sentBy.length > 0 && !filters.sentBy.includes(job.sent_by ?? '')) return false;
  return true;
}

const time = (iso: string | null) => (iso ? Date.parse(iso) : 0);

/** Longest out first is the resting order: the estimate that has waited longest is at the top. */
export function sortEstimatesOut(jobs: EstimateOutJob[], sort: OutSort): EstimateOutJob[] {
  const byNumber = (a: EstimateOutJob, b: EstimateOutJob) => a.project_number.localeCompare(b.project_number, undefined, { numeric: true });
  const out = [...jobs];
  if (sort === 'job') return out.sort(byNumber);
  if (sort === 'due') {
    // earliest due date first; a job with no due date goes after every job that has one
    const due = (j: EstimateOutJob) => (j.next_step?.due ? Date.parse(j.next_step.due) : Number.POSITIVE_INFINITY);
    return out.sort((a, b) => due(a) - due(b) || time(a.sent_at) - time(b.sent_at) || byNumber(a, b));
  }
  // a job with no send has nothing to order by: newest job first
  const key = (j: EstimateOutJob) => (j.sent_at ? time(j.sent_at) : -time(j.job_created_at));
  return out.sort((a, b) => (sort === 'newest' ? key(b) - key(a) : key(a) - key(b)) || byNumber(a, b));
}

export function filterEstimatesOut(jobs: EstimateOutJob[] | undefined | null, view: OutView, filters: OutFilters, sort: OutSort): EstimateOutJob[] {
  return sortEstimatesOut((jobs ?? []).filter((j) => inOutView(j, view) && matchesOutFilters(j, filters)), sort);
}

/** "today", "1 day", "12 days". */
export function daysLabel(days: number | null | undefined): string {
  if (days == null) return '';
  if (days <= 0) return 'today';
  return days === 1 ? '1 day' : `${days} days`;
}

/** The distinct values of one field, for a filter's options, in plain order. */
export function distinctValues(jobs: EstimateOutJob[] | undefined | null, pick: (j: EstimateOutJob) => string | null): string[] {
  return [...new Set((jobs ?? []).map(pick).filter((v): v is string => !!v))].sort((a, b) => a.localeCompare(b));
}
