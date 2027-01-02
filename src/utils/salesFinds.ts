/**
 * Finds (Rule 58): what the sales scout found, and a person's yes / no / later. The list and where
 * every find stands come from the database function sales_list_finds(); nothing here decides that a
 * find is waiting, ran out or looks like a client. These helpers only count, filter, order and word
 * what that function returned.
 */
import { formatLeadClosedReason, formatLeadStage } from '@/utils/leadLabels';
import { parseDueDate, toDueDateString } from '@/utils/leadAttention';

export type FindKind = 'bid' | 'signal' | 'social';
/** waiting · later (a person said later, the date has not come) · yes · no · ran_out (due date passed, no answer) */
export type FindState = 'waiting' | 'later' | 'yes' | 'no' | 'ran_out';
export type NoReason =
  | 'not_our_work' | 'too_small' | 'too_big' | 'too_far' | 'too_late'
  | 'cant_bid' | 'not_this_owner' | 'already_on_it' | 'other';

export interface FindLead {
  id: string;
  name: string;
  stage: string;
  closed_reason: string | null;
  deleted: boolean;
  last_contact_at: string | null;
  next_step: string | null;
  next_step_due: string | null;
  jobs: { id: string; number: string; name: string | null; status: string }[];
}

export interface SalesFind {
  id: number;
  found_on: string;
  kind: FindKind;
  source: string;
  source_url: string | null;
  title: string;
  owner: string | null;
  location: string | null;
  scope: string | null;
  /** as the public source stated it; never RCG's price */
  value_text: string | null;
  due_on: string | null;
  prebid_on: string | null;
  docs_how: string | null;
  why: string;
  score: number;
  first_move: string | null;
  created_by: string;
  updated_at: string;
  state: FindState;
  /** days until the due date (negative once it has passed); null when the find has no date */
  days_left: number | null;
  age_days: number;
  feedback: 'yes' | 'no' | 'later' | null;
  feedback_at: string | null;
  feedback_written_by: string | null;
  feedback_by_name: string | null;
  no_reason: NoReason | null;
  feedback_note: string | null;
  later_until: string | null;
  /** the scout changed the facts (a new due date, a new score) after the answer */
  changed_since_answer: boolean;
  /** a client whose whole name is in the owner or the title: a likeness, for a person to confirm */
  client: { id: string; name: string } | null;
  /** the lead a yes made, with where it stands now */
  lead: FindLead | null;
}

export interface SalesFinds {
  as_of: string;
  /** today in Eastern time, as the database sees it */
  today: string;
  no_reasons: NoReason[];
  /** a no or a ran-out find older than 90 days is left out of the list; this is how many */
  older_left_out: number;
  finds: SalesFind[];
}

export const KIND_LABELS: Record<FindKind, string> = { bid: 'Bid', signal: 'Signal', social: 'Social' };
export const KIND_HINTS: Record<FindKind, string> = {
  bid: 'An open request for bids or proposals',
  signal: 'An early sign that work is coming: a permit, a news story, a board vote',
  social: 'A post on LinkedIn or Facebook',
};

export const NO_REASON_LABELS: Record<NoReason, string> = {
  not_our_work: 'Not our work',
  too_small: 'Too small',
  too_big: 'Too big',
  too_far: 'Too far',
  too_late: 'Too late',
  cant_bid: "Can't bid it",
  not_this_owner: 'Not this owner',
  already_on_it: 'Already on it',
  other: 'Other',
};
/** The order the chips are shown in. Falls back to this when the database sent no list. */
export const NO_REASONS = Object.keys(NO_REASON_LABELS) as NoReason[];

export const STATE_LABELS: Record<FindState, string> = {
  waiting: 'Waiting',
  later: 'Later',
  yes: 'Yes',
  no: 'No',
  ran_out: 'Ran out',
};

/** The lead source a yes gives the lead. The database applies the same rule when none is sent. */
export const leadSourceForKind = (kind: FindKind): 'bid_board' | 'social' | 'outreach' =>
  kind === 'bid' ? 'bid_board' : kind === 'social' ? 'social' : 'outreach';

/**
 * The find a lead came from, read off the lead's source detail ("Find #96 · Bid Banana", written by
 * the yes). No request: a lead made any other way has no such detail and gets no link.
 */
export const findIdFromLeadSource = (sourceDetail: string | null | undefined): number | null => {
  const m = /^Find #(\d+)\b/.exec(sourceDetail?.trim() ?? '');
  return m ? Number(m[1]) : null;
};

/** "4.5", "3": one decimal only when there is one. */
export const scoreText = (score: number): string => (Number.isInteger(score) ? String(score) : score.toFixed(1));

const shortDay = (iso: string | null | undefined): string => {
  const d = parseDueDate(iso ?? null);
  return d ? d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '';
};
export const longDay = (iso: string | null | undefined): string => {
  const d = parseDueDate(iso ?? null) ?? (iso ? new Date(iso) : null);
  return d && !Number.isNaN(d.getTime())
    ? d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
    : '';
};

/** "Due Jan 7 · 9 days", "Due today", "Was due Dec 14". Null for a find with no date. */
export const dueText = (find: Pick<SalesFind, 'due_on' | 'days_left'>): string | null => {
  if (!find.due_on || find.days_left === null || find.days_left === undefined) return null;
  const n = find.days_left;
  if (n < 0) return `Was due ${shortDay(find.due_on)}`;
  if (n === 0) return 'Due today';
  if (n === 1) return 'Due tomorrow';
  return `Due ${shortDay(find.due_on)} · ${n} days`;
};

/** How close the date is: drives the colour of the due mark, nothing else. */
export const dueTone = (find: Pick<SalesFind, 'days_left'>): 'past' | 'soon' | 'ahead' | null => {
  if (find.days_left === null || find.days_left === undefined) return null;
  if (find.days_left < 0) return 'past';
  return find.days_left <= 7 ? 'soon' : 'ahead';
};

/** "Found 12 days ago", "Found today". */
export const foundText = (find: Pick<SalesFind, 'age_days'>): string =>
  find.age_days <= 0 ? 'Found today' : find.age_days === 1 ? 'Found yesterday' : `Found ${find.age_days} days ago`;

/** Where a yes went: "Lead · Talking", "Lead closed · Went cold", "Job 225-231". Null when there is no lead. */
export const outcomeText = (find: Pick<SalesFind, 'lead'>): string | null => {
  const lead = find.lead;
  if (!lead) return null;
  if (lead.jobs.length > 0) return `Job ${lead.jobs.map((j) => j.number).join(', ')}`;
  if (lead.deleted) return 'Lead removed';
  if (lead.stage === 'closed') {
    const why = formatLeadClosedReason(lead.closed_reason);
    return why ? `Lead closed · ${why}` : 'Lead closed';
  }
  return `Lead · ${formatLeadStage(lead.stage)}`;
};

/** The answer in a few words, for a row: "No · Too small", "Later · back Jan 12", "Ran out · was due Dec 14". */
export const answerText = (find: SalesFind): string => {
  switch (find.state) {
    case 'yes': return outcomeText(find) ?? 'Yes';
    case 'no': return `No · ${find.no_reason ? NO_REASON_LABELS[find.no_reason] ?? find.no_reason : 'no reason'}`;
    case 'later': return `Later · back ${shortDay(find.later_until)}`;
    case 'ran_out': return `Ran out · was due ${shortDay(find.due_on)}`;
    default: return 'Waiting';
  }
};

// ── Counting, filtering, ordering ────────────────────────────────────────────────────────────────

export type FindView = 'waiting' | 'dated' | 'strong' | 'under3' | 'answered';
export type FindSort = 'due' | 'score' | 'newest' | 'oldest';

export interface FindFilters {
  searchText: string;
  kind: string[];
  source: string[];
  /** only used on the answered view */
  answer: string[];
}
export const DEFAULT_FIND_FILTERS: FindFilters = { searchText: '', kind: [], source: [], answer: [] };

/** The line between "3 and up" and "under 3" is the scout's own: the daily list carries 3 and up. */
export const STRONG_SCORE = 3;

export interface FindCounts {
  /** every find with no answer that has not run out */
  waiting: number;
  /** waiting, with a due date */
  dated: number;
  /** waiting, scored 3 or more */
  strong: number;
  /** waiting, scored under 3 */
  under3: number;
  later: number;
  yes: number;
  no: number;
  ranOut: number;
  /** later + yes + no + ran out */
  answered: number;
}

export const summarizeFinds = (finds: SalesFind[] | null | undefined): FindCounts => {
  const c: FindCounts = { waiting: 0, dated: 0, strong: 0, under3: 0, later: 0, yes: 0, no: 0, ranOut: 0, answered: 0 };
  for (const f of finds ?? []) {
    if (f.state === 'waiting') {
      c.waiting += 1;
      if (f.due_on) c.dated += 1;
      if (f.score >= STRONG_SCORE) c.strong += 1; else c.under3 += 1;
    } else {
      if (f.state === 'later') c.later += 1;
      else if (f.state === 'yes') c.yes += 1;
      else if (f.state === 'no') c.no += 1;
      else c.ranOut += 1;
      c.answered += 1;
    }
  }
  return c;
};

const inView = (f: SalesFind, view: FindView): boolean => {
  switch (view) {
    case 'waiting': return f.state === 'waiting';
    case 'dated': return f.state === 'waiting' && !!f.due_on;
    case 'strong': return f.state === 'waiting' && f.score >= STRONG_SCORE;
    case 'under3': return f.state === 'waiting' && f.score < STRONG_SCORE;
    case 'answered': return f.state !== 'waiting';
  }
};

const matchesSearch = (f: SalesFind, text: string): boolean => {
  const q = text.trim().toLowerCase();
  if (!q) return true;
  const id = q.replace(/^#/, '');
  if (/^\d+$/.test(id) && String(f.id) === id) return true;
  return [f.title, f.owner, f.location, f.scope, f.source, f.why, f.lead?.name]
    .some((v) => (v ?? '').toLowerCase().includes(q));
};

const byDue = (a: SalesFind, b: SalesFind): number => {
  // a find with a date before one without; the nearest date first
  if (a.due_on && b.due_on) { if (a.due_on !== b.due_on) return a.due_on < b.due_on ? -1 : 1; }
  else if (a.due_on) return -1;
  else if (b.due_on) return 1;
  return b.score - a.score || (a.found_on < b.found_on ? 1 : a.found_on > b.found_on ? -1 : 0) || b.id - a.id;
};
const answeredAt = (f: SalesFind): string => f.feedback_at ?? f.due_on ?? f.found_on;

/**
 * The rows for one view. The resting order ("due"): on the waiting views, dated finds by due date,
 * then score, then newest; on the answered view, the most recently answered first.
 */
export const filterFinds = (
  finds: SalesFind[] | null | undefined,
  view: FindView,
  filters: FindFilters,
  sort: FindSort,
): SalesFind[] => {
  const rows = (finds ?? []).filter((f) =>
    inView(f, view)
    && matchesSearch(f, filters.searchText)
    && (filters.kind.length === 0 || filters.kind.includes(f.kind))
    && (filters.source.length === 0 || filters.source.includes(f.source))
    && (view !== 'answered' || filters.answer.length === 0 || filters.answer.includes(f.state)));
  const sorted = [...rows];
  if (sort === 'score') sorted.sort((a, b) => b.score - a.score || byDue(a, b));
  else if (sort === 'newest') sorted.sort((a, b) => (a.found_on < b.found_on ? 1 : a.found_on > b.found_on ? -1 : b.id - a.id));
  else if (sort === 'oldest') sorted.sort((a, b) => (a.found_on < b.found_on ? -1 : a.found_on > b.found_on ? 1 : a.id - b.id));
  else if (view === 'answered') sorted.sort((a, b) => (answeredAt(a) < answeredAt(b) ? 1 : answeredAt(a) > answeredAt(b) ? -1 : b.id - a.id));
  else sorted.sort(byDue);
  return sorted;
};

export const distinctSources = (finds: SalesFind[] | null | undefined): string[] =>
  Array.from(new Set((finds ?? []).map((f) => f.source).filter(Boolean))).sort((a, b) => a.localeCompare(b));

/** The find to open after this one is answered: the one below it in the list, else the one above. */
export const nextFindId = (rows: SalesFind[], currentId: number): number | null => {
  const i = rows.findIndex((f) => f.id === currentId);
  if (i === -1) return rows[0]?.id ?? null;
  return rows[i + 1]?.id ?? rows[i - 1]?.id ?? null;
};

// ── Dates for "later" ────────────────────────────────────────────────────────────────────────────

/** A date `days` after `fromIso` (YYYY-MM-DD in, YYYY-MM-DD out; no time zone involved). */
export const addDays = (fromIso: string, days: number): string => {
  const d = parseDueDate(fromIso) ?? new Date();
  d.setDate(d.getDate() + days);
  return toDueDateString(d);
};

export const laterChoices = (todayIso: string): { label: string; date: string }[] => [
  { label: '1 week', date: addDays(todayIso, 7) },
  { label: '2 weeks', date: addDays(todayIso, 14) },
  { label: '1 month', date: addDays(todayIso, 30) },
];

/** What a yes sends for the lead. Only the due date is required; the database fills the rest. */
export interface YesLeadInput {
  name: string;
  nextStep: string;
  nextStepDue: string;
  clientId: string | null;
}

export type FindAnswer =
  | { answer: 'no'; reason: NoReason; note: string }
  | { answer: 'later'; until: string; note: string }
  | { answer: 'yes'; lead: YesLeadInput; note: string }
  | { answer: 'clear' };

/** Why an answer cannot be saved yet, in words for the form; null when it can. Mirrors the database's checks. */
export const answerProblem = (input: FindAnswer, todayIso: string): string | null => {
  if (input.answer === 'no') {
    if (!input.reason) return 'Pick a reason.';
    if (input.reason === 'other' && !input.note.trim()) return 'Say in a few words why.';
    return null;
  }
  if (input.answer === 'later') {
    if (!input.until) return 'Pick the date it comes back.';
    if (input.until <= todayIso) return 'Pick a date after today.';
    return null;
  }
  if (input.answer === 'yes') {
    if (!input.lead.name.trim()) return 'Give the lead a name.';
    if (!input.lead.nextStepDue) return 'Pick a date for the next step.';
    return null;
  }
  return null;
};

/**
 * The find as it reads right after an answer was saved, so the list moves at once; the reload that
 * follows brings the database's own version. `leadId` is the lead a yes made.
 */
export const applyAnswer = (find: SalesFind, input: FindAnswer, nowIso: string, leadId?: string): SalesFind => {
  if (input.answer === 'clear') {
    const ranOut = find.days_left !== null && find.days_left < 0;
    return {
      ...find, state: ranOut ? 'ran_out' : 'waiting', feedback: null, feedback_at: null, feedback_by_name: null,
      feedback_written_by: null, no_reason: null, feedback_note: null, later_until: null, lead: null, changed_since_answer: false,
    };
  }
  const base = { ...find, feedback_at: nowIso, feedback_written_by: 'app', changed_since_answer: false, feedback_note: input.note.trim() || null };
  if (input.answer === 'no') return { ...base, state: 'no', feedback: 'no', no_reason: input.reason, later_until: null, lead: null };
  if (input.answer === 'later') return { ...base, state: 'later', feedback: 'later', later_until: input.until, no_reason: null, lead: null };
  return {
    ...base, state: 'yes', feedback: 'yes', no_reason: null, later_until: null,
    lead: {
      id: leadId ?? '', name: input.lead.name.trim(), stage: 'new', closed_reason: null, deleted: false,
      last_contact_at: null, next_step: input.lead.nextStep.trim() || null, next_step_due: input.lead.nextStepDue, jobs: [],
    },
  };
};
