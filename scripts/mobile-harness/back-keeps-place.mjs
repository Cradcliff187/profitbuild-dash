/**
 * "Back keeps your place" checks (MOBILE_USABILITY_PLAN finding 4).
 *
 *   node scripts/mobile-harness/back-keeps-place.mjs [admin|field] [screen] [phone|desktop]
 *
 * screens: projects | estimates | leads | quotes | expenses
 *
 * Sets a search, a sort/filter where the screen has one, scrolls well down,
 * opens a row, goes Back, and checks everything is where it was left.
 */
import { openApp, scrollState, PHONE, DESKTOP } from './harness.mjs';

const role = process.argv[2] || 'admin';
const screenName = process.argv[3] || 'projects';
const desktop = process.argv[4] === 'desktop';
const device = desktop ? DESKTOP : PHONE;

/** Finger on a phone, mouse on a desktop. */
const tapAt = (page, x, y) => (desktop ? page.mouse.click(x, y) : page.touchscreen.tap(x, y));

/** Scroll whatever actually scrolls: the window on a phone, an inner area on desktop. */
const scrollPageTo = (page, y) =>
  page.evaluate((top) => {
    window.scrollTo(0, top);
    for (const el of document.querySelectorAll('main, main *')) {
      const style = getComputedStyle(el);
      if (/(auto|scroll)/.test(style.overflowY) && el.scrollHeight - el.clientHeight > 300) {
        el.scrollTop = top;
        break;
      }
    }
  }, y);
const maxScroll = (page) =>
  page.evaluate(() => {
    let best = document.documentElement.scrollHeight - window.innerHeight;
    for (const el of document.querySelectorAll('main, main *')) {
      const style = getComputedStyle(el);
      if (/(auto|scroll)/.test(style.overflowY)) best = Math.max(best, el.scrollHeight - el.clientHeight);
    }
    return best;
  });

const searchBox = (page) => page.locator('main main input[type="text"], main main input[type="search"], main main input:not([type])').first();

/** Tap whatever list row sits at mid-screen. */
async function tapRowAtMidScreen(page, rowText) {
  const box = await page.evaluate((pattern) => {
    const re = new RegExp(pattern);
    const hits = [...document.querySelectorAll('main main *')].filter(
      (el) => el.children.length === 0 && re.test(el.textContent || ''),
    );
    const mid = window.innerHeight / 2;
    let best = null;
    for (const el of hits) {
      const r = el.getBoundingClientRect();
      if (r.top < 120 || r.bottom > window.innerHeight - 90 || r.width === 0) continue;
      const d = Math.abs(r.top - mid);
      if (!best || d < best.d) best = { d, x: r.left + Math.min(r.width / 2, 60), y: r.top + r.height / 2, text: el.textContent };
    }
    return best;
  }, rowText);
  if (!box) throw new Error(`no row matching ${rowText} on screen`);
  await tapAt(page, box.x, box.y);
  return box.text;
}

const SCREENS = {
  projects: {
    path: '/projects',
    search: 'Harness',
    scrollTo: 4000,
    menu: 'Projects',
    async prepare(page) {
      if (desktop) return;
      // Phone sort: Status (default) -> Number.
      await page.getByRole('button', { name: /^Number/ }).tap();
    },
    open: (page) => tapRowAtMidScreen(page, '^Harness Project \\d+$'),
    left: (url) => /\/projects\/[0-9a-f-]{36}/.test(url),
    async extra(page) {
      if (desktop) return {};
      const numberActive = await page
        .getByRole('button', { name: /^Number/ })
        .evaluate((el) => !/border-input|bg-background/.test(el.className));
      return { 'sort is still Number': numberActive };
    },
  },
  estimates: {
    // List -> View is a swap inside the page (no route change), so "Back" here
    // is the form's own Close button, not the browser's.
    path: '/estimates',
    search: 'Harness',
    scrollTo: 4000,
    async open(page) {
      // Card menu nearest mid-screen -> View.
      const spot = await page.evaluate(() => {
        const mid = window.innerHeight / 2;
        let best = null;
        for (const el of document.querySelectorAll('main main button.mobile-list-card-action')) {
          const r = el.getBoundingClientRect();
          if (r.top < 120 || r.bottom > window.innerHeight - 90) continue;
          const d = Math.abs(r.top - mid);
          if (!best || d < best.d) best = { d, x: r.left + r.width / 2, y: r.top + r.height / 2 };
        }
        return best;
      });
      if (!spot) throw new Error('no card menu on screen');
      await page.touchscreen.tap(spot.x, spot.y);
      await page.getByRole('menuitem', { name: 'View' }).tap();
      return 'card menu > View';
    },
    left: (url, page) => page.evaluate(() => /View Estimate|Close/.test(document.querySelector('main main')?.textContent || '') && !document.querySelector('main main button.mobile-list-card-action')),
    // The detail view must open at its top, not wherever the list was.
    async onDetail(page, check) {
      const y = await page.evaluate(() => window.scrollY);
      check('detail view opens at the top', y <= 5, `scrollY=${y}px`);
    },
    async back(page) {
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await page.waitForTimeout(300);
      await page.getByRole('button', { name: 'Close' }).last().tap();
    },
  },
  leads: {
    path: '/leads',
    menu: 'Leads',
    search: 'Lead',
    scrollTo: 2500,
    open: (page) => tapRowAtMidScreen(page, '^Harness Lead \\d+$'),
    left: (url) => /\/leads\/[0-9a-f-]{36}/.test(url),
  },
  quotes: {
    path: '/quotes',
    menu: 'Quotes',
    search: 'Harness',
    scrollTo: 2500,
    open: (page) => tapRowAtMidScreen(page, desktop ? "^QTE-|-QTE-" : "Harness Project \\d+|Vendor \\d+ LLC"),
    left: (url) => /\/quotes\/[0-9a-f-]{36}/.test(url),
  },
  expenses: {
    // The list has no detail page of its own; leave it the way a user does —
    // through the menu — and come Back.
    path: '/expenses?tab=list',
    search: 'Harness',
    scrollTo: 4000,
    async open(page) {
      await page.getByRole('button', { name: 'Open menu' }).first().tap();
      await page.waitForTimeout(400);
      await page.getByRole('dialog').getByRole('button', { name: 'Clients', exact: true }).tap();
      return 'menu > Clients';
    },
    left: (url) => /\/clients/.test(url),
  },
};

const screen = SCREENS[screenName];
if (!screen) throw new Error(`unknown screen ${screenName}`);

const results = [];
const check = (name, pass, detail = '') => {
  results.push(pass);
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
};
const totalScroll = (s) => s.windowY + s.scrolled.reduce((sum, e) => sum + e.top, 0);

const app = await openApp({ role, device, path: screen.path, fake: { delayMs: 120 } });
const { page } = app;

try {
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(700);
  console.log(`# ${role} ${screen.path} ${desktop ? '(desktop 1366x850)' : '(phone 390x844)'}`);

  if (screen.search) {
    await searchBox(page).fill(screen.search);
    await page.waitForTimeout(500);
  }
  if (screen.prepare) await screen.prepare(page);
  await page.waitForTimeout(300);

  const target = Math.max(0, Math.min(screen.scrollTo, (await maxScroll(page)) - 200));
  await scrollPageTo(page, target);
  await page.waitForTimeout(500);
  const before = await scrollState(page);
  const beforeY = totalScroll(before);
  const beforeSearch = screen.search ? await searchBox(page).inputValue() : '';
  console.log(`# left the list at ${beforeY}px, search="${beforeSearch}"`);

  const opened = await screen.open(page);
  await page.waitForTimeout(1500);
  const leftList = await screen.left(page.url(), page);
  console.log(`# opened "${opened}" -> ${page.url().replace(/^https?:\/\/[^/]+/, '')}`);
  check('tapping a row opens it', !!leftList);

  if (screen.onDetail) await screen.onDetail(page, check);
  if (screen.back) await screen.back(page);
  else await page.goBack();
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(1800);

  const after = await scrollState(page);
  const afterY = totalScroll(after);
  const onList = page.url().includes(screen.path.split('?')[0]);
  check('Back returns to the list', onList, page.url().replace(/^https?:\/\/[^/]+/, ''));
  check('scroll position is kept', Math.abs(afterY - beforeY) <= 60, `${beforeY}px -> ${afterY}px`);
  if (screen.search) {
    const afterSearch = onList && (await searchBox(page).count()) ? await searchBox(page).inputValue() : '(no search box)';
    check('search text is kept', afterSearch === beforeSearch, `"${beforeSearch}" -> "${afterSearch}"`);
  }
  if (screen.extra && onList) {
    for (const [name, pass] of Object.entries(await screen.extra(page))) check(name, !!pass);
  }
  // A fresh visit (tapping the page in the menu) must NOT inherit any of it.
  if (screen.menu && !desktop && role === 'admin' && onList) {
    await page.getByRole('button', { name: 'Open menu' }).first().tap();
    await page.waitForTimeout(400);
    await page.getByRole('dialog').getByRole('button', { name: 'Clients', exact: true }).tap();
    await page.waitForTimeout(900);
    await page.getByRole('button', { name: 'Open menu' }).first().tap();
    await page.waitForTimeout(400);
    await page.getByRole('dialog').getByRole('button', { name: screen.menu, exact: true }).tap();
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(1200);
    const fresh = totalScroll(await scrollState(page));
    const freshSearch = (await searchBox(page).count()) ? await searchBox(page).inputValue() : '(no search box)';
    check('a fresh visit starts at the top with no search', fresh <= 5 && freshSearch === '', `scroll=${fresh}px search="${freshSearch}"`);
  }
  const real = app.errors.filter((e) => !/ERR_FAILED|net::|Failed to load resource|favicon/.test(e));
  check('no console errors', real.length === 0, real.slice(0, 3).join(' | '));
} finally {
  await app.close();
}

process.exit(results.every(Boolean) ? 0 : 1);
