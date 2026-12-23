/**
 * Quotes, Time Entries and the Receipts tab open no live (realtime) connection
 * (MOBILE_USABILITY_PLAN decision D16).
 *
 *   node scripts/mobile-harness/no-live-listeners.mjs
 *
 * Each of these pages held a listener on a whole table and reloaded whenever
 * anyone changed any row. They now reload after your own action, on pull to
 * refresh, and quietly when you come back to the app or the window.
 *
 *  - no live connection is opened (phone and desktop)
 *  - coming straight back reloads nothing
 *  - coming back after a while reloads once (a resume fires two events)
 *  - a background reload that fails keeps the rows and shows no error
 *  - Quotes: a form that is open is never reloaded underneath you
 *  - Time Entries: approving an entry refreshes the pending badge at once
 *
 * Every request is answered by the fake; writes are swallowed.
 */
import { openApp, PHONE, DESKTOP } from './harness.mjs';

const results = [];
const check = (name, pass, detail = '') => {
  results.push(pass);
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
};
const settle = async (page, ms = 1500) => {
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(ms);
};
const sockets = (calls) => calls.filter((c) => c.kind === 'realtime').length;
const bodyText = (page) => page.evaluate(() => (document.body.innerText || '').replace(/\s+/g, ' '));
/** A real resume: the page becomes visible AND the window gets focus. */
const resume = (page) =>
  page.evaluate(() => {
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
    window.dispatchEvent(new Event('focus'));
  });
const later = (page, minutes) => page.clock.setFixedTime(new Date(Date.now() + minutes * 60 * 1000));
const count = (calls, since, test) => calls.filter((c) => c.t >= since && test(c)).length;

const quotesList = (c) => c.kind === 'table' && c.name === 'quotes' && c.method === 'GET';
const pendingEntries = (c) => c.kind === 'table' && c.name === 'expenses' && c.method === 'HEAD' && /is_time_entry=eq\.true/.test(c.url);
const pendingReceipts = (c) => c.kind === 'table' && c.name === 'receipts' && c.method === 'HEAD' && /approval_status/.test(decodeURIComponent(c.url));
const receiptsList = (c) => c.kind === 'table' && c.name === 'receipts' && c.method === 'GET';

// --- Quotes -------------------------------------------------------------------
for (const [device, label] of [
  [PHONE, 'phone'],
  [DESKTOP, 'desktop'],
]) {
  let fail = false;
  const app = await openApp({
    role: 'admin',
    device,
    path: '/quotes',
    fake: {
      delayMs: 30,
      overrides: async (call, route) => {
        if (fail && quotesList(call)) {
          await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ message: 'harness: list failed' }) });
          return true;
        }
        return false;
      },
    },
  });
  const { page, calls } = app;
  await settle(page, 2200);
  const first = count(calls, 0, quotesList);
  check(`Quotes (${label}): the list loads`, first >= 1, `${first} list load(s)`);
  check(`Quotes (${label}): no live connection is opened`, sockets(calls) === 0, `${sockets(calls)} opened`);

  let mark = Date.now();
  await resume(page);
  await settle(page, 900);
  check(`Quotes (${label}): coming straight back does not reload the list`, count(calls, mark, quotesList) === 0, `${count(calls, mark, quotesList)} reload(s)`);

  await later(page, 5);
  mark = Date.now();
  await resume(page);
  await settle(page, 1200);
  const once = count(calls, mark, quotesList);
  check(`Quotes (${label}): coming back after a while reloads the list once`, once === 1, `${once} reload(s)`);

  const before = await bodyText(page);
  fail = true;
  await later(page, 15);
  await resume(page);
  await settle(page, 1500);
  const after = await bodyText(page);
  const toast = /Failed to load quotes/i.test(after);
  check(`Quotes (${label}): a failed background reload keeps the rows and shows no error`, !toast && after.length > before.length * 0.8, toast ? 'error toast shown' : 'rows kept');
  await app.close();
}

// A new-quote form that is open is left alone.
{
  const app = await openApp({ role: 'admin', path: '/quotes/new' });
  const { page, calls } = app;
  await settle(page, 2200);
  await later(page, 5);
  const mark = Date.now();
  await resume(page);
  await settle(page, 1200);
  check('Quotes (phone): an open form is not reloaded underneath you', count(calls, mark, quotesList) === 0, `${count(calls, mark, quotesList)} reload(s)`);
  check('Quotes (phone): the form page opens no live connection', sockets(calls) === 0, `${sockets(calls)} opened`);
  await app.close();
}

// --- Time Entries and its Receipts tab -----------------------------------------
for (const [device, label] of [
  [PHONE, 'phone'],
  [DESKTOP, 'desktop'],
]) {
  const app = await openApp({ role: 'admin', device, path: '/time-entries?view=all', fake: { delayMs: 30 } });
  const { page, calls } = app;
  page.on('dialog', (d) => d.accept());
  await settle(page, 2500);
  check(`Time Entries (${label}): both pending badges are counted`, count(calls, 0, pendingEntries) >= 1 && count(calls, 0, pendingReceipts) >= 1, `entries ${count(calls, 0, pendingEntries)}, receipts ${count(calls, 0, pendingReceipts)}`);
  check(`Time Entries (${label}): no live connection is opened`, sockets(calls) === 0, `${sockets(calls)} opened`);

  // Your own action refreshes the badge straight away.
  // Phone: Approve is on the row. Desktop: it is in the row's menu.
  let approve = page.getByRole('button', { name: /^Approve/ }).first();
  if ((await approve.count()) === 0) {
    const menus = page.locator('table tbody tr button[aria-haspopup="menu"]');
    for (let i = 0; i < Math.min(await menus.count(), 8); i += 1) {
      await menus.nth(i).click();
      await page.waitForTimeout(250);
      const item = page.getByRole('menuitem', { name: /^Approve/ });
      if ((await item.count()) > 0) {
        approve = item.first();
        break;
      }
      await page.keyboard.press('Escape');
      await page.waitForTimeout(150);
    }
  }
  if ((await approve.count()) > 0) {
    const mark = Date.now();
    await approve.click();
    await settle(page, 1500);
    const wrote = count(calls, mark, (c) => c.kind === 'table' && c.name === 'expenses' && c.method === 'PATCH');
    const recount = count(calls, mark, pendingEntries);
    check(`Time Entries (${label}): approving an entry refreshes the pending badge at once`, wrote >= 1 && recount >= 1, `approval writes ${wrote}, badge recounts ${recount}`);
  } else {
    check(`Time Entries (${label}): approving an entry refreshes the pending badge at once`, false, 'no Approve button found');
  }

  // Open the Receipts tab: still no socket.
  const receiptsTab = page.getByRole('tab', { name: /Receipts/ }).first();
  if ((await receiptsTab.count()) > 0) await receiptsTab.click();
  else await page.goto(page.url().replace(/\?.*$/, '') + '?tab=receipts');
  await settle(page, 2000);
  check(`Receipts tab (${label}): the list loads`, count(calls, 0, receiptsList) >= 1, `${count(calls, 0, receiptsList)} list load(s)`);
  check(`Receipts tab (${label}): no live connection is opened`, sockets(calls) === 0, `${sockets(calls)} opened`);

  let mark = Date.now();
  await resume(page);
  await settle(page, 900);
  const straight = count(calls, mark, receiptsList) + count(calls, mark, pendingEntries);
  check(`Time Entries (${label}): coming straight back reloads nothing`, straight === 0, `${straight} request(s)`);

  await later(page, 5);
  mark = Date.now();
  await resume(page);
  await settle(page, 1500);
  const lists = count(calls, mark, receiptsList);
  const badges = count(calls, mark, pendingEntries);
  check(`Time Entries (${label}): coming back after a while refreshes the receipts list and the badges once`, lists === 1 && badges === 1, `receipts list ${lists}, entries badge ${badges}`);
  await app.close();
}

const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
