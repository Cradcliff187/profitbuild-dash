import { describe, it, expect } from 'vitest';
import {
  DEFAULT_OUT_FILTERS, daysLabel, distinctValues, filterEstimatesOut, followUpDue, inOutView, matchesOutFilters, sortEstimatesOut,
  summarizeEstimatesOut, type EstimateOutJob, type JobNextStep,
} from '../estimatesOut';

const job = (over: Partial<EstimateOutJob> = {}): EstimateOutJob => ({
  project_id: 'p1', project_number: '225-182', project_name: 'UC Midtown Wall Protection', client_name: 'UC Health',
  job_created_at: '2026-10-22T22:16:19.000Z',
  send_id: 's1', sent_at: '2026-10-22T19:27:30.000Z', sent_by: 'matt@radcliffcg.com',
  files: ['225-182 UC Midtown Wall Protection - Revised Proposal 10_22_26.pdf'], to: ['robin.brandon@uchealth.com'], cc: [], subject: null,
  sends: 2, first_sent_at: '2026-10-08T17:09:21.000Z', days_out: 66, heard_at: null, quiet_days: 66, quiet: true, lead: null, ...over,
});
const noSend = (over: Partial<EstimateOutJob> = {}): EstimateOutJob => job({
  project_id: 'p9', project_number: '225-225', project_name: 'Columns of Wethington', client_name: 'Unassigned', job_created_at: '2026-12-14T10:47:58.000Z',
  send_id: null, sent_at: null, sent_by: null, files: [], to: null, cc: null, sends: 0, first_sent_at: null, days_out: null, quiet_days: null, quiet: false, ...over,
});

describe('estimates out: the counts on the tiles', () => {
  const jobs = [
    job(),
    job({ project_id: 'p2', project_number: '225-210', sent_at: '2026-12-20T15:00:00.000Z', days_out: 8, quiet_days: 8, quiet: false }),
    job({ project_id: 'p3', project_number: '225-199', heard_at: '2026-12-01T15:00:00.000Z', quiet_days: 27 }),
    noSend(),
    noSend({ project_id: 'p10', project_number: '225-224' }),
  ];

  it('counts jobs, never dollars: out, quiet, heard from since, no send on record', () => {
    expect(summarizeEstimatesOut(jobs)).toEqual({ out: 3, quiet: 2, heard: 1, due: 0, noSend: 2 });
    expect(summarizeEstimatesOut(undefined)).toEqual({ out: 0, quiet: 0, heard: 0, due: 0, noSend: 0 });
  });

  it('a job with no send is never "out", "quiet" or "heard from"', () => {
    const odd = noSend({ quiet: true, heard_at: '2026-12-01T15:00:00.000Z' });
    expect(inOutView(odd, 'out')).toBe(false);
    expect(inOutView(odd, 'quiet')).toBe(false);
    expect(inOutView(odd, 'heard')).toBe(false);
    expect(inOutView(odd, 'no_send')).toBe(true);
    expect(summarizeEstimatesOut([odd])).toEqual({ out: 0, quiet: 0, heard: 0, due: 0, noSend: 1 });
  });

  it('takes "quiet" from the database and does not work it out again', () => {
    // 66 days out but the database says not quiet (someone was heard from last week): believe it
    expect(inOutView(job({ quiet: false }), 'quiet')).toBe(false);
    expect(inOutView(job({ days_out: 2, quiet: true }), 'quiet')).toBe(true);
  });
});

describe('estimates out: the list', () => {
  const a = job();
  const b = job({ project_id: 'p2', project_number: '225-210', project_name: 'UC Health EAP', sent_at: '2026-12-20T15:00:00.000Z', sent_by: 'tony@radcliffcg.com', days_out: 8, quiet: false,
    files: ['225-210 UC Health EAP - Proposal.pdf'], to: ['pat@uchealth.com'] });
  const c = job({ project_id: 'p3', project_number: '225-192', project_name: '25 Merchant Street Pressure Wash', client_name: 'Acabay', sent_at: '2026-10-16T10:50:55.000Z', days_out: 72,
    files: ['225-192 25 Merchant Street Pressure Wash - Proposal.pdf'], to: ['d.leftridge@acabayinc.com'] });
  const n1 = noSend();
  const n2 = noSend({ project_id: 'p10', project_number: '225-224', job_created_at: '2026-12-10T10:00:00.000Z' });
  const all = [a, b, c, n1, n2];

  it('rests on longest out first: the estimate that has waited longest is at the top', () => {
    expect(filterEstimatesOut(all, 'out', DEFAULT_OUT_FILTERS, 'longest').map((j) => j.project_number)).toEqual(['225-192', '225-182', '225-210']);
    expect(filterEstimatesOut(all, 'out', DEFAULT_OUT_FILTERS, 'newest').map((j) => j.project_number)).toEqual(['225-210', '225-182', '225-192']);
    expect(filterEstimatesOut(all, 'out', DEFAULT_OUT_FILTERS, 'job').map((j) => j.project_number)).toEqual(['225-182', '225-192', '225-210']);
  });

  it('lists jobs with no send newest job first', () => {
    expect(filterEstimatesOut(all, 'no_send', DEFAULT_OUT_FILTERS, 'longest').map((j) => j.project_number)).toEqual(['225-225', '225-224']);
    expect(filterEstimatesOut(all, 'no_send', DEFAULT_OUT_FILTERS, 'newest').map((j) => j.project_number)).toEqual(['225-224', '225-225']);
  });

  it('orders job numbers as numbers', () => {
    const big = job({ project_id: 'p4', project_number: '225-1000' });
    expect(sortEstimatesOut([big, a], 'job').map((j) => j.project_number)).toEqual(['225-182', '225-1000']);
  });

  it('searches the job number, name, client, file name and who it went to', () => {
    const find = (searchText: string) => all.filter((j) => matchesOutFilters(j, { ...DEFAULT_OUT_FILTERS, searchText })).map((j) => j.project_number);
    expect(find('225-21')).toEqual(['225-210']);
    expect(find('merchant')).toEqual(['225-192']);
    expect(find('ACABAY')).toEqual(['225-192']);
    expect(find('revised proposal')).toEqual(['225-182']);
    expect(find('leftridge')).toEqual(['225-192']);
    expect(find('  ')).toHaveLength(5);
  });

  it('filters by client and by who sent it', () => {
    expect(filterEstimatesOut(all, 'out', { ...DEFAULT_OUT_FILTERS, clientName: ['Acabay'] }, 'longest').map((j) => j.project_number)).toEqual(['225-192']);
    expect(filterEstimatesOut(all, 'out', { ...DEFAULT_OUT_FILTERS, sentBy: ['tony@radcliffcg.com'] }, 'longest').map((j) => j.project_number)).toEqual(['225-210']);
  });

  it('offers each client and each sender once', () => {
    expect(distinctValues(all, (j) => j.client_name)).toEqual(['Acabay', 'UC Health', 'Unassigned']);
    expect(distinctValues(all, (j) => j.sent_by)).toEqual(['matt@radcliffcg.com', 'tony@radcliffcg.com']);
  });

  it('says how long in plain words', () => {
    expect(daysLabel(0)).toBe('today');
    expect(daysLabel(1)).toBe('1 day');
    expect(daysLabel(66)).toBe('66 days');
    expect(daysLabel(null)).toBe('');
  });
});

describe('estimates out: who follows it up (Rule 57)', () => {
  const step = (over: Partial<JobNextStep> = {}): JobNextStep => ({
    text: 'Call to ask where it stands', due: '2026-12-24', owner_user_id: 'u1', owner_name: 'Matt Radcliff', on: 'job', state: 'overdue', ...over,
  });
  const overdue = job({ project_id: 'p1', project_number: '225-182', next_step: step() });
  const today = job({ project_id: 'p2', project_number: '225-210', next_step: step({ due: '2026-12-28', state: 'due_today' }) });
  const later = job({ project_id: 'p3', project_number: '225-192', sent_at: '2026-10-16T10:50:55.000Z', next_step: step({ due: '2027-01-05', state: null, on: 'lead' }) });
  const none = job({ project_id: 'p4', project_number: '225-199', sent_at: '2026-09-01T10:00:00.000Z', next_step: null });
  const older = job({ project_id: 'p5', project_number: '225-150', sent_at: '2026-08-01T10:00:00.000Z' }); // a database that does not report it yet
  const all = [later, none, today, overdue, older];

  it('counts a follow-up as due when the database says overdue or due today, and only then', () => {
    expect(all.map(followUpDue)).toEqual([false, false, true, true, false]);
    expect(summarizeEstimatesOut(all).due).toBe(2);
    expect(filterEstimatesOut(all, 'due', DEFAULT_OUT_FILTERS, 'due').map((j) => j.project_number)).toEqual(['225-182', '225-210']);
  });

  it('does not work the due state out again from the date', () => {
    // a date in the past with no state from the database is not shown as due
    expect(followUpDue(job({ next_step: step({ due: '2020-01-01', state: null }) }))).toBe(false);
  });

  it('orders by follow-up date, with jobs nobody is down for last, longest out first among those', () => {
    expect(sortEstimatesOut(all, 'due').map((j) => j.project_number)).toEqual(['225-182', '225-210', '225-192', '225-150', '225-199']);
  });

  it('a follow-up on a job with no send does not count on the Out tiles', () => {
    expect(summarizeEstimatesOut([noSend({ next_step: step() })]).due).toBe(0);
  });
});
