/**
 * CLAUDE.md Rule 58: Finds, what the sales scout found, with a person's yes / no / later.
 *
 *   node scripts/mobile-harness/finds.mjs
 *
 * Desktop and phone, every request faked:
 *   the page    admin, flag on: tiles count finds (never dollars); the list rests on EVERY find that is
 *               waiting, under 3 included; a find whose date has passed is not on it; dated finds first;
 *               a tile narrows it; search finds a find by its number. One request, no live connection.
 *   a find      a row opens it in full (its number is in the address); Yes, Later and No at the bottom.
 *               No needs a reason, "Other" needs a few words; Later needs a date; a failed save keeps
 *               what was chosen; after an answer the next find opens. A yes sends the lead's name, its
 *               next step with a date, and the client when the box is ticked.
 *   several     tick two, one No for both, one request.
 *   answered    lists what was answered and what ran out; a no can be taken off.
 *   links       /finds?find=N opens that find; a number that is not there says so; a lead made from a
 *               find links back to it.
 *   flag off    the page says it is not turned on and asks the database nothing; no menu entry.
 *   field       a field worker never reaches the page.
 * `SHOTS=<folder>` writes screenshots.
 */
import { openApp, fakeDb, USERS, DESKTOP, PHONE } from './harness.mjs';
let pass = 0, fail = 0;
const check = (n, ok, d = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  — ' + d : ''}`); };
const shot = async (page, name) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: false }); };
const text = (page) => page.evaluate(() => document.body.innerText);
const settle = async (page, ms = 1500) => { await page.waitForLoadState('networkidle').catch(() => {}); await page.waitForTimeout(ms); };
const realErrors = (errors) => errors.filter((e) => !/favicon|manifest|ResizeObserver|Failed to load resource/i.test(e));

const TODAY = '2026-12-29';
const CLIENT = { id: '0ca785a2-b739-4f13-9e2b-15250cedd54e', name: 'UC Health' };
const find = (over) => ({
  id: 0, found_on: '2026-12-22', kind: 'signal', source: 'Cincinnati permits', source_url: 'https://example.org/find',
  title: 'Find', owner: 'not stated', location: 'Cincinnati, OH', scope: 'Interior alteration', value_text: 'not stated',
  due_on: null, prebid_on: null, docs_how: 'Permit record online', why: 'A commercial alteration permit, early', score: 2,
  first_move: 'Call the owner listed on the permit.', created_by: 'scout', updated_at: '2026-12-22T10:08:00Z',
  state: 'waiting', days_left: null, age_days: 7, feedback: null, feedback_at: null, feedback_written_by: null, feedback_by_name: null,
  no_reason: null, feedback_note: null, later_until: null, changed_since_answer: false, client: null, lead: null, ...over,
});

/** A small copy of the real table's shape on Dec 29 2026: dated bids, undated signals, under-3 finds, ones that ran out. */
function findsData() {
  return {
    as_of: '2026-12-29T15:00:00Z', today: TODAY, older_left_out: 3,
    no_reasons: ['not_our_work', 'too_small', 'too_big', 'too_far', 'too_late', 'cant_bid', 'not_this_owner', 'already_on_it', 'other'],
    finds: [
      find({ id: 96, kind: 'bid', source: 'Bid Banana', title: 'Kenton County Schools: restroom renovation', owner: 'Kenton County Schools', location: 'Fort Wright, KY',
        due_on: '2027-01-08', days_left: 10, score: 4, why: 'Interior renovation in an occupied school', first_move: 'Download the documents and ask for the pre-bid date.' }),
      find({ id: 99, kind: 'bid', source: 'Bid Banana', title: 'Boone County: clerk office refresh', owner: 'Boone County Fiscal Court', location: 'Burlington, KY',
        due_on: '2027-01-04', days_left: 6, score: 3.5, value_text: '$50,000 budget stated', why: 'Small public interior job, close to the office' }),
      find({ id: 104, kind: 'social', source: 'LinkedIn', title: 'UC Health dental clinic expansion', owner: 'UC Health', location: 'Cincinnati, OH',
        score: 4.5, why: 'An existing client says it is growing a clinic', first_move: 'Hi Robin, saw the note about the dental clinic.', client: CLIENT }),
      find({ id: 83, title: 'Office alteration, 300 Main', score: 3, age_days: 28 }),
      find({ id: 84, title: 'Tenant finish, 12 Elm', score: 2.5, age_days: 20 }),
      find({ id: 85, title: 'Restaurant hood, 9 Vine', score: 2, age_days: 35 }),
      find({ id: 12, kind: 'bid', source: 'Bid Banana', title: 'Covington library shelving', due_on: '2026-12-14', days_left: -15, score: 3.5, state: 'ran_out', age_days: 40 }),
      find({ id: 40, title: 'Warehouse racking, 77 Dock', score: 3.5, state: 'no', feedback: 'no', no_reason: 'not_our_work',
        feedback_at: '2026-12-28T15:00:00Z', feedback_by_name: 'Harness Admin', feedback_written_by: 'app' }),
    ],
  };
}

/** A fake of the three functions that keeps what was asked and answers like the database would. */
function wire(db) {
  const state = findsData();
  const asked = [];
  const answer = (f, a) => {
    if (a.p_answer === 'no') Object.assign(f, { state: 'no', feedback: 'no', no_reason: a.p_reason, feedback_note: a.p_note, feedback_at: '2026-12-29T16:00:00Z', feedback_by_name: 'Harness Admin' });
    else if (a.p_answer === 'later') Object.assign(f, { state: 'later', feedback: 'later', later_until: a.p_later_until, feedback_at: '2026-12-29T16:00:00Z', feedback_by_name: 'Harness Admin' });
    else if (a.p_answer === 'clear') Object.assign(f, { state: 'waiting', feedback: null, no_reason: null, later_until: null, feedback_at: null, feedback_by_name: null, feedback_note: null });
    else Object.assign(f, { state: 'yes', feedback: 'yes', feedback_at: '2026-12-29T16:00:00Z', feedback_by_name: 'Harness Admin',
      lead: { id: 'aaaaaaaa-0000-4000-8000-000000000001', name: a.p_lead.name, stage: 'new', closed_reason: null, deleted: false, last_contact_at: null, next_step: a.p_lead.next_step, next_step_due: a.p_lead.next_step_due, jobs: [] } });
  };
  db.rpc.sales_list_finds = () => state;
  db.rpc.sales_answer_find = (a) => {
    asked.push({ fn: 'sales_answer_find', ...a });
    const f = state.finds.find((x) => x.id === a.p_find_id);
    answer(f, a);
    return { find_id: a.p_find_id, answer: a.p_answer === 'clear' ? null : a.p_answer, lead_id: f.lead?.id };
  };
  db.rpc.sales_answer_finds = (a) => {
    asked.push({ fn: 'sales_answer_finds', ...a });
    for (const id of a.p_find_ids) answer(state.finds.find((x) => x.id === id), a);
    return { answer: a.p_answer, finds: a.p_find_ids.length };
  };
  return { state, asked };
}

for (const [label, device] of [['desktop', DESKTOP], ['phone', PHONE]]) {
  // ------------------------------------------------------------------ the page, flag on
  {
    const db = fakeDb({ user: USERS.admin, flags: { sales_finds: true } });
    const { asked } = wire(db);
    let failNext = false;
    const overrides = async (call, route) => {
      if (failNext && call.kind === 'rpc' && call.name === 'sales_answer_find') {
        failNext = false;
        await route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ code: 'P0001', message: 'the database said no' }) });
        return true;
      }
      return false;
    };
    const app = await openApp({ role: 'admin', device, db, fake: { overrides }, path: '/finds' });
    const { page, calls, errors } = app;
    await settle(page, 2500);
    const tag = `${label}, the page`;
    let t = await text(page);
    check(`${tag}: it opens`, /Finds/.test(t) && /Kenton County Schools/.test(t), t.slice(0, 120).replace(/\n/g, ' | '));
    const tile = (name) => page.locator('button[aria-pressed]', { hasText: name }).first();
    const tileValue = async (name) => (await tile(name).innerText()).replace(/\s+/g, ' ');
    const want = { 'Waiting': 6, 'Has a due date': 2, 'Scored 3 and up': 4, 'Scored under 3': 2, 'Answered or ran out': 2 };
    const got = {};
    for (const name of Object.keys(want)) got[name] = Number((await tileValue(name)).match(/(\d+)$/)?.[1]);
    check(`${tag}: tiles count finds: 6 waiting, 2 with a due date, 4 at 3 and up, 2 under 3, 2 answered or ran out`,
      Object.keys(want).every((k) => got[k] === want[k]), JSON.stringify(got));
    const rowIds = async () => page.locator('ul[aria-label="Finds"] > li').evaluateAll((els) => els.map((el) => Number((el.innerText.match(/#(\d+)/) || [])[1])));
    check(`${tag}: every waiting find is listed, under 3 included; dated first by date, then score`, (await rowIds()).join(',') === '99,96,104,83,84,85', (await rowIds()).join(','));
    check(`${tag}: a find whose date has passed, and one already answered, are not on the list`, !/Covington library/.test(t) && !/Warehouse racking/.test(t));
    check(`${tag}: a row says when it is due`, /Due Jan 4 · 6 days/.test(t) && /Due Jan 8 · 10 days/.test(t));
    check(`${tag}: a find that looks like a client says so`, /Client: UC Health/.test(t));
    check(`${tag}: no dollar figure on the list`, !/\$\s?\d/.test(t));
    check(`${tag}: one request for the list`, calls.filter((c) => c.kind === 'rpc' && c.name === 'sales_list_finds').length === 1);
    check(`${tag}: no live connection`, calls.filter((c) => c.kind === 'realtime').length === 0);
    const sizes = await page.evaluate(() => ({
      tile: Math.min(...[...document.querySelectorAll('button[aria-pressed]')].map((b) => b.getBoundingClientRect().height)),
      row: Math.min(...[...document.querySelectorAll('ul[aria-label="Finds"] > li > button')].map((b) => b.getBoundingClientRect().height)),
      tick: Math.min(...[...document.querySelectorAll('ul[aria-label="Finds"] > li > label')].map((b) => Math.min(b.getBoundingClientRect().height, b.getBoundingClientRect().width))),
      wide: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    }));
    check(`${tag}: tiles, rows and tick boxes are thumb-sized (44px or more)`, sizes.tile >= 44 && sizes.row >= 44 && sizes.tick >= 44, `tile ${Math.round(sizes.tile)}, row ${Math.round(sizes.row)}, tick ${Math.round(sizes.tick)}`);
    check(`${tag}: the page does not scroll sideways`, !sizes.wide);
    if (label === 'desktop') {
      check(`${tag}: the menu has the entry`, await page.locator('[data-sidebar="menu-button"]', { hasText: 'Finds' }).count() > 0);
      const lit = await page.locator('[data-sidebar="menu-button"][data-active="true"]').allInnerTexts();
      check(`${tag}: it is the only entry lit up`, lit.length === 1 && /Finds/.test(lit[0]), JSON.stringify(lit));
    }
    await shot(page, `${label}-finds`);

    // a tile narrows, search finds by number
    await tile('Scored under 3').click(); await page.waitForTimeout(300);
    check(`${tag}: the under-3 tile shows only those`, (await rowIds()).join(',') === '84,85', (await rowIds()).join(','));
    await tile('Scored under 3').click(); await page.waitForTimeout(300);
    const search = page.locator('input[placeholder^="Search title"]').first();
    await search.fill('#104'); await page.waitForTimeout(400);
    check(`${tag}: search finds a find by its number`, (await rowIds()).join(',') === '104', (await rowIds()).join(','));
    await search.fill(''); await page.waitForTimeout(300);

    // open a find
    const sheet = page.locator('[role="dialog"]').last();
    await page.locator('ul[aria-label="Finds"] > li > button').nth(3).click(); await page.waitForTimeout(600);   // #83
    check(`${tag}: a row opens the find, and its number is in the address`, /[?&]find=83\b/.test(page.url()) && /Office alteration, 300 Main/.test(await sheet.innerText()), page.url());
    let s = await sheet.innerText();
    check(`${tag}: the find says why it is here, its first move, and where it is in the list`, /Why it is here/i.test(s) && /Call the owner listed on the permit/.test(s) && /4 of 6/.test(s), s.slice(0, 160).replace(/\n/g, ' | '));
    const answerButtons = await sheet.locator('button', { hasText: /^(No|Later|Yes)$/ }).evaluateAll((els) => els.map((b) => Math.round(b.getBoundingClientRect().height)));
    check(`${tag}: Yes, Later and No are at the bottom, 44px or more`, answerButtons.length === 3 && Math.min(...answerButtons) >= 44, answerButtons.join(','));
    const fits = await sheet.evaluate((el) => { const r = el.getBoundingClientRect(); return r.right <= window.innerWidth + 1 && r.bottom <= window.innerHeight + 1 && r.top >= -1; });
    check(`${tag}: the find fits the screen`, fits);
    await shot(page, `${label}-find-open`);

    // No: a reason is required; a failed save keeps it; then it saves and the next find opens
    await sheet.getByRole('button', { name: 'No', exact: true }).click(); await page.waitForTimeout(300);
    const sayNo = sheet.getByRole('button', { name: 'Say no' });
    check(`${tag}: a no cannot be saved without a reason`, await sayNo.isDisabled());
    await sheet.getByRole('radio', { name: 'Other' }).click();
    check(`${tag}: "Other" needs a few words first`, await sayNo.isDisabled());
    await sheet.locator('textarea').fill('A sister company has it'); await page.waitForTimeout(100);
    failNext = true;
    await sayNo.click(); await page.waitForTimeout(900);
    s = await sheet.innerText();
    check(`${tag}: a save that fails keeps the reason and the words, and says so`,
      /Say no/.test(s) && (await sheet.locator('textarea').inputValue()) === 'A sister company has it' && (await sheet.getByRole('radio', { name: 'Other' }).getAttribute('aria-checked')) === 'true' && /did not save/.test(await text(page)));
    await sheet.getByRole('radio', { name: 'Too small' }).click();
    await sayNo.dblclick(); await page.waitForTimeout(900);
    const noCalls = asked.filter((a) => a.fn === 'sales_answer_find' && a.p_find_id === 83);
    check(`${tag}: the no is sent once, with its reason, as the app`, noCalls.length === 1 && noCalls[0].p_answer === 'no' && noCalls[0].p_reason === 'too_small' && noCalls[0].p_written_by === 'app', JSON.stringify(noCalls.map((c) => [c.p_answer, c.p_reason])));
    check(`${tag}: after the answer the next find opens`, /[?&]find=84\b/.test(page.url()) && /Tenant finish, 12 Elm/.test(await sheet.innerText()), page.url());
    check(`${tag}: the answered find has left the list and the count`, !(await rowIds()).includes(83) && / 5$/.test(await tileValue('Waiting')), await tileValue('Waiting'));

    // Later: a date is required; the 1 week chip sets it
    await sheet.getByRole('button', { name: 'Later', exact: true }).click(); await page.waitForTimeout(300);
    const later = sheet.getByRole('button', { name: 'Later', exact: true });
    check(`${tag}: a later cannot be saved without a date`, await later.isDisabled());
    await sheet.getByRole('radio', { name: '1 week' }).click(); await page.waitForTimeout(100);
    await later.click(); await page.waitForTimeout(900);
    const laterCall = asked.find((a) => a.fn === 'sales_answer_find' && a.p_find_id === 84);
    check(`${tag}: later sends the date it comes back (a week from the database's today)`, laterCall?.p_answer === 'later' && laterCall?.p_later_until === '2027-01-05', JSON.stringify(laterCall && [laterCall.p_answer, laterCall.p_later_until]));

    // Yes: on the find that looks like a client
    await page.locator('[role="dialog"] button[aria-label="Previous find"]').click().catch(() => {});
    await page.goto(page.url().replace(/find=\d+/, 'find=104')); await settle(page, 1500);
    await page.locator('[role="dialog"]').last().getByRole('button', { name: 'Yes', exact: true }).click(); await page.waitForTimeout(300);
    const yesSheet = page.locator('[role="dialog"]').last();
    s = await yesSheet.innerText();
    check(`${tag}: a yes says it makes a lead, not a job`, /makes this a lead/i.test(s) && /does not make a job/i.test(s));
    check(`${tag}: the lead's name, next step and date are filled in and can be changed`,
      (await yesSheet.locator('#find-yes-name').inputValue()) === 'UC Health dental clinic expansion' && (await yesSheet.locator('#find-yes-step').inputValue()) === 'Make the first move' && /^\d{4}-\d{2}-\d{2}$/.test(await yesSheet.locator('#find-yes-due').inputValue()));
    check(`${tag}: the client it looks like is offered, ticked, and the first move is shown`, /This is client UC Health/.test(s) && /Hi Robin, saw the note/.test(s) && (await yesSheet.getByRole('checkbox').getAttribute('aria-checked')) === 'true');
    await shot(page, `${label}-find-yes`);
    await yesSheet.locator('#find-yes-step').fill('Text Robin about the clinic');
    await yesSheet.getByRole('button', { name: 'Make it a lead' }).click(); await page.waitForTimeout(900);
    const yesCall = asked.find((a) => a.fn === 'sales_answer_find' && a.p_find_id === 104);
    check(`${tag}: the yes sends the lead's name, next step, date and client`,
      yesCall?.p_answer === 'yes' && yesCall.p_lead?.name === 'UC Health dental clinic expansion' && yesCall.p_lead?.next_step === 'Text Robin about the clinic' && /^\d{4}-\d{2}-\d{2}$/.test(yesCall.p_lead?.next_step_due ?? '') && yesCall.p_lead?.client_id === CLIENT.id,
      JSON.stringify(yesCall?.p_lead));
    check(`${tag}: it says a lead was made and offers to open it`, /It is a lead now/.test(await text(page)) && /Open lead/.test(await text(page)));

    // close the sheet, tick two, one no for both
    await page.keyboard.press('Escape'); await page.waitForTimeout(400);
    check(`${tag}: closing the find takes its number out of the address`, !/find=/.test(page.url()), page.url());
    const ticks = page.locator('ul[aria-label="Finds"] > li > label');
    await ticks.nth(0).click(); await ticks.nth(1).click(); await page.waitForTimeout(300);
    const bar = page.getByRole('region', { name: 'Answer the ticked finds' });
    check(`${tag}: ticking two finds offers one answer for both`, /2 ticked/.test(await bar.innerText()));
    const barBox = await bar.boundingBox();
    const view = page.viewportSize();
    check(`${tag}: the bar is pinned to the bottom of the screen`, !!barBox && barBox.y + barBox.height <= view.height + 1 && barBox.y > view.height * 0.6, JSON.stringify(barBox && { y: Math.round(barBox.y), h: Math.round(barBox.height) }));
    await shot(page, `${label}-finds-ticked`);
    await bar.getByRole('button', { name: 'No', exact: true }).click(); await page.waitForTimeout(400);
    const dialog = page.locator('[role="dialog"]').last();
    check(`${tag}: the pop-up says how many, and sits in the top half`, /No for 2 finds/.test(await dialog.innerText()) && (await dialog.boundingBox()).y < view.height * 0.3);
    await dialog.getByRole('radio', { name: 'Too far' }).click();
    await dialog.getByRole('button', { name: 'No to 2' }).click(); await page.waitForTimeout(900);
    const bulkCall = asked.find((a) => a.fn === 'sales_answer_finds');
    check(`${tag}: one request answers both`, asked.filter((a) => a.fn === 'sales_answer_finds').length === 1 && bulkCall.p_answer === 'no' && bulkCall.p_reason === 'too_far' && bulkCall.p_find_ids.join(',') === '99,96', JSON.stringify(bulkCall && [bulkCall.p_find_ids, bulkCall.p_reason]));
    check(`${tag}: the ticks are cleared and the bar is gone`, await bar.count() === 0);

    // the answered view; taking a no off
    await tile('Answered or ran out').click(); await page.waitForTimeout(400);
    t = await text(page);
    check(`${tag}: the answered view says what each answer was`, /No · Too small/.test(t) && /Later · back Jan 5/.test(t) && /Lead · New/.test(t) && /Ran out · was due Dec 14/.test(t) && /No · Not our work/.test(t));
    check(`${tag}: it says older finds are kept and not listed`, /3 older finds/.test(t));
    await shot(page, `${label}-finds-answered`);
    await page.locator('ul[aria-label="Finds"] > li > button', { hasText: 'Warehouse racking' }).click(); await page.waitForTimeout(500);
    await page.locator('[role="dialog"]').last().getByRole('button', { name: 'Take the answer off' }).click(); await page.waitForTimeout(900);
    const clearCall = asked.find((a) => a.fn === 'sales_answer_find' && a.p_find_id === 40);
    check(`${tag}: a no can be taken off`, clearCall?.p_answer === 'clear', JSON.stringify(clearCall && clearCall.p_answer));
    check(`${tag}: no errors on the page`, realErrors(errors).length === 0, realErrors(errors).slice(0, 2).join(' | '));
    await app.close();
  }

  // ------------------------------------------------------------------ links in
  {
    const db = fakeDb({ user: USERS.admin, flags: { sales_finds: true } });
    wire(db);
    const lead = db.tables.branch_bids[0];
    lead.source = 'bid_board'; lead.source_detail = 'Find #96 · Bid Banana';
    const app = await openApp({ role: 'admin', device, db, path: '/finds?find=96' });
    await settle(app.page, 2500);
    const tag = `${label}, links`;
    check(`${tag}: /finds?find=96 opens that find`, /Kenton County Schools: restroom renovation/.test(await app.page.locator('[role="dialog"]').last().innerText().catch(() => '')));
    await app.page.goto(app.page.url().replace('find=96', 'find=4242')); await settle(app.page, 1500);
    check(`${tag}: a number that is not there says so`, /Find #4242 is not on the list/.test(await text(app.page)));
    await app.page.goto(new URL(`/leads/${lead.id}`, app.page.url()).toString()); await settle(app.page, 2500);
    const link = app.page.getByRole('link', { name: 'See the find' }).first();
    check(`${tag}: a lead made from a find links back to it`, await link.count() > 0 && /\/finds\?find=96$/.test(await link.getAttribute('href').catch(() => '') ?? ''), await link.getAttribute('href').catch(() => '(no link)'));
    check(`${tag}: no errors on the page`, realErrors(app.errors).length === 0, realErrors(app.errors).slice(0, 2).join(' | '));
    await app.close();
  }

  // ------------------------------------------------------------------ flag off
  {
    const db = fakeDb({ user: USERS.admin, flags: { sales_finds: false } });
    wire(db);
    const app = await openApp({ role: 'admin', device, db, path: '/finds' });
    await settle(app.page, 2000);
    const t = await text(app.page);
    const tag = `${label}, flag off`;
    check(`${tag}: the page says it is not turned on`, /not turned on for your account/.test(t) && !/Kenton County/.test(t));
    check(`${tag}: it asks the database for nothing`, app.calls.filter((c) => c.kind === 'rpc' && c.name === 'sales_list_finds').length === 0);
    if (label === 'desktop') check(`${tag}: no menu entry`, await app.page.locator('[data-sidebar="menu-button"]', { hasText: 'Finds' }).count() === 0
      && await app.page.locator('[data-sidebar="menu-button"]', { hasText: 'Leads' }).count() > 0);
    await app.close();
  }

  // ------------------------------------------------------------------ a field worker
  {
    const db = fakeDb({ user: USERS.field, flags: { sales_finds: true } });
    wire(db);
    const app = await openApp({ role: 'field', device, db, path: '/finds' });
    await settle(app.page, 2500);
    const tag = `${label}, field worker`;
    check(`${tag}: is sent away from the page`, !/\/finds/.test(app.page.url()), app.page.url());
    check(`${tag}: nothing about finds is asked for`, app.calls.filter((c) => c.kind === 'rpc' && /sales_.*find/.test(c.name)).length === 0);
    await app.close();
  }
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
