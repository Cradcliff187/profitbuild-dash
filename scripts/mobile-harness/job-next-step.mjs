/**
 * CLAUDE.md Rule 57: a next step and an owner for a job that has no lead, and "Log touch" on the job.
 *
 *   node scripts/mobile-harness/job-next-step.mjs
 *
 * Admin, desktop and phone, a job's Estimates tab, every request faked:
 *   nothing set   says nobody is down for it; "Set one" opens the form; Save sends text, date and owner once.
 *   one set       shows it with its due mark and owner; Done clears the step, keeps the owner, and opens
 *                 "Log a touch"; Log it writes one row on the JOB and the next step typed in the dialog.
 *   save fails    a failed touch keeps the words in the box and the dialog open.
 *   on the lead   a job with an open lead points to the lead and edits nothing here.
 *   flag off      no card, nothing asked for.
 * `SHOTS=<folder>` writes screenshots.
 */
import { openApp, fakeDb, USERS, DESKTOP, PHONE } from './harness.mjs';
let pass = 0, fail = 0;
const check = (n, ok, d = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  — ' + d : ''}`); };
const shot = async (page, name) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }); };
const settle = async (page, ms = 1500) => { await page.waitForLoadState('networkidle').catch(() => {}); await page.waitForTimeout(ms); };
const realErrors = (errors, mode) => errors.filter((e) => !/favicon|manifest|ResizeObserver|Failed to load resource/i.test(e)).filter((e) => mode !== 'save fails' || !/500|harness/.test(e));
const OWNER = '44444444-4444-4444-8444-444444444444';

for (const [label, device] of [['desktop', DESKTOP], ['phone', PHONE]]) {
  for (const mode of ['nothing set', 'one set', 'save fails', 'on the lead', 'flag off']) {
    const db = fakeDb({ user: USERS.admin, flags: { estimates_out: mode !== 'flag off' } });
    const projectId = db.tables.estimates[0].project_id;
    const state = {
      step: mode === 'one set' || mode === 'save fails'
        ? { text: 'Call to ask where it stands', due: '2026-12-24', owner_user_id: OWNER, owner_name: 'Matt Radcliff', on: 'job', state: 'overdue' }
        : mode === 'on the lead'
          ? { text: 'Walk the space with Pat', due: '2099-01-05', owner_user_id: OWNER, owner_name: 'Tony Kelly', on: 'lead', state: null }
          : null,
      open_lead: mode === 'on the lead' ? { id: 'aaaaaaaa-0000-4000-8000-000000000001', name: 'EAP refresh', stage: 'estimate_requested' } : null,
    };
    const sets = [], touches = [];
    db.rpc.get_mentionable_employees = () => [{ user_id: OWNER, display_name: 'Matt Radcliff', email: 'matt@harness.test' }];
    const overrides = async (call, route) => {
      if (call.kind === 'rpc' && call.name === 'sales_job_next_step') {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(state) });
        return true;
      }
      if (call.kind === 'rpc' && call.name === 'sales_set_job_next_step') {
        const body = route.request().postDataJSON();
        sets.push(body);
        state.step = body.p_text || body.p_due_date || body.p_owner_user_id
          ? { text: body.p_text, due: body.p_due_date, owner_user_id: body.p_owner_user_id, owner_name: body.p_owner_user_id ? 'Matt Radcliff' : null, on: 'job', state: null }
          : null;
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: 'set' }) });
        return true;
      }
      if (call.kind === 'table' && call.name.startsWith('lead_timeline') && call.method === 'POST') {
        touches.push(route.request().postDataJSON());
        if (mode === 'save fails') { await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ message: 'harness: the save failed' }) }); return true; }
        await route.fulfill({ status: 201, contentType: 'application/json', body: '[]' });
        return true;
      }
      if (call.kind === 'table' && call.name.startsWith('estimate_sends') && call.method === 'GET') {
        await route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
        return true;
      }
      return false;
    };
    const app = await openApp({ role: 'admin', device, db, fake: { overrides }, path: `/projects/${projectId}/estimates` });
    const { page, calls, errors } = app;
    await settle(page, 2500);
    const tag = `${label}, ${mode}`;
    const card = page.locator('[aria-label="Next step"]');
    const asked = calls.filter((c) => c.kind === 'rpc' && c.name === 'sales_job_next_step').length;

    if (mode === 'flag off') {
      check(`${tag}: no card, and nothing asked for`, await card.count() === 0 && asked === 0, `cards ${await card.count()}, requests ${asked}`);
      await app.close();
      continue;
    }
    check(`${tag}: one request for the job's follow-up`, asked === 1, `${asked}`);
    let t = await card.innerText().catch(() => '');

    if (mode === 'nothing set') {
      check(`${tag}: says nobody is down for it`, /Nothing scheduled\. Nobody is down to follow this one up\./.test(t) && /No owner/.test(t), t.replace(/\n/g, ' | '));
      await card.getByRole('button', { name: 'Set one' }).click(); await page.waitForTimeout(200);
      await card.locator('#job-next-step-text').fill('  Call to ask where it stands  ');
      await card.locator('#job-next-step-due').fill('2026-12-30');
      await card.locator('#job-next-step-owner').selectOption(OWNER);
      await shot(page, `${label}-next-step-form`);
      await card.getByRole('button', { name: 'Save' }).dblclick({ delay: 30 }).catch(() => {}); await page.waitForTimeout(900);
      check(`${tag}: Save sends the words, the date and the owner, once, as the app`,
        sets.length === 1 && sets[0].p_project_id === projectId && sets[0].p_text === 'Call to ask where it stands' && sets[0].p_due_date === '2026-12-30' && sets[0].p_owner_user_id === OWNER && sets[0].p_written_by === 'app',
        JSON.stringify(sets));
      t = await card.innerText();
      check(`${tag}: the card shows it afterwards`, /Call to ask where it stands/.test(t) && /Owner · Matt Radcliff/.test(t), t.replace(/\n/g, ' | '));
    }

    if (mode === 'one set') {
      check(`${tag}: shows the step, that it is overdue, and the owner`, /Call to ask where it stands/.test(t) && /\d+ days overdue/.test(t) && /Owner · Matt Radcliff/.test(t), t.replace(/\n/g, ' | '));
      await shot(page, `${label}-next-step-card`);
      await card.getByRole('button', { name: 'Done' }).click(); await page.waitForTimeout(900);
      check(`${tag}: Done clears the step and keeps the owner`, sets.length === 1 && sets[0].p_text === null && sets[0].p_due_date === null && sets[0].p_owner_user_id === OWNER, JSON.stringify(sets[0] ?? null));
      const dialog = page.getByRole('dialog');
      check(`${tag}: Done goes straight to "Log a touch"`, await dialog.isVisible() && /Log a touch on this job/.test(await dialog.innerText()));
      const logBtn = dialog.getByRole('button', { name: 'Log it' });
      check(`${tag}: nothing to log, nothing to save`, await logBtn.isDisabled());
      await dialog.getByRole('radio', { name: 'Email received' }).click();
      await dialog.locator('#job-touch-words').fill('Robin says the board meets Jan 6.');
      await dialog.locator('#job-touch-next').fill('Call Robin after the board meets');
      await dialog.locator('#job-touch-due').fill('2027-01-07');
      if (label === 'phone') {
        const box = await dialog.boundingBox();
        const vh = page.viewportSize().height;
        const words = await dialog.locator('#job-touch-words').boundingBox();
        check(`${tag}: the box to type in sits in the top of the screen, clear of the keyboard`, !!words && words.y + words.height <= vh * 0.6, `bottom of the text box at ${Math.round(((words?.y ?? 0) + (words?.height ?? 0)) / vh * 100)}% of the screen`);
        check(`${tag}: the dialog fits on the screen`, !!box && box.y >= 0 && box.y + box.height <= vh, `${Math.round(box?.y ?? -1)} to ${Math.round((box?.y ?? 0) + (box?.height ?? 0))} of ${vh}`);
        const chip = await dialog.getByRole('radio', { name: 'Call' }).boundingBox();
        check(`${tag}: the kind chips are thumb-sized`, !!chip && chip.height >= 44, `${Math.round(chip?.height ?? 0)}px`);
      }
      await shot(page, `${label}-log-touch`);
      await logBtn.dblclick({ delay: 30 }).catch(() => {}); await page.waitForTimeout(1200);
      check(`${tag}: one row is written, on the JOB, with the kind and the words, by the signed-in person`,
        touches.length === 1 && touches[0].target_type === 'job' && touches[0].target_id === projectId && touches[0].kind === 'email_in'
          && touches[0].body === 'Robin says the board meets Jan 6.' && touches[0].user_id === USERS.admin.id && touches[0].written_by === 'app',
        JSON.stringify(touches));
      check(`${tag}: the next step typed in the dialog is saved, owner kept`,
        sets.length === 2 && sets[1].p_text === 'Call Robin after the board meets' && sets[1].p_due_date === '2027-01-07' && sets[1].p_owner_user_id === OWNER, JSON.stringify(sets[1] ?? null));
      check(`${tag}: the dialog closed`, !(await dialog.isVisible().catch(() => false)));
      t = await card.innerText();
      check(`${tag}: the card shows the new step`, /Call Robin after the board meets/.test(t), t.replace(/\n/g, ' | '));
    }

    if (mode === 'save fails') {
      await card.getByRole('button', { name: 'Log touch' }).click(); await page.waitForTimeout(300);
      const dialog = page.getByRole('dialog');
      check(`${tag}: "Log touch" carries the current next step into the dialog`, (await dialog.locator('#job-touch-next').inputValue()) === 'Call to ask where it stands');
      await dialog.locator('#job-touch-words').fill('Left a voicemail.');
      await dialog.getByRole('button', { name: 'Log it' }).click(); await page.waitForTimeout(900);
      check(`${tag}: the dialog stays open with the words still in it`, await dialog.isVisible() && (await dialog.locator('#job-touch-words').inputValue()) === 'Left a voicemail.');
      check(`${tag}: it says the save failed, and the next step was not touched`, /Could not log that/.test(await page.evaluate(() => document.body.innerText)) && sets.length === 0, `${sets.length} next-step writes`);
    }

    if (mode === 'on the lead') {
      check(`${tag}: shows the lead's next step and says where it lives`, /Walk the space with Pat/.test(t) && /The follow-up for this job is on its lead: EAP refresh\./.test(t), t.replace(/\n/g, ' | '));
      check(`${tag}: nothing to edit here`, await card.getByRole('button', { name: /Edit next step|Set one|Done|Log touch/ }).count() === 0);
      await card.getByRole('button', { name: 'Open the lead' }).click();
      await page.waitForURL(/\/leads\//, { timeout: 8000 }).catch(() => {});
      check(`${tag}: "Open the lead" goes to the lead`, /\/leads\/aaaaaaaa-0000-4000-8000-000000000001/.test(page.url()), page.url());
      await app.close();
      continue;
    }

    const wide = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
    check(`${tag}: the page does not scroll sideways`, !wide);
    const taps = await card.locator('button').evaluateAll((els) => els.map((el) => {
      const a = getComputedStyle(el, '::after');
      const extra = a.content !== 'none' && a.position === 'absolute' ? -(parseFloat(a.top) || 0) - (parseFloat(a.bottom) || 0) : 0;
      return Math.round(el.getBoundingClientRect().height + extra);
    }));
    check(`${tag}: every control on the card is thumb-sized (44px or more)`, taps.every((h) => h >= 44), JSON.stringify(taps));
    check(`${tag}: no live connection`, calls.filter((c) => c.kind === 'realtime').length === 0);
    const real = realErrors(errors, mode);
    check(`${tag}: no errors on the page`, real.length === 0, real.slice(0, 2).join(' | '));
    await app.close();
  }
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
