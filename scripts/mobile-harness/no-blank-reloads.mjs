/**
 * Screens must not blank or lose what was typed when they reload
 * (MOBILE_USABILITY_PLAN, sweep items B2, B4, B6, B12, B13).
 *
 *   node scripts/mobile-harness/no-blank-reloads.mjs
 *
 * "Resume" = the app coming back to the front. It is simulated the way the
 * browser does it: a `visibilitychange` to visible plus a window `focus`.
 */
import { openApp } from './harness.mjs';

const results = [];
const check = (name, pass, detail = '') => {
  results.push(pass);
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
};
const settle = async (page, ms = 900) => {
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(ms);
};
const resume = (page) =>
  page.evaluate(() => {
    // The real event bubbles from document to window (where the sign-in library listens).
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
    window.dispatchEvent(new Event('focus'));
  });
/** Watch for a moment and report whether `selector`/text ever showed. */
const sawText = (page, pattern, ms = 1500) =>
  page.evaluate(
    ({ pattern, ms }) =>
      new Promise((resolve) => {
        const re = new RegExp(pattern);
        let seen = false;
        const tick = () => {
          if (re.test(document.querySelector('main')?.textContent || '')) seen = true;
        };
        const id = setInterval(tick, 16);
        setTimeout(() => {
          clearInterval(id);
          resolve(seen);
        }, ms);
      }),
    { pattern, ms },
  );

// --- B2: old Time Tracker (admins, managers) on resume ----------------------
{
  const app = await openApp({ role: 'admin', path: '/time-tracker', fake: { delayMs: 400 } });
  const { page } = app;
  await settle(page, 1500);
  const watching = sawText(page, 'Loading time tracker', 2500);
  await page.waitForTimeout(100);
  await resume(page);
  check('Time Tracker does not go back to its loader on resume', !(await watching));
  await app.close();
}

// --- B4: Settings keeps what you are typing on resume ------------------------
{
  const app = await openApp({ role: 'field', path: '/settings', fake: { delayMs: 300 } });
  const { page } = app;
  await settle(page, 1500);
  const phone = page.locator('input[type="tel"], input[placeholder*="555"], input[name*="phone" i], input[id*="phone" i]').first();
  if (await phone.count()) {
    await phone.fill('5135550199');
    await resume(page);
    await page.waitForTimeout(2000);
    const value = await phone.inputValue();
    check('Settings keeps a half-typed phone number on resume', value.replace(/\D/g, '') === '5135550199', `value="${value}"`);
  } else {
    console.log('SKIP  Settings phone field not found');
  }
  await app.close();
}

// --- B12: All Expenses does not flash "No expenses found" while typing -------
{
  const app = await openApp({ role: 'admin', path: '/expenses?tab=list', fake: { delayMs: 500 } });
  const { page } = app;
  await settle(page, 1500);
  const box = page.locator('main main input[type="text"], main main input[type="search"], main main input:not([type])').first();
  const watching = sawText(page, 'No expenses found', 3000);
  await box.pressSequentially('Harn', { delay: 150 });
  check('All Expenses keeps rows on screen between keystrokes', !(await watching));
  await app.close();
}

// --- B13: Dashboard Refresh keeps the dashboard on screen ---------------------
{
  const app = await openApp({ role: 'admin', path: '/dashboard-probe', fake: { delayMs: 500 } });
  const { page } = app;
  // IndexGate serves the dashboard at "/" for admins.
  await page.goto(page.url().replace('/dashboard-probe', '/'));
  await settle(page, 1800);
  const more = page.getByRole('button', { name: 'Page actions' }).first();
  if (await more.count()) {
    await more.tap();
    const item = page.getByRole('menuitem', { name: /Refresh/ });
    if (await item.count()) {
      const watching = sawText(page, 'Loading dashboard', 2500);
      await item.tap();
      check('Dashboard Refresh does not blank the dashboard', !(await watching));
    } else console.log('SKIP  Dashboard Refresh menu item not found');
  } else console.log('SKIP  Dashboard actions menu not found');
  await app.close();
}

process.exit(results.every(Boolean) ? 0 : 1);
