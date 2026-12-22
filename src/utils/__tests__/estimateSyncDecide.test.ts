import { describe, it, expect } from 'vitest';
import {
  decideJob, decideAll, decideProof, isProofOfSend, renderReport,
  type AppProject, type ParsedWorkbook, type SentProof, type SyncLine,
} from '../../../scripts/estimate-sync/decide';

const line = (over: Partial<SyncLine> = {}): SyncLine => ({
  category: 'subcontractors', description: 'Paint', quantity: 1, unit: 'LS', cost_per_unit: 1000, price_per_unit: 1300,
  markup_percent: 30, labor_hours: null, billing_rate_per_hour: null, actual_cost_rate_per_hour: null, ...over,
});

const workbook = (over: Partial<ParsedWorkbook> = {}): ParsedWorkbook => ({
  sheetId: 'sheetAAAAAAAAAAAAAAAAAAAAAAAAAAA', fileName: '225-900 Test Job', modified: '2026-12-01T10:00:00.000Z', ok: true,
  tab: 'Copy of Budget Sheet', checkStatus: 'matched', sheetTotalCost: 1000, sheetTotalContract: 1300,
  linesCost: 1000, linesPrice: 1300, lines: [line()], leftOut: 0, rowIssues: [], unnamedRows: 0, ...over,
});

const project = (over: Partial<AppProject> = {}): AppProject => ({
  project_number: '225-900', project_id: 'p1', name: 'Test Job', status: 'complete', estimates: [], ...over,
});

const estimate = (over: Record<string, unknown> = {}) => ({
  id: 'e1', number: '225-900-EST-01', status: 'draft', total_cost: 1000, total_amount: 1300,
  source_sheet_id: null, source_total_cost: null, source_sheet_modified_at: null, touched: false, ...over,
});

/** A real shape: Matt's Nov 11 2026 send of 225-210, with the job number swapped for the test job. */
const sent = (over: Partial<SentProof> = {}): SentProof => ({
  job: '225-900', by: 'matt@radcliffcg.com', sent_at: '2026-11-11T21:24:16.000Z', subject: 'EAP proposal',
  to: ['robin.brandon@uchealth.com'], cc: [], file: '225-900 Test Job - Proposal.pdf', gmail_id: '1a1cc7e22016b566',
  message_id: '<abc@mail.gmail.com>', ...over,
});
const NOW = Date.parse('2026-12-22T18:00:00.000Z');

describe('estimate sync: what happens to one job', () => {
  it('loads a won job with no estimate whose sheet adds up on cost and contract', () => {
    const d = decideJob(project(), { job: '225-900', workbooks: [workbook()], sends: [sent()] });
    expect(d.action).toBe('load');
    if (d.action !== 'load') return;
    expect(d.payload).toMatchObject({ job: '225-900', sheet_total_cost: 1000, sheet_total_contract: 1300, tab: 'Copy of Budget Sheet' });
    expect(d.payload.lines).toHaveLength(1);
    expect(d.payload.sent).toHaveLength(1);
  });

  it('does nothing for a job the app does not have, or one that is not won', () => {
    expect(decideJob(undefined, { job: '225-900', workbooks: [workbook()] })).toMatchObject({ action: 'none', why: 'not_in_app' });
    expect(decideJob(project({ status: 'estimating' }), { job: '225-900', workbooks: [workbook()] })).toMatchObject({ action: 'none', why: 'not_won' });
    expect(decideJob(project({ status: 'cancelled' }), { job: '225-900', workbooks: [workbook()] })).toMatchObject({ action: 'none', why: 'not_won' });
  });

  it('holds a sheet whose rows do not add up to its Total Cost, and names the row', () => {
    const d = decideJob(project(), { job: '225-900', workbooks: [workbook({
      checkStatus: 'mismatch', linesCost: 5250, sheetTotalCost: 14250,
      rowIssues: [{ rowIndex: 5, name: 'Painting soffits', partsCost: 0, rowTotal: 9000 }],
    })] });
    expect(d).toMatchObject({ action: 'held', reason: 'sheet_does_not_add_up' });
    if (d.action === 'held') expect(d.detail).toContain('row 5 Painting soffits');
  });

  it('holds a sheet that matches on cost but not on Total Contract (225-178, Dec 22 2026)', () => {
    const d = decideJob(project(), { job: '225-900', workbooks: [workbook({ linesPrice: 202231.2, sheetTotalContract: 60637.8 })] });
    expect(d).toMatchObject({ action: 'held', reason: 'contract_differs' });
  });

  it('holds a sheet with no Total Contract figure, and a "matched" check whose numbers still differ', () => {
    expect(decideJob(project(), { job: '225-900', workbooks: [workbook({ sheetTotalContract: null })] }))
      .toMatchObject({ action: 'held', reason: 'no_total_contract' });
    expect(decideJob(project(), { job: '225-900', workbooks: [workbook({ linesCost: 900 })] }))
      .toMatchObject({ action: 'held', reason: 'sheet_does_not_add_up' });
  });

  it('allows a one-cent rounding difference and no more than five cents', () => {
    expect(decideJob(project(), { job: '225-900', workbooks: [workbook({ linesPrice: 1300.01 })], sends: [sent()] }).action).toBe('load');
    expect(decideJob(project(), { job: '225-900', workbooks: [workbook({ linesPrice: 1300.06 })] }).action).toBe('held');
  });

  it('never adds a second estimate to a job that has one with dollars', () => {
    const d = decideJob(project({ estimates: [estimate()] }), { job: '225-900', workbooks: [workbook()] });
    expect(d).toMatchObject({ action: 'none', why: 'has_estimate' });
  });

  it('holds a job with a $0 estimate in the app and a priced sheet (225-111)', () => {
    const d = decideJob(project({ estimates: [estimate({ total_cost: 0, total_amount: 0, status: 'approved' })] }), { job: '225-900', workbooks: [workbook()] });
    expect(d).toMatchObject({ action: 'held', reason: 'empty_estimate_in_app' });
  });

  it('waits when the budget tab has no priced rows, and holds when two workbooks have them', () => {
    expect(decideJob(project(), { job: '225-900', workbooks: [workbook({ ok: false, error: 'No budget sheet tab' })] }).action).toBe('waiting');
    expect(decideJob(project(), { job: '225-900', workbooks: [workbook({ lines: [] })] }).action).toBe('waiting');
    expect(decideJob(project(), { job: '225-900', workbooks: [workbook(), workbook({ sheetId: 'sheetBBBBBBBBBBBBBBBBBBBBBBBBBBB' })] }))
      .toMatchObject({ action: 'held', reason: 'more_than_one_workbook' });
  });

  it('notes rows with no description and rows left out, without holding the load', () => {
    const d = decideJob(project(), { job: '225-900', workbooks: [workbook({ unnamedRows: 1, leftOut: 2 })], sends: [sent()] });
    expect(d.action).toBe('load');
    if (d.action === 'load') expect(d.notes).toHaveLength(2);
  });

  describe('was the estimate actually sent (Chris, Dec 22 2026)', () => {
    const load = (sends?: SentProof[]) => decideJob(project(), { job: '225-900', workbooks: [workbook()], sends });

    it('holds a sheet that adds up when no sent proposal was found', () => {
      expect(load()).toMatchObject({ action: 'held', reason: 'not_sent' });
      expect(load([])).toMatchObject({ action: 'held', reason: 'not_sent' });
    });

    it('takes a proposal PDF named with the job number, from an RCG mailbox, to someone outside RCG', () => {
      expect(isProofOfSend('225-900', sent(), NOW)).toBe(true);
      expect(isProofOfSend('225-900', sent({ by: 'tony@radcliffcg.com' }), NOW)).toBe(true);
      expect(isProofOfSend('225-900', sent({ by: 'chris@radcliffconstructiongroup.com' }), NOW)).toBe(true);
      expect(isProofOfSend('225-900', sent({ file: '225-900 Test Job - Revised Estimate (2).pdf' }), NOW)).toBe(true);
      expect(isProofOfSend('225-900', sent({ to: ['tony@radcliffcg.com'], cc: ['Owner@Client.com'] }), NOW)).toBe(true);
    });

    it('does not take a forward inside the company, or one to Matt\'s or Chris\'s personal mail', () => {
      expect(isProofOfSend('225-900', sent({ to: ['tony@radcliffcg.com'], cc: ['chris@radcliffconstructiongroup.com'] }), NOW)).toBe(false);
      expect(isProofOfSend('225-900', sent({ to: ['matt.s.radcliff@gmail.com'] }), NOW)).toBe(false);
      expect(isProofOfSend('225-900', sent({ to: ['info@teamradcliff.com'] }), NOW)).toBe(false);
      expect(load([sent({ to: ['tony@radcliffcg.com'] })])).toMatchObject({ action: 'held', reason: 'not_sent' });
    });

    it('does not take another job\'s proposal, an invoice, a sub\'s proposal or a file with no job number', () => {
      expect(isProofOfSend('225-900', sent({ job: '225-901', file: '225-901 Other Job - Proposal.pdf' }), NOW)).toBe(false);
      expect(isProofOfSend('225-900', sent({ file: '225-901 Other Job - Proposal.pdf' }), NOW)).toBe(false);
      expect(isProofOfSend('225-900', sent({ file: '225-900 Test Job - Invoice.pdf' }), NOW)).toBe(false);
      expect(isProofOfSend('225-900', sent({ file: 'Southern Door proposal.pdf' }), NOW)).toBe(false);
      expect(isProofOfSend('225-900', sent({ file: '225-9001 Test Job - Proposal.pdf' }), NOW)).toBe(false);
      expect(isProofOfSend('225-900', sent({ file: '225-900 Test Job - Proposal.docx' }), NOW)).toBe(false);
    });

    it('does not take mail from outside RCG, a message with no id, or a date that cannot be right', () => {
      expect(isProofOfSend('225-900', sent({ by: 'someone@gmail.com' }), NOW)).toBe(false);
      expect(isProofOfSend('225-900', sent({ gmail_id: '' }), NOW)).toBe(false);
      expect(isProofOfSend('225-900', sent({ sent_at: 'last week' }), NOW)).toBe(false);
      expect(isProofOfSend('225-900', sent({ sent_at: '2030-01-01T00:00:00.000Z' }), NOW)).toBe(false);
    });

    it('carries every proof in the load, oldest first, and leaves the rest out', () => {
      const d = load([
        sent({ gmail_id: 'second', sent_at: '2026-11-20T15:00:00.000Z', file: '225-900 Test Job - Proposal (1).pdf' }),
        sent({ gmail_id: 'inside', to: ['tony@radcliffcg.com'] }),
        sent({ gmail_id: 'first' }),
      ]);
      expect(d.action).toBe('load');
      if (d.action === 'load') expect(d.payload.sent.map((x) => x.gmail_id)).toEqual(['first', 'second']);
    });

    it('still holds on the sheet\'s own numbers first: proof of sending never excuses a sheet that does not add up', () => {
      expect(decideJob(project(), { job: '225-900', workbooks: [workbook({ linesPrice: 9999 })], sends: [sent()] }))
        .toMatchObject({ action: 'held', reason: 'contract_differs' });
    });
  });

  describe('a job already loaded from its sheet', () => {
    const loaded = project({ estimates: [estimate({ source_sheet_id: 'sheetAAAAAAAAAAAAAAAAAAAAAAAAAAA', source_total_cost: 1000, source_sheet_modified_at: '2026-12-01T10:00:00.000Z' })] });

    it('is left alone while the sheet has not changed', () => {
      expect(decideJob(loaded, { job: '225-900', workbooks: [workbook()] })).toMatchObject({ action: 'none', why: 'unchanged' });
    });

    it('is flagged, never rewritten, when the sheet was edited afterwards', () => {
      const d = decideJob(loaded, { job: '225-900', workbooks: [workbook({ modified: '2026-12-09T08:00:00.000Z', sheetTotalCost: 1500 })] });
      expect(d).toMatchObject({ action: 'changed', estimateNumber: '225-900-EST-01', loadedTotalCost: 1000, sheetTotalCostNow: 1500 });
    });

    it('is NOT flagged when the sheet was only edited below the estimate (expenses and hours are logged on the same tab)', () => {
      expect(decideJob(loaded, { job: '225-900', workbooks: [workbook({ modified: '2026-12-09T08:00:00.000Z' })] }))
        .toMatchObject({ action: 'none', why: 'unchanged' });
    });

    it('is flagged when the edited sheet no longer adds up, or can no longer be read', () => {
      expect(decideJob(loaded, { job: '225-900', workbooks: [workbook({ modified: '2026-12-09T08:00:00.000Z', checkStatus: 'mismatch' })] }).action).toBe('changed');
      expect(decideJob(loaded, { job: '225-900', workbooks: [workbook({ modified: '2026-12-09T08:00:00.000Z', ok: false, sheetTotalCost: null })] }).action).toBe('changed');
    });

    it('gets new proof of sending recorded, and is listed when there is none anywhere', () => {
      const input = (sends?: SentProof[]) => ({ job: '225-900', workbooks: [workbook()], sends });
      expect(decideProof(loaded, input([sent()]))).toMatchObject({ action: 'record', estimateNumber: '225-900-EST-01',
        payload: { job: '225-900', sheet_id: 'sheetAAAAAAAAAAAAAAAAAAAAAAAAAAA' } });
      expect(decideProof(loaded, input())).toMatchObject({ action: 'no_proof', estimateNumber: '225-900-EST-01' });
      expect(decideProof(loaded, input([sent({ to: ['tony@radcliffcg.com'] })]))).toMatchObject({ action: 'no_proof' });
      const onFile = project({ estimates: [estimate({ source_sheet_id: 'sheetAAAAAAAAAAAAAAAAAAAAAAAAAAA', sends: 1 })] });
      expect(decideProof(onFile, input([sent()]))).toBeNull();
      expect(decideProof(onFile, input())).toBeNull();
      expect(decideProof(onFile, input([sent(), sent({ gmail_id: 'resend', sent_at: '2026-12-01T15:00:00.000Z' })]))).toMatchObject({ action: 'record' });
      // an estimate a person typed in is not the sync's to judge
      expect(decideProof(project({ estimates: [estimate()] }), input())).toBeNull();
    });

    it('is held when its sheet is no longer in the folder', () => {
      expect(decideJob(loaded, { job: '225-900', workbooks: [] })).toMatchObject({ action: 'held', reason: 'source_sheet_missing' });
    });
  });
});

describe('estimate sync: the day', () => {
  const state: AppProject[] = [
    project({ project_number: '225-901', name: 'Loads' }),
    project({ project_number: '225-902', name: 'Held' }),
    project({ project_number: '225-903', name: 'Waiting' }),
    project({ project_number: '225-904', name: 'Typed in', estimates: [estimate()] }),
    project({ project_number: '225-905', name: 'Bid', status: 'estimating' }),
  ];
  const plan = decideAll(state, [
    { job: '225-905', workbooks: [workbook()] },
    { job: '225-901', workbooks: [workbook()], sends: [sent({ job: '225-901', file: '225-901 Loads - Proposal.pdf' })] },
    { job: '225-902', workbooks: [workbook({ sheetTotalContract: 9999 })] },
    { job: '225-903', workbooks: [] },
    { job: '225-904', workbooks: [workbook()] },
    { job: '225-999', workbooks: [workbook()] },
  ]);

  it('sorts every job into one list', () => {
    expect(plan.counts).toMatchObject({ jobs: 6, wonInApp: 4, load: 1, held: 1, waiting: 1, changed: 0, unchanged: 0, hasEstimate: 1 });
    expect(plan.load[0].job).toBe('225-901');
  });

  it('writes a report a person can act on, with a link to each sheet', () => {
    const text = renderReport(plan, '2026-12-22', { '225-901': 'Loads', '225-902': 'Held' });
    expect(text).toContain('# Estimate sync, 2026-12-22');
    expect(text).toContain('225-901 Loads: cost $1,000.00, contract $1,300.00, 1 lines.');
    expect(text).toContain('https://docs.google.com/spreadsheets/d/sheetAAAAAAAAAAAAAAAAAAAAAAAAAAA/edit');
    expect(text).toContain('## Held for a person');
    expect(text).toContain('225-903');
    expect(text).toContain('Sent Nov 11, 2026 by Matt to robin.brandon@uchealth.com ("225-901 Loads - Proposal.pdf").');
  });

  it('lists an estimate that is in the app with no proof it was sent', () => {
    const loaded = project({ project_number: '225-067', name: 'Florence Perspectives',
      estimates: [estimate({ number: '225-067-EST-01', source_sheet_id: 'sheetAAAAAAAAAAAAAAAAAAAAAAAAAAA', source_total_cost: 1000, source_sheet_modified_at: '2026-12-01T10:00:00.000Z' })] });
    const day = decideAll([loaded], [{ job: '225-067', workbooks: [workbook()] }]);
    expect(day.noProof).toHaveLength(1);
    const text = renderReport(day, '2026-12-23', { '225-067': 'Florence Perspectives' });
    expect(text).toContain('1 in the app with no proof of sending');
    expect(text).toContain('225-067 Florence Perspectives: 225-067-EST-01 (draft).');
    expect(text).not.toContain('Nothing to do.');
  });

  it('says so plainly when there is nothing to do', () => {
    const quiet = decideAll([project({ estimates: [estimate()] })], [{ job: '225-900', workbooks: [workbook()] }]);
    expect(renderReport(quiet, '2026-12-23')).toContain('Nothing to do.');
  });
});
