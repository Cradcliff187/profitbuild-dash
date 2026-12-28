/**
 * CLAUDE.md Rule 53: an estimate loaded from a budget sheet shows the proof that it was sent to the
 * customer, or says plainly that there is none.
 *
 *   node scripts/mobile-harness/sent-proof.mjs
 *
 * Admin, desktop and phone, a project's Estimates tab, two cases:
 *   sent      Sent twice (Nov 11, then Nov 20 with two files in one message). The NEWEST send reads as the
 *             current one: "Current proposal sent Nov 20, 2026 by Matt to robin.brandon@uchealth.com (...).
 *             This is the second send." The earlier one is one tap away and stays on record.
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
          { id: 's1', estimate_id: est.id, origin: 'mailbox', sent_at: '2026-11-11T21:24:16Z', sent_by: 'matt@radcliffcg.com', gmail_message_id: 'g1',
            to_addresses: ['robin.brandon@uchealth.com'], cc_addresses: ['tony@radcliffcg.com'], subject: 'EAP proposal', attachment_name: '225-210 UC Health EAP - Proposal.pdf' },
          // one message, two files: one send
          { id: 's2', estimate_id: est.id, origin: 'mailbox', sent_at: '2026-11-20T15:00:00Z', sent_by: 'matt@radcliffcg.com', gmail_message_id: 'g2',
            to_addresses: ['robin.brandon@uchealth.com'], cc_addresses: [], subject: 'Re: EAP proposal', attachment_name: '225-210 UC Health EAP - Proposal (1).pdf' },
          { id: 's3', estimate_id: est.id, origin: 'mailbox', sent_at: '2026-11-20T15:00:00Z', sent_by: 'matt@radcliffcg.com', gmail_message_id: 'g2',
            to_addresses: ['robin.brandon@uchealth.com'], cc_addresses: [], subject: 'Re: EAP proposal', attachment_name: '225-210 UC Health EAP - Alternate Proposal.pdf' },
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
      check(`${tag}: the newest send reads as the current one: who, when, to whom, which files`,
        /Current proposal sent Nov 20, 2026 by Matt to robin\.brandon@uchealth\.com \(225-210 UC Health EAP - Proposal \(1\)\.pdf, 225-210 UC Health EAP - Alternate Proposal\.pdf\)\. This is the second send\./.test(text),
        (text.match(/[^\n]*[Pp]roposal sent[^\n]*/) || ['(line not found)'])[0]);
      check(`${tag}: no "no record" warning`, !/No record that this estimate was sent/.test(text));
      check(`${tag}: the earlier send is not spelled out until asked for`, !/Nov 11, 2026 by Matt/.test(text));
      const urlBefore = page.url();
      await page.getByRole('button', { name: /Show the earlier send/ }).first().click();
      await page.waitForTimeout(300);
      const opened = await page.evaluate(() => document.body.innerText);
      check(`${tag}: one tap lists the earlier send, with its file`, /Nov 11, 2026 by Matt \(225-210 UC Health EAP - Proposal\.pdf\)/.test(opened),
        (opened.match(/Nov 11, 2026[^\n]*/) || ['(not found)'])[0]);
      check(`${tag}: that tap stays on the page`, page.url() === urlBefore, page.url());
      const box = await page.getByRole('button', { name: /Hide the earlier send/ }).first().boundingBox();
      // the control is a line of text; its tap area is widened by an invisible ::after (14px above and below)
      const tap = await page.getByRole('button', { name: /Hide the earlier send/ }).first().evaluate((el) => {
        const a = getComputedStyle(el, '::after');
        return el.getBoundingClientRect().height - parseFloat(a.top) - parseFloat(a.bottom);
      });
      check(`${tag}: the "earlier send" control has a thumb-sized tap area (44px or more)`, !!box && tap >= 44, `${Math.round(tap)}px`);
    } else {
      check(`${tag}: says plainly there is no record of sending`, /No record that this estimate was sent to the customer\./.test(text));
      check(`${tag}: no "proposal sent" line`, !/[Pp]roposal sent/.test(text));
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
