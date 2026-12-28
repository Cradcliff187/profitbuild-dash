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
 *
 * Added the same day, 1:30 PM ("You got to make sure that the estimate actually got sent ... It
 * could be Tony's email, it could be Chris's email"): no proof that the proposal went out, no load.
 * Proof = a sent message from an RCG mailbox, to someone outside RCG, carrying a PDF named with the
 * job number that says Proposal or Estimate. isProofOfSend() here and estimate_sync_valid_sends()
 * in the database are the same rule; keep them in step. proofCases.ts is the one list of examples
 * both are checked against.
 *
 * Changed Dec 28 2026 (Chris, Dec 27: "one record of when it went out ... including jobs with no
 * lead and jobs not won yet"): a send is recorded for ANY job the app has, won or not (plan.sends,
 * written by estimate_sends_record). Loading an estimate is still for won jobs only. Sends are
 * compared by message, not by count. And the rule takes RCG's name for a revised proposal,
 * "... - Revised 12_4_2026.pdf" (the word Revised followed by a date), which it missed on 225-202.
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
  /** rows in estimate_sends: proof on file that this estimate went out */
  sends?: number;
}

/** One sent message that carried a proposal (file names and headers only; never a body). */
export interface SentProof {
  job: string;
  /** the RCG mailbox it left from */
  by: string;
  sent_at: string;
  subject: string;
  to: string[];
  cc: string[];
  /** the attachment's file name, e.g. "225-210 UC Health EAP - Proposal.pdf" */
  file: string;
  gmail_id: string;
  message_id?: string;
}

/** One row of estimate_sends as the app reports it: which message, from which mailbox, which file. */
export interface SendOnFile {
  by: string;
  gmail_id: string | null;
  file: string | null;
  /** a person set this send aside in the app: it stays on record but is not the estimate (Rule 56) */
  set_aside?: boolean;
}

export interface AppProject {
  project_number: string;
  project_id: string;
  name: string | null;
  status: string;
  estimates: AppEstimate[];
  /** every send on record for the job, whatever its status (absent from an older database) */
  sends_on_file?: SendOnFile[];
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
  /** sent proposals found for this job number in the RCG mailboxes that were read */
  sends?: SentProof[];
  /** a job number seen only in the mail (no folder was read): its sends are recorded, nothing else is decided */
  sendsOnly?: boolean;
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
  /** proof the proposal went out; the database refuses the load without it */
  sent: SentProof[];
}

/** What estimate_sends_record() takes: the job and the sends that are not on record yet. */
export interface SendsPayload {
  job: string;
  sent: SentProof[];
}

export type HeldReason =
  | 'sheet_does_not_add_up'
  | 'no_total_contract'
  | 'contract_differs'
  | 'more_than_one_workbook'
  | 'empty_estimate_in_app'
  | 'source_sheet_missing'
  | 'not_sent';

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

const RCG_MAILBOX = /^[^@\s]+@(radcliffcg\.com|radcliffconstructiongroup\.com)$/i;
const OWN_DOMAIN = /@(radcliffcg\.com|radcliffconstructiongroup\.com|teamradcliff\.com)$/i;
/** Staff's personal mail: a proposal sent only to these did not go to a customer. */
const OWN_ADDRESSES = new Set(['matt.s.radcliff@gmail.com', 'chris.l.radcliff@gmail.com']);
const ADDRESS = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export function outsideAddresses(s: Pick<SentProof, 'to' | 'cc'>): string[] {
  return [...(s.to ?? []), ...(s.cc ?? [])]
    .map((a) => String(a).trim().toLowerCase())
    .filter((a) => ADDRESS.test(a) && !OWN_DOMAIN.test(a) && !OWN_ADDRESSES.has(a));
}

/**
 * What the file name must say after the job number: Proposal, Estimate, or Revised followed by a
 * date ("225-202 UC Emil Frank 3rd Floor - Revised 12_4_2026.pdf"). The same words as the database.
 */
const FILE_SAYS = '(proposal|estimate|revised\\s+\\d)';

/** The one definition of "this estimate was sent" (mirrors estimate_sync_valid_sends in the database). */
export function isProofOfSend(job: string, s: SentProof, now: number = Date.now()): boolean {
  if (!/^\d{3}-\d{3}$/.test(job) || !s || s.job !== job) return false;
  if (!new RegExp(`^\\s*${job}\\b.*${FILE_SAYS}.*\\.pdf\\s*$`, 'i').test(String(s.file ?? ''))) return false;
  if (!RCG_MAILBOX.test(String(s.by ?? '').trim())) return false;
  if (!String(s.gmail_id ?? '').trim()) return false;
  const at = Date.parse(s.sent_at);
  if (!Number.isFinite(at) || at > now + 24 * 3600 * 1000) return false;
  return outsideAddresses(s).length > 0;
}

export function proofsFor(job: string, sends: SentProof[] | undefined, now?: number): SentProof[] {
  return (sends ?? []).filter((s) => isProofOfSend(job, s, now)).sort((a, b) => Date.parse(a.sent_at) - Date.parse(b.sent_at));
}

const messageKey = (by: string, gmailId: string | null | undefined) => `${String(by ?? '').toLowerCase()}|${gmailId ?? ''}`;

/**
 * Proof for a job, less any MESSAGE a person has set aside in the app (the wrong job's file, not the
 * estimate). The message stays on record, so it is never recorded again; it just stops counting.
 * The database applies the same test in estimate_sync_load.
 */
export function liveProofsFor(project: AppProject | undefined, job: string, sends: SentProof[] | undefined, now?: number): SentProof[] {
  const proofs = proofsFor(job, sends, now);
  const aside = new Set((project?.sends_on_file ?? []).filter((s) => s.set_aside && s.gmail_id).map((s) => messageKey(s.by, s.gmail_id)));
  return aside.size ? proofs.filter((s) => !aside.has(messageKey(s.by, s.gmail_id))) : proofs;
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
    // Budget sheets are edited all the time (expenses and hours are logged on the same tab), so a newer
    // modified time alone means nothing. "Changed" = the estimate part of the sheet now says something else.
    const loadedAt = sourced.source_sheet_modified_at ? Date.parse(sourced.source_sheet_modified_at) : 0;
    const costMoved = wb.sheetTotalCost == null || sourced.source_total_cost == null
      || Math.abs(wb.sheetTotalCost - sourced.source_total_cost) > TOLERANCE;
    const noLongerAddsUp = wb.ok && wb.checkStatus !== 'matched';
    if (Date.parse(wb.modified) > loadedAt + 1000 && (!wb.ok || costMoved || noLongerAddsUp)) {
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

  // Was it sent? No proof the proposal went out to someone outside RCG, no load.
  const sent = liveProofsFor(project, job, input.sends);
  if (sent.length === 0) {
    return { job, action: 'held', reason: 'not_sent', sheetId: w.sheetId,
      detail: 'The sheet adds up, but no sent proposal was found for this job number (a PDF named with the job number, from an RCG mailbox, to someone outside RCG).' };
  }

  const notes: string[] = [];
  if (w.unnamedRows) notes.push(`${w.unnamedRows} row${w.unnamedRows === 1 ? '' : 's'} with no description on the sheet`);
  if (w.leftOut) notes.push(`${w.leftOut} other priced row${w.leftOut === 1 ? '' : 's'} on the sheet (contingency, change order or alternate) not in the estimate`);
  return {
    job, action: 'load', notes,
    payload: {
      job, sheet_id: w.sheetId, tab: w.tab ?? null, file_name: w.fileName,
      sheet_total_cost: w.sheetTotalCost, sheet_total_contract: w.sheetTotalContract,
      sheet_modified: w.modified, lines: w.lines ?? [], sent,
    },
  };
}

export type SendsDecision = {
  job: string;
  /** the job's status in the app when the plan was made ("estimating", "approved", ...) */
  status: string;
  payload: SendsPayload;
};

/** One message from one mailbox carrying one file: the same key the database keeps a send under. */
const sendKey = (by: unknown, gmailId: unknown, file: unknown) =>
  `${String(by ?? '').trim().toLowerCase()}|${String(gmailId ?? '').trim()}|${String(file ?? '').trim()}`;

/**
 * Sends found in the mail that the app does not have on record yet, for ANY job it has: one at
 * Estimating as much as one that was won. Compared message by message, never by count.
 */
export function decideSends(project: AppProject | undefined, input: JobInput, now?: number): SendsDecision | null {
  if (!project) return null;
  const onFile = new Set((project.sends_on_file ?? []).map((s) => sendKey(s.by, s.gmail_id, s.file)));
  const fresh = proofsFor(input.job, input.sends, now).filter((s) => !onFile.has(sendKey(s.by, s.gmail_id, s.file)));
  if (fresh.length === 0) return null;
  return { job: input.job, status: project.status, payload: { job: input.job, sent: fresh } };
}

export type NoProofDecision = { job: string; estimateNumber: string; estimateStatus: string; sheetId: string };

/** An estimate ALREADY loaded from its sheet with no proof anywhere that it went out: listed for a person. */
export function decideNoProof(project: AppProject | undefined, input: JobInput, now?: number): NoProofDecision | null {
  if (!project) return null;
  const sourced = project.estimates.find((e) => e.source_sheet_id);
  if (!sourced || !sourced.source_sheet_id) return null;
  const onFile = project.sends_on_file ? project.sends_on_file.filter((s) => !s.set_aside).length : sourced.sends ?? 0;
  if (onFile > 0 || liveProofsFor(project, input.job, input.sends, now).length > 0) return null;
  return { job: input.job, estimateNumber: sourced.number, estimateStatus: sourced.status, sheetId: sourced.source_sheet_id };
}

/** A job number on a sent proposal that the app has no project for (a new job not in yet, or a mistyped number). */
export interface NotInApp {
  job: string;
  files: string[];
  latest: string;
}

export interface Plan {
  load: Extract<Decision, { action: 'load' }>[];
  changed: Extract<Decision, { action: 'changed' }>[];
  held: Extract<Decision, { action: 'held' }>[];
  waiting: Extract<Decision, { action: 'waiting' }>[];
  /** sends to put on record, per job, whatever the job's status (estimate_sends_record) */
  sends: SendsDecision[];
  /** estimates loaded from a sheet with no proof anywhere that they were sent */
  noProof: NoProofDecision[];
  /** sent proposals whose job number the app has no project for: nothing is recorded, a person looks */
  notInApp: NotInApp[];
  counts: { jobs: number; wonInApp: number; load: number; changed: number; held: number; waiting: number; unchanged: number; hasEstimate: number;
    newSends: number };
}

export function decideAll(state: AppProject[], inputs: JobInput[], now?: number): Plan {
  const byNumber = new Map(state.map((p) => [p.project_number, p]));
  const plan: Plan = { load: [], changed: [], held: [], waiting: [], sends: [], noProof: [], notInApp: [],
    counts: { jobs: 0, wonInApp: 0, load: 0, changed: 0, held: 0, waiting: 0, unchanged: 0, hasEstimate: 0, newSends: 0 } };
  for (const input of inputs.slice().sort((a, b) => a.job.localeCompare(b.job))) {
    const project = byNumber.get(input.job);
    // Sends are recorded for every job the app has. Nothing else here depends on them being recorded.
    const sends = decideSends(project, input, now);
    if (sends) plan.sends.push(sends);
    if (!project) {
      const proofs = proofsFor(input.job, input.sends, now);
      if (proofs.length) plan.notInApp.push({ job: input.job, files: [...new Set(proofs.map((s) => s.file))], latest: proofs[proofs.length - 1].sent_at });
    }
    if (input.sendsOnly) continue;
    plan.counts.jobs++;
    if (project && isWon(project.status)) plan.counts.wonInApp++;
    const d = decideJob(project, input);
    if (d.action === 'load') plan.load.push(d);
    else if (d.action === 'changed') plan.changed.push(d);
    else if (d.action === 'held') plan.held.push(d);
    else if (d.action === 'waiting') plan.waiting.push(d);
    else if (d.why === 'unchanged') plan.counts.unchanged++;
    else if (d.why === 'has_estimate') plan.counts.hasEstimate++;
    const noProof = decideNoProof(project, input, now);
    if (noProof) plan.noProof.push(noProof);
  }
  plan.counts.load = plan.load.length;
  plan.counts.changed = plan.changed.length;
  plan.counts.held = plan.held.length;
  plan.counts.waiting = plan.waiting.length;
  plan.counts.newSends = plan.sends.reduce((n, d) => n + messageCount(d.payload.sent), 0);
  return plan;
}

/** Sends are counted as messages: two proposal files in one e-mail are one send. */
export function messageCount(sent: SentProof[]): number {
  return new Set(sent.map((s) => `${String(s.by).trim().toLowerCase()}|${String(s.gmail_id).trim()}`)).size;
}

const sheetLink = (id?: string) => (id ? `https://docs.google.com/spreadsheets/d/${id}/edit` : '');

/** The day's report, in plain words. One file a day; the morning e-mail's card is cut from it. */
export function renderReport(plan: Plan, day: string, names: Record<string, string | null> = {}): string {
  const name = (job: string) => (names[job] ? `${job} ${names[job]}` : job);
  const out: string[] = [];
  const c = plan.counts;
  const needs = plan.changed.length + plan.held.length + plan.noProof.length;
  // A proposal whose job number the app does not have is worth a line for six weeks, not for ever.
  const dayEnd = Date.parse(`${day}T23:59:59Z`);
  const notInApp = plan.notInApp.filter((d) => !Number.isFinite(dayEnd) || dayEnd - Date.parse(d.latest) < 45 * 24 * 3600 * 1000);
  const who = (addr: string) => addr.split('@')[0].replace(/^./, (ch) => ch.toUpperCase());
  const when = (iso: string) => new Date(iso).toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', year: 'numeric' });
  // The newest send is the estimate the customer has now; the count says how many times it went.
  const sentLine = (sent: SentProof[]) => {
    const last = sent[sent.length - 1];
    const n = messageCount(sent);
    return `Sent ${when(last.sent_at)} by ${who(last.by)} to ${outsideAddresses(last).join(', ')} ("${last.file}")${n > 1 ? `, the latest of ${n} sends` : ''}.`;
  };
  out.push(`# Estimate sync, ${day}`);
  out.push('');
  out.push(needs === 0 && plan.load.length === 0 && plan.sends.length === 0 && notInApp.length === 0
    ? `Nothing to do. ${c.unchanged} loaded estimates still match their sheets.`
    : `${plan.load.length} to load, ${plan.changed.length} sheet${plan.changed.length === 1 ? '' : 's'} changed since loading, ${plan.held.length} held for a person${plan.noProof.length ? `, ${plan.noProof.length} in the app with no proof of sending` : ''}${plan.sends.length ? `, ${c.newSends} sent proposal${c.newSends === 1 ? '' : 's'} put on record` : ''}. ${c.unchanged} loaded estimates still match their sheets.`);
  out.push('');
  if (plan.sends.length) {
    const LIST = 25;
    out.push(`## Proposals sent that were not on record yet (${c.newSends} send${c.newSends === 1 ? '' : 's'} on ${plan.sends.length} job${plan.sends.length === 1 ? '' : 's'})`);
    out.push('Found in Sent mail and put on the job\'s record. Nothing else changes: no status, no next step.');
    for (const d of plan.sends.slice(0, LIST)) out.push(`- ${name(d.job)} (${d.status.replace(/_/g, ' ')}): ${sentLine(d.payload.sent)}`);
    if (plan.sends.length > LIST) out.push(`- and ${plan.sends.length - LIST} more job${plan.sends.length - LIST === 1 ? '' : 's'}: ${plan.sends.slice(LIST).map((d) => d.job).join(', ')}`);
    out.push('');
  }
  if (notInApp.length) {
    out.push(`## Sent proposals with a job number the app does not have (${notInApp.length})`);
    out.push('Not recorded. Either the job is not in the app yet (it is recorded once it is), or the number on the file is wrong.');
    for (const d of notInApp.slice(0, 25)) out.push(`- ${d.job}: "${d.files[d.files.length - 1]}", last sent ${when(d.latest)}`);
    if (notInApp.length > 25) out.push(`- and ${notInApp.length - 25} more: ${notInApp.slice(25).map((d) => d.job).join(', ')}`);
    out.push('');
  }
  if (plan.load.length) {
    out.push('## Ready to load as drafts');
    for (const d of plan.load) {
      out.push(`- ${name(d.job)}: cost ${money(d.payload.sheet_total_cost)}, contract ${money(d.payload.sheet_total_contract)}, ${d.payload.lines.length} lines. [Sheet](${sheetLink(d.payload.sheet_id)})${d.notes.length ? ' Note: ' + d.notes.join('; ') + '.' : ''} ${sentLine(d.payload.sent)}`);
    }
    out.push('');
  }
  if (plan.noProof.length) {
    out.push('## In the app, but no proof the estimate was sent');
    out.push('Loaded from the sheet, and no sent proposal with the job number was found in the mailboxes read. A person decides: find the send, or take the draft out.');
    for (const d of plan.noProof) out.push(`- ${name(d.job)}: ${d.estimateNumber} (${d.estimateStatus}). [Sheet](${sheetLink(d.sheetId)})`);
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
