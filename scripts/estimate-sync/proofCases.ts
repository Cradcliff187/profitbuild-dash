/**
 * ONE list of examples for "this e-mail is the estimate" (Rule 53). The rule is written twice,
 * isProofOfSend() in decide.ts and estimate_sync_valid_sends() in the database, and both are
 * checked against this list:
 *   - vitest runs every case through isProofOfSend (src/utils/__tests__/estimateSyncDecide.test.ts)
 *   - proofCasesSql() prints one query that runs every case through the database function and
 *     returns the cases it gets wrong (no rows = the two agree). Print it with
 *       npx tsx scripts/estimate-sync/print-proof-cases-sql.ts
 *     and run it in the Supabase SQL editor after any change to either side.
 *
 * Change the rule by adding the case here first. Dates are far in the past or far in the future on
 * purpose, so a case never changes its answer as time passes.
 */
import type { SentProof } from './decide';

export interface ProofCase {
  name: string;
  job: string;
  send: SentProof;
  /** true = this is proof the estimate for `job` was sent */
  proof: boolean;
}

const base: SentProof = {
  job: '225-900', by: 'matt@radcliffcg.com', sent_at: '2026-11-11T21:24:16.000Z', subject: 'EAP proposal',
  to: ['robin.brandon@uchealth.com'], cc: [], file: '225-900 Test Job - Proposal.pdf', gmail_id: '1a1cc7e22016b566',
  message_id: '<abc@mail.gmail.com>',
};
const c = (name: string, proof: boolean, over: Partial<SentProof> = {}, job = '225-900'): ProofCase =>
  ({ name, job, proof, send: { ...base, ...over } });

export const PROOF_CASES: ProofCase[] = [
  // What counts.
  c('a proposal PDF named with the job number, from an RCG mailbox, to a customer', true),
  c("from Tony's mailbox", true, { by: 'tony@radcliffcg.com' }),
  c("from Chris's mailbox on the long domain", true, { by: 'chris@radcliffconstructiongroup.com' }),
  c('the mailbox in capitals', true, { by: 'Matt@RadcliffCG.com' }),
  c('the file says Estimate', true, { file: '225-900 Test Job - Estimate.pdf' }),
  c('a resend named by the browser', true, { file: '225-900 Test Job - Proposal (1).pdf' }),
  c('a revised estimate', true, { file: '225-900 Test Job - Revised Estimate (2).pdf' }),
  c('the customer only on Cc', true, { to: ['tony@radcliffcg.com'], cc: ['Owner@Client.com'] }),
  c('the file name in capitals', true, { file: '225-900 TEST JOB - PROPOSAL.PDF' }),
  // Dec 28 2026: RCG's own name for a revised proposal, the word Revised followed by a date (225-202, Dec 4 2026).
  c('revised, named with its date', true, { file: '225-900 Test Job - Revised 12_4_2026.pdf' }),
  c('revised with its date, as downloaded twice', true, { file: '225-900 Test Job - Revised 12_4_2026 (1).pdf' }),
  c('revised with a dashed date', true, { file: '225-900 Test Job - Revised 12-4-26.pdf' }),

  // What does not.
  c('revised something else: drawings', false, { file: '225-900 Test Job - Revised Drawings.pdf' }),
  c('revised with no date', false, { file: '225-900 Test Job - Revised.pdf' }),
  c('a revision, numbered', false, { file: '225-900 Test Job - Rev 2.pdf' }),
  c('an invoice', false, { file: '225-900 Test Job - Invoice.pdf' }),
  c('a Word file', false, { file: '225-900 Test Job - Proposal.docx' }),
  c("a sub's proposal, no job number", false, { file: 'Southern Door proposal.pdf' }),
  c('the job number not at the start', false, { file: 'Proposal 225-900 Test Job.pdf' }),
  c('a longer number that only starts the same', false, { file: '225-9001 Test Job - Proposal.pdf' }),
  c("another job's file", false, { file: '225-901 Other Job - Proposal.pdf' }),
  c("another job's send", false, { job: '225-901', file: '225-901 Other Job - Proposal.pdf' }),
  c('only inside the company', false, { to: ['tony@radcliffcg.com'], cc: ['chris@radcliffconstructiongroup.com'] }),
  c("only to Matt's personal mail", false, { to: ['matt.s.radcliff@gmail.com'] }),
  c("only to Chris's personal mail, in capitals", false, { to: ['Chris.L.Radcliff@Gmail.com'] }),
  c('only to the website address', false, { to: ['info@teamradcliff.com'] }),
  c('nobody on it', false, { to: [], cc: [] }),
  c('a recipient that is not an address', false, { to: ['Robin Brandon'] }),
  c('from outside RCG', false, { by: 'someone@gmail.com' }),
  c('from the website domain', false, { by: 'info@teamradcliff.com' }),
  c('no message id', false, { gmail_id: '' }),
  c('a message id of spaces', false, { gmail_id: '   ' }),
  c('a date that is not a date', false, { sent_at: 'last week' }),
  c('a date years ahead', false, { sent_at: '2099-01-01T00:00:00.000Z' }),
  c('a job number that is not one', false, { job: '225-90', file: '225-90 Test Job - Proposal.pdf' }, '225-90'),
];

const q = (text: string) => `'${text.replace(/'/g, "''")}'`;

/** One query: every case through estimate_sync_valid_sends(). It returns the cases the database gets wrong. */
export function proofCasesSql(cases: ProofCase[] = PROOF_CASES): string {
  const rows = cases.map((k, i) => `  (${i + 1}, ${q(k.name)}, ${q(k.job)}, ${q(JSON.stringify([k.send]))}::jsonb, ${k.proof})`);
  return [
    '-- The rule\'s examples (scripts/estimate-sync/proofCases.ts) run through the database\'s copy of the rule.',
    '-- No rows back = the database and decide.ts agree on every case.',
    'SELECT c.n, c.name, c.expected, (jsonb_array_length(public.estimate_sync_valid_sends(c.job, c.sent)) = 1) AS got',
    'FROM (VALUES',
    rows.join(',\n'),
    ') AS c(n, name, job, sent, expected)',
    'WHERE (jsonb_array_length(public.estimate_sync_valid_sends(c.job, c.sent)) = 1) IS DISTINCT FROM c.expected',
    'ORDER BY c.n;',
  ].join('\n');
}
