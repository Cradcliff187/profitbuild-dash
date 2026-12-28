/**
 * CLAUDE.md Rule 56: one place to see every estimate that is out, and "set a send aside" on the job.
 *
 *   node scripts/mobile-harness/estimates-out.mjs
 *
 * Desktop and phone, every request faked:
 *   the page    admin, flag on: tiles count jobs (never dollars), the list rests on longest out first,
 *               the newest send is the current one ("second send"), jobs with no send stay closed until
 *               asked for, a tile filters, search works, a row opens the job and Back keeps the filter.
 *               One request, no live connection.
 *   flag off    the page says it is not turned on and asks the database nothing; no menu entry.
 *   field       a field worker never reaches the page.
 *   the job     "Estimate sent" on the job's Estimates tab: current send, earlier send one tap away,
 *               a set-aside send listed with its reason. Setting one aside needs a reason; a failed
 *               save keeps the reason; Put back asks first. Shown for a job with no estimate in the app.
 * `SHOTS=<folder>` writes screenshots.
 */
import { openApp, fakeDb, USERS, DESKTOP, PHONE } from './harness.mjs';
let pass = 0, fail = 0;
const check = (n, ok, d = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  — ' + d : ''}`); };
const shot = async (page, name) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: true }); };
const text = (page) => page.evaluate(() => document.body.innerText);
const settle = async (page, ms = 1500) => { await page.waitForLoadState('networkidle').catch(() => {}); await page.waitForTimeout(ms); };
const realErrors = (errors) => errors.filter((e) => !/favicon|manifest|ResizeObserver|Failed to load resource/i.test(e));

const outJob = (over) => ({
  project_id: 'x', project_number: '225-000', project_name: 'Job', client_name: 'UC Health', job_created_at: '2026-10-22T22:16:19Z',
  send_id: 's', sent_at: '2026-10-22T19:27:30Z', sent_by: 'matt@radcliffcg.com', files: [], to: ['robin.brandon@uchealth.com'], cc: [], subject: null,
  sends: 1, first_sent_at: null, days_out: 10, heard_at: null, quiet_days: 10, quiet: false, lead: null, ...over,
});
const noSend = (over) => outJob({ send_id: null, sent_at: null, sent_by: null, files: [], to: null, cc: null, sends: 0, days_out: null, quiet_days: null, ...over });

function outData(projectIds) {
  return {
    as_of: '2026-12-28T04:14:00Z', quiet_after_days: 14,
    jobs: [
      outJob({ project_id: projectIds[0], project_number: '225-192', project_name: '25 Merchant Street Pressure Wash', client_name: 'Acabay', sent_at: '2026-10-16T10:50:55Z',
        files: ['225-192 25 Merchant Street Pressure Wash - Proposal.pdf'], to: ['d.leftridge@acabayinc.com'], days_out: 72, quiet_days: 72, quiet: true,
        next_step: { text: 'Call to ask where it stands', due: '2026-12-24', owner_user_id: 'u1', owner_name: 'Matt Radcliff', on: 'job', state: 'overdue' } }),
      outJob({ project_id: projectIds[1], project_number: '225-182', project_name: 'UC Midtown Wall Protection', sent_at: '2026-10-22T19:27:30Z',
        files: ['225-182 UC Midtown Wall Protection - Revised Proposal 10_22_26.pdf'], sends: 2, first_sent_at: '2026-10-08T17:09:21Z', days_out: 66, quiet_days: 66, quiet: true }),
      outJob({ project_id: projectIds[2], project_number: '225-210', project_name: 'UC Health EAP', sent_at: '2026-12-20T15:00:00Z', sent_by: 'tony@radcliffcg.com',
        files: ['225-210 UC Health EAP - Proposal.pdf'], days_out: 8, quiet_days: 3, heard_at: '2026-12-24T15:00:00Z', lead: { id: 'l1', name: 'EAP refresh', stage: 'estimate_requested' },
        next_step: { text: 'Walk the space with Pat', due: '2099-01-05', owner_user_id: 'u2', owner_name: 'Tony Kelly', on: 'lead', state: null } }),
      noSend({ project_id: projectIds[3], project_number: '225-225', project_name: 'Columns of Wethington', client_name: 'Unassigned', job_created_at: '2026-12-14T10:47:58Z' }),
      noSend({ project_id: projectIds[4], project_number: '225-224', project_name: 'Second Street Signage', client_name: 'Acabay', job_created_at: '2026-12-10T10:00:00Z' }),
    ],
  };
}

for (const [label, device] of [['desktop', DESKTOP], ['phone', PHONE]]) {
  // ------------------------------------------------------------------ the page, flag on
  {
    const db = fakeDb({ user: USERS.admin, flags: { estimates_out: true } });
    const ids = db.tables.projects.slice(0, 5).map((p) => p.id);
    db.rpc.sales_estimates_out = () => outData(ids);
    const app = await openApp({ role: 'admin', device, db, path: '/estimates-out' });
    const { page, calls, errors } = app;
    await settle(page, 2500);
    const tag = `${label}, the page`;
    let t = await text(page);
    check(`${tag}: it opens`, /Estimates out/.test(t) && /225-192/.test(t), t.slice(0, 120).replace(/\n/g, ' | '));
    const tile = async (name) => page.getByRole('button', { name: new RegExp(`^${name}`) }).first();
    const tileValue = async (name) => (await (await tile(name)).innerText()).replace(/\s+/g, ' ');
    check(`${tag}: tiles count jobs: 3 out, 2 quiet, 1 follow-up due, 1 heard from since, 2 with no send`,
      / 3$/.test(await tileValue('Out')) && / 2$/.test(await tileValue('Quiet 14 days or more')) && / 1$/.test(await tileValue('Follow-up due')) && / 1$/.test(await tileValue('Heard from since')) && / 2$/.test(await tileValue('No send on record')),
      [await tileValue('Out'), await tileValue('Quiet 14 days or more'), await tileValue('Follow-up due'), await tileValue('Heard from since'), await tileValue('No send on record')].join(' · '));
    check(`${tag}: a row says who follows it up and when, and that it is overdue`, /Next: Call to ask where it stands · \d+ days overdue · Matt/.test(t), (t.match(/Next: Call[^\n]*/) || ['(not found)'])[0]);
    check(`${tag}: a next step that lives on the lead says so`, /Next: Walk the space with Pat · .* · Tony \(on the lead\)/.test(t), (t.match(/Next: Walk[^\n]*/) || ['(not found)'])[0]);
    check(`${tag}: a job nobody is down for says so`, /No next step/.test(t));
    check(`${tag}: no dollar figure anywhere on the page`, !/\$\s?\d/.test(t));
    const rowNumbers = async () => page.locator('ul[aria-label] > li').evaluateAll((els) => els.map((el) => (el.innerText.match(/\d{3}-\d{3,}/) || [''])[0]));
    check(`${tag}: longest out first`, (await rowNumbers()).join(',') === '225-192,225-182,225-210', (await rowNumbers()).join(','));
    check(`${tag}: the newest send reads as the current one, and says which send it is`,
      /Sent Oct 22, 2026 by Matt · second send/.test(t), (t.match(/Sent Oct 22[^\n]*/) || ['(not found)'])[0]);
    check(`${tag}: how long it has been out, and the quiet mark`, /66 days out/.test(t) && /Quiet/.test(t));
    check(`${tag}: a reply logged after the send is shown`, /Heard Dec 24/.test(t));
    check(`${tag}: jobs with no send are not spelled out until asked for`, !/225-225/.test(t) && /2 more jobs at Estimating with no send on record/.test(t));
    const asked = calls.filter((c) => c.kind === 'rpc' && c.name === 'sales_estimates_out').length;
    check(`${tag}: one request for the list`, asked === 1, `${asked}`);
    check(`${tag}: no live connection`, calls.filter((c) => c.kind === 'realtime').length === 0);
    const sizes = await page.evaluate(() => ({
      tile: Math.min(...[...document.querySelectorAll('button[aria-pressed]')].map((b) => b.getBoundingClientRect().height)),
      row: Math.min(...[...document.querySelectorAll('ul[aria-label] > li > button')].map((b) => b.getBoundingClientRect().height)),
      wide: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    }));
    check(`${tag}: tiles and rows are thumb-sized (44px or more)`, sizes.tile >= 44 && sizes.row >= 44, `tile ${Math.round(sizes.tile)}px, row ${Math.round(sizes.row)}px`);
    check(`${tag}: the page does not scroll sideways`, !sizes.wide);
    if (label === 'desktop') {
      check(`${tag}: the menu has the entry`, await page.locator('[data-sidebar="menu-button"]', { hasText: 'Estimates out' }).count() > 0);
      const lit = await page.locator('[data-sidebar="menu-button"][data-active="true"]').allInnerTexts();
      check(`${tag}: it is the only entry lit up ("Estimates" is not)`, lit.length === 1 && /Estimates out/.test(lit[0]), JSON.stringify(lit));
    }
    await shot(page, `${label}-page`);

    // a tile filters
    await (await tile('Quiet 14 days or more')).click(); await page.waitForTimeout(300);
    check(`${tag}: the Quiet tile shows only the quiet jobs`, (await rowNumbers()).join(',') === '225-192,225-182', (await rowNumbers()).join(','));

    // the follow-up tile
    await (await tile('Follow-up due')).click(); await page.waitForTimeout(300);
    check(`${tag}: the Follow-up due tile shows only those jobs`, (await rowNumbers()).join(',') === '225-192', (await rowNumbers()).join(','));
    await (await tile('Quiet 14 days or more')).click(); await page.waitForTimeout(300);

    // search
    await page.locator('input[placeholder^="Search job"]').first().fill('merchant'); await page.waitForTimeout(400);
    check(`${tag}: search narrows the list`, (await rowNumbers()).join(',') === '225-192', (await rowNumbers()).join(','));

    // a row opens the job; Back keeps the tile and the search
    await page.locator('ul[aria-label] > li > button').first().click();
    await page.waitForURL(/\/projects\/.+\/estimates/, { timeout: 8000 }).catch(() => {});
    check(`${tag}: a row opens the job's Estimates tab`, new RegExp(`/projects/${ids[0]}/estimates`).test(page.url()), page.url());
    await page.goBack(); await settle(page, 1200);
    const pressed = await (await tile('Quiet 14 days or more')).getAttribute('aria-pressed');
    const kept = await page.locator('input[placeholder^="Search job"]').first().inputValue();
    check(`${tag}: Back keeps the tile and the search`, pressed === 'true' && kept === 'merchant' && (await rowNumbers()).join(',') === '225-192', `pressed ${pressed}, search "${kept}"`);

    // the closed group
    await page.locator('input[placeholder^="Search job"]').first().fill(''); await page.waitForTimeout(300);
    await (await tile('No send on record')).click(); await page.waitForTimeout(300);
    t = await text(page);
    check(`${tag}: asked for, the jobs with no send are listed, newest job first`, (await rowNumbers()).join(',') === '225-225,225-224' && /No send on record/.test(t), (await rowNumbers()).join(','));
    await shot(page, `${label}-page-no-send`);
    check(`${tag}: no errors on the page`, realErrors(errors).length === 0, realErrors(errors).slice(0, 2).join(' | '));
    await app.close();
  }

  // ------------------------------------------------------------------ flag off
  {
    const db = fakeDb({ user: USERS.admin, flags: { estimates_out: false } });
    db.rpc.sales_estimates_out = () => outData(db.tables.projects.slice(0, 5).map((p) => p.id));
    const app = await openApp({ role: 'admin', device, db, path: '/estimates-out' });
    await settle(app.page, 2000);
    const t = await text(app.page);
    const tag = `${label}, flag off`;
    check(`${tag}: the page says it is not turned on`, /not turned on for your account/.test(t) && !/225-192/.test(t));
    check(`${tag}: it asks the database for nothing`, app.calls.filter((c) => c.kind === 'rpc' && c.name === 'sales_estimates_out').length === 0);
    if (label === 'desktop') check(`${tag}: no menu entry`, await app.page.locator('[data-sidebar="menu-button"]', { hasText: 'Estimates out' }).count() === 0
      && await app.page.locator('[data-sidebar="menu-button"]', { hasText: 'Leads' }).count() > 0);
    await app.close();
  }

  // ------------------------------------------------------------------ a field worker
  {
    const db = fakeDb({ user: USERS.field, flags: { estimates_out: true } });
    db.rpc.sales_estimates_out = () => outData(db.tables.projects.slice(0, 5).map((p) => p.id));
    const app = await openApp({ role: 'field', device, db, path: '/estimates-out' });
    await settle(app.page, 2500);
    const tag = `${label}, field worker`;
    check(`${tag}: is sent away from the page`, !/\/estimates-out/.test(app.page.url()), app.page.url());
    check(`${tag}: the list is never asked for`, app.calls.filter((c) => c.kind === 'rpc' && c.name === 'sales_estimates_out').length === 0);
    await app.close();
  }

  // ------------------------------------------------------------------ the job's "Estimate sent" card
  for (const mode of ['with an estimate', 'no estimate in the app', 'save fails', 'flag off']) {
    const db = fakeDb({ user: USERS.admin, flags: { estimates_out: mode !== 'flag off' } });
    const est = db.tables.estimates[0];
    const projectId = est.project_id;
    const row = (over) => ({ id: 's1', project_id: projectId, estimate_id: null, origin: 'mailbox', sent_at: '2026-10-08T17:09:21Z', sent_by: 'matt@radcliffcg.com', gmail_message_id: 'g1',
      to_addresses: ['robin.brandon@uchealth.com'], cc_addresses: [], subject: 'Proposal', attachment_name: '225-182 UC Midtown Wall Protection - Proposal.pdf', set_aside_at: null, set_aside_reason: null, ...over });
    const sends = [
      row({ id: 's0', gmail_message_id: 'g0', sent_at: '2026-05-11T15:00:00Z', attachment_name: '225-182 UC 1st floor Refresh - Proposal.pdf', set_aside_at: '2026-12-28T05:00:00Z', set_aside_reason: 'This file belongs to job 225-121' }),
      row({}),
      row({ id: 's2', gmail_message_id: 'g2', sent_at: '2026-10-22T19:27:30Z', attachment_name: '225-182 UC Midtown Wall Protection - Revised Proposal 10_22_26.pdf' }),
    ];
    const rpcCalls = [];
    const overrides = async (call, route) => {
      if (call.kind === 'table' && call.name.startsWith('estimate_sends') && call.method === 'GET' && call.url.includes('project_id=eq.')) {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(sends) });
        return true;
      }
      if (call.kind === 'table' && call.name.startsWith('estimate_sends') && call.method === 'GET') {
        await route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
        return true;
      }
      if (call.kind === 'table' && call.name.startsWith('lead_timeline') && call.method === 'GET' && call.url.includes('target_type=eq.job')) {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([
          { id: 't2', kind: 'note', occurred_at: '2026-12-28T05:00:00Z', summary: 'Set aside the send of May 11, 2026', body: 'This file belongs to job 225-121', written_by: 'app', metadata: {}, user_id: USERS.admin.id },
          { id: 't1', kind: 'email_out', occurred_at: '2026-10-22T19:27:30Z', summary: 'matt@radcliffcg.com to robin.brandon@uchealth.com: Revised proposal', body: null, written_by: 'rcg-sales-mail-check', metadata: {}, user_id: null },
        ]) });
        return true;
      }
      if (call.kind === 'rpc' && call.name === 'estimate_send_set_aside') {
        const body = route.request().postDataJSON();
        rpcCalls.push(body);
        if (mode === 'save fails') { await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ message: 'harness: the save failed' }) }); return true; }
        const hit = sends.find((s) => s.id === body.p_send_id);
        if (hit) { hit.set_aside_at = body.p_restore ? null : '2026-12-28T06:00:00Z'; hit.set_aside_reason = body.p_restore ? null : body.p_reason; }
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: body.p_restore ? 'put_back' : 'set_aside', rows: 1 }) });
        return true;
      }
      if (mode === 'no estimate in the app' && call.kind === 'table' && call.name.startsWith('estimates') && call.method === 'GET') {
        await route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
        return true;
      }
      return false;
    };
    const app = await openApp({ role: 'admin', device, db, fake: { overrides }, path: `/projects/${projectId}/estimates` });
    const { page, calls, errors } = app;
    await settle(page, 2500);
    const tag = `${label}, the job, ${mode}`;
    const card = page.locator('[aria-label="Estimate sent"]');
    const byJob = calls.filter((c) => c.kind === 'table' && c.name.startsWith('estimate_sends') && c.url.includes('project_id=eq.')).length;

    if (mode === 'flag off') {
      check(`${tag}: no card, and the sends are not asked for by job`, await card.count() === 0 && byJob === 0, `cards ${await card.count()}, requests ${byJob}`);
      await app.close();
      continue;
    }

    let t = await card.innerText().catch(() => '');
    check(`${tag}: the newest send that counts is the current one`,
      /Current proposal sent Oct 22, 2026 by Matt to robin\.brandon@uchealth\.com\. This is the second send\./.test(t), (t.match(/[^\n]*proposal sent[^\n]*/i) || ['(not found)'])[0]);
    check(`${tag}: one request for the job's sends`, byJob === 1, `${byJob}`);

    if (mode === 'no estimate in the app') {
      const all = await text(page);
      check(`${tag}: the card shows above "No Estimate"`, /No Estimate/.test(all) && /Estimate sent/.test(all));
      await shot(page, `${label}-job-no-estimate`);
      check(`${tag}: no errors on the page`, realErrors(errors).length === 0, realErrors(errors).slice(0, 2).join(' | '));
      await app.close();
      continue;
    }

    if (mode === 'with an estimate') {
      check(`${tag}: the earlier send is not spelled out until asked for`, !/Sent Oct 8, 2026/.test(t));
      await card.getByRole('button', { name: /Show the earlier send/ }).click(); await page.waitForTimeout(200);
      t = await card.innerText();
      check(`${tag}: one tap lists the earlier send`, /Sent Oct 8, 2026 by Matt/.test(t));
      check(`${tag}: a send set aside is listed with its reason and does not count`,
        /Set aside: the send of May 11, 2026 by Matt \(225-182 UC 1st floor Refresh - Proposal\.pdf\)\. It does not count\./.test(t) && /Why: This file belongs to job 225-121/.test(t),
        (t.match(/Set aside:[^\n]*/) || ['(not found)'])[0]);
      await card.getByRole('button', { name: /Show what is logged on this job \(2\)/ }).click(); await page.waitForTimeout(200);
      t = await card.innerText();
      check(`${tag}: what is logged on the job is readable: who wrote it, or which helper`, /Harness Admin/.test(t) && /MAIL CHECK|Mail check/.test(t) && /Revised proposal/.test(t));
      await shot(page, `${label}-job-card`);
    }

    // set the current send aside: a reason is required
    await card.getByRole('button', { name: 'Set aside' }).first().click(); await page.waitForTimeout(300);
    const dialog = page.getByRole('dialog');
    const confirmBtn = dialog.getByRole('button', { name: 'Set aside' });
    check(`${tag}: the dialog will not save without a reason`, await confirmBtn.isDisabled());
    await dialog.locator('textarea').fill('   '); await page.waitForTimeout(100);
    check(`${tag}: spaces are not a reason`, await confirmBtn.isDisabled());
    await dialog.locator('textarea').fill('Sent to the wrong address');
    const size = await confirmBtn.boundingBox();
    check(`${tag}: the dialog's buttons are thumb-sized`, !!size && size.height >= 44, `${Math.round(size?.height ?? 0)}px`);
    if (label === 'phone') {
      // the keyboard takes roughly the bottom 40% of a phone: the whole dialog, buttons included, must sit above it
      const box = await dialog.boundingBox();
      const vh = page.viewportSize().height;
      check(`${tag}: the dialog sits in the top of the screen, clear of the keyboard`, !!box && box.y + box.height <= vh * 0.6, `bottom edge at ${Math.round(((box?.y ?? 0) + (box?.height ?? 0)) / vh * 100)}% of the screen`);
      await shot(page, `${label}-job-dialog-${mode.replace(/ /g, '-')}`);
    }
    // A double tap on a save that works is one request. A failed save may be tried again, so that case taps once.
    if (mode === 'save fails') await confirmBtn.click(); else await confirmBtn.dblclick({ delay: 30 }).catch(() => {});
    await page.waitForTimeout(900);

    if (mode === 'save fails') {
      check(`${tag}: the request was made`, rpcCalls.length === 1, `${rpcCalls.length}`);
      check(`${tag}: the dialog stays open with the reason still in it`, await dialog.isVisible() && (await dialog.locator('textarea').inputValue()) === 'Sent to the wrong address');
      const all = await text(page);
      check(`${tag}: it says the save failed`, /Could not set the send aside/.test(all));
    } else {
      check(`${tag}: one request even on a double tap, with the send and the reason`,
        rpcCalls.length === 1 && rpcCalls[0].p_send_id === 's2' && rpcCalls[0].p_reason === 'Sent to the wrong address' && rpcCalls[0].p_restore === false, JSON.stringify(rpcCalls));
      await page.waitForTimeout(600);
      t = await card.innerText();
      check(`${tag}: the list is read again: the earlier send is now the only one that counts`, /Proposal sent Oct 8, 2026 by Matt/.test(t) && !/second send/.test(t), (t.match(/[^\n]*roposal sent[^\n]*/) || ['(not found)'])[0]);
      check(`${tag}: the dialog closed`, !(await dialog.isVisible().catch(() => false)));

      // put one back: it asks first
      await card.getByRole('button', { name: 'Put back' }).first().click(); await page.waitForTimeout(300);
      const ask = page.getByRole('alertdialog');
      check(`${tag}: Put back asks first`, await ask.isVisible() && rpcCalls.length === 1);
      await ask.getByRole('button', { name: 'Put back' }).click(); await page.waitForTimeout(900);
      check(`${tag}: Put back sends the request to put it back`, rpcCalls.length === 2 && rpcCalls[1].p_restore === true, JSON.stringify(rpcCalls[1] ?? null));
    }
    const wide = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
    check(`${tag}: the page does not scroll sideways`, !wide);
    const real = realErrors(errors).filter((e) => mode !== 'save fails' || !/500|harness: the save failed/.test(e));
    check(`${tag}: no errors on the page`, real.length === 0, real.slice(0, 2).join(' | '));
    await app.close();
  }
}
// ------------------------------------------------------------------ the phone job hub
for (const role of ['admin', 'field']) {
  const db = fakeDb({ user: USERS[role], flags: { estimates_out: true } });
  const projectId = db.tables.estimates[0].project_id;
  const overrides = async (call, route) => {
    if (call.kind === 'table' && call.name.startsWith('estimate_sends') && call.method === 'GET') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(call.url.includes('project_id=eq.') ? [
        { id: 's1', project_id: projectId, estimate_id: null, origin: 'mailbox', sent_at: '2026-10-08T17:09:21Z', sent_by: 'matt@radcliffcg.com', gmail_message_id: 'g1', to_addresses: ['robin.brandon@uchealth.com'], cc_addresses: [], subject: null, attachment_name: 'a.pdf', set_aside_at: null, set_aside_reason: null },
        { id: 's2', project_id: projectId, estimate_id: null, origin: 'mailbox', sent_at: '2026-10-22T19:27:30Z', sent_by: 'matt@radcliffcg.com', gmail_message_id: 'g2', to_addresses: ['robin.brandon@uchealth.com'], cc_addresses: [], subject: null, attachment_name: 'b.pdf', set_aside_at: null, set_aside_reason: null },
      ] : []) });
      return true;
    }
    return false;
  };
  const app = await openApp({ role, device: PHONE, db, fake: { overrides }, path: `/projects/${projectId}/schedule` });
  await settle(app.page, 2500);
  const t = await text(app.page);
  const asked = app.calls.filter((c) => c.kind === 'table' && c.name.startsWith('estimate_sends')).length;
  if (role === 'admin') {
    check('phone, job hub, admin: the Estimates row says when the proposal last went out', /Sent Oct 22, 2026 · second send/.test(t), (t.match(/Estimates & quotes[^]*?\n[^\n]*/) || ['(row not found)'])[0].replace(/\n/g, ' | '));
    check('phone, job hub, admin: one request for it', asked === 1, `${asked}`);
  } else {
    check('phone, job hub, field worker: nothing about sends is asked for or shown', asked === 0 && !/second send/.test(t), `${asked} requests`);
  }
  check(`phone, job hub, ${role}: no errors on the page`, realErrors(app.errors).length === 0, realErrors(app.errors).slice(0, 2).join(' | '));
  await app.close();
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
