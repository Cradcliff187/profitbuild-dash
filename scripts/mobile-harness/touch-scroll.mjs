/**
 * Touch and scroll checks from the sweep (MOBILE_USABILITY_PLAN S1, S2, S9).
 *
 *   node scripts/mobile-harness/touch-scroll.mjs
 */
import { openApp, fakeDb, USERS } from './harness.mjs';

const results = [];
const check = (name, pass, detail = '') => {
  results.push(pass);
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
};
const settle = async (page, ms = 900) => {
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(ms);
};
const overlapArea = (a, b) => {
  if (!a || !b) return 0;
  const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  return w > 0 && h > 0 ? Math.round(w * h) : 0;
};
const rectOf = (page, fn, arg) =>
  page.evaluate(
    ({ fn, arg }) => {
      // eslint-disable-next-line no-new-func
      const el = new Function('arg', fn)(arg);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
    },
    { fn, arg },
  );

const db = fakeDb({ user: USERS.admin });
const project = db.tables.projects[0];

// --- S1: a tap in the photo viewer must not flip to the next photo ----------
{
  const app = await openApp({ role: 'admin', db, path: `/field-media/${project.id}`, fake: { delayMs: 60 } });
  const { page } = app;
  await settle(page, 1500);
  const tile = page.locator('main main img[alt^="Harness photo"]').first();
  if (await tile.count()) {
    // Tap by position: a decorative overlay sits on top of each tile.
    const tileBox = await tile.boundingBox();
    await page.touchscreen.tap(tileBox.x + tileBox.width / 2, tileBox.y + tileBox.height / 2);
    await page.waitForTimeout(800);
    const counter = () => page.evaluate(() => (document.body.textContent || '').match(/(\d+) of (\d+)/)?.[0] || null);
    const before = await counter();
    if (before) {
      // A plain tap in the middle of the photo, well away from every button.
      const box = await page.evaluate(() => {
        const c = document.getElementById('lightbox-container');
        const img = c?.querySelector('img');
        const r = (img || c)?.getBoundingClientRect();
        return r ? { x: r.left + r.width * 0.75, y: r.top + r.height / 2 } : null;
      });
      await page.touchscreen.tap(box.x, box.y);
      await page.waitForTimeout(600);
      const after = await counter();
      check('photo viewer: a tap does not flip to the next photo', after === before, `${before} -> ${after}`);
    } else console.log('SKIP  photo viewer did not open');
  } else console.log('SKIP  no photo tiles rendered');
  await app.close();
}

// --- S2: change orders "+" must not sit on the Attach button ----------------
{
  const app = await openApp({ role: 'admin', db, path: `/projects/${project.id}/changes`, fake: { delayMs: 60 } });
  const { page } = app;
  await settle(page, 1500);
  const fab = await rectOf(page, "return [...document.querySelectorAll('button')].find(b => /fixed/.test(b.className) && /rounded-full/.test(b.className) && /right-6/.test(b.className));");
  const attach = await rectOf(page, "return [...document.querySelectorAll('button')].find(b => /Attach/.test(b.textContent || ''));");
  if (fab && attach) {
    const area = overlapArea(fab, attach);
    check('change orders: the + button does not cover Attach', area === 0, `overlap ${area}px²`);
  } else console.log(`SKIP  change orders: fab=${!!fab} attach=${!!attach}`);
  await app.close();
}

// --- S9: at the end of a list the + must not cover the last row --------------
{
  const app = await openApp({ role: 'admin', db, path: '/leads', fake: { delayMs: 60 } });
  const { page } = app;
  await settle(page, 1200);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await page.waitForTimeout(500);
  const fab = await rectOf(page, "return [...document.querySelectorAll('button')].find(b => /fixed/.test(b.className) && /rounded-full/.test(b.className) && /right-6/.test(b.className));");
  const last = await rectOf(page, "const els = [...document.querySelectorAll('main main *')].filter(e => e.children.length === 0 && /^Harness Lead \\d+$/.test(e.textContent || '')); const leaf = els[els.length - 1]; return leaf ? (leaf.closest('.mobile-list-card') || leaf.closest('[class*=\"card\"]') || leaf.parentElement) : null;");
  if (fab && last) {
    const area = overlapArea(fab, last);
    check('leads: the + button does not cover the last row at the end of the list', area === 0, `overlap ${area}px²`);
  } else console.log(`SKIP  leads: fab=${!!fab} last=${!!last}`);
  await app.close();
}

process.exit(results.every(Boolean) ? 0 : 1);
