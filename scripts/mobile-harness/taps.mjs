/**
 * Taps: a tap does what it says, once, and a failed save keeps what was typed
 * (MOBILE_USABILITY_PLAN, sweep items T10, T11/B1, T12, B11).
 *
 *   node scripts/mobile-harness/taps.mjs [admin|field]
 *
 * `field` runs only the note check (the other screens are office-only).
 *
 * "Double tap" = two taps on the same button with no time between them, the
 * way a thumb bounces. The fake server answers slowly so both land before the
 * first answer is back.
 */
import { openApp, fakeDb, USERS } from './harness.mjs';

const role = process.argv[2] === 'field' ? 'field' : 'admin';
const officeOnly = role === 'admin';

const results = [];
const check = (name, pass, detail = '') => {
  results.push(pass);
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
};
const settle = async (page, ms = 900) => {
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(ms);
};
const writes = (calls, name, since = 0) =>
  calls.filter((c) => c.kind === 'table' && c.name === name && c.method !== 'GET' && c.method !== 'HEAD' && c.t >= since).length;

/** Two taps in the same tick on the first button whose text matches. */
const doubleTap = (page, pattern, scope = 'main') =>
  page.evaluate(
    ({ pattern, scope }) => {
      const re = new RegExp(pattern);
      const root = document.querySelector(scope) || document;
      const button = [...root.querySelectorAll('button')].find((b) => re.test((b.textContent || '').trim()) && !b.disabled);
      if (!button) return false;
      button.click();
      button.click();
      return true;
    },
    { pattern, scope },
  );

// --- T10: tapping a card body opens it (Estimates lives inside a tab panel) --
if (officeOnly) {
  const app = await openApp({ role: 'admin', path: '/estimates', fake: { delayMs: 60 } });
  const { page } = app;
  await settle(page, 1200);
  const spot = await page.evaluate(() => {
    const card = [...document.querySelectorAll('main main .mobile-list-card')].find((c) => {
      const r = c.getBoundingClientRect();
      return r.top > 150 && r.bottom < window.innerHeight - 100;
    });
    if (!card) return null;
    // A plain bit of text in the card: not a button, not the menu.
    const leaf = [...card.querySelectorAll('*')].find(
      (e) => e.children.length === 0 && (e.textContent || '').trim().length > 3 && !e.closest('button'),
    );
    const r = (leaf || card).getBoundingClientRect();
    return { x: r.left + Math.min(20, r.width / 2), y: r.top + r.height / 2, cards: document.querySelectorAll('main main .mobile-list-card').length };
  });
  if (spot) {
    await page.touchscreen.tap(spot.x, spot.y);
    await page.waitForTimeout(900);
    const cardsAfter = await page.evaluate(() => document.querySelectorAll('main main .mobile-list-card').length);
    check('Estimates: tapping a card body opens the estimate', cardsAfter === 0, `list cards ${spot.cards} -> ${cardsAfter}`);
  } else console.log('SKIP  no estimate card on screen');
  await app.close();
}

// --- T11 / B1: a note that fails to save is still there to send again --------
{
  const db = fakeDb({ user: USERS[role] });
  const project = db.tables.projects.find((p) => p.category === 'construction') || db.tables.projects[0];
  const app = await openApp({
    role,
    db,
    path: `/projects/${project.id}/schedule`,
    fake: {
      delayMs: 60,
      overrides: async (call, route) => {
        if (call.kind === 'table' && call.name === 'project_notes' && call.method === 'POST') {
          await route.fulfill({
            status: 500,
            contentType: 'application/json',
            headers: { 'access-control-allow-origin': '*' },
            body: JSON.stringify({ message: 'harness: save failed', code: '500' }),
          });
          return true;
        }
        return false;
      },
    },
  });
  const { page } = app;
  await settle(page, 1500);
  const noteButton = page.getByRole('button', { name: /^Note$/ }).last();
  if (await noteButton.count()) {
    await noteButton.tap();
    await page.waitForTimeout(600);
    const box = page.locator('[role="dialog"] textarea').first();
    await box.fill('North wall framed, waiting on inspection');
    const send = page.locator('[role="dialog"] button').filter({ hasText: /Send|Post|Add Note|Save/ }).last();
    await send.tap();
    await page.waitForTimeout(1800);
    const still = await page
      .locator('[role="dialog"] textarea')
      .first()
      .inputValue()
      .catch(() => null);
    check(
      `Note (${role}): a failed save keeps the sheet open with the text in it`,
      still === 'North wall framed, waiting on inspection',
      still === null ? 'sheet closed, text gone' : `text now "${still}"`,
    );
  } else console.log('SKIP  no Note button on the project page');
  await app.close();
}

// --- T12: a double tap on Approve sends one approval -------------------------
if (officeOnly) {
  const app = await openApp({ role: 'admin', path: '/time-entries?view=all', fake: { delayMs: 500 } });
  const { page, calls } = app;
  await settle(page, 1800);
  const since = Date.now();
  const tapped = await doubleTap(page, '^Approv');
  if (tapped) {
    await page.waitForTimeout(1800);
    const n = writes(calls, 'expenses', since);
    check('Time entries: a double tap on Approve sends one approval', n === 1, `${n} write(s)`);
  } else console.log('SKIP  no Approve button on the time entries list');
  await app.close();
}

// --- B11: a reject that fails keeps the reason you typed ---------------------
if (officeOnly) {
  const app = await openApp({
    role: 'admin',
    path: '/time-entries?view=all',
    fake: {
      delayMs: 60,
      overrides: async (call, route) => {
        if (call.kind === 'table' && call.name === 'expenses' && call.method === 'PATCH') {
          await route.fulfill({
            status: 500,
            contentType: 'application/json',
            headers: { 'access-control-allow-origin': '*' },
            body: JSON.stringify({ message: 'harness: reject failed', code: '500' }),
          });
          return true;
        }
        return false;
      },
    },
  });
  const { page } = app;
  await settle(page, 1800);
  const reject = page.locator('main main button').filter({ hasText: /^Reject$/ }).first();
  if (await reject.count()) {
    await reject.tap();
    await page.waitForTimeout(500);
    const reason = page.locator('#rejection-reason');
    await reason.fill('Wrong project, should be 225-080');
    await page.locator('[role="dialog"] button').filter({ hasText: /^Reject Entr/ }).tap();
    await page.waitForTimeout(1500);
    const still = await reason.inputValue().catch(() => null);
    check(
      'Reject: a failed reject keeps the reason on screen',
      still === 'Wrong project, should be 225-080',
      still === null ? 'dialog closed, reason gone' : `reason now "${still}"`,
    );
  } else console.log('SKIP  no Reject button on the time entries list');
  await app.close();
}

process.exit(results.every(Boolean) ? 0 : 1);
