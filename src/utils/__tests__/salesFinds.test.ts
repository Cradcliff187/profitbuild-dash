import { describe, it, expect } from 'vitest';
import {
  DEFAULT_FIND_FILTERS, addDays, answerProblem, answerText, applyAnswer, distinctSources, dueText, dueTone, filterFinds,
  findIdFromLeadSource, foundText, laterChoices, leadSourceForKind, nextFindId, outcomeText, scoreText, summarizeFinds,
  type FindLead, type SalesFind,
} from '../salesFinds';

// Shaped like what sales_list_finds() returned for the real table on Dec 29 2026.
const find = (over: Partial<SalesFind> = {}): SalesFind => ({
  id: 96, found_on: '2026-12-22', kind: 'bid', source: 'Bid Banana', source_url: 'https://example.org/bid/96',
  title: 'Kenton County Schools: restroom renovation', owner: 'Kenton County Schools', location: 'Fort Wright, KY',
  scope: 'Renovate four restrooms', value_text: 'not stated', due_on: '2027-01-08', prebid_on: null, docs_how: 'Free download',
  why: 'Interior renovation in an occupied school, inside the area', score: 4, first_move: 'Download the documents',
  created_by: 'scout', updated_at: '2026-12-22T10:08:00.000Z', state: 'waiting', days_left: 10, age_days: 7,
  feedback: null, feedback_at: null, feedback_written_by: null, feedback_by_name: null, no_reason: null, feedback_note: null,
  later_until: null, changed_since_answer: false, client: null, lead: null, ...over,
});
const lead = (over: Partial<FindLead> = {}): FindLead => ({
  id: 'lead-1', name: 'Kenton County Schools: restroom renovation', stage: 'new', closed_reason: null, deleted: false,
  last_contact_at: null, next_step: 'Make the first move', next_step_due: '2026-12-30', jobs: [], ...over,
});

const undated = (id: number, score: number, found_on: string, over: Partial<SalesFind> = {}) =>
  find({
    id, score, found_on, due_on: null, days_left: null, kind: 'signal', source: 'Cincinnati permits',
    title: `Office alteration, permit ${id}`, owner: 'not stated', location: 'Cincinnati, OH', scope: 'Interior alteration',
    why: 'A commercial alteration permit, early', ...over,
  });

describe('finds: the counts on the tiles', () => {
  const finds = [
    find(),                                                                          // waiting, dated, 4
    undated(83, 3, '2026-12-01'),                                                    // waiting, 3
    undated(84, 2.5, '2026-12-02'),                                                  // waiting, under 3
    undated(85, 2, '2026-12-03'),                                                    // waiting, under 3
    find({ id: 12, state: 'ran_out', due_on: '2026-12-14', days_left: -15 }),        // ran out
    undated(40, 3.5, '2026-11-20', { state: 'no', feedback: 'no', no_reason: 'too_small', feedback_at: '2026-12-29T15:00:00.000Z' }),
    undated(41, 3.5, '2026-11-21', { state: 'later', feedback: 'later', later_until: '2027-01-12', feedback_at: '2026-12-29T15:01:00.000Z' }),
    undated(42, 4.5, '2026-11-22', { state: 'yes', feedback: 'yes', lead: lead(), feedback_at: '2026-12-29T15:02:00.000Z' }),
  ];

  it('counts finds, never dollars; a find scored exactly 3 is "3 and up"', () => {
    expect(summarizeFinds(finds)).toEqual({ waiting: 4, dated: 1, strong: 2, under3: 2, later: 1, yes: 1, no: 1, ranOut: 1, answered: 4 });
    expect(summarizeFinds(undefined)).toEqual({ waiting: 0, dated: 0, strong: 0, under3: 0, later: 0, yes: 0, no: 0, ranOut: 0, answered: 0 });
  });

  it('the page rests on every find that is waiting, whatever its score', () => {
    const rows = filterFinds(finds, 'waiting', DEFAULT_FIND_FILTERS, 'due');
    expect(rows.map((f) => f.id)).toEqual([96, 83, 84, 85]);          // the dated one first, then score, high to low
    expect(rows.some((f) => f.score < 3)).toBe(true);
  });

  it('a find that ran out, or has an answer, is not on the waiting views', () => {
    for (const view of ['waiting', 'dated', 'strong', 'under3'] as const) {
      expect(filterFinds(finds, view, DEFAULT_FIND_FILTERS, 'due').every((f) => f.state === 'waiting')).toBe(true);
    }
    expect(filterFinds(finds, 'dated', DEFAULT_FIND_FILTERS, 'due').map((f) => f.id)).toEqual([96]);
    expect(filterFinds(finds, 'under3', DEFAULT_FIND_FILTERS, 'due').map((f) => f.id)).toEqual([84, 85]);
  });

  it('the answered view lists the most recently answered first, and can be narrowed to one answer', () => {
    expect(filterFinds(finds, 'answered', DEFAULT_FIND_FILTERS, 'due').map((f) => f.id)).toEqual([42, 41, 40, 12]);
    expect(filterFinds(finds, 'answered', { ...DEFAULT_FIND_FILTERS, answer: ['no', 'ran_out'] }, 'due').map((f) => f.id)).toEqual([40, 12]);
    // the answer filter belongs to the answered view only: it must not empty the waiting list
    expect(filterFinds(finds, 'waiting', { ...DEFAULT_FIND_FILTERS, answer: ['no'] }, 'due')).toHaveLength(4);
  });

  it('orders by due date first: the nearest date on top, undated after, then score, then newest', () => {
    const rows = filterFinds([
      undated(1, 3, '2026-12-01'), undated(2, 5, '2026-11-01'), undated(3, 5, '2026-12-10'),
      find({ id: 4, due_on: '2027-01-08', days_left: 10, score: 2 }), find({ id: 5, due_on: '2027-01-07', days_left: 9, score: 2 }),
    ], 'waiting', DEFAULT_FIND_FILTERS, 'due');
    expect(rows.map((f) => f.id)).toEqual([5, 4, 3, 2, 1]);
  });

  it('other orders: score, newest, oldest', () => {
    const list = [undated(1, 3, '2026-12-01'), undated(2, 5, '2026-11-01'), undated(3, 2, '2026-12-10')];
    expect(filterFinds(list, 'waiting', DEFAULT_FIND_FILTERS, 'score').map((f) => f.id)).toEqual([2, 1, 3]);
    expect(filterFinds(list, 'waiting', DEFAULT_FIND_FILTERS, 'newest').map((f) => f.id)).toEqual([3, 1, 2]);
    expect(filterFinds(list, 'waiting', DEFAULT_FIND_FILTERS, 'oldest').map((f) => f.id)).toEqual([2, 1, 3]);
  });

  it('search reads the title, owner, place, source and why, and finds a find by its number', () => {
    const by = (searchText: string) => filterFinds(finds, 'waiting', { ...DEFAULT_FIND_FILTERS, searchText }, 'due').map((f) => f.id);
    expect(by('kenton')).toEqual([96]);
    expect(by('fort wright')).toEqual([96]);
    expect(by('permits')).toEqual([83, 84, 85]);
    expect(by('#84')).toEqual([84]);
    expect(by('84')).toEqual([84]);
    expect(by('nothing like this')).toEqual([]);
  });

  it('filters by kind and by source', () => {
    expect(filterFinds(finds, 'waiting', { ...DEFAULT_FIND_FILTERS, kind: ['bid'] }, 'due').map((f) => f.id)).toEqual([96]);
    expect(filterFinds(finds, 'waiting', { ...DEFAULT_FIND_FILTERS, source: ['Cincinnati permits'] }, 'due')).toHaveLength(3);
    expect(distinctSources(finds)).toEqual(['Bid Banana', 'Cincinnati permits']);
  });
});

describe('finds: the words on a row', () => {
  it('says when a find is due, from the days the database counted', () => {
    expect(dueText(find({ due_on: '2027-01-07', days_left: 9 }))).toBe('Due Jan 7 · 9 days');
    expect(dueText(find({ days_left: 1 }))).toBe('Due tomorrow');
    expect(dueText(find({ days_left: 0 }))).toBe('Due today');
    expect(dueText(find({ due_on: '2026-12-14', days_left: -15 }))).toBe('Was due Dec 14');
    expect(dueText(find({ due_on: null, days_left: null }))).toBeNull();
  });

  it('marks a date a week or less away', () => {
    expect(dueTone(find({ days_left: 7 }))).toBe('soon');
    expect(dueTone(find({ days_left: 8 }))).toBe('ahead');
    expect(dueTone(find({ days_left: -1 }))).toBe('past');
    expect(dueTone(find({ days_left: null }))).toBeNull();
  });

  it('shows a score with one decimal only when it has one', () => {
    expect(scoreText(4)).toBe('4');
    expect(scoreText(3.5)).toBe('3.5');
  });

  it('says how long ago it was found', () => {
    expect(foundText(find({ age_days: 0 }))).toBe('Found today');
    expect(foundText(find({ age_days: 1 }))).toBe('Found yesterday');
    expect(foundText(find({ age_days: 31 }))).toBe('Found 31 days ago');
  });

  it('a yes reads as where its lead stands now', () => {
    expect(outcomeText(find())).toBeNull();
    expect(outcomeText(find({ lead: lead({ stage: 'talking' }) }))).toBe('Lead · Talking');
    expect(outcomeText(find({ lead: lead({ stage: 'closed', closed_reason: 'went_cold' }) }))).toBe('Lead closed · Went cold');
    expect(outcomeText(find({ lead: lead({ stage: 'estimate_requested', jobs: [{ id: 'p', number: '225-231', name: 'Restrooms', status: 'estimating' }] }) }))).toBe('Job 225-231');
    expect(outcomeText(find({ lead: lead({ deleted: true }) }))).toBe('Lead removed');
  });

  it('puts the answer in a few words', () => {
    expect(answerText(find({ state: 'no', no_reason: 'too_small' }))).toBe('No · Too small');
    expect(answerText(find({ state: 'later', later_until: '2027-01-12' }))).toBe('Later · back Jan 12');
    expect(answerText(find({ state: 'ran_out', due_on: '2026-12-14', days_left: -15 }))).toBe('Ran out · was due Dec 14');
    expect(answerText(find({ state: 'yes', lead: lead() }))).toBe('Lead · New');
  });
});

describe('finds: answering', () => {
  const today = '2026-12-29';

  it('a no needs a reason, and "other" needs a few words', () => {
    expect(answerProblem({ answer: 'no', reason: undefined as never, note: '' }, today)).toBe('Pick a reason.');
    expect(answerProblem({ answer: 'no', reason: 'other', note: '  ' }, today)).toBe('Say in a few words why.');
    expect(answerProblem({ answer: 'no', reason: 'other', note: 'A sister company has it' }, today)).toBeNull();
    expect(answerProblem({ answer: 'no', reason: 'too_far', note: '' }, today)).toBeNull();
  });

  it('a later needs a date after today', () => {
    expect(answerProblem({ answer: 'later', until: '', note: '' }, today)).toBe('Pick the date it comes back.');
    expect(answerProblem({ answer: 'later', until: today, note: '' }, today)).toBe('Pick a date after today.');
    expect(answerProblem({ answer: 'later', until: '2026-12-30', note: '' }, today)).toBeNull();
  });

  it('a yes needs a lead name and the date of its next step', () => {
    const leadInput = { name: 'Restrooms', nextStep: 'Make the first move', nextStepDue: '2026-12-30', clientId: null };
    expect(answerProblem({ answer: 'yes', lead: { ...leadInput, name: ' ' }, note: '' }, today)).toBe('Give the lead a name.');
    expect(answerProblem({ answer: 'yes', lead: { ...leadInput, nextStepDue: '' }, note: '' }, today)).toBe('Pick a date for the next step.');
    expect(answerProblem({ answer: 'yes', lead: leadInput, note: '' }, today)).toBeNull();
  });

  it('offers 1 week, 2 weeks and 1 month, counted from the database\'s today', () => {
    expect(laterChoices(today)).toEqual([
      { label: '1 week', date: '2027-01-05' }, { label: '2 weeks', date: '2027-01-12' }, { label: '1 month', date: '2027-01-28' },
    ]);
    expect(addDays('2027-02-27', 2)).toBe('2027-03-01');
  });

  it('the lead source follows the kind of find', () => {
    expect(leadSourceForKind('bid')).toBe('bid_board');
    expect(leadSourceForKind('social')).toBe('social');
    expect(leadSourceForKind('signal')).toBe('outreach');
  });

  it('after an answer the find below opens; at the bottom, the one above; alone, none', () => {
    const rows = [find({ id: 1 }), find({ id: 2 }), find({ id: 3 })];
    expect(nextFindId(rows, 1)).toBe(2);
    expect(nextFindId(rows, 3)).toBe(2);
    expect(nextFindId([find({ id: 7 })], 7)).toBeNull();
    expect(nextFindId(rows, 99)).toBe(1);       // opened from a link, not in this list
  });

  it('the list moves at once: a no, a later and a yes leave the waiting view', () => {
    const now = '2026-12-29T16:00:00.000Z';
    const no = applyAnswer(find(), { answer: 'no', reason: 'too_far', note: ' out of the area ' }, now);
    expect(no).toMatchObject({ state: 'no', feedback: 'no', no_reason: 'too_far', feedback_note: 'out of the area', feedback_at: now, lead: null });
    const later = applyAnswer(find(), { answer: 'later', until: '2027-01-05', note: '' }, now);
    expect(later).toMatchObject({ state: 'later', later_until: '2027-01-05', feedback_note: null });
    const yes = applyAnswer(find(), { answer: 'yes', note: '', lead: { name: 'Restrooms', nextStep: 'Call', nextStepDue: '2026-12-30', clientId: null } }, now, 'lead-9');
    expect(yes).toMatchObject({ state: 'yes', lead: { id: 'lead-9', name: 'Restrooms', stage: 'new', next_step: 'Call', next_step_due: '2026-12-30' } });
    expect(filterFinds([no, later, yes], 'waiting', DEFAULT_FIND_FILTERS, 'due')).toEqual([]);
  });

  it('taking an answer off puts the find back: waiting, or ran out when its date has passed', () => {
    const answered = find({ state: 'no', feedback: 'no', no_reason: 'too_small', feedback_at: '2026-12-29T15:00:00.000Z' });
    expect(applyAnswer(answered, { answer: 'clear' }, 'x')).toMatchObject({ state: 'waiting', feedback: null, no_reason: null, feedback_at: null });
    expect(applyAnswer({ ...answered, due_on: '2026-12-14', days_left: -15 }, { answer: 'clear' }, 'x').state).toBe('ran_out');
  });
});

describe('finds: the link from a lead back to its find', () => {
  it('reads the find number off the source detail a yes writes', () => {
    expect(findIdFromLeadSource('Find #96 · Bid Banana')).toBe(96);
    expect(findIdFromLeadSource('  Find #7 · LinkedIn')).toBe(7);
    expect(findIdFromLeadSource('teamradcliff.com contact form')).toBeNull();
    expect(findIdFromLeadSource('Found by find #12')).toBeNull();
    expect(findIdFromLeadSource(null)).toBeNull();
  });
});
