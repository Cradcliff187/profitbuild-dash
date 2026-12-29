import { describe, it, expect } from 'vitest';
import {
  decideJob, decideAll, decideNoProof, decideSends, isProofOfSend, liveProofsFor, messageCount, renderReport,
  type AppProject, type ParsedWorkbook, type SentProof, type SyncLine,
} from '../../../scripts/estimate-sync/decide';
import { PROOF_CASES, proofCasesSql } from '../../../scripts/estimate-sync/proofCases';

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

    it('is listed when there is no proof anywhere that it was sent, and not otherwise', () => {
      const input = (sends?: SentProof[]) => ({ job: '225-900', workbooks: [workbook()], sends });
      expect(decideNoProof(loaded, input())).toMatchObject({ estimateNumber: '225-900-EST-01', estimateStatus: 'draft' });
      expect(decideNoProof(loaded, input([sent({ to: ['tony@radcliffcg.com'] })]))).toMatchObject({ estimateNumber: '225-900-EST-01' });
      // proof found in the mail today, or already on record: nothing to list
      expect(decideNoProof(loaded, input([sent()]))).toBeNull();
      const onFile = project({ ...loaded, sends_on_file: [{ by: 'matt@radcliffcg.com', gmail_id: '1a1cc7e22016b566', file: '225-900 Test Job - Proposal.pdf' }] });
      expect(decideNoProof(onFile, input())).toBeNull();
      // a database that does not report sends per job yet: the estimate's own count still answers
      const older = project({ estimates: [estimate({ source_sheet_id: 'sheetAAAAAAAAAAAAAAAAAAAAAAAAAAA', sends: 1 })] });
      expect(decideNoProof(older, input())).toBeNull();
      // an estimate a person typed in is not the sync's to judge
      expect(decideNoProof(project({ estimates: [estimate()] }), input())).toBeNull();
    });

    it('is held when its sheet is no longer in the folder', () => {
      expect(decideJob(loaded, { job: '225-900', workbooks: [] })).toMatchObject({ action: 'held', reason: 'source_sheet_missing' });
    });
  });
});

describe('the one rule for "this e-mail is the estimate" (proofCases.ts)', () => {
  it.each(PROOF_CASES.map((k) => [k.proof ? 'takes' : 'refuses', k.name, k] as const))('%s: %s', (_verb, _name, k) => {
    expect(isProofOfSend(k.job, k.send, NOW)).toBe(k.proof);
  });

  it('has both kinds of case, and no two with the same name', () => {
    expect(PROOF_CASES.filter((k) => k.proof).length).toBeGreaterThan(5);
    expect(PROOF_CASES.filter((k) => !k.proof).length).toBeGreaterThan(10);
    expect(new Set(PROOF_CASES.map((k) => k.name)).size).toBe(PROOF_CASES.length);
  });

  it("takes the revised proposal the rule missed on 225-202 (Dec 4 2026), under that job's number", () => {
    const real = sent({ job: '225-202', file: '225-202 UC Emil Frank 3rd Floor - Revised 12_4_2026 (1).pdf' });
    expect(isProofOfSend('225-202', real, NOW)).toBe(true);
  });

  it('writes one query that puts every case to the database function', () => {
    const sql = proofCasesSql();
    expect(sql).toContain('public.estimate_sync_valid_sends(c.job, c.sent)');
    expect(sql.match(/::jsonb, (true|false)\)/g)).toHaveLength(PROOF_CASES.length);
    // a quote in a case name must not break the statement
    expect(sql).toContain("only to Matt''s personal mail");
  });
});

describe('estimate sync: a send goes on record for any job the app has (Dec 28 2026)', () => {
  const input = (sends?: SentProof[]) => ({ job: '225-900', workbooks: [], sends });
  const onFile = (over: Partial<SentProof> = {}) => {
    const s = sent(over);
    return { by: s.by, gmail_id: s.gmail_id, file: s.file };
  };

  it('records a send for a job still at Estimating, with no estimate in the app', () => {
    const d = decideSends(project({ status: 'estimating' }), input([sent()]), NOW);
    expect(d).toMatchObject({ job: '225-900', status: 'estimating', payload: { job: '225-900' } });
    expect(d?.payload.sent).toHaveLength(1);
  });

  it('records for a won, a lost and a finished job alike', () => {
    for (const status of ['approved', 'in_progress', 'complete', 'cancelled', 'on_hold']) {
      expect(decideSends(project({ status }), input([sent()]), NOW)?.status).toBe(status);
    }
  });

  it('records nothing for a job the app does not have, and nothing that is not proof', () => {
    expect(decideSends(undefined, input([sent()]), NOW)).toBeNull();
    expect(decideSends(project(), input([sent({ to: ['tony@radcliffcg.com'] })]), NOW)).toBeNull();
    expect(decideSends(project(), input([sent({ file: '225-900 Test Job - Invoice.pdf' })]), NOW)).toBeNull();
    expect(decideSends(project(), input(), NOW)).toBeNull();
  });

  it('sends only what is not on record yet, compared message by message', () => {
    const p = project({ status: 'estimating', sends_on_file: [onFile()] });
    expect(decideSends(p, input([sent()]), NOW)).toBeNull();
    const d = decideSends(p, input([sent(), sent({ gmail_id: 'resend', sent_at: '2026-12-01T15:00:00.000Z' })]), NOW);
    expect(d?.payload.sent.map((x) => x.gmail_id)).toEqual(['resend']);
  });

  // The old test was a count: "more found than on file". With one on file and one found it said
  // nothing, even when the one found was a different message.
  it('is not fooled by equal counts: one on record, a different one found', () => {
    const p = project({ sends_on_file: [onFile({ gmail_id: 'older-message' })] });
    expect(decideSends(p, input([sent({ gmail_id: 'newer-message' })]), NOW)?.payload.sent.map((x) => x.gmail_id)).toEqual(['newer-message']);
  });

  it('treats a second file in the same message as its own row, and the mailbox without regard to capitals', () => {
    const p = project({ sends_on_file: [onFile()] });
    const second = sent({ file: '225-900 Test Job - Option 2 Proposal.pdf' });
    expect(decideSends(p, input([sent(), second]), NOW)?.payload.sent.map((x) => x.file)).toEqual(['225-900 Test Job - Option 2 Proposal.pdf']);
    expect(decideSends(p, input([sent({ by: 'Matt@RadcliffCG.com' })]), NOW)).toBeNull();
  });

  describe('a send a person set aside in the app (Rule 56)', () => {
    const aside = { ...onFile(), set_aside: true };

    it('is not recorded again: it is still on record', () => {
      expect(decideSends(project({ status: 'estimating', sends_on_file: [aside] }), input([sent()]), NOW)).toBeNull();
    });

    it('is not proof for loading the estimate, alone', () => {
      const won = project({ sends_on_file: [aside] });
      expect(decideJob(won, { job: '225-900', workbooks: [workbook()], sends: [sent()] })).toMatchObject({ action: 'held', reason: 'not_sent' });
    });

    it('leaves the other sends as proof, and goes with every file its message carried', () => {
      const won = project({ sends_on_file: [aside] });
      const again = sent({ gmail_id: 'resend', sent_at: '2026-12-01T15:00:00.000Z' });
      const secondFile = sent({ file: '225-900 Test Job - Option 2 Proposal.pdf' });
      const d = decideJob(won, { job: '225-900', workbooks: [workbook()], sends: [sent(), secondFile, again] });
      expect(d.action).toBe('load');
      expect(d.action === 'load' && d.payload.sent.map((x) => x.gmail_id)).toEqual(['resend']);
      expect(liveProofsFor(won, '225-900', [sent({ by: 'Matt@RadcliffCG.com' })], NOW)).toEqual([]);
    });

    it('does not count as proof for an estimate already loaded', () => {
      const loaded = project({ estimates: [estimate({ source_sheet_id: 'sheetAAAAAAAAAAAAAAAAAAAAAAAAAAA' })], sends_on_file: [aside] });
      expect(decideNoProof(loaded, input([sent()]), NOW)).toMatchObject({ estimateNumber: '225-900-EST-01' });
      const withAnother = project({ ...loaded, sends_on_file: [aside, onFile({ gmail_id: 'resend' })] });
      expect(decideNoProof(withAnother, input([sent()]), NOW)).toBeNull();
    });
  });

  it('counts sends as messages: two files in one e-mail are one send', () => {
    expect(messageCount([sent(), sent({ file: '225-900 Test Job - Option 2 Proposal.pdf' })])).toBe(1);
    expect(messageCount([sent(), sent({ gmail_id: 'resend' })])).toBe(2);
    expect(messageCount([sent(), sent({ by: 'tony@radcliffcg.com' })])).toBe(2);
  });

  describe('in the day', () => {
    const state: AppProject[] = [
      project({ project_number: '225-905', name: 'Bid', status: 'estimating' }),
      project({ project_number: '225-906', name: 'No folder yet', status: 'estimating' }),
      project({ project_number: '225-907', name: 'Already on record', status: 'estimating',
        sends_on_file: [{ by: 'matt@radcliffcg.com', gmail_id: '1a1cc7e22016b566', file: '225-907 Already on record - Proposal.pdf' }] }),
    ];
    const s = (job: string, name: string, over: Partial<SentProof> = {}) => sent({ job, file: `${job} ${name} - Proposal.pdf`, ...over });
    const day = decideAll(state, [
      { job: '225-905', workbooks: [workbook()], sends: [s('225-905', 'Bid'), s('225-905', 'Bid', { gmail_id: 'again', sent_at: '2026-12-21T19:08:46.000Z', file: '225-905 Bid - Proposal (1).pdf' })] },
      { job: '225-906', workbooks: [], sends: [s('225-906', 'No folder yet')], sendsOnly: true },
      { job: '225-907', workbooks: [], sends: [s('225-907', 'Already on record')] },
      { job: '225-998', workbooks: [], sends: [s('225-998', 'Typo')], sendsOnly: true },
    ], NOW);

    it('lists the sends per job and loads nothing for a job that is not won', () => {
      expect(day.sends.map((d) => d.job)).toEqual(['225-905', '225-906']);
      expect(day.counts.newSends).toBe(3);
      expect(day.load).toHaveLength(0);
      expect(day.held).toHaveLength(0);
      expect(day.waiting).toHaveLength(0);
    });

    it('does not count a job number seen only in the mail as a job folder', () => {
      expect(day.counts.jobs).toBe(2);
    });

    it('names a job number the app does not have, and records nothing for it', () => {
      expect(day.notInApp).toEqual([{ job: '225-998', files: ['225-998 Typo - Proposal.pdf'], latest: '2026-11-11T21:24:16.000Z' }]);
      expect(day.sends.some((d) => d.job === '225-998')).toBe(false);
    });

    it('says in the report which proposals went on record, the newest send first in the wording', () => {
      const text = renderReport(day, '2026-12-22', { '225-905': 'Bid', '225-906': 'No folder yet' });
      expect(text).toContain('3 sent proposals put on record');
      expect(text).toContain('## Proposals sent that were not on record yet (3 sends on 2 jobs)');
      expect(text).toContain('- 225-905 Bid (estimating): Sent Dec 21, 2026 by Matt to robin.brandon@uchealth.com ("225-905 Bid - Proposal (1).pdf"), the latest of 2 sends.');
      expect(text).toContain('Nothing else changes: no status, no next step.');
      expect(text).toContain('## Sent proposals with a job number the app does not have (1)');
      expect(text).toContain('- 225-998: "225-998 Typo - Proposal.pdf", last sent Nov 11, 2026');
      expect(text).not.toContain('Nothing to do.');
    });

    it('stops naming an unknown job number after six weeks', () => {
      const text = renderReport(day, '2027-02-01');
      expect(text).not.toContain('a job number the app does not have');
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
    // the send that lets 225-901 load is also put on the job's record
    expect(plan.sends.map((d) => d.job)).toEqual(['225-901']);
    expect(plan.notInApp).toEqual([]);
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
