/**
 * Findings 5 and 7 (MOBILE_USABILITY_PLAN): in-app links must not reload the
 * whole app, and a page load must not repeat or waste requests.
 *
 *   node scripts/mobile-harness/no-full-reloads.mjs
 *
 * A full reload is detected with a marker on `window`: it survives a router
 * navigation and is gone after a real page load.
 */
import { openApp, countCalls, DESKTOP } from './harness.mjs';

const results = [];
const check = (name, pass, detail = '') => {
  results.push(pass);
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
};
const settle = async (page, ms = 900) => {
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(ms);
};
const mark = (page) => page.evaluate(() => { window.__harnessAlive = true; });
const survived = (page) => page.evaluate(() => window.__harnessAlive === true);
const path = (page) => page.url().replace(/^https?:\/\/[^/]+/, '');

// --- 1. Phone: Edit on a project card -------------------------------------
{
  const app = await openApp({ role: 'admin', path: '/projects', fake: { delayMs: 60 } });
  const { page } = app;
  await settle(page);

  // --- Wasted loading on the way in (finding 7)
  const branding = countCalls(app.calls, { name: 'company_branding_settings' });
  check('company branding is fetched once per page load', branding <= 1, `${branding} requests`);
  const quotes = countCalls(app.calls, { name: 'quotes' });
  check('Projects does not download quotes it never shows', quotes === 0, `${quotes} requests`);

  await mark(page);
  await page.locator('main main button.mobile-list-card-action').first().tap();
  await page.getByRole('menuitem', { name: 'Edit' }).tap();
  await settle(page);
  check('phone: Edit on a project card does not reload the app', await survived(page), path(page));
  check('phone: Edit lands on the edit page', /\/projects\/[0-9a-f-]{36,}\/edit/.test(page.url()), path(page));

  // A second loader on the next page must not fetch branding again.
  const brandingAfter = countCalls(app.calls, { name: 'company_branding_settings' });
  check('the next page does not fetch branding again', brandingAfter <= 1, `${brandingAfter} requests in total`);
  await app.close();
}

// --- 2. Phone: Expenses row menu > View Project ----------------------------
{
  const app = await openApp({ role: 'admin', path: '/expenses?tab=list', fake: { delayMs: 60 } });
  const { page } = app;
  await settle(page);
  await mark(page);
  const trigger = page.locator('main main [role="tabpanel"] button[aria-haspopup="menu"]').first();
  if (await trigger.count()) {
    await trigger.tap();
    const item = page.getByRole('menuitem', { name: 'View Project' });
    if (await item.count()) {
      await item.tap();
      await settle(page);
      check('phone: Expenses > View Project does not reload the app', await survived(page), path(page));
      check('phone: View Project lands on the project', /\/projects\/[0-9a-f-]{36}/.test(page.url()), path(page));
    } else {
      console.log('SKIP  Expenses > View Project (menu item not offered on this row)');
    }
  } else {
    console.log('SKIP  Expenses > View Project (no row menu found)');
  }
  await app.close();
}

// --- 3. Desktop: project table row -----------------------------------------
{
  const app = await openApp({ role: 'admin', device: DESKTOP, path: '/projects', fake: { delayMs: 60 } });
  const { page } = app;
  await settle(page);
  await mark(page);
  await page.locator('main table tbody tr td', { hasText: /^Harness Project \d+$/ }).first().click();
  await settle(page);
  check('desktop: clicking a project row does not reload the app', await survived(page), path(page));
  check('desktop: the row opens the project', /\/projects\/[0-9a-f-]{36}/.test(page.url()), path(page));
  await page.goBack();
  await settle(page);
  check('desktop: Back returns to the list without a reload', (await survived(page)) && /\/projects$/.test(page.url()), path(page));
  await app.close();
}

process.exit(results.every(Boolean) ? 0 : 1);
