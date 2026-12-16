/**
 * Rule 50 — a time entry on a work order, or on job 225-065, needs a note.
 * Sick, vacation and holiday time never do, and neither does any other
 * overhead bucket (the database stores those as type "work_order" too).
 *
 *   HARNESS_APP_URL=http://127.0.0.1:5225 node scripts/mobile-harness/note-required.mjs
 *
 * Drives the real time-entry form against the fake database:
 *  - field worker, phone: add an entry (work order, 225-065, plain job, sick
 *    time, flag off), the pop-up's size and place, Back, a failed save, edit
 *    an entry, Copy yesterday
 *  - admin, desktop: add an entry for someone (work order, G&A), edit an entry
 *
 * Nothing is saved anywhere: every write is caught and read here.
 * `SHOTS=<folder>` also writes screenshots of the pop-up.
 */
import { openApp, fakeDb, USERS, PHONE, DESKTOP } from './harness.mjs';

const SHOTS = process.env.SHOTS || '';
const results = [];
const check = (name, pass, detail = '') => {
  results.push(pass);
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
};
const wait = (page, ms = 500) => page.waitForTimeout(ms);
const settle = async (page, ms = 900) => {
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(ms);
};
const pad = (n) => String(n).padStart(2, '0');
const dayStr = (back = 0) => {
  const t = new Date();
  const d = new Date(t.getFullYear(), t.getMonth(), t.getDate() - back);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

/**
 * A fake database with one work order, job 225-065, one plain job, Sick Time
 * and the G&A bucket, all pickable. The last two are stored the way the real
 * database stores them: type "work_order", category "overhead".
 */
function build(role, { flagOn = true } = {}) {
  const db = fakeDb({
    user: USERS[role],
    flags: { field_worker_v2: true, time_entry_note_required: flagOn },
  });
  const open = db.tables.projects.filter((p) => ['approved', 'in_progress'].includes(p.status));
  const [wo, named, plain] = open;
  wo.project_type = 'work_order';
  wo.project_name = 'Lobby ceiling repair';
  named.project_number = '225-065';
  named.project_name = 'Misc. UC Projects';
  plain.project_name = 'Plain office job';
  const bucket = (n, number, name) => ({
    ...plain,
    id: `b0b0b0b0-0000-4000-8000-00000000000${n}`,
    project_number: number,
    project_name: name,
    category: 'overhead',
    project_type: 'work_order',
    status: 'in_progress',
  });
  const sick = bucket(1, '006-SICK', 'Sick Time');
  const ga = bucket(2, '002-GA', 'General & Administrative');
  db.tables.projects.push(sick, ga);
  // No entry today, so a new 8–4 entry overlaps nothing.
  db.tables.expenses = db.tables.expenses.filter((e) => e.expense_date !== dayStr(0));
  return { db, wo, named, plain, sick, ga };
}

/** Records every write to `expenses`; `failNext.on` makes the next one fail. */
function writeRecorder() {
  const writes = [];
  const failNext = { on: false };
  const overrides = async (call, route) => {
    if (call.kind !== 'table' || call.name !== 'expenses') return false;
    if (call.method === 'GET' || call.method === 'HEAD') return false;
    let body = null;
    try {
      body = route.request().postDataJSON();
    } catch {
      // no body
    }
    writes.push({ method: call.method, body, url: call.url });
    if (failNext.on) {
      failNext.on = false;
      await route.fulfill({
        status: 500,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify({ message: 'harness: save failed', code: 'XX000' }),
      });
      return true;
    }
    return false;
  };
  return { writes, failNext, overrides };
}

function tools(page, device) {
  const touch = !!device.hasTouch;
  const press = (loc) => (touch ? loc.tap() : loc.click());
  const prompt = page.locator('[data-note-required-dialog]');
  const promptBox = prompt.locator('textarea');
  const promptSave = prompt.locator('button').last();
  const promptBack = prompt.locator('button').first();
  const formNotes = page.locator('#time-entry-notes');
  const formSave = page.locator('footer button', { hasText: /^Save$/ });

  const pickProject = async (name) => {
    const trigger = page.locator('label', { hasText: /^Project/ }).locator('xpath=following-sibling::button').first();
    await press(trigger);
    await wait(page, 250);
    await press(page.locator('button', { hasText: name }).first());
    await wait(page, 500);
  };
  const setTime = async (label, hour, period) => {
    const trigger = page.locator('label', { hasText: new RegExp(`^${label}$`) }).locator('xpath=following-sibling::button').first();
    await press(trigger);
    await wait(page, 300);
    const pop = page.locator('[data-radix-popper-content-wrapper]').last();
    await press(pop.getByRole('button', { name: String(hour), exact: true }));
    await press(pop.getByRole('button', { name: period, exact: true }));
    await press(pop.getByRole('button', { name: 'OK', exact: true }));
    await wait(page, 300);
  };
  const fillShift = async () => {
    await setTime('Start', 8, 'AM');
    await setTime('End', 4, 'PM');
  };
  const pickWorker = async () => {
    // Admin forms: nobody is picked for you.
    const trigger = page.locator('label', { hasText: /Team Member|Worker|Employee/ }).locator('xpath=following-sibling::button').first();
    await press(trigger);
    await wait(page, 300);
    await press(page.locator('button', { hasText: /Harness/ }).last());
    await wait(page, 300);
  };
  const bodyText = () => page.evaluate(() => (document.body.innerText || '').replace(/\s+/g, ' '));
  const shot = async (name) => {
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
  };
  return { press, prompt, promptBox, promptSave, promptBack, formNotes, formSave, pickProject, setTime, fillShift, pickWorker, bodyText, shot };
}

const posts = (writes) => writes.filter((w) => w.method === 'POST');
const patches = (writes) => writes.filter((w) => w.method === 'PATCH');
const noteOf = (w) => (Array.isArray(w.body) ? w.body[0]?.description : w.body?.description);

// ============================================================================
// Field worker, phone: add an entry
// ============================================================================
{
  const { db, wo, named, plain, sick } = build('field');
  const rec = writeRecorder();
  const app = await openApp({ role: 'field', device: PHONE, db, path: '/time-tracker', fake: { overrides: rec.overrides } });
  const { page } = app;
  const t = tools(page, PHONE);
  await settle(page, 1800);

  const openAdd = async () => {
    await t.press(page.getByRole('button', { name: /Add time entry/ }));
    await settle(page, 700);
  };
  const closeSheet = async () => {
    await page.keyboard.press('Escape');
    await wait(page, 700);
  };

  // --- plain job: nothing changes --------------------------------------------
  await openAdd();
  await t.pickProject(plain.project_name);
  let text = await t.bodyText();
  check('phone · plain job: the notes box still says Optional', /Optional — visible to managers/.test(text) && !/Required/.test(text));
  await t.fillShift();
  await t.press(t.formSave);
  await settle(page, 900);
  check('phone · plain job, no note: saves with no pop-up', (await t.prompt.count()) === 0 && posts(rec.writes).length === 1 && noteOf(posts(rec.writes)[0]) === '', `${posts(rec.writes).length} save(s)`);
  rec.writes.length = 0;

  // --- work order: the form says so -----------------------------------------
  await openAdd();
  await t.pickProject(wo.project_name);
  text = await t.bodyText();
  check('phone · work order: the notes box says Required and why', /Required/.test(text) && /Work orders need a note\./.test(text) && !/Optional — visible/.test(text));

  // --- missing fields are reported first, the note is asked last ---------------
  await t.press(t.formSave);
  await wait(page, 700);
  check('phone · work order, no times yet: no pop-up, the form asks for the hours first', (await t.prompt.count()) === 0 && posts(rec.writes).length === 0 && /Hours must be between/.test(await t.bodyText()));

  // --- the pop-up -----------------------------------------------------------
  await t.fillShift();
  await t.press(t.formSave);
  await wait(page, 600);
  const shown = (await t.prompt.count()) === 1 && (await t.prompt.isVisible());
  check('phone · work order, no note: Save opens the pop-up and saves nothing yet', shown && posts(rec.writes).length === 0, `${posts(rec.writes).length} save(s)`);
  await t.shot('phone-popup-empty');

  if (shown) {
    const promptText = await t.prompt.innerText();
    check('phone · pop-up: says why and names the job', /Add a note/.test(promptText) && /Work orders need a note\./.test(promptText) && promptText.includes(wo.project_number) && promptText.includes(wo.project_name), promptText.replace(/\s+/g, ' ').slice(0, 110));

    const geo = await page.evaluate(() => {
      const el = document.querySelector('[data-note-required-dialog]');
      const r = el.getBoundingClientRect();
      const buttons = [...el.querySelectorAll('button')].map((b) => Math.round(b.getBoundingClientRect().height));
      const box = el.querySelector('textarea');
      return {
        top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right),
        vw: window.innerWidth, vh: window.innerHeight, buttons,
        font: parseFloat(getComputedStyle(box).fontSize),
        focused: document.activeElement === box,
        z: Number(getComputedStyle(el).zIndex),
      };
    });
    check('phone · pop-up: fits the screen with a margin each side', geo.left >= 12 && geo.right <= geo.vw - 12, `left ${geo.left}, right ${geo.right} of ${geo.vw}`);
    check('phone · pop-up: sits in the top half, clear of where the keyboard opens', geo.top >= 40 && geo.bottom <= geo.vh * 0.55, `top ${geo.top}, bottom ${geo.bottom} of ${geo.vh}`);
    check('phone · pop-up: both buttons are at least 48px tall', geo.buttons.every((h) => h >= 48), geo.buttons.join(', '));
    check('phone · pop-up: the text box is 16px (no iPhone zoom) and already has the cursor', geo.font >= 16 && geo.focused, `${geo.font}px, focused ${geo.focused}`);
    check('phone · pop-up: drawn above the time-entry sheet', geo.z > 60, `z ${geo.z}`);

    check('phone · pop-up: Save entry is off while the box is empty', await t.promptSave.isDisabled());
    await t.promptBox.fill('   ');
    check('phone · pop-up: spaces alone do not count', await t.promptSave.isDisabled());

    // A tap on the dimmed area (where the form's Save button is) must not close it.
    await page.touchscreen.tap(300, 800);
    await wait(page, 400);
    check('phone · pop-up: a tap outside leaves it open', (await t.prompt.count()) === 1 && (await t.prompt.isVisible()));

    await t.promptBox.fill('x');
    check('phone · pop-up: one character is enough', await t.promptSave.isEnabled());
    await t.promptBox.fill('Replaced two ceiling tiles in the lobby');
    await t.shot('phone-popup-typed');
    await t.press(t.promptSave);
    await settle(page, 1000);
    const saved = posts(rec.writes);
    check('phone · pop-up: Save entry saves once, with the note', saved.length === 1 && noteOf(saved[0]) === 'Replaced two ceiling tiles in the lobby', `${saved.length} save(s), note "${saved[0] ? noteOf(saved[0]) : ''}"`);
    check('phone · pop-up: the sheet closes after the save', (await page.locator('#time-entry-notes').count()) === 0 && (await t.prompt.count()) === 0);
  }
  rec.writes.length = 0;

  // --- note typed on the form: no pop-up -------------------------------------
  await openAdd();
  await t.pickProject(wo.project_name);
  await t.fillShift();
  await t.formNotes.fill('Patched drywall behind the reception desk');
  await t.press(t.formSave);
  await settle(page, 900);
  check('phone · work order, note typed on the form: saves with no pop-up', (await t.prompt.count()) === 0 && posts(rec.writes).length === 1 && noteOf(posts(rec.writes)[0]) === 'Patched drywall behind the reception desk', `${posts(rec.writes).length} save(s)`);
  rec.writes.length = 0;

  // --- a double tap on Save --------------------------------------------------
  await openAdd();
  await t.pickProject(wo.project_name);
  await t.fillShift();
  {
    const box = await t.formSave.boundingBox();
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.touchscreen.tap(x, y);
    await page.touchscreen.tap(x, y);
    await wait(page, 600);
  }
  check('phone · double tap on Save: the pop-up is open, nothing saved', (await t.prompt.count()) === 1 && (await t.prompt.isVisible()) && posts(rec.writes).length === 0);

  // --- Back keeps the words --------------------------------------------------
  await t.promptBox.fill('Half a thought');
  await t.press(t.promptBack);
  await wait(page, 600);
  check('phone · Back: nothing saved, the words are in the form\'s notes box', (await t.prompt.count()) === 0 && posts(rec.writes).length === 0 && (await t.formNotes.inputValue()) === 'Half a thought', `notes box "${await t.formNotes.inputValue()}"`);

  // --- a failed save keeps the note -----------------------------------------
  await t.formNotes.fill('');
  await t.press(t.formSave);
  await wait(page, 500);
  await t.promptBox.fill('Reset the breaker for suite 210');
  rec.failNext.on = true;
  await t.press(t.promptSave);
  await settle(page, 1000);
  check('phone · the save fails after the pop-up: the sheet stays open with the note in it', (await t.formNotes.count()) === 1 && (await t.formNotes.inputValue()) === 'Reset the breaker for suite 210' && /Failed to create time entry/.test(await t.bodyText()), `notes box "${(await t.formNotes.count()) ? await t.formNotes.inputValue() : '(gone)'}"`);
  rec.writes.length = 0;
  await t.press(t.formSave);
  await settle(page, 900);
  check('phone · tapping Save again then saves with that note, no second pop-up', posts(rec.writes).length === 1 && noteOf(posts(rec.writes)[0]) === 'Reset the breaker for suite 210');
  rec.writes.length = 0;

  // --- job 225-065 -----------------------------------------------------------
  await openAdd();
  await t.pickProject(named.project_name);
  text = await t.bodyText();
  check('phone · job 225-065: the notes box says Required', /Required/.test(text) && /This job needs a note\./.test(text));
  await t.fillShift();
  await t.press(t.formSave);
  await wait(page, 600);
  const namedText = (await t.prompt.count()) ? await t.prompt.innerText() : '';
  check('phone · job 225-065, no note: the pop-up asks and names the job', /This job needs a note\./.test(namedText) && namedText.includes('225-065'), namedText.replace(/\s+/g, ' ').slice(0, 90));
  await t.shot('phone-popup-225-065');
  if (await t.prompt.count()) {
    await t.promptBox.fill('Moisture test on the slab');
    await t.press(t.promptSave);
  }
  await settle(page, 900);
  check('phone · job 225-065: saves with the note', posts(rec.writes).length === 1 && noteOf(posts(rec.writes)[0]) === 'Moisture test on the slab');
  rec.writes.length = 0;

  // --- sick time: never asks, although it is stored as type "work_order" -------
  await openAdd();
  await t.pickProject(sick.project_name);
  text = await t.bodyText();
  check('phone · sick time: the notes box says Optional, not Required', /Optional — visible to managers/.test(text) && !/Required/.test(text) && !/need a note|needs a note/.test(text));
  await page.locator('input[type="number"][placeholder="8"]').fill('8');
  await wait(page, 300);
  await t.press(t.formSave);
  await settle(page, 900);
  check('phone · sick time, no note: saves with no pop-up', (await t.prompt.count()) === 0 && posts(rec.writes).length === 1 && noteOf(posts(rec.writes)[0]) === '', `${posts(rec.writes).length} save(s), pop-up ${await t.prompt.count()}`);
  if (await t.prompt.count()) {
    await t.press(t.promptBack);
    await wait(page, 400);
    await closeSheet();
  }
  rec.writes.length = 0;

  // --- switching job on the form switches the rule ---------------------------
  await openAdd();
  await t.pickProject(wo.project_name);
  await t.pickProject(plain.project_name);
  check('phone · changing the job from a work order to a plain job: back to Optional', /Optional — visible to managers/.test(await t.bodyText()));
  await closeSheet();

  check('phone · field worker: no errors on the page', app.errors.filter((e) => !/harness: save failed|Failed to load resource|Error creating time entry/.test(e)).length === 0, app.errors.filter((e) => !/harness: save failed|Failed to load resource|Error creating time entry/.test(e)).slice(0, 2).join(' | '));
  await app.close();
}

// ============================================================================
// Flag off: exactly as before
// ============================================================================
{
  const { db, wo } = build('field', { flagOn: false });
  const rec = writeRecorder();
  const app = await openApp({ role: 'field', device: PHONE, db, path: '/time-tracker', fake: { overrides: rec.overrides } });
  const { page, calls } = app;
  const t = tools(page, PHONE);
  await settle(page, 1800);
  const flagAsks = () => calls.filter((c) => c.kind === 'table' && c.name === 'feature_flags' && /time_entry_note_required/.test(decodeURIComponent(c.url))).length;
  check('flag: not asked for before a time-entry form is opened', flagAsks() === 0, `${flagAsks()} request(s)`);
  await t.press(page.getByRole('button', { name: /Add time entry/ }));
  await settle(page, 700);
  await t.pickProject(wo.project_name);
  const text = await t.bodyText();
  await t.fillShift();
  await t.press(t.formSave);
  await settle(page, 900);
  const projectAsks = calls.filter((c) => c.kind === 'table' && c.name === 'projects' && /select=project_number,project_name,project_type/.test(decodeURIComponent(c.url))).length;
  check('flag off · work order, no note: Optional, no pop-up, saves', /Optional — visible to managers/.test(text) && (await t.prompt.count()) === 0 && posts(rec.writes).length === 1 && noteOf(posts(rec.writes)[0]) === '');
  check('flag off: the job is not looked up for the rule', projectAsks === 0, `${projectAsks} request(s)`);
  await app.close();
}

// ============================================================================
// Field worker, phone: edit an entry that has no note
// ============================================================================
{
  const { db, wo } = build('field');
  const yesterday = dayStr(1);
  const entry = db.tables.expenses.find((e) => e.expense_date === yesterday);
  entry.project_id = wo.id;
  entry.description = '';
  entry.approval_status = 'pending';
  entry.projects = { ...entry.projects, project_number: wo.project_number, project_name: wo.project_name, project_type: 'work_order' };
  const rec = writeRecorder();
  const app = await openApp({ role: 'field', device: PHONE, db, path: `/time-tracker?date=${yesterday}`, fake: { overrides: rec.overrides } });
  const { page } = app;
  const t = tools(page, PHONE);
  await settle(page, 2000);
  await t.press(page.locator('section[aria-label^="Time entries for"]').locator('button', { hasText: wo.project_number }).first());
  await settle(page, 900);
  const text = await t.bodyText();
  check('phone · edit an old work-order entry: the notes box says Required', /Required/.test(text) && /Work orders need a note\./.test(text));
  await t.press(t.formSave);
  await wait(page, 600);
  check('phone · edit, no note: Save opens the pop-up', (await t.prompt.count()) === 1 && patches(rec.writes).length === 0);
  await t.promptBox.fill('Swapped the door closer');
  await t.press(t.promptSave);
  await settle(page, 1000);
  check('phone · edit: saves once, with the note', patches(rec.writes).length === 1 && noteOf(patches(rec.writes)[0]) === 'Swapped the door closer', `${patches(rec.writes).length} save(s)`);
  await app.close();
}

// ============================================================================
// Field worker, phone: Copy yesterday
// ============================================================================
{
  const { db, wo, plain, sick } = build('field');
  const yesterday = dayStr(1);
  const base = db.tables.expenses.find((e) => e.expense_date === yesterday);
  const mk = (id, project, type, description, start, end) => ({
    ...base,
    id,
    project_id: project.id,
    description,
    start_time: `${yesterday}T${start}:00+00:00`,
    end_time: `${yesterday}T${end}:00+00:00`,
    hours: 2,
    gross_hours: 2,
    lunch_taken: false,
    lunch_duration_minutes: null,
    projects: { ...base.projects, project_number: project.project_number, project_name: project.project_name, project_type: type },
  });
  const others = db.tables.expenses.filter((e) => e.expense_date !== yesterday);
  db.tables.expenses = [
    mk('7e7e7e7e-0000-4000-8000-00000000a001', wo, 'work_order', '', '12:00', '14:00'),
    mk('7e7e7e7e-0000-4000-8000-00000000a002', wo, 'work_order', 'Hung the new sign', '14:00', '16:00'),
    mk('7e7e7e7e-0000-4000-8000-00000000a003', plain, 'construction_project', '', '16:00', '18:00'),
    mk('7e7e7e7e-0000-4000-8000-00000000a004', sick, 'work_order', '', '18:00', '20:00'),
    ...others,
  ];
  const rec = writeRecorder();
  const app = await openApp({ role: 'field', device: PHONE, db, path: '/time-tracker', fake: { overrides: rec.overrides } });
  const { page } = app;
  const t = tools(page, PHONE);
  await settle(page, 2000);
  await t.press(page.getByRole('button', { name: /Copy yesterday/ }));
  await settle(page, 900);
  const sheetText = await t.bodyText();
  const marks = (sheetText.match(/Needs a note/g) || []).length;
  check('phone · Copy yesterday: only the work-order entry with no note is marked (not sick time)', marks === 1, `${marks} marked`);
  await t.shot('phone-copy-sheet');
  await t.press(page.locator('footer button', { hasText: /^Copy 4 entries$/ }));
  await wait(page, 600);
  const asked = (await t.prompt.count()) === 1 && (await t.prompt.isVisible());
  check('phone · Copy yesterday: Copy asks for the missing note first, nothing copied yet', asked && posts(rec.writes).length === 0);
  if (asked) {
    const promptText = await t.prompt.innerText();
    check('phone · Copy yesterday: the pop-up names the job and its button says what it does', promptText.includes(wo.project_number) && /Copy 4 entries/.test(promptText), promptText.replace(/\s+/g, ' ').slice(0, 110));
    await t.shot('phone-copy-popup');
    await t.press(t.promptBack);
    await wait(page, 500);
    check('phone · Copy yesterday: Back copies nothing and returns to the list', posts(rec.writes).length === 0 && /Copy yesterday's entries/.test(await t.bodyText()));
    await t.press(page.locator('footer button', { hasText: /^Copy 4 entries$/ }));
    await wait(page, 500);
    await t.promptBox.fill('Re-hung two tiles');
    await t.press(t.promptSave);
    await settle(page, 1500);
    const notes = posts(rec.writes).map(noteOf);
    check('phone · Copy yesterday: four entries copied — the typed note, the carried note, and none for the plain job or sick time', notes.length === 4 && notes[0] === 'Re-hung two tiles' && notes[1] === 'Hung the new sign' && notes[2] === '' && notes[3] === '', JSON.stringify(notes));
  }
  await app.close();
}

// ============================================================================
// Admin, desktop: add an entry for someone, then edit one
// ============================================================================
{
  const { db, wo, ga } = build('admin');
  const yesterday = dayStr(1);
  const entry = db.tables.expenses.find((e) => e.expense_date === yesterday);
  entry.project_id = wo.id;
  entry.description = '';
  entry.projects = { ...entry.projects, project_number: wo.project_number, project_name: wo.project_name };
  const rec = writeRecorder();
  const app = await openApp({ role: 'admin', device: DESKTOP, db, path: '/time-entries', fake: { overrides: rec.overrides } });
  const { page } = app;
  const t = tools(page, DESKTOP);
  await settle(page, 2500);

  await t.press(page.getByRole('button', { name: /New Entry/ }));
  await settle(page, 900);
  await t.pickWorker();
  await t.pickProject(wo.project_name);
  check('desktop · admin add, work order: the notes box says Required', /Work orders need a note\./.test(await t.bodyText()));
  await t.fillShift();
  await t.press(t.formSave);
  await wait(page, 600);
  const shown = (await t.prompt.count()) === 1 && (await t.prompt.isVisible());
  check('desktop · admin add, no note: Save opens the pop-up', shown && posts(rec.writes).length === 0);
  await t.shot('desktop-popup');
  if (shown) {
    const geo = await page.evaluate(() => {
      const r = document.querySelector('[data-note-required-dialog]').getBoundingClientRect();
      return { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), width: Math.round(r.width), vw: window.innerWidth };
    });
    check('desktop · pop-up: a centred card, not a full-width strip', geo.width <= 400 && Math.abs(geo.left - (geo.vw - geo.right)) <= 2, `width ${geo.width}, left ${geo.left}, right gap ${geo.vw - geo.right}`);
    await t.promptBox.fill('Adjusted the storefront door');
    await page.keyboard.press('Control+Enter');
    await settle(page, 1000);
    check('desktop · pop-up: Ctrl+Enter saves once, with the note', posts(rec.writes).length === 1 && noteOf(posts(rec.writes)[0]) === 'Adjusted the storefront door', `${posts(rec.writes).length} save(s)`);
  }
  rec.writes.length = 0;

  // The G&A bucket is not a work order, although it is stored as that type.
  await t.press(page.getByRole('button', { name: /New Entry/ }));
  await settle(page, 900);
  await t.pickWorker();
  await t.pickProject(ga.project_name);
  const gaText = await t.bodyText();
  check('desktop · admin add, G&A: the notes box says Optional', /Optional — visible to managers/.test(gaText) && !/Work orders need a note\./.test(gaText));
  await t.fillShift();
  await t.press(t.formSave);
  await settle(page, 900);
  check('desktop · admin add, G&A, no note: saves with no pop-up', (await t.prompt.count()) === 0 && posts(rec.writes).length === 1 && noteOf(posts(rec.writes)[0]) === '', `${posts(rec.writes).length} save(s), pop-up ${await t.prompt.count()}`);
  if (await t.prompt.count()) {
    await page.keyboard.press('Escape');
    await wait(page, 400);
    await page.keyboard.press('Escape');
    await wait(page, 600);
  }
  rec.writes.length = 0;

  // Escape is Back.
  await t.press(page.getByRole('button', { name: /New Entry/ }));
  await settle(page, 900);
  await t.pickWorker();
  await t.pickProject(wo.project_name);
  await t.fillShift();
  await t.press(t.formSave);
  await wait(page, 500);
  await page.keyboard.press('Escape');
  await wait(page, 500);
  check('desktop · Escape closes the pop-up only: the form is still open, nothing saved', (await t.prompt.count()) === 0 && (await t.formNotes.count()) === 1 && posts(rec.writes).length === 0);
  await page.keyboard.press('Escape');
  await wait(page, 700);

  check('desktop · admin: no errors on the page', app.errors.filter((e) => !/Failed to load resource/.test(e)).length === 0, app.errors.filter((e) => !/Failed to load resource/.test(e)).slice(0, 2).join(' | '));
  await app.close();
}

const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
process.exit(failed ? 1 : 0);
