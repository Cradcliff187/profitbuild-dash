/**
 * A field worker's job screen loads no office data, and the Estimates page
 * opens no live connection (MOBILE_USABILITY_PLAN decisions D6, D1).
 *
 *   node scripts/mobile-harness/field-office-data.mjs
 *
 * D6 — the project page used to download every estimate, quote, expense,
 * expense split and change order of the job, plus a profit report, for every
 * visitor. A field-only user is shown none of it.
 *  - field worker (phone): none of those requests; the job screen still works
 *  - admin and admin + field (phone), admin (desktop): all still loaded, and
 *    the screens that use them still show
 *
 * D1 — the Estimates page held a live (realtime) connection that reloaded
 * the whole list whenever anyone touched any estimate.
 *  - no live connection is opened (phone and desktop)
 *  - coming back to the app after a while reloads the list once, quietly
 *  - coming straight back does not reload it
 *  - a background reload that fails keeps the rows and shows no error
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

/** The requests only the office screens use, as the project page sends them. */
const officeRequests = (calls) => {
  const of = (test) => calls.filter(test).length;
  return {
    estimates: of((c) => c.kind === 'table' && c.name === 'estimates' && /estimate_line_items\(\*\)/.test(dec(c)) && /project_id=eq\./.test(c.url)),
    quotes: of((c) => c.kind === 'table' && c.name === 'quotes' && /quote_line_items/.test(dec(c)) && /project_id=eq\./.test(c.url)),
    expenses: of((c) => c.kind === 'table' && c.name === 'expenses' && c.method === 'GET' && /is_split=eq\.false/.test(c.url) && /payees\(payee_name\)/.test(dec(c))),
    expenseSplits: of((c) => c.kind === 'table' && c.name === 'expense_splits'),
    // The office request asks for whole rows (select=*). The schedule and the
    // materials list ask for approved change-order work lines; a field worker
    // is shown those, so they are not counted here.
    changeOrders: of((c) => c.kind === 'table' && c.name === 'change_orders' && /project_id=eq\./.test(c.url) && /[?&]select=\*(&|$)/.test(dec(c))),
    pendingCounts: of((c) => c.kind === 'table' && c.name === 'expenses' && c.method === 'HEAD' && /approval_status=eq\.pending/.test(c.url)),
    profitReport: of((c) => c.kind === 'rpc' && c.name === 'get_profit_analysis_data'),
  };
};
const total = (o) => Object.values(o).reduce((a, b) => a + b, 0);
const show = (o) => Object.entries(o).map(([k, v]) => `${k} ${v}`).join(', ');
const bodyText = (page) => page.evaluate(() => (document.body.innerText || '').replace(/\s+/g, ' '));

// --- D6: who loads the office data on a job page ------------------------------
for (const [role, device, label] of [
  ['field', PHONE, 'field worker (phone)'],
  ['admin', PHONE, 'admin (phone)'],
  ['both', PHONE, 'admin + field (phone)'],
  ['admin', DESKTOP, 'admin (desktop)'],
]) {
  const db = fakeDb({ user: USERS[role], flags: { field_worker_v2: true } });
  const project = db.tables.projects.find((p) => p.category === 'construction' && ['approved', 'in_progress'].includes(p.status)) || db.tables.projects[0];
  const path = device === DESKTOP ? `/projects/${project.id}` : `/projects/${project.id}/schedule`;
  const app = await openApp({ role, device, db, path, fake: { delayMs: 30 } });
  const { page, calls } = app;
  await settle(page, 2200);
  const o = officeRequests(calls);
  const text = await bodyText(page);
  const named = text.includes(project.project_number) || text.includes(project.project_name);
  const notFound = /Project Not Found|not found/i.test(text);

  if (role === 'field') {
    check(`${label}: no office data is requested`, total(o) === 0, show(o));
    check(`${label}: the job screen still shows the job`, named && !notFound && /Schedule/.test(text) && /Photos/.test(text), named ? 'job named, rows present' : text.slice(0, 120));
    // Open a section and come back: still nothing.
    const row = page.getByRole('button', { name: /Photos/ }).first();
    if ((await row.count()) > 0) {
      await row.click();
      await settle(page, 1200);
      await page.goBack();
      await settle(page, 1200);
    }
    check(`${label}: still none after opening a section and coming back`, total(officeRequests(calls)) === 0, show(officeRequests(calls)));
  } else {
    const loaded = o.estimates >= 1 && o.quotes >= 1 && o.expenses >= 1 && o.changeOrders >= 1 && o.profitReport >= 1;
    check(`${label}: office data is still loaded`, loaded, show(o));
    check(`${label}: loaded once, not twice`, o.estimates === 1 && o.quotes === 1 && o.profitReport === 1, show(o));
    const officeView = device === DESKTOP ? /Contract|Estimate/.test(text) : /Manage/i.test(text) && /Cost analysis/i.test(text);
    check(`${label}: the office view still shows`, named && !notFound && officeView, officeView ? 'ok' : text.slice(0, 160));
  }
  await app.close();
}

// --- D1: the Estimates page ---------------------------------------------------
const listLoads = (calls, since = 0) =>
  calls.filter((c) => c.kind === 'table' && c.name === 'estimates' && c.method === 'GET' && c.t >= since && /projects!inner/.test(dec(c))).length;
const sockets = (calls) => calls.filter((c) => c.kind === 'realtime').length;
const resume = (page) => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true })));

for (const [device, label] of [
  [PHONE, 'phone'],
  [DESKTOP, 'desktop'],
]) {
  let failList = false;
  const app = await openApp({
    role: 'admin',
    device,
    path: '/estimates',
    fake: {
      delayMs: 30,
      overrides: async (call, route) => {
        if (failList && call.kind === 'table' && call.name === 'estimates' && call.method === 'GET') {
          await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ message: 'harness: list failed' }) });
          return true;
        }
        return false;
      },
    },
  });
  const { page, calls } = app;
  await settle(page, 2200);
  const rowsShown = async () => /EST-|Estimate/i.test(await bodyText(page)) && (await page.locator('main').count()) > 0;
  const firstLoads = listLoads(calls);
  check(`Estimates (${label}): the list loads`, firstLoads >= 1 && (await rowsShown()), `${firstLoads} list load(s)`);
  check(`Estimates (${label}): no live connection is opened`, sockets(calls) === 0, `${sockets(calls)} opened`);

  // Straight back: nothing.
  let mark = Date.now();
  await resume(page);
  await settle(page, 900);
  check(`Estimates (${label}): coming straight back does not reload the list`, listLoads(calls, mark) === 0, `${listLoads(calls, mark)} reload(s)`);

  // Back after five minutes: one quiet reload.
  await page.clock.setFixedTime(new Date(Date.now() + 5 * 60 * 1000));
  mark = Date.now();
  await resume(page);
  await settle(page, 1200);
  const afterAWhile = calls.filter((c) => c.kind === 'table' && c.name === 'estimates' && c.method === 'GET' && c.t >= mark && /projects!inner/.test(dec(c))).length;
  check(`Estimates (${label}): coming back after a while reloads the list once`, afterAWhile === 1, `${afterAWhile} reload(s)`);

  // Back again later with the request failing: rows stay, no error shown.
  const before = await bodyText(page);
  failList = true;
  await page.clock.setFixedTime(new Date(Date.now() + 15 * 60 * 1000));
  await resume(page);
  await settle(page, 1500);
  const after = await bodyText(page);
  const toast = /Failed to load estimates/i.test(after);
  const kept = (await rowsShown()) && after.length > before.length * 0.8;
  check(`Estimates (${label}): a failed background reload keeps the rows and shows no error`, kept && !toast, toast ? 'error toast shown' : kept ? 'rows kept' : 'rows gone');
  await app.close();
}

const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
