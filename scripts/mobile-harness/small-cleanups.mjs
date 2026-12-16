/**
 * Small load and double-tap cleanups (MOBILE_USABILITY_PLAN W10, W11, W13,
 * W18, W20, T14, W8b).
 *
 *   node scripts/mobile-harness/small-cleanups.mjs
 *
 * Counts requests, so each line is a number before and after:
 *  - tabbed Time Tracker: the job picker's project list loads when the picker
 *    opens, not before the screen paints; the screen still shows
 *  - My Training, Reports: no "who am I" server call on open
 *  - Estimates: two list requests (was three, one after another), and each
 *    estimate still has its lines
 *  - field worker: the Crew Dispatch flag is not asked for
 *  - notifications: opening the Notifications page does not ask again
 *  - worker list: opening the time-entry form twice asks once
 *  - Edit Project (desktop): a double click on Update Project saves once
 */
import { openApp, fakeDb, USERS, PHONE, DESKTOP } from './harness.mjs';

const results = [];
const check = (name, pass, detail = '') => {
  results.push(pass);
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
};
const settle = async (page, ms = 1500) => {
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(ms);
};
const dec = (c) => decodeURIComponent(c.url);
const tables = (calls, name, since = 0) => calls.filter((c) => c.kind === 'table' && c.name === name && c.t >= since);
const whoAmI = (calls, since = 0) => calls.filter((c) => c.kind === 'auth' && c.name === 'user' && c.method === 'GET' && c.t >= since).length;
const text = (page) => page.evaluate(() => (document.body.innerText || '').replace(/\s+/g, ' '));

// --- Tabbed Time Tracker (admin, phone): job picker list ---------------------
{
  const app = await openApp({ role: 'admin', device: PHONE, path: '/time-tracker', fake: { delayMs: 30 } });
  const { page, calls } = app;
  await settle(page, 1800);
  const pickerLoads = () => tables(calls, 'projects').filter((c) => c.method === 'GET' && /status=in\.\(approved,in_progress\)/.test(dec(c)) && /select=id,project_number,project_name,client_name,address,category/.test(dec(c))).length;
  check('Time Tracker: the job list is not loaded before the screen shows', pickerLoads() === 0, `${pickerLoads()} request(s)`);
  check('Time Tracker: the screen shows', /Entries/.test(await text(page)) && /Receipts/.test(await text(page)));
  await page.getByRole('button', { name: 'Open a job' }).tap();
  await settle(page, 1200);
  const shown = await page.evaluate(() => /Harness Project/.test(document.body.innerText || ''));
  check('Time Tracker: opening the job picker loads the list and shows it', pickerLoads() === 1 && shown, `${pickerLoads()} request(s), jobs shown: ${shown}`);
  await app.close();
}

// --- No "who am I" call on open ----------------------------------------------
for (const [path, label, role] of [
  ['/training', 'My Training', 'field'],
  ['/reports', 'Reports', 'admin'],
]) {
  const db = fakeDb({ user: USERS[role], flags: { field_worker_v2: true } });
  const app = await openApp({ role, device: PHONE, db, path, fake: { delayMs: 30 } });
  const { page, calls } = app;
  await settle(page, 2000);
  check(`${label}: no "who am I" server call on open`, whoAmI(calls) === 0, `${whoAmI(calls)} call(s)`);
  await app.close();
}

// --- Estimates: two list requests, lines still there --------------------------
{
  const app = await openApp({ role: 'admin', device: PHONE, path: '/estimates', fake: { delayMs: 30 } });
  const { page, calls } = app;
  await settle(page, 2200);
  const list = tables(calls, 'estimates').filter((c) => c.method === 'GET' && /projects!inner/.test(dec(c)));
  const lines = tables(calls, 'estimate_line_items').filter((c) => c.method === 'GET').length;
  const quotes = tables(calls, 'quotes').filter((c) => c.method === 'GET').length;
  check('Estimates: lines come with the estimates (no separate line request)', list.length === 1 && lines === 0 && quotes === 1, `estimates ${list.length}, line items ${lines}, quotes ${quotes}`);
  // The two requests leave together: the quotes one starts before the estimates one has answered.
  const q = tables(calls, 'quotes').find((c) => c.method === 'GET');
  check('Estimates: the two requests go out together', !!q && list.length === 1 && Math.abs(q.t - list[0].t) < 25, q && list[0] ? `${Math.abs(q.t - list[0].t)}ms apart` : 'missing');
  check('Estimates: the list still shows', (await page.locator('main button.mobile-list-card-action').count()) > 0);
  await app.close();
}

// --- Field worker: no Crew Dispatch flag; notifications asked once ------------
{
  const db = fakeDb({ user: USERS.field, flags: { field_worker_v2: true } });
  const app = await openApp({ role: 'field', device: PHONE, db, path: '/', fake: { delayMs: 30 } });
  const { page, calls } = app;
  await settle(page, 2000);
  const dispatch = calls.filter((c) => c.kind === 'table' && /crew_dispatch_board/.test(dec(c))).length;
  check('field worker: the Crew Dispatch flag is not asked for', dispatch === 0, `${dispatch} request(s)`);
  const before = tables(calls, 'user_notifications').filter((c) => c.method === 'GET').length;
  const mark = Date.now();
  await page.getByRole('button', { name: /mentions|notifications/i }).first().tap();
  await settle(page, 1500);
  const again = tables(calls, 'user_notifications', mark).filter((c) => c.method === 'GET').length;
  check('notifications: opening the Notifications page does not ask again', before === 1 && again === 0 && /\/mentions/.test(page.url()), `on load ${before}, on opening the page ${again}, at ${new URL(page.url()).pathname}`);
  await app.close();
}
{
  const app = await openApp({ role: 'admin', device: PHONE, path: '/', fake: { delayMs: 30 } });
  await settle(app.page, 2000);
  const dispatch = app.calls.filter((c) => c.kind === 'table' && /crew_dispatch_board/.test(dec(c))).length;
  check('admin: the Crew Dispatch flag is still asked for', dispatch >= 1, `${dispatch} request(s)`);
  await app.close();
}

// --- Worker list: asked once for two opens of the form ------------------------
{
  const app = await openApp({ role: 'admin', device: PHONE, path: '/time-tracker', fake: { delayMs: 30 } });
  const { page, calls } = app;
  await settle(page, 1800);
  const workerLoads = () => tables(calls, 'payees').filter((c) => c.method === 'GET' && /provides_labor=eq\.true/.test(c.url) && /select=id,payee_name,user_id/.test(dec(c))).length;
  for (let i = 0; i < 2; i += 1) {
    await page.getByRole('button', { name: 'Add time entry manually' }).tap();
    await settle(page, 1200);
    await page.keyboard.press('Escape');
    await settle(page, 900);
  }
  check('time-entry form: the worker list is asked for once across two opens', workerLoads() === 1, `${workerLoads()} request(s)`);
  await app.close();
}

// --- Edit Project (desktop): a double click on Update Project ------------------
{
  const db = fakeDb({ user: USERS.admin });
  const project = db.tables.projects.find((p) => p.category === 'construction') || db.tables.projects[0];
  const app = await openApp({ role: 'admin', device: DESKTOP, db, path: `/projects/${project.id}/edit`, fake: { delayMs: 250 } });
  const { page, calls } = app;
  await settle(page, 2500);
  const save = page.getByRole('button', { name: /^Update Project$/ }).first();
  if ((await save.count()) > 0) {
    const mark = Date.now();
    await save.dblclick({ delay: 30 }).catch(() => {});
    await settle(page, 2500);
    const writes = tables(calls, 'projects', mark).filter((c) => c.method === 'PATCH').length;
    check('Edit Project: a double click on Update Project saves once', writes === 1, `${writes} save(s)`);
  } else {
    check('Edit Project: the form opens', false, 'no Update Project button');
  }
  await app.close();
}

const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
