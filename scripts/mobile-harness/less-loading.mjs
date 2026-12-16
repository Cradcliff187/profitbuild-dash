/**
 * Wasted loading: how many requests each screen makes to get on screen
 * (MOBILE_USABILITY_PLAN, sweep items W4-W9, W12, W14, W16, W17).
 *
 *   node scripts/mobile-harness/less-loading.mjs
 *
 * Prints a request count per screen and checks the ones that should be zero.
 * Run it on the code before and after a change to compare the totals.
 */
import { openApp, fakeDb, USERS } from './harness.mjs';

const results = [];
const check = (name, pass, detail = '') => {
  results.push(pass);
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
};
const settle = async (page, ms = 1500) => {
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(ms);
};
const data = (calls) => calls.filter((c) => c.kind === 'table' || c.kind === 'rpc');
const count = (calls, name, method) => data(calls).filter((c) => c.name === name && (!method || c.method === method)).length;
const resume = (page) =>
  page.evaluate(() => {
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
    window.dispatchEvent(new Event('focus'));
  });

// --- Field job hub -----------------------------------------------------------
{
  const db = fakeDb({ user: USERS.field, flags: { field_worker_v2: true } });
  const project = db.tables.projects.find((p) => p.category === 'construction') || db.tables.projects[0];
  const app = await openApp({ role: 'field', db, path: `/projects/${project.id}/schedule`, fake: { delayMs: 40 } });
  const { page, calls } = app;
  await settle(page, 2000);
  console.log(`# field job hub: ${data(calls).length} data requests`);
  check('job hub: no expense-to-line cost lookup on a field phone', count(calls, 'expense_line_item_correlations') === 0, `${count(calls, 'expense_line_item_correlations')} requests`);
  check('job hub: the closed note box does not download the notes', count(calls, 'project_notes', 'GET') === 0, `${count(calls, 'project_notes', 'GET')} GETs`);
  // A badge that downloads rows asks for `select=id` with GET; a count uses HEAD.
  const idLists = data(calls).filter(
    (c) => c.method === 'GET' && ['project_notes', 'project_media', 'project_documents'].includes(c.name) && /[?&]select=id(&|$)/.test(c.url),
  ).length;
  check('job hub: badges ask for counts, not rows', count(calls, 'project_notes', 'HEAD') >= 1 && idLists === 0, `count requests=${count(calls, 'project_notes', 'HEAD')}, id-list downloads=${idLists}`);
  // The task list is the estimates request that asks for the schedule dates.
  const taskLoads = () => data(calls).filter((c) => c.name === 'estimates' && /scheduled_start_date/.test(decodeURIComponent(c.url))).length;
  const before = taskLoads();
  await resume(page);
  await settle(page, 1200);
  const reloads = taskLoads() - before;
  check('job hub: coming back to the app reloads the tasks once', reloads <= 1, `${reloads} task reloads`);
  await app.close();
}

// --- A project page on a phone (admin) --------------------------------------
{
  const db = fakeDb({ user: USERS.admin });
  const project = db.tables.projects.find((p) => p.category === 'construction') || db.tables.projects[0];
  const app = await openApp({ role: 'admin', db, path: `/projects/${project.id}/expenses`, fake: { delayMs: 40 } });
  const { page, calls } = app;
  await settle(page, 2000);
  const lists = data(calls).filter((c) => c.name === 'projects' && c.method === 'GET' && /project_number\.asc/.test(decodeURIComponent(c.url))).length;
  console.log(`# admin project page (phone): ${data(calls).length} data requests`);
  check('project page: the desktop-only project switcher list is not loaded on a phone', lists === 0, `${lists} list requests`);
  await app.close();
}

// --- Time tab (field) --------------------------------------------------------
{
  const db = fakeDb({ user: USERS.field, flags: { field_worker_v2: true } });
  const app = await openApp({ role: 'field', db, path: '/time-tracker', fake: { delayMs: 40 } });
  const { page, calls } = app;
  await settle(page, 2000);
  const payeeLookups = data(calls).filter((c) => c.name === 'payees' && /select=id(&|$)/.test(c.url) && /user_id=eq\./.test(c.url)).length;
  console.log(`# field Time tab: ${data(calls).length} data requests`);
  check('Time tab: "which payee am I" is asked once', payeeLookups <= 1, `${payeeLookups} lookups`);
  await app.close();
}

// --- Expenses & Invoices (admin) --------------------------------------------
{
  const app = await openApp({ role: 'admin', path: '/expenses', fake: { delayMs: 40 } });
  const { page, calls } = app;
  await settle(page, 2000);
  console.log(`# Expenses: ${data(calls).length} data requests`);
  check('Expenses: no estimates download', count(calls, 'estimates') === 0, `${count(calls, 'estimates')} requests`);
  await app.close();
}

// --- Time Entries (admin, all entries) ---------------------------------------
{
  const app = await openApp({ role: 'admin', path: '/time-entries?view=all', fake: { delayMs: 40 } });
  const { page, calls } = app;
  await settle(page, 2000);
  const stats = data(calls).filter((c) => c.name === 'expenses' && /select=approval_status/.test(c.url)).length;
  console.log(`# Time Entries: ${data(calls).length} data requests`);
  check('Time Entries: no second download for unused statistics', stats === 0, `${stats} requests`);
  await app.close();
}

// --- Dashboard (admin) -------------------------------------------------------
{
  const app = await openApp({ role: 'admin', path: '/', fake: { delayMs: 40 } });
  const { page, calls } = app;
  await settle(page, 2000);
  const all = data(calls).filter((c) => c.name === 'projects' && /select=id%2Cstatus%2Ccategory(&|$)/.test(c.url)).length;
  console.log(`# Dashboard: ${data(calls).length} data requests`);
  check('Dashboard: no all-projects load for a number that is not shown', all === 0, `${all} requests`);
  await app.close();
}

process.exit(results.every(Boolean) ? 0 : 1);
