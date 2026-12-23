/**
 * Deletes ask first, and an upload says what really happened
 * (MOBILE_USABILITY_PLAN decisions D5, D4).
 *
 *   node scripts/mobile-harness/confirm-deletes.mjs
 *
 * D5  Three deletes used to happen on one tap: an expense (row menu), a user's
 *     role (the × on the badge), a quote's attached document (file menu →
 *     Remove). Each must now ask, do nothing on Cancel, and delete once on
 *     confirm — and leave the page usable afterwards.
 * D4  Lead photo capture: a failed upload must not say "uploaded" and must keep
 *     the photo; an offline capture is queued and must not say "uploaded".
 *
 * Every request is answered by the fake; writes are swallowed.
 */
import { openApp, fakeDb, USERS, PHONE, DESKTOP } from './harness.mjs';

const results = [];
const check = (name, pass, detail = '') => {
  results.push(pass);
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
};
const settle = async (page, ms = 900) => {
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(ms);
};
const deletes = (calls, name, since = 0) =>
  calls.filter((c) => c.kind === 'table' && c.name === name && c.method === 'DELETE' && c.t >= since).length;
const writesOf = (calls, name, methods, since = 0) =>
  calls.filter((c) => c.kind === 'table' && c.name === name && methods.includes(c.method) && c.t >= since).length;
const dialogText = (page) =>
  page.evaluate(() => (document.querySelector('[role="alertdialog"]')?.textContent || '').replace(/\s+/g, ' ').trim());
const pageUsable = (page) =>
  page.evaluate(() => getComputedStyle(document.body).pointerEvents !== 'none' && !document.querySelector('[role="alertdialog"]'));

/**
 * Ask → Cancel → ask → confirm, around one destructive control.
 * `open` taps the control; `count` reads how many delete requests have gone out.
 */
async function askCancelConfirm(page, label, { open, count, confirmName }) {
  const before = count();
  await open();
  await page.waitForTimeout(500);
  const asked = await dialogText(page);
  check(`${label}: asks before deleting`, !!asked && count() === before, asked ? `"${asked.slice(0, 70)}"` : `no question; ${count() - before} delete request(s) sent on the first tap`);
  if (!asked) return;

  await page.getByRole('alertdialog').getByRole('button', { name: /Cancel/ }).click();
  await page.waitForTimeout(500);
  check(`${label}: Cancel deletes nothing`, count() === before && (await pageUsable(page)), `${count() - before} delete request(s)`);

  await open();
  await page.waitForTimeout(500);
  await page.getByRole('alertdialog').getByRole('button', { name: confirmName }).click();
  await settle(page, 700);
  check(`${label}: confirming deletes once, page still usable`, count() === before + 1 && (await pageUsable(page)), `${count() - before} delete request(s)`);
}

// --- D5a: an expense, from its row menu (phone) -------------------------------
{
  const app = await openApp({ role: 'admin', path: '/expenses?tab=list' });
  const { page, calls } = app;
  await settle(page, 1500);
  const openMenuAndTapDelete = async () => {
    const menu = page.locator('main button[aria-label="Actions menu"]').first();
    await menu.scrollIntoViewIfNeeded();
    await menu.click();
    await page.waitForTimeout(350);
    await page.getByRole('menuitem', { name: /Delete Expense/ }).click();
  };
  await askCancelConfirm(page, 'Expense (phone)', {
    open: openMenuAndTapDelete,
    count: () => deletes(calls, 'expenses'),
    confirmName: /^Delete$/,
  });
  await app.close();
}

// --- D5b: a user's role, from the × on the badge (desktop table) --------------
{
  const db = fakeDb({ user: USERS.admin });
  const people = [
    { id: USERS.admin.id, email: USERS.admin.email, full_name: 'Harness Admin', is_active: true, must_change_password: false, has_password: true, last_sign_in_at: '2026-12-10T12:00:00Z', created_at: '2026-01-05T12:00:00Z' },
    { id: 'c0c0c0c0-0000-4000-8000-000000000001', email: 'crew@harness.test', full_name: 'Casey Crew', is_active: true, must_change_password: false, has_password: true, last_sign_in_at: '2026-12-10T12:00:00Z', created_at: '2026-01-05T12:00:00Z' },
  ];
  db.rpc.get_user_auth_status = () => people;
  db.rpc.get_employees_audit = () => [];
  db.tables.user_roles = [
    { user_id: USERS.admin.id, role: 'admin' },
    { user_id: people[1].id, role: 'field_worker' },
  ];
  for (const device of [DESKTOP, PHONE]) {
    const label = device === PHONE ? 'phone' : 'desktop';
    const app = await openApp({ role: 'admin', device, db, path: '/role-management' });
    const { page, calls } = app;
    await settle(page, 1500);
    await page.getByText('Casey Crew').first().waitFor({ timeout: 15000 }).catch(() => {});
    // On a phone each user is a card that has to be opened to see the role badges.
    if (device === PHONE) {
      // (Only the card's own full-width trigger — the ⋮ menus are also "closed" buttons.)
      const trigger = page.locator('main button.w-full.justify-between[aria-expanded="false"]').last();
      if ((await trigger.count()) > 0) {
        await trigger.scrollIntoViewIfNeeded();
        await trigger.click();
        await page.waitForTimeout(400);
      }
    }
    const cross = page.locator('main button', { hasText: /^×$/ });
    if ((await cross.count()) === 0) {
      check(`Role × (${label}): asks before deleting`, false, 'no × button found on the page');
    } else {
      await askCancelConfirm(page, `Role × (${label})`, {
        open: async () => {
          const b = page.locator('main button', { hasText: /^×$/ }).last();
          await b.scrollIntoViewIfNeeded();
          await b.click();
        },
        count: () => deletes(calls, 'user_roles'),
        confirmName: /Remove role/,
      });
    }
    await app.close();
  }
}

// --- D5c: a quote's attached document (file menu → Remove) --------------------
{
  const db = fakeDb({ user: USERS.admin });
  const project = db.tables.projects[0];
  const estimate = db.tables.estimates.find((e) => e.project_id === project.id);
  estimate.status = 'approved';
  estimate.estimate_line_items = [
    { id: 'f9f9f9f9-0000-4000-8000-000000000001', estimate_id: estimate.id, category: 'subcontractors', description: 'Flooring install', quantity: 1, unit: 'ea', cost_per_unit: 4000, price_per_unit: 5000, total: 5000, total_cost: 4000, total_markup: 1000, sort_order: 1 },
  ];
  const quote = db.tables.quotes.find((q) => q.project_id === project.id);
  quote.attachment_url = 'https://harness.test/storage/quote.pdf';
  quote.quote_line_items = [
    { id: 'a9a9a9a9-0000-4000-8000-000000000001', quote_id: quote.id, estimate_line_item_id: estimate.estimate_line_items[0].id, category: 'subcontractors', description: 'Flooring install', quantity: 1, rate: 5000, cost_per_unit: 3500, total: 5000, total_cost: 3500, sort_order: 0 },
  ];
  const app = await openApp({ role: 'admin', db, path: `/projects/${project.id}/estimates/quotes/${quote.id}/edit` });
  const { page, calls } = app;
  await settle(page, 1500);
  // Removing the attachment deletes the document row and clears the link on the quote.
  const removals = () => deletes(calls, 'project_documents') + writesOf(calls, 'quotes', ['PATCH']);
  const before = removals();
  const openFileMenu = async () => {
    const trigger = page.locator('main button[aria-haspopup="menu"]').filter({ has: page.locator('svg') }).last();
    await trigger.scrollIntoViewIfNeeded();
    await trigger.click();
    await page.waitForTimeout(350);
    await page.getByRole('menuitem', { name: /^Remove$/ }).click();
  };
  const hasMenu = (await page.locator('main button[aria-haspopup="menu"]').count()) > 0;
  if (!hasMenu) {
    check('Quote document (phone): asks before removing', false, 'no file menu found');
  } else {
    await openFileMenu();
    await page.waitForTimeout(500);
    const asked = await dialogText(page);
    check('Quote document (phone): asks before removing', !!asked && removals() === before, asked ? `"${asked.slice(0, 70)}"` : `no question; ${removals() - before} write(s) sent on the first tap`);
    if (asked) {
      await page.getByRole('alertdialog').getByRole('button', { name: /Cancel/ }).click();
      await page.waitForTimeout(500);
      check('Quote document (phone): Cancel removes nothing', removals() === before && (await pageUsable(page)), `${removals() - before} write(s)`);
      await openFileMenu();
      await page.waitForTimeout(500);
      await page.getByRole('alertdialog').getByRole('button', { name: /^Remove$/ }).click();
      await settle(page, 700);
      check('Quote document (phone): confirming removes it, page still usable', removals() > before && (await pageUsable(page)), `${removals() - before} write(s)`);
    }
  }
  await app.close();
}

// --- D4: lead photo capture says what really happened --------------------------
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
async function captureAndUpload({ failUpload = false, offline = false }) {
  const db = fakeDb({ user: USERS.admin });
  const lead = db.tables.branch_bids[0];
  const app = await openApp({
    role: 'admin',
    db,
    path: `/leads/${lead.id}/capture`,
    fake: {
      overrides: async (call, route) => {
        if (failUpload && call.kind === 'storage' && call.method === 'POST') {
          await route.fulfill({ status: 500, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ message: 'harness: upload failed' }) });
          return true;
        }
        return false;
      },
    },
  });
  const { page } = app;
  if (offline) await page.evaluate(() => Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false }));
  await settle(page, 1200);
  const toasts = [];
  await page.exposeFunction('__harnessToast', (t) => toasts.push(t));
  await page.evaluate(() => {
    const seen = new Set();
    new MutationObserver(() => {
      document.querySelectorAll('[data-sonner-toast]').forEach((t) => {
        const text = (t.textContent || '').replace(/\s+/g, ' ').trim();
        if (text && !seen.has(text)) {
          seen.add(text);
          window.__harnessToast(text);
        }
      });
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
  });
  const take = page.getByRole('button', { name: /Take Photo|Capture|Camera/i }).first();
  let captured = false;
  if ((await take.count()) > 0) {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 5000 }).catch(() => null), take.click()]);
    if (chooser) {
      await chooser.setFiles({ name: 'site.png', mimeType: 'image/png', buffer: PNG });
      captured = true;
      await page.waitForTimeout(1200);
    }
  }
  const upload = page.getByRole('button', { name: /Upload & Continue/ });
  const ready = captured && (await upload.count()) > 0;
  if (ready) {
    await upload.first().click();
    await settle(page, 1500);
  }
  const stillHasPhoto = (await page.getByRole('button', { name: /Upload & Continue/ }).count()) > 0;
  const out = { ready, toasts: [...toasts], stillHasPhoto };
  await app.close();
  return out;
}
{
  const r = await captureAndUpload({ failUpload: true });
  const saidUploaded = r.toasts.some((t) => /Photo uploaded/.test(t));
  check(
    'Lead photo: a failed upload does not say "uploaded" and keeps the photo',
    r.ready && !saidUploaded && r.stillHasPhoto,
    !r.ready ? 'could not take a photo in the harness' : `said: ${r.toasts.map((t) => `"${t.slice(0, 50)}"`).join(', ') || 'nothing'}; photo still on screen: ${r.stillHasPhoto}`,
  );
}
{
  const r = await captureAndUpload({ offline: true });
  const saidUploaded = r.toasts.some((t) => /Photo uploaded/.test(t));
  const saidQueued = r.toasts.some((t) => /Queued for upload/.test(t));
  check(
    'Lead photo: offline it says queued, not uploaded',
    r.ready && saidQueued && !saidUploaded && !r.stillHasPhoto,
    !r.ready ? 'could not take a photo in the harness' : `said: ${r.toasts.map((t) => `"${t.slice(0, 50)}"`).join(', ') || 'nothing'}`,
  );
}
{
  const r = await captureAndUpload({});
  check(
    'Lead photo: a good upload still says "Photo uploaded" and clears the photo',
    r.ready && r.toasts.some((t) => /Photo uploaded/.test(t)) && !r.stillHasPhoto,
    !r.ready ? 'could not take a photo in the harness' : `said: ${r.toasts.map((t) => `"${t.slice(0, 50)}"`).join(', ') || 'nothing'}`,
  );
}

const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
