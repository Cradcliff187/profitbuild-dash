/**
 * A lead's timeline shows what a touch says and who logged it (docs/ESTIMATES_OUT_REVIEW.md, F1).
 *
 *   node scripts/mobile-harness/lead-touches.mjs
 *
 * The weekday mail check and the Sales chat store who-to-whom and the subject in `summary` and a short
 * preview in `body`. The timeline used to draw `body` only, so a captured e-mail read as an orphan
 * sentence and a row with a summary and no body was a bare "E-mail sent". Admin, desktop and phone:
 *   - the summary is on the row, above the preview
 *   - a row with only a summary is not blank
 *   - a row a helper logged says which helper; a row typed in the app shows the person, and no tag
 *   - the lead's estimate card shows when the estimate was sent, and no status badge
 */
import { openApp, fakeDb, USERS, DESKTOP, PHONE } from './harness.mjs';
let pass = 0, fail = 0;
const check = (n, ok, d = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  — ' + d : ''}`); };
const json = (route, body) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });

for (const [label, device] of [['desktop', DESKTOP], ['phone', PHONE]]) {
  const db = fakeDb({ user: USERS.admin });
  const tables = db.tables || db;
  const lead = tables.branch_bids[0];
  const est = tables.estimates[0];
  const project = tables.projects.find((p) => p.id === est.project_id);
  const link = { id: 'link-1', branch_bid_id: lead.id, project_id: project.id, created_at: '2026-12-01T12:00:00Z', created_by: USERS.admin.id,
    projects: { id: project.id, project_number: project.project_number, project_name: project.project_name, status: project.status } };
  lead.branch_bid_projects = [link];
  lead.project_id = project.id;
  const row = (over) => ({ target_type: 'lead', target_id: lead.id, summary: null, body: null, user_id: null, written_by: 'app',
    attachments: [], metadata: {}, created_at: over.occurred_at, ...over });
  const touches = [
    row({ id: 't1', kind: 'email_in', occurred_at: '2026-12-20T15:00:00Z', written_by: 'rcg-sales-mail-check',
      summary: 'From David Kerns: Re: Estimate for the restrooms and office flooring', body: 'Chris we are looking to do the carpet in the main area first.' }),
    row({ id: 't2', kind: 'email_out', occurred_at: '2026-12-19T15:00:00Z', written_by: 'rcg-sales-chat',
      summary: 'Matt to Steve: will take a look at Harrison as well' }),
    row({ id: 't3', kind: 'email_out', occurred_at: '2026-12-18T15:00:00Z', written_by: 'rcg-sales-mail-check',
      summary: 'Matt Radcliff to Robin Brandon: IT quote [looks like the estimate: 225-230 UC IT Add-ons - Proposal.pdf]',
      body: 'Hey Robin, attached is the proposal.', metadata: { looks_like_estimate: true, estimate_file: '225-230 UC IT Add-ons - Proposal.pdf' } }),
    row({ id: 't4', kind: 'note', occurred_at: '2026-12-17T15:00:00Z', written_by: 'app', user_id: USERS.admin.id, body: 'Typed in the app by a person.' }),
  ];
  const overrides = async (call, route) => {
    if (call.kind !== 'table' || call.method !== 'GET') return false;
    if (call.name.startsWith('lead_timeline')) { await json(route, touches); return true; }
    if (call.name.startsWith('branch_bid_projects')) { await json(route, [link]); return true; }
    if (call.name.startsWith('estimate_sends')) {
      await json(route, [
        { id: 's1', estimate_id: est.id, origin: 'mailbox', sent_at: '2026-11-11T21:24:16Z', sent_by: 'matt@radcliffcg.com', gmail_message_id: 'g1',
          to_addresses: ['robin.brandon@uchealth.com'], cc_addresses: [], subject: 'Proposal', attachment_name: 'Proposal.pdf' },
        { id: 's2', estimate_id: est.id, origin: 'mailbox', sent_at: '2026-11-20T15:00:00Z', sent_by: 'matt@radcliffcg.com', gmail_message_id: 'g2',
          to_addresses: ['robin.brandon@uchealth.com'], cc_addresses: [], subject: 'Re: Proposal', attachment_name: 'Proposal (1).pdf' },
      ]);
      return true;
    }
    return false;
  };
  const app = await openApp({ role: 'admin', device, db, fake: { overrides }, path: `/leads/${lead.id}${label === 'phone' ? '?tab=activity' : ''}` });
  const { page, errors } = app;
  await page.waitForLoadState('networkidle').catch(() => {}); await page.waitForTimeout(2500);
  const text = await page.evaluate(() => document.body.innerText);
  check(`${label}: a captured e-mail shows who it was from and its subject`, text.includes('From David Kerns: Re: Estimate for the restrooms and office flooring'));
  check(`${label}: and its preview under it`, text.includes('Chris we are looking to do the carpet in the main area first.'));
  check(`${label}: a row with a summary and no body is not blank`, text.includes('Matt to Steve: will take a look at Harrison as well'));
  check(`${label}: the mail check's rows say so`, /MAIL CHECK|Mail check/.test(text));
  check(`${label}: the Sales chat's row says so`, /SALES CHAT|Sales chat/.test(text));
  check(`${label}: the estimate mark is its own line, not a bracket in the summary`,
    text.includes('Looks like the estimate: 225-230 UC IT Add-ons - Proposal.pdf') && !text.includes('[looks like the estimate'));
  check(`${label}: a note typed in the app still shows its words`, text.includes('Typed in the app by a person.'));
  const tags = await page.evaluate(() => [...document.querySelectorAll('li')].filter((li) => li.innerText.includes('Typed in the app by a person.'))
    .map((li) => /mail check|sales chat/i.test(li.innerText)));
  check(`${label}: and carries no helper tag`, tags.length > 0 && tags.every((t) => t === false), JSON.stringify(tags));

  // The lead's estimate card (desktop: on the page; phone: under Linked jobs).
  if (label === 'phone') { await page.goto(page.url().replace('tab=activity', 'tab=jobs')); await page.waitForTimeout(2000); }
  const card = await page.evaluate(() => document.body.innerText);
  check(`${label}: the estimate card says when it was sent, the newest send`, /Sent Nov 20, 2026 · second send/.test(card), (card.match(/Sent [A-Z][a-z]{2} \d+, \d{4}[^\n]*/) || card.match(/No send on record/) || ['(not found)'])[0]);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
  check(`${label}: the page does not scroll sideways`, !wide);
  const real = errors.filter((e) => !/favicon|manifest|ResizeObserver|Failed to load resource/i.test(e));
  check(`${label}: no errors on the page`, real.length === 0, real.slice(0, 2).join(' | '));
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/lead-touches-${label}.png`, fullPage: true });
  await app.close();
}
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
