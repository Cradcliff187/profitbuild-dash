/**
 * Filters survive a look at another tab inside the same page
 * (MOBILE_USABILITY_PLAN decision D9).
 *
 *   node scripts/mobile-harness/tab-filters.mjs
 *
 * Expenses (phone and desktop), Time Entries (phone and desktop) and the
 * tabbed Time Tracker (phone): set a search or filter on one tab, look at
 * another tab, come back — it must still be there. Also: a tab that has not
 * been opened yet is not built, and a tab you left is not visible.
 */
import { openApp, PHONE, DESKTOP } from './harness.mjs';

const results = [];
const check = (name, pass, detail = '') => {
  results.push(pass);
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
};
const settle = async (page, ms = 900) => {
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(ms);
};
const tab = (page, re) => page.locator('[role=tab]:visible', { hasText: re }).first();
const visibleInput = (page, placeholder) => page.locator(`input[placeholder^="${placeholder}"]:visible`).first();
const inDom = (page, placeholder) => page.locator(`input[placeholder^="${placeholder}"]`).count();

for (const [device, label] of [
  [PHONE, 'phone'],
  [DESKTOP, 'desktop'],
]) {
  // --- Expenses ---------------------------------------------------------------
  {
    const app = await openApp({ role: 'admin', device, path: '/expenses' });
    const { page } = app;
    await settle(page, 1500);
    check(`Expenses (${label}): a tab not opened yet is not built`, (await inDom(page, 'Search by payee')) === 0, `${await inDom(page, 'Search by payee')} list search box(es) in the page`);

    await tab(page, /All Expenses/).click();
    await settle(page, 1200);
    await visibleInput(page, 'Search by payee').fill('keep-me');
    await settle(page, 700);

    await tab(page, /Invoices/).click();
    await settle(page, 1000);
    const invoiceSearch = page.locator('[role=tabpanel]:visible input[type="text"]:visible, [role=tabpanel]:visible input:not([type]):visible').first();
    const hasInvoiceSearch = (await invoiceSearch.count()) > 0;
    if (hasInvoiceSearch) await invoiceSearch.fill('inv-keep');
    check(`Expenses (${label}): the tab you left is not visible`, (await page.locator('input[placeholder^="Search by payee"]:visible').count()) === 0);

    await tab(page, /All Expenses/).click();
    await settle(page, 1000);
    const back = (await page.locator('input[placeholder^="Search by payee"]:visible').count()) > 0 ? await visibleInput(page, 'Search by payee').inputValue() : '(no box)';
    check(`Expenses (${label}): search on All Expenses is kept after a look at Invoices`, back === 'keep-me', `search box says "${back}"`);

    if (hasInvoiceSearch) {
      await tab(page, /Invoices/).click();
      await settle(page, 800);
      const inv = await invoiceSearch.inputValue();
      check(`Expenses (${label}): search on Invoices is kept too`, inv === 'inv-keep', `search box says "${inv}"`);
    }
    await tab(page, /Overview/).click();
    await settle(page, 800);
    check(`Expenses (${label}): Overview still shows after the round trip`, (await page.locator('[role=tabpanel]:visible').count()) === 1 && (await page.locator('input[placeholder^="Search by payee"]:visible').count()) === 0);
    await app.close();
  }

  // --- Time Entries: the Receipts tab's filter --------------------------------
  {
    const app = await openApp({ role: 'admin', device, path: '/time-entries?tab=receipts' });
    const { page } = app;
    await settle(page, 2200);
    let read;
    if (device === PHONE) {
      const chip = page.locator('button[aria-pressed]:visible', { hasText: /^Pending$/ }).first();
      await chip.click();
      await settle(page, 600);
      read = async () => ((await page.locator('button[aria-pressed]:visible', { hasText: /^Pending$/ }).count()) > 0 ? await page.locator('button[aria-pressed]:visible', { hasText: /^Pending$/ }).first().getAttribute('aria-pressed') : '(no chip)');
    } else {
      await page.locator('[role=tabpanel]:visible button:visible', { hasText: /^Status/ }).first().click();
      await page.waitForTimeout(400);
      await page.locator('[role=option]:visible, [data-radix-popper-content-wrapper] label:visible, [data-radix-popper-content-wrapper] [role=menuitemcheckbox]:visible', { hasText: /Pending/ }).first().click();
      await page.keyboard.press('Escape');
      await settle(page, 600);
      read = async () => ((await page.locator('[role=tabpanel]:visible button:visible', { hasText: /^Status/ }).count()) > 0 ? (await page.locator('[role=tabpanel]:visible button:visible', { hasText: /^Status/ }).first().innerText()).replace(/\s+/g, ' ') : '(no button)');
    }
    const set = await read();
    await tab(page, /Time Entries/).click();
    await settle(page, 1200);
    await tab(page, /Receipts/).click();
    await settle(page, 2200);
    const after = await read();
    const wasSet = device === PHONE ? set === 'true' : /1|Pending/.test(set);
    check(`Time Entries (${label}): the Receipts filter is kept after a look at Time Entries`, wasSet && after === set, `set: "${set}", after coming back: "${after}"`);
    if (device === PHONE) {
      // Each tab has its own floating + button; the hidden tab's must not show.
      const fabs = await page.locator('button.fixed.bottom-6.right-6:visible').count();
      check(`Time Entries (${label}): one floating + button, not one per tab`, fabs === 1, `${fabs} visible`);
      await tab(page, /Time Entries/).click();
      await settle(page, 900);
      const fabs2 = await page.locator('button.fixed.bottom-6.right-6:visible').count();
      check(`Time Entries (${label}): still one after switching back`, fabs2 === 1, `${fabs2} visible`);
    }
    await app.close();
  }
}

// --- Tabbed Time Tracker (admin, phone) --------------------------------------
{
  const app = await openApp({ role: 'admin', device: PHONE, path: '/time-tracker' });
  const { page } = app;
  await settle(page, 1800);
  check('Time Tracker: Receipts is not built until it is opened', (await inDom(page, 'Search receipts')) === 0, `${await inDom(page, 'Search receipts')} search box(es) in the page`);
  await tab(page, /^Receipts$/).click();
  await settle(page, 1500);
  await visibleInput(page, 'Search receipts').fill('rc-keep');
  await settle(page, 500);
  await tab(page, /^Entries$/).click();
  await settle(page, 1000);
  check('Time Tracker: Receipts is not visible while on Entries', (await page.locator('input[placeholder^="Search receipts"]:visible').count()) === 0);
  const entriesShown = (await page.locator('button:visible', { hasText: /^Today/ }).count()) > 0;
  check('Time Tracker: Entries still shows', entriesShown);
  await tab(page, /^Receipts$/).click();
  await settle(page, 1000);
  const v = (await page.locator('input[placeholder^="Search receipts"]:visible').count()) > 0 ? await visibleInput(page, 'Search receipts').inputValue() : '(no box)';
  check('Time Tracker: the Receipts search is kept after a look at Entries', v === 'rc-keep', `search box says "${v}"`);
  await app.close();
}

const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
