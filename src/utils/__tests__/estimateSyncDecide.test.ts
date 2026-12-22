import { describe, it, expect } from 'vitest';
import { decideJob, decideAll, renderReport, type AppProject, type ParsedWorkbook, type SyncLine } from '../../../scripts/estimate-sync/decide';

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

describe('estimate sync: what happens to one job', () => {
  it('loads a won job with no estimate whose sheet adds up on cost and contract', () => {
    const d = decideJob(project(), { job: '225-900', workbooks: [workbook()] });
    expect(d.action).toBe('load');
    if (d.action !== 'load') return;
    expect(d.payload).toMatchObject({ job: '225-900', sheet_total_cost: 1000, sheet_total_contract: 1300, tab: 'Copy of Budget Sheet' });
    expect(d.payload.lines).toHaveLength(1);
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
    expect(decideJob(project(), { job: '225-900', workbooks: [workbook({ linesPrice: 1300.01 })] }).action).toBe('load');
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
    const d = decideJob(project(), { job: '225-900', workbooks: [workbook({ unnamedRows: 1, leftOut: 2 })] });
    expect(d.action).toBe('load');
    if (d.action === 'load') expect(d.notes).toHaveLength(2);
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
    { job: '225-901', workbooks: [workbook()] },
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
  });

  it('says so plainly when there is nothing to do', () => {
    const quiet = decideAll([project({ estimates: [estimate()] })], [{ job: '225-900', workbooks: [workbook()] }]);
    expect(renderReport(quiet, '2026-12-23')).toContain('Nothing to do.');
  });
});
