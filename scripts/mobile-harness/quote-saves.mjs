/**
 * Quotes save what was typed (MOBILE_USABILITY_PLAN decisions D3, D10).
 *
 *   node scripts/mobile-harness/quote-saves.mjs
 *
 * D3  Edit a quote from inside a project, tap Update Quote: the quote must be
 *     written (it used to say "Saving", go back to the list and write nothing).
 *     A save that fails must leave you on the form with your words intact.
 * D10 New quote: ticking a second line item must not reset the cost already
 *     typed on the first one.
 *
 * D15 On a phone a new quote lists every estimate line with a box to tick (it
 *     used to list ticked lines only, so a new quote had nothing to tick).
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

/** A project whose estimate has real line items and whose quote has one line on it. */
function quoteDb() {
  const db = fakeDb({ user: USERS.admin });
  const project = db.tables.projects[0];
  const estimate = db.tables.estimates.find((e) => e.project_id === project.id);
  const line = (n, category, description, qty, cost, price) => ({
    id: `f9f9f9f9-0000-4000-8000-00000000000${n}`,
    estimate_id: estimate.id,
    category,
    description,
    quantity: qty,
    unit: 'ea',
    cost_per_unit: cost,
    price_per_unit: price,
    total: qty * price,
    total_cost: qty * cost,
    total_markup: qty * (price - cost),
    markup_percent: 25,
    markup_amount: null,
    sort_order: n,
  });
  estimate.status = 'approved';
  estimate.estimate_line_items = [
    line(1, 'subcontractors', 'Flooring install', 1, 4000, 5000),
    line(2, 'materials', 'Flooring material', 1, 2000, 2600),
    line(3, 'subcontractors', 'Painting', 1, 3000, 3800),
  ];
  db.tables.estimate_line_items = estimate.estimate_line_items;
  db.rpc.generate_quote_number = () => `${project.project_number}-QTE-01-02`;
  const quote = db.tables.quotes.find((q) => q.project_id === project.id);
  quote.estimate_id = estimate.id;
  quote.status = 'pending';
  quote.quote_line_items = [
    {
      id: 'a9a9a9a9-0000-4000-8000-000000000001',
      quote_id: quote.id,
      estimate_line_item_id: estimate.estimate_line_items[0].id,
      change_order_line_item_id: null,
      category: 'subcontractors',
      description: 'Flooring install',
      quantity: 1,
      rate: 5000,
      cost_per_unit: 3500,
      total: 5000,
      total_cost: 3500,
      markup_percent: null,
      markup_amount: null,
      sort_order: 0,
    },
  ];
  return { db, project, estimate, quote };
}

const bodyOf = (request) => {
  try {
    return request.postDataJSON();
  } catch {
    return null;
  }
};

// --- D3: Update Quote from inside a project writes the quote -----------------
for (const device of [PHONE, DESKTOP]) {
  const label = device === PHONE ? 'phone' : 'desktop';
  const { db, project, quote } = quoteDb();
  const written = [];
  const app = await openApp({
    role: 'admin',
    device,
    db,
    path: `/projects/${project.id}/estimates/quotes/${quote.id}/edit`,
    fake: {
      overrides: async (call, route) => {
        if (call.kind === 'table' && call.method !== 'GET' && call.method !== 'HEAD') {
          written.push({ name: call.name, method: call.method, body: bodyOf(route.request()) });
        }
        return false;
      },
    },
  });
  const { page } = app;
  page.on('dialog', (d) => d.accept());
  await settle(page, 1500);

  const notes = page.locator('textarea').last();
  const hasForm = (await notes.count()) > 0;
  if (hasForm) await notes.fill('Vendor confirmed the price by phone');
  const button = page.getByRole('button', { name: /Update Quote/ });
  const enabled = hasForm && (await button.count()) > 0 && (await button.first().isEnabled());
  if (enabled) {
    await button.first().scrollIntoViewIfNeeded();
    await button.first().click();
    await settle(page, 1200);
  }
  const quoteWrite = written.find((w) => w.name === 'quotes' && w.method === 'PATCH');
  const lineWrite = written.find((w) => w.name === 'quote_line_items' && w.method === 'POST');
  check(
    `D3 ${label}: Update Quote inside a project writes the quote`,
    !!quoteWrite && quoteWrite.body?.notes === 'Vendor confirmed the price by phone' && !!lineWrite,
    !enabled
      ? 'Update Quote button not found or disabled'
      : `quote write: ${quoteWrite ? `yes, notes="${quoteWrite.body?.notes}"` : 'none'}; line items written: ${lineWrite ? 'yes' : 'no'}`,
  );
  check(
    `D3 ${label}: after a good save you are back on the project's quotes`,
    /\/estimates\?tab=quotes/.test(page.url()),
    page.url().replace(/^https?:\/\/[^/]+/, ''),
  );
  await app.close();
}

// --- D3: a failed save keeps you on the form with your words ------------------
{
  const { db, project, quote } = quoteDb();
  const app = await openApp({
    role: 'admin',
    db,
    path: `/projects/${project.id}/estimates/quotes/${quote.id}/edit`,
    fake: {
      overrides: async (call, route) => {
        if (call.kind === 'table' && call.name === 'quotes' && call.method === 'PATCH') {
          await route.fulfill({
            status: 500,
            contentType: 'application/json',
            headers: { 'access-control-allow-origin': '*' },
            body: JSON.stringify({ message: 'harness: save failed' }),
          });
          return true;
        }
        return false;
      },
    },
  });
  const { page } = app;
  page.on('dialog', (d) => d.accept());
  await settle(page, 1500);
  const notes = page.locator('textarea').last();
  if ((await notes.count()) > 0) await notes.fill('Do not lose this');
  const button = page.getByRole('button', { name: /Update Quote/ });
  if ((await button.count()) > 0 && (await button.first().isEnabled())) {
    await button.first().scrollIntoViewIfNeeded();
    await button.first().click();
    await settle(page, 1200);
  }
  const stillOnForm = /\/quotes\/[^/]+\/edit/.test(page.url());
  const kept = stillOnForm && (await page.locator('textarea').last().inputValue()) === 'Do not lose this';
  check('D3 phone: a save that fails keeps you on the form with what you typed', kept, stillOnForm ? 'still on the form' : `left the form: ${page.url().replace(/^https?:\/\/[^/]+/, '')}`);
  await app.close();
}

// --- D10: ticking another line keeps the cost already typed (desktop table) ---
{
  const { db, project } = quoteDb();
  const app = await openApp({ role: 'admin', device: DESKTOP, db, path: `/projects/${project.id}/estimates/quotes/new` });
  const { page } = app;
  page.on('dialog', (d) => d.accept());
  await settle(page, 1500);

  // Pick a vendor (line items cannot be ticked without one).
  const vendorTrigger = page.getByRole('combobox').filter({ hasText: /Select vendor/ }).first();
  let vendorPicked = false;
  if ((await vendorTrigger.count()) > 0) {
    await vendorTrigger.click();
    await page.waitForTimeout(400);
    const option = page.locator('[cmdk-item]').first();
    if ((await option.count()) > 0) {
      await option.click();
      vendorPicked = true;
      await page.waitForTimeout(500);
    }
  }
  const rowBoxes = page.locator('table tbody tr').filter({ hasText: /Flooring install|Flooring material|Painting/ });
  const rowCount = await rowBoxes.count();
  let detail = `vendor picked: ${vendorPicked}; rows: ${rowCount}`;
  let pass = false;
  if (vendorPicked && rowCount >= 2) {
    const first = rowBoxes.filter({ hasText: 'Flooring install' }).first();
    const second = rowBoxes.filter({ hasText: 'Painting' }).first();
    await first.getByRole('checkbox').click();
    await page.waitForTimeout(300);
    const cost = first.locator('input[type="number"]');
    await cost.fill('3210');
    await page.waitForTimeout(200);
    await second.getByRole('checkbox').click();
    await page.waitForTimeout(400);
    const after = await first.locator('input[type="number"]').inputValue();
    const secondCost = await second.locator('input[type="number"]').inputValue();
    pass = after === '3210' && secondCost === '3000';
    detail = `first line cost after ticking a second line: ${after} (typed 3210); second line starts at ${secondCost}`;
    // Unticking and re-ticking a line starts it from the estimate again.
    await first.getByRole('checkbox').click();
    await page.waitForTimeout(200);
    await first.getByRole('checkbox').click();
    await page.waitForTimeout(300);
    const reset = await first.locator('input[type="number"]').inputValue();
    check('D10 desktop: a line you untick and tick again starts from the estimate', reset === '4000', `cost is ${reset}`);
  }
  check('D10 desktop: ticking another line keeps the cost you typed', pass, detail);
  await app.close();
}

// --- D15: a new quote can be made on a phone ---------------------------------
{
  const { db, project } = quoteDb();
  const written = [];
  const app = await openApp({
    role: 'admin',
    device: PHONE,
    db,
    path: `/projects/${project.id}/estimates/quotes/new`,
    fake: {
      overrides: async (call, route) => {
        if (call.kind === 'table' && call.method !== 'GET' && call.method !== 'HEAD') {
          written.push({ name: call.name, method: call.method, body: bodyOf(route.request()) });
        }
        return false;
      },
    },
  });
  const { page } = app;
  page.on('dialog', (d) => d.accept());
  await settle(page, 1500);

  const vendorTrigger = page.getByRole('combobox').filter({ hasText: /Select vendor/ }).first();
  let vendorPicked = false;
  if ((await vendorTrigger.count()) > 0) {
    await vendorTrigger.tap();
    await page.waitForTimeout(400);
    const option = page.locator('[cmdk-item]').first();
    if ((await option.count()) > 0) {
      await option.tap();
      vendorPicked = true;
      await page.waitForTimeout(500);
    }
  }
  const lineBoxes = page.getByRole('checkbox');
  const boxCount = await lineBoxes.count();
  check('D15 phone: a new quote lists the estimate lines with a box to tick', vendorPicked && boxCount >= 3, `vendor picked: ${vendorPicked}; boxes: ${boxCount}`);

  const create = page.getByRole('button', { name: /Create Quote/ });
  const offAtStart = (await create.count()) > 0 && !(await create.first().isEnabled());
  check('D15 phone: Create Quote is off until a line is ticked', offAtStart);

  let saved = false;
  let detail = '';
  if (boxCount >= 3) {
    // Tap the line's words, not the small box: the whole row is the target.
    await page.getByText('Flooring install', { exact: true }).first().tap();
    await page.waitForTimeout(300);
    await page.getByText('Painting', { exact: true }).first().tap();
    await page.waitForTimeout(400);
    const counted = await page.getByText(/2 of 3 selected/).count();
    check('D15 phone: tapping a row ticks it and the count follows', counted > 0, counted ? '2 of 3 selected' : 'count line not found');
    const costs = page.locator('input[type="number"][placeholder="Enter vendor cost"]');
    const costCount = await costs.count();
    if (costCount >= 1) await costs.first().fill('3210');
    await page.waitForTimeout(200);
    const fits = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
    check('D15 phone: the form does not run off the side of the screen', fits);
    if ((await create.first().isEnabled())) {
      await create.first().scrollIntoViewIfNeeded();
      await create.first().tap();
      await settle(page, 1500);
    }
    const quoteWrite = written.find((w) => w.name === 'quotes' && w.method === 'POST');
    const lineWrite = written.find((w) => w.name === 'quote_line_items' && w.method === 'POST');
    const lines = Array.isArray(lineWrite?.body) ? lineWrite.body : lineWrite?.body ? [lineWrite.body] : [];
    saved = !!quoteWrite && lines.length === 2 && lines.some((l) => Number(l.cost_per_unit) === 3210);
    detail = `quote written: ${quoteWrite ? 'yes' : 'no'}; lines written: ${lines.length}; costs: ${lines.map((l) => l.cost_per_unit).join(', ')}`;
  }
  check('D15 phone: Create Quote saves the quote with the two ticked lines', saved, detail);
  await app.close();
}

// --- D15: editing a quote on a phone still lists only that quote's lines ------
{
  const { db, project, quote } = quoteDb();
  const app = await openApp({ role: 'admin', device: PHONE, db, path: `/projects/${project.id}/estimates/quotes/${quote.id}/edit` });
  const { page } = app;
  await settle(page, 1500);
  const shown = await page.getByText(/Flooring install|Flooring material|Painting/).count();
  const header = await page.getByText('Items in this quote').count();
  check('D15 phone: editing a quote still shows only its own lines', header > 0 && shown === 1, `header: ${header}; lines shown: ${shown}`);
  await app.close();
}

// --- Regression: the Quotes page in the sidebar still saves an edit -----------
{
  const { db, quote } = quoteDb();
  const written = [];
  const app = await openApp({
    role: 'admin',
    db,
    path: `/quotes/${quote.id}/edit`,
    fake: {
      overrides: async (call, route) => {
        if (call.kind === 'table' && call.method !== 'GET' && call.method !== 'HEAD') {
          written.push({ name: call.name, method: call.method, body: bodyOf(route.request()) });
        }
        return false;
      },
    },
  });
  const { page } = app;
  page.on('dialog', (d) => d.accept());
  await settle(page, 1800);
  const notes = page.locator('textarea').last();
  if ((await notes.count()) > 0) await notes.fill('Edited from the Quotes page');
  const button = page.getByRole('button', { name: /Update Quote/ });
  const enabled = (await button.count()) > 0 && (await button.first().isEnabled());
  if (enabled) {
    await button.first().scrollIntoViewIfNeeded();
    await button.first().click();
    await settle(page, 1200);
  }
  const quoteWrite = written.find((w) => w.name === 'quotes' && w.method === 'PATCH');
  const keys = quoteWrite ? Object.keys(quoteWrite.body || {}).sort().join(',') : '';
  // The field list the Quotes page wrote before the save was shared (captured on main).
  const expected =
    'accepted_date,date_received,discount_type,discount_value,estimate_id,includes_labor,includes_materials,notes,payee_id,project_id,quote_number,sequence_number,status,total_amount,updated_at,valid_until';
  check(
    'Quotes page (sidebar): Update Quote still writes the same fields as before',
    !!quoteWrite && quoteWrite.body?.notes === 'Edited from the Quotes page' && keys === expected,
    !enabled ? 'Update Quote button not found or disabled' : quoteWrite ? `fields: ${keys}` : 'no quote write',
  );
  await app.close();
}

// --- A new quote made inside a project carries discount + change-order links --
{
  const { db, project } = quoteDb();
  const written = [];
  const app = await openApp({
    role: 'admin',
    device: DESKTOP,
    db,
    path: `/projects/${project.id}/estimates/quotes/new`,
    fake: {
      overrides: async (call, route) => {
        if (call.kind === 'table' && call.method !== 'GET' && call.method !== 'HEAD') {
          written.push({ name: call.name, method: call.method, body: bodyOf(route.request()) });
        }
        return false;
      },
    },
  });
  const { page } = app;
  page.on('dialog', (d) => d.accept());
  await settle(page, 1500);
  await page.getByRole('combobox').filter({ hasText: /Select vendor/ }).first().click();
  await page.waitForTimeout(400);
  await page.locator('[cmdk-item]').first().click();
  await page.waitForTimeout(500);
  const row = page.locator('table tbody tr').filter({ hasText: 'Flooring install' }).first();
  await row.getByRole('checkbox').click();
  await page.waitForTimeout(300);
  await row.locator('input[type="number"]').fill('3900');
  const create = page.getByRole('button', { name: /Create Quote/ });
  const enabled = (await create.count()) > 0 && (await create.first().isEnabled());
  if (enabled) {
    await create.first().scrollIntoViewIfNeeded();
    await create.first().click();
    await settle(page, 1200);
  }
  const quoteWrite = written.find((w) => w.name === 'quotes' && w.method === 'POST');
  const lineWrite = written.find((w) => w.name === 'quote_line_items' && w.method === 'POST');
  const line = Array.isArray(lineWrite?.body) ? lineWrite.body[0] : null;
  check(
    'New quote inside a project: saved with its discount fields and the typed cost',
    !!quoteWrite && 'discount_type' in (quoteWrite.body || {}) && 'discount_value' in (quoteWrite.body || {}) && !!line && line.cost_per_unit === 3900 && 'change_order_line_item_id' in line,
    !enabled
      ? 'Create Quote button not found or disabled'
      : `quote: ${quoteWrite ? Object.keys(quoteWrite.body || {}).filter((k) => k.startsWith('discount')).join('+') || 'no discount fields' : 'none'}; line cost: ${line ? line.cost_per_unit : 'none'}; change-order link field: ${line ? 'change_order_line_item_id' in line : 'n/a'}`,
  );
  await app.close();
}

const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
