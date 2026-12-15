/**
 * Pull-to-refresh checks (MOBILE_USABILITY_PLAN findings 1, 2, 3, 6).
 *
 *   node scripts/mobile-harness/pull-to-refresh.mjs [admin|field] [/projects]
 *
 * Prints one PASS/FAIL line per check and exits non-zero on any FAIL.
 */
import { openApp, drag, scrollState, countCalls } from './harness.mjs';

const role = process.argv[2] || 'admin';
const path = process.argv[3] || '/projects';
// Per screen: the request that proves "a refresh ran", and text that proves
// "the list is on screen".
const SCREENS = {
  '/projects': { table: 'projects', row: /Harness Project \d+/ },
  '/estimates': { table: 'estimates', row: /Harness Project \d+/ },
  '/clients': { table: 'clients', row: /Client \d+ Holdings/ },
  '/time-entries?view=all': { table: 'expenses', row: /Harness (Project|shift) \d+|225-\d+/ },
  '/expenses?tab=list': { table: 'expenses_search', row: /Harness Project \d+/ },
  '/time-tracker': { table: 'expenses', row: /Harness (Project|shift) \d+|225-\d+/ },
};
const screen = SCREENS[path] || SCREENS['/projects'];
const REFRESH_TABLE = screen.table;

const results = [];
const check = (name, pass, detail = '') => {
  results.push(pass);
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
};

const app = await openApp({ role, path, fake: { delayMs: 150 } });
const { page, calls } = app;

try {
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(600);
  const start = await scrollState(page);
  console.log(`# ${role} ${path}  docHeight=${start.docHeight}`);

  // --- 3. A finger can scroll the list at all.
  await drag(page, { y: 700, dy: -500, steps: 20 });
  await page.waitForTimeout(700);
  const afterSwipe = await scrollState(page);
  const moved = afterSwipe.windowY + afterSwipe.scrolled.reduce((s, e) => s + e.top, 0);
  if (start.docHeight < 1300) console.log('SKIP  finger swipe (page too short to scroll)');
  else check('finger swipe scrolls the list', moved > 200, `scrolled ${moved}px`);

  // Go to the middle of the list. Set directly (not by swiping) so this check
  // does not depend on the swipe check above.
  await page.evaluate(() => window.scrollTo(0, Math.min(4000, Math.round((document.documentElement.scrollHeight - window.innerHeight) * 0.6))));
  await page.waitForTimeout(400);
  const deep = await scrollState(page);
  const deepY = deep.windowY + deep.scrolled.reduce((s, e) => s + e.top, 0);
  console.log(`# mid-list position: ${deepY}px`);

  // --- 1. Mid-list, dragging the finger DOWN ~140px must only scroll.
  const t1 = Date.now();
  const rowsBefore = await page.locator('main main').innerText();
  await drag(page, { y: 300, dy: 140, steps: 14 });
  await page.waitForTimeout(900);
  const midRefreshes = countCalls(calls, { since: t1, name: REFRESH_TABLE });
  if (deepY < 200) console.log('SKIP  mid-list downward drag (page too short to scroll)');
  else check('mid-list downward drag does NOT refresh', midRefreshes === 0, `${midRefreshes} "${REFRESH_TABLE}" requests`);

  // --- Back to the very top, then a deliberate pull must refresh.
  await page.evaluate(() => {
    window.scrollTo(0, 0);
    for (const el of document.querySelectorAll('*')) if (el.scrollTop > 0) el.scrollTop = 0;
  });
  await page.waitForTimeout(1200); // past the 1s refresh cooldown
  const t2 = Date.now();

  // Hold the pull (no release) to inspect the page mid-drag.
  // Track one piece of real page content (whatever sits at mid-screen) and see
  // whether the pull shoves it down.
  await page.evaluate(() => {
    const el = document.elementFromPoint(195, 520);
    if (el) el.setAttribute('data-harness-probe', '1');
  });
  const contentTop = () =>
    page.evaluate(() => {
      const el = document.querySelector('[data-harness-probe]');
      return el ? Math.round(el.getBoundingClientRect().top) : null;
    });
  const topBefore = await contentTop();
  const finger = await drag(page, { y: 250, dy: 150, steps: 15, release: false });
  const topDuring = await contentTop();
  const spinnerShown = await page.evaluate(() => {
    const icon = document.querySelector('main main .no-horizontal-scroll > div:first-child svg.lucide-refresh-cw');
    return !!icon && icon.getBoundingClientRect().height > 0;
  });
  check('pull shows the spinner', spinnerShown);
  check('page content does not move during the pull', topBefore !== null && topBefore === topDuring, `top ${topBefore}px -> ${topDuring}px`);
  await finger.end();

  // --- 2. While the refresh is in flight the list stays on screen.
  await page.waitForTimeout(60);
  const during = await page.evaluate(() => ({
    text: document.querySelector('main main')?.innerText || '',
    loaders: document.querySelectorAll('main main [class*="animate-spin"], main main [class*="animate-pulse"]').length,
  }));
  await page.waitForTimeout(1500);
  const topRefreshes = countCalls(calls, { since: t2, name: REFRESH_TABLE });
  check('pull at the very top DOES refresh', topRefreshes >= 1, `${topRefreshes} "${REFRESH_TABLE}" requests`);
  const hadRows = screen.row.test(rowsBefore);
  check(
    'list stays on screen while refreshing',
    hadRows && screen.row.test(during.text),
    hadRows ? `rows present during refresh=${screen.row.test(during.text)}` : 'no rows were on screen before the refresh',
  );

  // --- 6. Pull cancelled by the system (touchcancel) must not refresh or stick.
  await page.waitForTimeout(1200);
  const t3 = Date.now();
  const finger2 = await drag(page, { y: 250, dy: 150, steps: 15, release: false });
  await finger2.cancel();
  await page.waitForTimeout(900);
  const cancelRefreshes = countCalls(calls, { since: t3, name: REFRESH_TABLE });
  const stuck = await page.evaluate(() => {
    const ind = document.querySelector('[data-pull-indicator]');
    return ind ? Math.round(ind.getBoundingClientRect().height) : 0;
  });
  check('cancelled touch does not refresh', cancelRefreshes === 0, `${cancelRefreshes} requests`);
  check('no stuck pull indicator after cancel', stuck === 0, `indicator height ${stuck}px`);

  // --- 6. An expanded card / open filter panel must NOT switch the pull off.
  // (Radix marks those data-state="open", which the old check treated as a dialog.)
  await page.waitForTimeout(1200);
  await page.evaluate(() => {
    const card = document.createElement('div');
    card.setAttribute('data-state', 'open');
    card.setAttribute('data-harness-open-card', '1');
    document.querySelector('main main .no-horizontal-scroll')?.appendChild(card);
  });
  const t4 = Date.now();
  await drag(page, { y: 250, dy: 170, steps: 15 });
  await page.waitForTimeout(1300);
  const cardRefreshes = countCalls(calls, { since: t4, name: REFRESH_TABLE });
  check('an expanded card does not switch the pull off', cardRefreshes >= 1, `${cardRefreshes} requests`);
  await page.evaluate(() => document.querySelector('[data-harness-open-card]')?.remove());

  // --- A real overlay (the menu sheet) DOES block the pull.
  const menu = page.getByRole('button', { name: 'Open menu' });
  if (await menu.count()) {
    await page.waitForTimeout(1200);
    await menu.first().tap();
    await page.waitForSelector('[role="dialog"]', { timeout: 3000 });
    await page.waitForTimeout(500);
    const t5 = Date.now();
    await drag(page, { x: 350, y: 250, dy: 170, steps: 15 });
    await page.waitForTimeout(900);
    const sheetRefreshes = countCalls(calls, { since: t5, name: REFRESH_TABLE });
    check('an open menu sheet blocks the pull', sheetRefreshes === 0, `${sheetRefreshes} requests`);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(600);
  }

  // The root is never left locked.
  const rootLock = await page.evaluate(() => document.documentElement.style.overscrollBehaviorY);
  check('overscroll lock is released', rootLock === '', `html style overscroll-behavior-y="${rootLock}"`);

  // --- Scrolling still works after all of the above (no lock left on).
  await drag(page, { y: 700, dy: -400, steps: 16 });
  await page.waitForTimeout(700);
  const end = await scrollState(page);
  const endY = end.windowY + end.scrolled.reduce((s, e) => s + e.top, 0);
  if (start.docHeight < 1300) console.log('SKIP  scrolling afterwards (page too short to scroll)');
  else check('scrolling still works afterwards', endY > 150, `scrolled ${endY}px`);

  const real = app.errors.filter((e) => !/ERR_FAILED|net::|Failed to load resource|favicon/.test(e));
  check('no console errors', real.length === 0, real.slice(0, 3).join(' | '));
} finally {
  await app.close();
}

process.exit(results.every(Boolean) ? 0 : 1);
