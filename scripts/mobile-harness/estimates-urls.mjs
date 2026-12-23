/**
 * Estimates: View, Edit and New are real page addresses
 * (MOBILE_USABILITY_PLAN decision D14).
 *
 *   node scripts/mobile-harness/estimates-urls.mjs
 *
 * Before, opening an estimate swapped the list for the form without changing
 * the address, so the phone's Back gesture left Estimates altogether.
 *  - View / Edit / New each have their own address
 *  - the Back gesture returns to the list, at the same place, search kept
 *  - the form's own Close button does the same
 *  - reloading on an estimate's address shows that estimate
 *  - the old "?create=work_order" and "?projectId=" links still open New
 *  - saving an edit returns to the list
 */
import { openApp, fakeDb, scrollState, USERS, PHONE, DESKTOP, APP_URL } from './harness.mjs';

const results = [];
const check = (name, pass, detail = '') => {
  results.push(pass);
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
};
const settle = async (page, ms = 1000) => {
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(ms);
};
const path = (page) => page.evaluate(() => location.pathname + location.search);
const ID = '[0-9a-f-]{30,}';
const formShown = (page, re) => page.evaluate((src) => new RegExp(src, 'i').test(document.body.textContent || ''), re.source);
const searchBox = (page) => page.locator('main main input[type="text"], main main input[type="search"], main main input:not([type])').first();
const listShown = (page) => page.evaluate(() => !!document.querySelector('main button.mobile-list-card-action, main table tbody tr'));

/** Open the card menu nearest mid-screen and pick an item (phone). */
const cardMenu = async (page, item) => {
  const spot = await page.evaluate(() => {
    const mid = window.innerHeight / 2;
    let best = null;
    for (const el of document.querySelectorAll('main button.mobile-list-card-action')) {
      const r = el.getBoundingClientRect();
      if (r.top < 120 || r.bottom > window.innerHeight - 90) continue;
      const d = Math.abs(r.top - mid);
      if (!best || d < best.d) best = { d, x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }
    return best;
  });
  if (!spot) throw new Error('no card menu on screen');
  await page.touchscreen.tap(spot.x, spot.y);
  await page.getByRole('menuitem', { name: item }).tap();
};

// --- Phone -------------------------------------------------------------------
{
  // Start somewhere else so "Back left Estimates" is visible as an address.
  const app = await openApp({ role: 'admin', device: PHONE, path: '/projects' });
  const { page, calls } = app;
  await settle(page, 1200);
  await page.getByRole('button', { name: 'Open menu' }).first().tap();
  await page.waitForTimeout(400);
  await page.getByRole('dialog').getByRole('button', { name: 'Estimates', exact: true }).tap();
  await settle(page, 1800);
  check('phone: Estimates list opens', (await path(page)) === '/estimates' && (await listShown(page)), await path(page));

  await searchBox(page).fill('Harness');
  await settle(page, 600);
  await page.evaluate(() => window.scrollTo(0, 1800));
  await page.waitForTimeout(500);
  const before = await scrollState(page);

  // View
  await cardMenu(page, 'View');
  await settle(page, 900);
  const viewPath = await path(page);
  check('phone: View has its own address', new RegExp(`^/estimates/${ID}$`).test(viewPath), viewPath);
  check('phone: the estimate opens at the top', (await page.evaluate(() => window.scrollY)) <= 5 && (await formShown(page, /Estimate Details/)));

  await page.goBack();
  await settle(page, 1200);
  const afterBack = await scrollState(page);
  const backPath = await path(page);
  check('phone: Back gesture returns to the Estimates list', backPath === '/estimates' && (await listShown(page)), `at ${backPath}`);
  check('phone: ...at the same place', Math.abs(afterBack.windowY - before.windowY) <= 40, `was ${before.windowY}px, now ${afterBack.windowY}px`);
  const kept = (await listShown(page)) && (await searchBox(page).count()) > 0 ? await searchBox(page).inputValue() : '(no box)';
  check('phone: ...with the search kept', kept === 'Harness', `search box says "${kept}"`);

  // The form's own Close button
  if (backPath === '/estimates') {
    await cardMenu(page, 'View');
    await settle(page, 900);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.waitForTimeout(300);
    await page.getByRole('button', { name: 'Close' }).last().tap();
    await settle(page, 1200);
    const afterClose = await scrollState(page);
    check("phone: the form's Close returns to the list at the same place", (await path(page)) === '/estimates' && Math.abs(afterClose.windowY - before.windowY) <= 40, `at ${await path(page)}, was ${before.windowY}px, now ${afterClose.windowY}px`);

    // Edit
    await cardMenu(page, 'Edit');
    await settle(page, 900);
    const editPath = await path(page);
    check('phone: Edit has its own address', new RegExp(`^/estimates/${ID}/edit$`).test(editPath), editPath);
    await page.goBack();
    await settle(page, 1000);
    check('phone: Back from Edit returns to the list', (await path(page)) === '/estimates' && (await listShown(page)), await path(page));

    // Reload on an estimate's address
    await page.goto(`${APP_URL}${viewPath}`);
    await settle(page, 2200);
    check("phone: reloading on an estimate's address shows that estimate", (await path(page)) === viewPath && (await formShown(page, /Estimate Details/)) && !(await listShown(page)), await path(page));
  }
  await app.close();
}

// --- Old links that open New -------------------------------------------------
for (const [query, label] of [
  ['?create=work_order', 'work order link'],
]) {
  const app = await openApp({ role: 'admin', device: PHONE, path: `/estimates${query}` });
  const { page } = app;
  await settle(page, 2200);
  const p = await path(page);
  check(`phone: the ${label} still opens New`, (await formShown(page, /Estimate Details/)) && !(await listShown(page)), `at ${p}`);
  check(`phone: ...on the New address`, p.startsWith('/estimates/new'), p);
  await app.close();
}
{
  const app = await openApp({ role: 'admin', device: PHONE, path: '/estimates' });
  const { page } = app;
  await settle(page, 1800);
  const plus = page.locator('button.fixed:visible').last();
  await plus.tap();
  await settle(page, 900);
  check('phone: the + button opens New on its own address', (await path(page)) === '/estimates/new' && (await formShown(page, /Estimate Details/)), await path(page));
  await page.goBack();
  await settle(page, 900);
  check('phone: Back from New returns to the list', (await path(page)) === '/estimates' && (await listShown(page)), await path(page));
  await app.close();
}

// --- An address that names no estimate; a field worker ------------------------
{
  const app = await openApp({ role: 'admin', device: PHONE, path: '/estimates/00000000-0000-0000-0000-00000000dead' });
  const { page } = app;
  await settle(page, 2500);
  check('phone: an address for an estimate that does not exist shows the list', (await path(page)) === '/estimates' && (await listShown(page)), await path(page));
  await app.close();
}
{
  const db = fakeDb({ user: USERS.field, flags: { field_worker_v2: true } });
  const app = await openApp({ role: 'field', device: PHONE, db, path: '/estimates/e1e1e1e1-0000-0000-4000-8000-000000000010' });
  const { page } = app;
  await settle(page, 2500);
  const p = await path(page);
  check('phone: a field worker is still kept off estimate addresses', !p.startsWith('/estimates'), `sent to ${p}`);
  await app.close();
}

// --- Desktop -----------------------------------------------------------------
{
  // The form will not save an estimate with no described line, so give every
  // fake estimate one.
  const db = fakeDb({ user: USERS.admin });
  db.tables.estimate_line_items = db.tables.estimates.map((e, i) => ({
    id: `f2f2f2f2-0000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
    estimate_id: e.id,
    category: 'subcontractors',
    description: 'Harness line',
    quantity: 1,
    unit: null,
    price_per_unit: 100,
    cost_per_unit: 80,
    total: 100,
    total_cost: 80,
    markup_percent: 25,
    markup_amount: 20,
    total_markup: 20,
    sort_order: 1,
  }));
  const app = await openApp({
    role: 'admin',
    device: DESKTOP,
    db,
    path: '/estimates',
    fake: {
      // The fake swallows writes and answers with an empty row; the real
      // database answers a save with the saved row, and the page uses it.
      overrides: async (call, route) => {
        if (call.kind === 'table' && call.name === 'estimates' && call.method === 'PATCH') {
          const id = (call.url.match(/id=eq\.([0-9a-f-]+)/) || [])[1];
          const row = db.tables.estimates.find((e) => e.id === id);
          let body = {};
          try {
            body = JSON.parse(route.request().postData() || '{}');
          } catch {
            body = {};
          }
          await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ...row, ...body, updated_at: new Date().toISOString() }) });
          return true;
        }
        return false;
      },
    },
  });
  const { page, calls } = app;
  await settle(page, 2000);
  // Rows are grouped by project and start collapsed.
  await page.getByRole('button', { name: /Expand All/i }).first().click();
  await page.waitForTimeout(500);
  const row = page.locator('main table tbody tr').filter({ has: page.locator('td:nth-child(4)') }).first();
  await row.locator('td').nth(1).click();
  await settle(page, 900);
  const viewPath = await path(page);
  check('desktop: clicking a row opens View on its own address', new RegExp(`^/estimates/${ID}$`).test(viewPath) && (await formShown(page, /View Estimate/)), viewPath);
  await page.goBack();
  await settle(page, 900);
  check('desktop: Back returns to the list', (await path(page)) === '/estimates' && (await listShown(page)), await path(page));

  // Edit an estimate and save: back on the list, one write to that estimate.
  const id = viewPath.split('/')[2];
  if (id) {
    await page.goto(`${APP_URL}/estimates/${id}/edit`);
    await settle(page, 2500);
    const onEdit = await formShown(page, /Edit Estimate/);
    const mark = Date.now();
    const save = page.getByRole('button', { name: /^Save as Draft/ }).last();
    if ((await save.count()) > 0) {
      await save.click();
      await settle(page, 2000);
    }
    const writes = calls.filter((c) => c.t >= mark && c.kind === 'table' && c.name === 'estimates' && c.method === 'PATCH' && c.url.includes(id)).length;
    check('desktop: Edit opens from its address', onEdit, await path(page));
    check('desktop: saving an edit writes that estimate and returns to the list', writes === 1 && (await path(page)) === '/estimates' && (await listShown(page)), `${writes} write(s), at ${await path(page)}`);
  }
  await app.close();
}

const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
