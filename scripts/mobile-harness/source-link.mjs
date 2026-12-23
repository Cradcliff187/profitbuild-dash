/**
 * CLAUDE.md Rule 51: an estimate loaded from a project budget sheet says where it came from and
 * links back to the sheet.
 *
 *   node scripts/mobile-harness/source-link.mjs
 *
 * Admin, desktop and phone, a project's Estimates tab: one request for the source links, the line
 * "From the budget sheet (tab ...), Total Cost ..., checked ...", and an "Open sheet" link that
 * goes to the Google Sheet in a new tab. `SHOTS=<folder>` writes screenshots.
 */
import { openApp, fakeDb, USERS, DESKTOP, PHONE } from './harness.mjs';
let pass = 0, fail = 0;
const check = (n, ok, d = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  — ' + d : ''}`); };
for (const [label, device] of [['desktop', DESKTOP], ['phone', PHONE]]) {
  const db = fakeDb({ user: USERS.admin });
  const tables = db.tables || db;
  const est = (tables.estimates || [])[0];
  const projectId = est.project_id;
  const overrides = async (call, route) => {
    if (call.kind === 'table' && call.name.startsWith('estimates') && call.method === 'GET' && call.url.includes('source_sheet_id=not.is.null')) {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(
        (tables.estimates || []).filter(e => e.project_id === projectId).slice(0, 1).map(e => ({ id: e.id, source_sheet_id: '184dQMz9G6Rz9cf6jNASeIqXvafI7rNVcFGc7B4_Ji14',
          source_sheet_url: 'https://docs.google.com/spreadsheets/d/184dQMz9G6Rz9cf6jNASeIqXvafI7rNVcFGc7B4_Ji14/edit', source_tab: 'Copy of Budget Sheet', source_file_name: '225-112 Walton School Project',
          source_total_cost: 114000, source_checked_at: '2026-12-22T17:30:00Z', source_sheet_modified_at: '2026-12-01T12:00:00Z' }))) });
      return true;
    }
    return false;
  };
  const app = await openApp({ role: 'admin', device, db, fake: { overrides }, path: `/projects/${projectId}/estimates` });
  const { page, calls, errors } = app;
  await page.waitForLoadState('networkidle').catch(() => {}); await page.waitForTimeout(2500);
  const text = await page.evaluate(() => document.body.innerText);
  const asked = calls.filter(c => c.url.includes('source_sheet_id=not.is.null')).length;
  check(`${label}: one request for the source links`, asked === 1, `${asked}`);
  check(`${label}: the estimate says where it came from`, /From the budget sheet \(tab "Copy of Budget Sheet"\), Total Cost \$114,000\.00, checked Dec 22, 2026/.test(text), (text.match(/From the budget sheet[^\n]*/) || [''])[0]);
  const link = page.getByRole('link', { name: /Open sheet/ }).first();
  check(`${label}: "Open sheet" goes to the Google Sheet in a new tab`, (await link.count()) > 0 && (await link.getAttribute('href')).startsWith('https://docs.google.com/spreadsheets/d/184dQMz9') && (await link.getAttribute('target')) === '_blank');
  const real = errors.filter(e => !/favicon|manifest|ResizeObserver|Failed to load resource/i.test(e));
  check(`${label}: no errors on the page`, real.length === 0, real.slice(0, 2).join(' | '));
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${label}-source-link.png` });
  await app.close();
}
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
