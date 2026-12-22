/**
 * Estimate sync: the decisions, with no file, network or database access (Rule 52).
 *
 * Input: what RCG Work holds for each job (estimate_sync_state()) and what each project workbook
 * says when the app's own import code reads it. Output: one decision per job.
 *
 * The rule, decided by Chris on Dec 22 2026: an estimate goes into the app from a sheet only when
 * its lines add up to the sheet's own Total Cost and Total Contract, as a draft, linked back to
 * the sheet. Everything else is put in front of a person. The database function
 * estimate_sync_load() checks the same things again before it writes.
 */

export const WON_STATUSES = ['approved', 'in_progress', 'complete'] as const;
export const TOLERANCE = 0.05;

export interface AppEstimate {
  id: string;
  number: string;
  status: string;
  total_cost: number | null;
  total_amount: number | null;
  source_sheet_id: string | null;
  source_total_cost: number | null;
  source_sheet_modified_at: string | null;
  touched?: boolean;
}

export interface AppProject {
  project_number: string;
  project_id: string;
  name: string | null;
  status: string;
  estimates: AppEstimate[];
}

export interface SyncLine {
  category: string;
  description: string;
  quantity: number;
  unit: string | null;
  cost_per_unit: number;
  price_per_unit: number;
  markup_percent: number | null;
  labor_hours: number | null;
  billing_rate_per_hour: number | null;
  actual_cost_rate_per_hour: number | null;
}

export interface RowIssue {
  rowIndex: number;
  name: string;
  partsCost: number;
  rowTotal: number;
}

/** One project workbook, as read by the app's import code. */
export interface ParsedWorkbook {
  sheetId: string;
  fileName: string;
  modified: string;
  /** false when the workbook has no budget tab or could not be read */
  ok: boolean;
  error?: string;
  tab?: string | null;
  checkStatus?: 'matched' | 'mismatch' | 'no_sheet_total';
  sheetTotalCost?: number | null;
  sheetTotalContract?: number | null;
  /** what the database will store: each line rounded to cents, then added */
  linesCost?: number;
  linesPrice?: number;
  lines?: SyncLine[];
  /** priced rows on the sheet that are not part of the estimate (contingency, change orders, alternates) */
  leftOut?: number;
  rowIssues?: RowIssue[];
  unnamedRows?: number;
}

export interface JobInput {
  job: string;
  workbooks: ParsedWorkbook[];
}

export interface LoadPayload {
  job: string;
  sheet_id: string;
  tab: string | null;
  file_name: string;
  sheet_total_cost: number;
  sheet_total_contract: number;
  sheet_modified: string;
  lines: SyncLine[];
}

export type HeldReason =
  | 'sheet_does_not_add_up'
  | 'no_total_contract'
  | 'contract_differs'
  | 'more_than_one_workbook'
  | 'empty_estimate_in_app'
  | 'source_sheet_missing';

export type Decision =
  | { job: string; action: 'load'; payload: LoadPayload; notes: string[] }
  | { job: string; action: 'changed'; estimateNumber: string; estimateStatus: string; touched: boolean;
      loadedTotalCost: number | null; sheetTotalCostNow: number | null; sheetModifiedNow: string; sheetId: string }
  | { job: string; action: 'held'; reason: HeldReason; detail: string; sheetId?: string }
  | { job: string; action: 'waiting'; detail: string }
  | { job: string; action: 'none'; why: 'not_in_app' | 'not_won' | 'has_estimate' | 'unchanged' };

const money = (n: number | null | undefined) =>
  n == null ? 'none' : `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const hasDollars = (e: AppEstimate) => (e.total_cost ?? 0) > 0 || (e.total_amount ?? 0) > 0;
const hasLines = (w: ParsedWorkbook) => w.ok && (w.lines?.length ?? 0) > 0;

export function isWon(status: string): boolean {
  return (WON_STATUSES as readonly string[]).includes(status);
}

export function decideJob(project: AppProject | undefined, input: JobInput): Decision {
  const job = input.job;
  if (!project) return { job, action: 'none', why: 'not_in_app' };
  if (!isWon(project.status)) return { job, action: 'none', why: 'not_won' };

  // Already loaded from a sheet: never rewrite it. Say whether the sheet has moved on since.
  const sourced = project.estimates.find((e) => e.source_sheet_id);
  if (sourced) {
    const wb = input.workbooks.find((w) => w.sheetId === sourced.source_sheet_id);
    if (!wb) {
      return { job, action: 'held', reason: 'source_sheet_missing', sheetId: sourced.source_sheet_id ?? undefined,
        detail: `${sourced.number} was loaded from a sheet that is no longer in the job folder.` };
    }
    const loadedAt = sourced.source_sheet_modified_at ? Date.parse(sourced.source_sheet_modified_at) : 0;
    if (Date.parse(wb.modified) > loadedAt + 1000) {
      return { job, action: 'changed', estimateNumber: sourced.number, estimateStatus: sourced.status, touched: !!sourced.touched,
        loadedTotalCost: sourced.source_total_cost, sheetTotalCostNow: wb.sheetTotalCost ?? null,
        sheetModifiedNow: wb.modified, sheetId: wb.sheetId };
    }
    return { job, action: 'none', why: 'unchanged' };
  }

  const candidates = input.workbooks.filter(hasLines);

  if (project.estimates.length > 0) {
    // An estimate typed in by a person is theirs. A $0 shell with a priced sheet beside it is worth a look.
    if (project.estimates.some(hasDollars) || candidates.length === 0) return { job, action: 'none', why: 'has_estimate' };
    return { job, action: 'held', reason: 'empty_estimate_in_app', sheetId: candidates[0].sheetId,
      detail: `The app has a $0 estimate (${project.estimates.map((e) => e.number).join(', ')}) and the sheet has priced rows. A person decides which stands.` };
  }

  if (candidates.length === 0) {
    return { job, action: 'waiting', detail: input.workbooks.length === 0
      ? 'No project sheet in the job folder.'
      : 'The budget tab has no priced rows yet (or the workbook has no budget tab).' };
  }
  if (candidates.length > 1) {
    return { job, action: 'held', reason: 'more_than_one_workbook',
      detail: `${candidates.length} workbooks in the folder have a priced budget tab: ${candidates.map((c) => c.fileName).join('; ')}.` };
  }

  const w = candidates[0];
  if (w.checkStatus !== 'matched' || w.sheetTotalCost == null || Math.abs((w.linesCost ?? 0) - w.sheetTotalCost) > TOLERANCE) {
    const rows = (w.rowIssues ?? []).slice(0, 3)
      .map((r) => `row ${r.rowIndex} ${r.name}: Total cell ${money(r.rowTotal)}, parts add to ${money(r.partsCost)}`).join('; ');
    return { job, action: 'held', reason: 'sheet_does_not_add_up', sheetId: w.sheetId,
      detail: `Rows read add to ${money(w.linesCost)}, the sheet's Total Cost is ${money(w.sheetTotalCost)}.${rows ? ' Look at ' + rows + '.' : ''}` };
  }
  if (w.sheetTotalContract == null) {
    return { job, action: 'held', reason: 'no_total_contract', sheetId: w.sheetId, detail: 'The sheet has no Total Contract figure to check the prices against.' };
  }
  if (Math.abs((w.linesPrice ?? 0) - w.sheetTotalContract) > TOLERANCE) {
    return { job, action: 'held', reason: 'contract_differs', sheetId: w.sheetId,
      detail: `Cost matches, but the rows add to ${money(w.linesPrice)} at price and the sheet's Total Contract is ${money(w.sheetTotalContract)}.` };
  }

  const notes: string[] = [];
  if (w.unnamedRows) notes.push(`${w.unnamedRows} row${w.unnamedRows === 1 ? '' : 's'} with no description on the sheet`);
  if (w.leftOut) notes.push(`${w.leftOut} other priced row${w.leftOut === 1 ? '' : 's'} on the sheet (contingency, change order or alternate) not in the estimate`);
  return {
    job, action: 'load', notes,
    payload: {
      job, sheet_id: w.sheetId, tab: w.tab ?? null, file_name: w.fileName,
      sheet_total_cost: w.sheetTotalCost, sheet_total_contract: w.sheetTotalContract,
      sheet_modified: w.modified, lines: w.lines ?? [],
    },
  };
}

export interface Plan {
  load: Extract<Decision, { action: 'load' }>[];
  changed: Extract<Decision, { action: 'changed' }>[];
  held: Extract<Decision, { action: 'held' }>[];
  waiting: Extract<Decision, { action: 'waiting' }>[];
  counts: { jobs: number; wonInApp: number; load: number; changed: number; held: number; waiting: number; unchanged: number; hasEstimate: number };
}

export function decideAll(state: AppProject[], inputs: JobInput[]): Plan {
  const byNumber = new Map(state.map((p) => [p.project_number, p]));
  const plan: Plan = { load: [], changed: [], held: [], waiting: [],
    counts: { jobs: inputs.length, wonInApp: 0, load: 0, changed: 0, held: 0, waiting: 0, unchanged: 0, hasEstimate: 0 } };
  for (const input of inputs.slice().sort((a, b) => a.job.localeCompare(b.job))) {
    const project = byNumber.get(input.job);
    if (project && isWon(project.status)) plan.counts.wonInApp++;
    const d = decideJob(project, input);
    if (d.action === 'load') plan.load.push(d);
    else if (d.action === 'changed') plan.changed.push(d);
    else if (d.action === 'held') plan.held.push(d);
    else if (d.action === 'waiting') plan.waiting.push(d);
    else if (d.why === 'unchanged') plan.counts.unchanged++;
    else if (d.why === 'has_estimate') plan.counts.hasEstimate++;
  }
  plan.counts.load = plan.load.length;
  plan.counts.changed = plan.changed.length;
  plan.counts.held = plan.held.length;
  plan.counts.waiting = plan.waiting.length;
  return plan;
}

const sheetLink = (id?: string) => (id ? `https://docs.google.com/spreadsheets/d/${id}/edit` : '');

/** The day's report, in plain words. One file a day; the morning e-mail's card is cut from it. */
export function renderReport(plan: Plan, day: string, names: Record<string, string | null> = {}): string {
  const name = (job: string) => (names[job] ? `${job} ${names[job]}` : job);
  const out: string[] = [];
  const c = plan.counts;
  const needs = plan.changed.length + plan.held.length;
  out.push(`# Estimate sync, ${day}`);
  out.push('');
  out.push(needs === 0 && plan.load.length === 0
    ? `Nothing to do. ${c.unchanged} loaded estimates still match their sheets.`
    : `${plan.load.length} to load, ${plan.changed.length} sheet${plan.changed.length === 1 ? '' : 's'} changed since loading, ${plan.held.length} held for a person. ${c.unchanged} loaded estimates still match their sheets.`);
  out.push('');
  if (plan.load.length) {
    out.push('## Ready to load as drafts');
    for (const d of plan.load) {
      out.push(`- ${name(d.job)}: cost ${money(d.payload.sheet_total_cost)}, contract ${money(d.payload.sheet_total_contract)}, ${d.payload.lines.length} lines. [Sheet](${sheetLink(d.payload.sheet_id)})${d.notes.length ? ' Note: ' + d.notes.join('; ') + '.' : ''}`);
    }
    out.push('');
  }
  if (plan.changed.length) {
    out.push('## Sheet changed after the estimate was loaded');
    for (const d of plan.changed) {
      out.push(`- ${name(d.job)}: ${d.estimateNumber} (${d.estimateStatus}${d.touched ? ', edited in the app since' : ''}) was loaded at ${money(d.loadedTotalCost)}; the sheet now says ${money(d.sheetTotalCostNow)}. [Sheet](${sheetLink(d.sheetId)})`);
    }
    out.push('');
  }
  if (plan.held.length) {
    out.push('## Held for a person');
    for (const d of plan.held) out.push(`- ${name(d.job)}: ${d.detail}${d.sheetId ? ` [Sheet](${sheetLink(d.sheetId)})` : ''}`);
    out.push('');
  }
  if (plan.waiting.length) {
    out.push(`## Won jobs with no priced budget sheet yet (${plan.waiting.length})`);
    out.push(plan.waiting.map((d) => d.job).join(', '));
    out.push('');
  }
  return out.join('\n');
}
