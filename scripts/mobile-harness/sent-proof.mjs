/**
 * CLAUDE.md Rule 53: an estimate loaded from a budget sheet shows the proof that it was sent to the
 * customer, or says plainly that there is none.
 *
 *   node scripts/mobile-harness/sent-proof.mjs
 *
 * Admin, desktop and phone, a project's Estimates tab, two cases:
 *   sent      "Proposal sent Nov 11, 2026 by Matt to robin.brandon@uchealth.com (...Proposal.pdf). Sent 2 times in all."
 *   no proof  "No record that this estimate was sent to the customer."
 * One request for the proof per page. `SHOTS=<folder>` writes screenshots.
 */
import { openApp, fakeDb, USERS, DESKTOP, PHONE } from './harness.mjs';
let pass = 0, fail = 0;
const check = (n, ok, d = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  — ' + d : ''}`); };
const SHEET = '1Cm4kfVxqS8n8yT2bU7oPp0aQe3rLw5zXcVbNmAsDfGh';
for (const [label, device] of [['desktop', DESKTOP], ['phone', PHONE]]) {
  for (const withProof of [true, false]) {
    const db = fakeDb({ user: USERS.admin });
    const tables = db.tables || db;
    const est = (tables.estimates || [])[0];
    const projectId = est.project_id;
    const overrides = async (call, route) => {
      if (call.kind === 'table' && call.name.startsWith('estimates') && call.method === 'GET' && call.url.includes('source_sheet_id=not.is.null')) {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([{ id: est.id, source_sheet_id: SHEET,
          source_sheet_url: `https://docs.google.com/spreadsheets/d/${SHEET}/edit`, source_tab: 'Copy of Budget Sheet', source_file_name: '225-210 UC Health EAP',
          source_total_cost: 134296, source_checked_at: '2026-12-22T18:02:00Z', source_sheet_modified_at: '2026-12-01T12:00:00Z' }]) });
        return true;
      }
      if (call.kind === 'table' && call.name.startsWith('estimate_sends') && call.method === 'GET') {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(withProof ? [
          { id: 's1', estimate_id: est.id, origin: 'mailbox', sent_at: '2026-11-11T21:24:16Z', sent_by: 'matt@radcliffcg.com',
            to_addresses: ['robin.brandon@uchealth.com'], cc_addresses: ['tony@radcliffcg.com'], subject: 'EAP proposal', attachment_name: '225-210 UC Health EAP - Proposal.pdf' },
          { id: 's2', estimate_id: est.id, origin: 'mailbox', sent_at: '2026-11-20T15:00:00Z', sent_by: 'matt@radcliffcg.com',
            to_addresses: ['robin.brandon@uchealth.com'], cc_addresses: [], subject: 'Re: EAP proposal', attachment_name: '225-210 UC Health EAP - Proposal (1).pdf' },
        ] : []) });
        return true;
      }
      return false;
    };
    const app = await openApp({ role: 'admin', device, db, fake: { overrides }, path: `/projects/${projectId}/estimates` });
    const { page, calls, errors } = app;
    await page.waitForLoadState('networkidle').catch(() => {}); await page.waitForTimeout(2500);
    const text = await page.evaluate(() => document.body.innerText);
    const tag = `${label}, ${withProof ? 'sent' : 'no proof'}`;
    const asked = calls.filter(c => c.url.includes('/estimate_sends')).length;
    check(`${tag}: one request for the proof of sending`, asked === 1, `${asked}`);
    if (withProof) {
      check(`${tag}: says who sent it, when, to whom and which file`,
        /Proposal sent Nov 11, 2026 by Matt to robin\.brandon@uchealth\.com \(225-210 UC Health EAP - Proposal\.pdf\)\. Sent 2 times in all\./.test(text),
        (text.match(/Proposal sent[^\n]*/) || ['(line not found)'])[0]);
      check(`${tag}: no "no record" warning`, !/No record that this estimate was sent/.test(text));
    } else {
      check(`${tag}: says plainly there is no record of sending`, /No record that this estimate was sent to the customer\./.test(text));
      check(`${tag}: no "Proposal sent" line`, !/Proposal sent/.test(text));
    }
    const wide = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
    check(`${tag}: the page does not scroll sideways`, !wide);
    const real = errors.filter(e => !/favicon|manifest|ResizeObserver|Failed to load resource/i.test(e));
    check(`${tag}: no errors on the page`, real.length === 0, real.slice(0, 2).join(' | '));
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${label}-${withProof ? 'sent' : 'no-proof'}.png` });
    await app.close();
  }
}
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
