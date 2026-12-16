/**
 * The next-stop bar stays in view on a phone, and a PDF opens in the phone's
 * own viewer (MOBILE_USABILITY_PLAN decisions D12 and D11).
 *
 *   node scripts/mobile-harness/pinned-chip-pdf.mjs
 *
 * D12 — field worker, phone. The bar used to scroll away with the page.
 *  - it sits right under the header, before and after scrolling
 *  - it covers nothing at the top of the page, and the page is no taller
 *  - a tap still opens today's stops
 *  - "No assignment today" is not pinned (an empty bar takes no room for good)
 *  - tablet width: unchanged
 *
 * D11 — a PDF in a job's Drawings & docs.
 *  - phone (field worker and admin): no in-page frame; one "Open PDF" link to
 *    the file that opens outside the page
 *  - desktop: the in-page preview as before
 *
 * Every request is answered by the fake.
 */
import { openApp, fakeDb, USERS, PHONE, DESKTOP } from './harness.mjs';

const TABLET = { viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1, userAgent: PHONE.userAgent };
const results = [];
const check = (name, pass, detail = '') => {
  results.push(pass);
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
};
const settle = async (page, ms = 1500) => {
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(ms);
};
const pad = (n) => String(n).padStart(2, '0');
const now = new Date();
const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;

function fieldDb({ withStop = true } = {}) {
  const db = fakeDb({ user: USERS.field });
  const project = db.tables.projects.find((p) => p.status === 'in_progress') || db.tables.projects[0];
  db.tables.crew_day_assignments_field_view = withStop
    ? [
        {
          id: 'c1c1c1c1-0000-4000-8000-000000000001',
          user_id: USERS.field.id,
          project_id: project.id,
          work_date: today,
          start_time: '07:00:00',
          task_note: 'Hang doors on level 2',
          estimate_line_item_id: null,
          change_order_line_item_id: null,
          created_at: now.toISOString(),
        },
      ]
    : [];
  return { db, project };
}

/** The bar that shows the next stop (or says there is none). */
const chip = (page) =>
  page.evaluate(() => {
    const bar = [...document.querySelectorAll('main div')].find(
      (el) => /Next stop:|No assignment today/.test(el.textContent || '') && getComputedStyle(el).position !== 'static',
    );
    if (!bar) return null;
    const r = bar.getBoundingClientRect();
    // First thing in the page after the bar's own slot.
    let slot = bar;
    while (slot.parentElement && slot.parentElement.tagName !== 'MAIN') slot = slot.parentElement;
    const next = slot.nextElementSibling?.getBoundingClientRect();
    return {
      top: Math.round(r.top),
      bottom: Math.round(r.bottom),
      position: getComputedStyle(bar).position,
      nextTop: next ? Math.round(next.top) : null,
      pageHeight: document.documentElement.scrollHeight,
      scrollY: Math.round(window.scrollY),
    };
  });

// --- D12: the next-stop bar ---------------------------------------------------
for (const path of ['/', '/time-tracker', '/my-projects']) {
  const { db } = fieldDb();
  const app = await openApp({ role: 'field', device: PHONE, db, path });
  const { page } = app;
  await settle(page, 1800);
  const rest = await chip(page);
  check(`Next stop (${path}): sits right under the header`, !!rest && rest.top === 67, rest ? `top ${rest.top}` : 'bar not found');
  check(`Next stop (${path}): covers nothing at the top of the page`, !!rest && rest.nextTop !== null && rest.nextTop >= rest.bottom - 1, rest ? `bar ends at ${rest.bottom}, page starts at ${rest.nextTop}` : '');
  await page.evaluate(() => window.scrollTo(0, 400));
  await page.waitForTimeout(400);
  const scrolled = await chip(page);
  const moved = scrolled && scrolled.scrollY > 50;
  check(
    `Next stop (${path}): still in view after scrolling`,
    !!scrolled && (!moved || scrolled.top === 67),
    scrolled ? (moved ? `scrolled ${scrolled.scrollY}px, bar top ${scrolled.top}` : 'page too short to scroll') : 'bar not found',
  );
  if (path === '/') {
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.getByRole('button', { name: "Show today's stops" }).tap();
    await page.waitForTimeout(600);
    check('Next stop: a tap still opens today\'s stops', (await page.getByText("Today's stops").count()) > 0);
  }
  check(`Next stop (${path}): no page errors`, app.errors.length === 0, app.errors.slice(0, 2).join(' | '));
  await app.close();
}
{
  const { db } = fieldDb({ withStop: false });
  const app = await openApp({ role: 'field', device: PHONE, db, path: '/my-projects' });
  const { page } = app;
  await settle(page, 1800);
  const rest = await chip(page);
  await page.evaluate(() => window.scrollTo(0, 400));
  await page.waitForTimeout(400);
  const scrolled = await chip(page);
  check('No assignment today: the empty bar is not pinned', !!rest && rest.position !== 'fixed' && !!scrolled && scrolled.top < 67, scrolled ? `position ${rest.position}, top after scrolling ${scrolled.top}` : 'bar not found');
  await app.close();
}
{
  const { db } = fieldDb();
  const app = await openApp({ role: 'field', device: TABLET, db, path: '/my-projects' });
  const { page } = app;
  await settle(page, 1800);
  const rest = await chip(page);
  check('Tablet width: the bar is positioned as before', !!rest && rest.position === 'sticky', rest ? `position ${rest.position}` : 'bar not found');
  await app.close();
}

// --- D11: a PDF in Drawings & docs ---------------------------------------------
const PDF_URL = 'https://files.example.test/storage/v1/object/public/project-documents/a-101.pdf';
for (const [role, device, label, expectNative] of [
  ['field', PHONE, 'field worker, phone', true],
  ['admin', PHONE, 'admin, phone', true],
  ['field', DESKTOP, 'desktop', false],
]) {
  const db = fakeDb({ user: USERS[role] });
  const project = db.tables.projects.find((p) => p.status === 'in_progress') || db.tables.projects[0];
  db.tables.project_documents = [
    {
      id: 'd0d0d0d0-0000-4000-8000-000000000001',
      project_id: project.id,
      file_name: 'A-101 Floor plan.pdf',
      file_url: PDF_URL,
      mime_type: 'application/pdf',
      document_type: 'drawing',
      description: null,
      file_size: 2_400_000,
      version_number: 1,
      expires_at: null,
      created_at: now.toISOString(),
      updated_at: now.toISOString(),
    },
  ];
  const app = await openApp({ role, device, db, path: `/projects/${project.id}/schedule?tab=docs` });
  const { page } = app;
  await settle(page, 2200);
  const row = page.getByText('A-101 Floor plan.pdf').first();
  const listed = (await row.count()) > 0;
  if (listed) {
    if (device === DESKTOP) await row.click();
    else await row.tap();
    await page.waitForTimeout(900);
  }
  const dialog = page.getByRole('dialog');
  const frames = listed ? await dialog.locator('iframe').count() : -1;
  const link = dialog.locator('a[data-open-pdf]');
  const links = listed ? await link.count() : -1;
  if (expectNative) {
    const href = links > 0 ? await link.first().getAttribute('href') : '';
    const target = links > 0 ? await link.first().getAttribute('target') : '';
    const box = links > 0 ? await link.first().boundingBox() : null;
    check(
      `PDF (${label}): no in-page frame; one Open PDF link to the file`,
      listed && frames === 0 && links === 1 && href === PDF_URL && target === '_blank',
      !listed ? 'document not listed' : `frames ${frames}, links ${links}, target ${target}`,
    );
    check(`PDF (${label}): the Open PDF button is a full-size tap target`, !!box && box.height >= 48, box ? `${Math.round(box.width)}x${Math.round(box.height)}` : '');
    check(`PDF (${label}): Download is still offered`, (await dialog.getByRole('button', { name: /Download/ }).count()) >= 1);
  } else {
    check(`PDF (${label}): the in-page preview is shown as before`, listed && frames === 1 && links === 0, !listed ? 'document not listed' : `frames ${frames}, links ${links}`);
  }
  await app.close();
}

const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
