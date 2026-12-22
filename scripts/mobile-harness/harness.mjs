/**
 * Phone-size test harness for RCG Work.
 *
 * Drives the local dev server (http://localhost:5225) in touch-emulated
 * Chromium at 390x844 with EVERY request to the Supabase project answered from
 * in-memory fake data. Nothing reaches the live database: requests are
 * intercepted in the browser, the app code and its Supabase address are
 * untouched.
 *
 * Usage: see README.md in this folder.
 */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

function loadPlaywright() {
  try {
    return require('playwright');
  } catch {
    throw new Error(
      'Playwright is not installed. Run with it available on NODE_PATH, or `npm i -D playwright` locally (do not commit).',
    );
  }
}

export const APP_URL = process.env.HARNESS_APP_URL || 'http://localhost:5225';
const SUPABASE_HOST = 'clsjdxwbsjbhjibvlqbz.supabase.co';
const STORAGE_KEY = 'sb-clsjdxwbsjbhjibvlqbz-auth-token';

export const USERS = {
  admin: {
    id: '11111111-1111-4111-8111-111111111111',
    email: 'admin@harness.test',
    name: 'Harness Admin',
    roles: ['admin'],
  },
  field: {
    id: '22222222-2222-4222-8222-222222222222',
    email: 'field@harness.test',
    name: 'Harness Field',
    roles: ['field_worker'],
  },
  both: {
    id: '33333333-3333-4333-8333-333333333333',
    email: 'both@harness.test',
    name: 'Harness Admin Field',
    roles: ['admin', 'field_worker'],
  },
};

const b64url = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');

function fakeSession(user) {
  const now = Math.floor(Date.now() / 1000);
  const exp = now + 60 * 60 * 24 * 365;
  const access_token = `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url({
    sub: user.id,
    email: user.email,
    role: 'authenticated',
    aud: 'authenticated',
    iat: now,
    exp,
  })}.harness`;
  const authUser = {
    id: user.id,
    aud: 'authenticated',
    role: 'authenticated',
    email: user.email,
    email_confirmed_at: '2026-01-01T00:00:00Z',
    app_metadata: { provider: 'email', providers: ['email'] },
    user_metadata: { full_name: user.name },
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  };
  return {
    access_token,
    refresh_token: 'harness-refresh',
    token_type: 'bearer',
    expires_in: exp - now,
    expires_at: exp,
    user: authUser,
  };
}

// ---------------------------------------------------------------- fake data

const uuid = (prefix, n) => `${prefix}0000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const STATUSES = ['in_progress', 'approved', 'estimating', 'complete', 'on_hold', 'cancelled'];
const STREETS = ['Vine St', 'Madison Rd', 'Reading Rd', 'Montgomery Rd', 'Erie Ave', 'Hamilton Ave'];

/**
 * Build a fake database. `projects` controls list length (60 makes the phone
 * Projects list ~9,000px tall, enough to test scroll position).
 */
export function fakeDb({ projects: projectCount = 60, user = USERS.admin, flags = {} } = {}) {
  const clients = Array.from({ length: 40 }, (_, i) => ({
    id: uuid('c1c1c1c1-', i + 1),
    client_name: `Client ${i + 1} Holdings`,
    company_name: `Client ${i + 1} Holdings`,
    contact_person: `Person ${i + 1}`,
    email: `client${i + 1}@harness.test`,
    phone: '513-555-0100',
    client_type: 'commercial',
    is_active: true,
    created_at: '2026-01-05T12:00:00Z',
    updated_at: '2026-01-05T12:00:00Z',
  }));

  const projects = Array.from({ length: projectCount }, (_, i) => {
    const n = projectCount - i;
    const client = clients[i % clients.length];
    const contract = 20000 + n * 1500;
    const costs = Math.round(contract * 0.74);
    const created = new Date(Date.UTC(2026, 0, 1) + n * 86400000 * 3).toISOString();
    return {
      id: uuid('a1a1a1a1-', n),
      project_number: `225-${String(n).padStart(3, '0')}`,
      project_name: `Harness Project ${n}`,
      client_id: client.id,
      client_name: client.client_name,
      address: `${100 + n} ${STREETS[n % STREETS.length]}, Cincinnati, OH 45202`,
      status: STATUSES[n % STATUSES.length],
      category: 'construction',
      project_type: 'construction_project',
      job_type: n % 2 ? 'Tenant Improvement' : 'Renovation',
      contracted_amount: contract,
      adjusted_est_costs: costs,
      original_est_costs: costs - 500,
      adjusted_est_margin: contract - costs,
      actual_margin: contract - costs - 800,
      original_margin: contract - costs + 500,
      current_margin: contract - costs,
      projected_margin: contract - costs,
      margin_percentage: 26,
      contingency_amount: 2500,
      contingency_remaining: 1800,
      minimum_margin_threshold: 10,
      target_margin: 20,
      total_accepted_quotes: 0,
      start_date: '2026-03-01',
      end_date: '2026-09-30',
      source: null,
      source_detail: null,
      source_contact_id: null,
      primary_contact_id: null,
      customer_po_number: null,
      default_expense_category: null,
      owner_id: null,
      notes: null,
      sequence_number: n,
      created_at: created,
      updated_at: created,
    };
  });

  const estimates = projects.map((p, i) => ({
    id: uuid('e1e1e1e1-', i + 1),
    project_id: p.id,
    estimate_number: `EST-${p.project_number}`,
    revision_number: 1,
    version_number: 1,
    parent_estimate_id: null,
    is_current_version: true,
    is_draft: false,
    status: p.status === 'estimating' ? 'draft' : 'approved',
    total_amount: p.contracted_amount,
    total_cost: p.adjusted_est_costs,
    contingency_percent: 10,
    contingency_amount: 2500,
    contingency_used: 0,
    default_markup_percent: 25,
    target_margin_percent: 20,
    discount_type: null,
    discount_value: 0,
    discount_amount: 0,
    valid_for_days: 30,
    valid_until: null,
    notes: null,
    created_by: user.id,
    date_created: p.created_at,
    created_at: p.created_at,
    updated_at: p.created_at,
    estimate_line_items: [
      { id: uuid('f1f1f1f1-', i * 2 + 1), category: 'subcontractors' },
      { id: uuid('f1f1f1f1-', i * 2 + 2), category: 'labor_internal' },
    ],
    projects: { project_name: p.project_name, client_name: p.client_name, project_number: p.project_number },
  }));

  const payees = Array.from({ length: 8 }, (_, i) => ({
    id: uuid('b1b1b1b1-', i + 1),
    payee_name: `Vendor ${i + 1} LLC`,
    payee_type: i % 2 ? 'subcontractor' : 'material_supplier',
    is_internal: false,
    is_active: true,
    provides_labor: false,
    user_id: null,
    email: null,
    phone_numbers: null,
    created_at: '2026-01-05T12:00:00Z',
    updated_at: '2026-01-05T12:00:00Z',
  }));

  const quotes = projects.slice(0, 30).map((p, i) => ({
    id: uuid('d1d1d1d1-', i + 1),
    project_id: p.id,
    estimate_id: estimates[i].id,
    payee_id: payees[i % payees.length].id,
    quote_number: `Q-${p.project_number}-01`,
    total_amount: 4000 + i * 250,
    status: i % 3 === 0 ? 'accepted' : 'pending',
    date_received: '2026-04-01',
    date_expires: null,
    notes: null,
    attachment_url: null,
    includes_materials: true,
    includes_labor: true,
    discount_type: null,
    discount_value: 0,
    discount_amount: 0,
    created_at: p.created_at,
    updated_at: p.created_at,
    payees: payees[i % payees.length],
    projects: { project_name: p.project_name, client_name: p.client_name, project_number: p.project_number },
    quote_line_items: [],
  }));

  // The signed-in user's own internal payee (what time entries hang off).
  const selfPayee = {
    id: uuid('b2b2b2b2-', 1),
    payee_name: user.name,
    payee_type: 'internal_labor',
    is_internal: true,
    is_active: true,
    provides_labor: true,
    user_id: user.id,
    email: user.email,
    phone_numbers: null,
    hourly_rate: 40,
    employee_number: 'E-1',
    created_at: '2026-01-05T12:00:00Z',
    updated_at: '2026-01-05T12:00:00Z',
  };
  payees.push(selfPayee);

  const today = new Date();
  const dayStr = (back) => {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - back);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  // Time entries: one a day going back 70 days, all the signed-in user's.
  const timeEntries = Array.from({ length: 70 }, (_, i) => {
    const p = projects[i % Math.min(projects.length, 6)];
    const date = dayStr(i);
    return {
      id: uuid('7e7e7e7e-', i + 1),
      expense_date: date,
      start_time: `${date}T12:00:00+00:00`,
      end_time: `${date}T20:30:00+00:00`,
      amount: 320,
      hours: 8,
      gross_hours: 8.5,
      lunch_taken: true,
      lunch_duration_minutes: 30,
      description: `Harness shift ${i + 1}`,
      category: 'labor_internal',
      transaction_type: 'expense',
      is_time_entry: true,
      is_split: false,
      is_locked: false,
      approval_status: i < 4 ? 'pending' : 'approved',
      rejection_reason: null,
      submitted_for_approval_at: null,
      approved_at: null,
      approved_by: null,
      attachment_url: null,
      user_id: user.id,
      payee_id: selfPayee.id,
      project_id: p.id,
      created_at: `${date}T21:00:00+00:00`,
      updated_at: `${date}T21:00:00+00:00`,
      payees: { payee_name: selfPayee.payee_name, hourly_rate: 40, employee_number: 'E-1', is_internal: true },
      projects: { project_number: p.project_number, project_name: p.project_name, client_name: p.client_name, address: p.address, category: 'construction' },
    };
  });

  // The All Expenses list reads this denormalized view.
  const expensesSearch = Array.from({ length: 90 }, (_, i) => {
    const p = projects[i % projects.length];
    const payee = payees[i % 8];
    return {
      id: uuid('5e5e5e5e-', i + 1),
      expense_date: dayStr(i),
      amount: 150 + i * 7,
      category: i % 2 ? 'materials' : 'subcontractors',
      transaction_type: 'bill',
      description: `Harness expense ${i + 1}`,
      approval_status: i < 5 ? 'pending' : 'approved',
      is_split: false,
      is_locked: false,
      is_planned: false,
      payee_id: payee.id,
      payee_name: payee.payee_name,
      payee_full_name: payee.payee_name,
      payee_type: payee.payee_type,
      project_id: p.id,
      project_name: p.project_name,
      project_number: p.project_number,
      project_category: 'construction',
      invoice_number: null,
      account_name: null,
      account_full_name: null,
      attachment_url: null,
      receipt_id: null,
      user_id: user.id,
      search_text: `harness expense ${i + 1} ${payee.payee_name.toLowerCase()} ${p.project_number}`,
      created_at: `${dayStr(i)}T15:00:00+00:00`,
      updated_at: `${dayStr(i)}T15:00:00+00:00`,
    };
  });

  // Leads (branch_bids) — enough rows to scroll, shaped like the list query's embeds.
  const STAGES = ['new', 'talking', 'site_walk', 'estimate_requested'];
  const SOURCES = ['website_form', 'referral', 'phone_call', 'repeat_client'];
  const leads = Array.from({ length: 45 }, (_, i) => {
    const client = clients[i % clients.length];
    return {
      id: uuid('1ead1ead-', i + 1),
      name: `Harness Lead ${i + 1}`,
      description: `Tenant fit-out enquiry ${i + 1}`,
      client_id: client.id,
      address: `${200 + i} Lead Street, Cincinnati, OH`,
      project_type: 'construction_project',
      job_type: null,
      project_id: null,
      source: SOURCES[i % SOURCES.length],
      source_detail: null,
      stage: STAGES[i % STAGES.length],
      closed_reason: null,
      closed_at: null,
      closed_by: null,
      contact_id: null,
      owner_user_id: user.id,
      next_step: `Call back about lead ${i + 1}`,
      next_step_due: dayStr(-((i % 9) - 3)),
      size_band: '25k_100k',
      last_contact_at: `${dayStr(i % 20)}T15:00:00+00:00`,
      estimate_id: null,
      created_by: user.id,
      created_at: `${dayStr(i)}T12:00:00+00:00`,
      updated_at: `${dayStr(i)}T12:00:00+00:00`,
      deleted_at: null,
      clients: { id: client.id, client_name: client.client_name, company_name: client.company_name ?? null, email: null, phone: null },
      projects: null,
      contacts: null,
      branch_bid_projects: [],
    };
  });

  const featureFlags = Object.entries({
    field_worker_v2: true,
    crew_dispatch_board: true,
    receipt_scan: true,
    quickbooks_auto_sync: false,
    ...flags,
  }).map(([flag_name, enabled], i) => ({
    id: uuid('ffffffff-', i + 1),
    flag_name,
    enabled,
    description: null,
  }));

  return {
    user,
    tables: {
      user_roles: user.roles.map((role) => ({ user_id: user.id, role })),
      profiles: [
        {
          id: user.id,
          email: user.email,
          full_name: user.name,
          must_change_password: false,
          is_active: true,
          can_be_mentioned: true,
        },
      ],
      feature_flags: featureFlags,
      feature_flag_user_overrides: [],
      // The estimate import waits for these before it accepts a file (same shape and values as production).
      company_settings: [
        {
          id: uuid('99999998-', 1),
          setting_key: 'internal_labor_rates',
          setting_value: { effective_date: '2026-02-13', actual_cost_per_hour: 35, billing_rate_per_hour: 75 },
        },
      ],
      company_branding_settings: [
        {
          id: uuid('99999999-', 1),
          company_name: 'Harness Construction',
          company_abbreviation: 'RCG',
          logo_icon_url: null,
          logo_full_url: null,
          logo_stacked_url: null,
          logo_report_header_url: null,
          primary_color: '#cf791d',
          secondary_color: '#1b2b43',
          accent_color: '#cf791d',
          light_bg_color: '#f8fafc',
        },
      ],
      clients,
      projects,
      estimates,
      quotes,
      payees,
      expenses: timeEntries,
      expenses_search: expensesSearch,
      branch_bids: leads,
      // A few photos on the first project, for the photo viewer.
      project_media: Array.from({ length: 4 }, (_, i) => ({
        id: uuid('3ed1a000-', i + 1),
        project_id: projects[0].id,
        file_url: `${projects[0].id}/photo-${i + 1}.jpg`,
        file_name: `photo-${i + 1}.jpg`,
        file_type: 'image',
        mime_type: 'image/jpeg',
        file_size: 120000,
        caption: `Harness photo ${i + 1}`,
        description: null,
        category: null,
        thumbnail_url: null,
        latitude: null,
        longitude: null,
        location_name: null,
        device_model: null,
        duration: null,
        taken_at: `${dayStr(i)}T15:00:00+00:00`,
        created_at: `${dayStr(i)}T15:00:00+00:00`,
        updated_at: `${dayStr(i)}T15:00:00+00:00`,
        uploaded_by: user.id,
      })),
    },
    rpc: {
      get_time_entry_workers: () => [{ id: selfPayee.id, payee_name: selfPayee.payee_name, is_internal: true, is_active: true }],
      get_profit_analysis_data: () =>
        projects.map((p) => ({ id: p.id, total_invoiced: p.contracted_amount * 0.4, total_expenses: p.adjusted_est_costs * 0.35 })),
    },
  };
}

// ---------------------------------------------------------- request faking

function applyFilters(rows, params) {
  let out = rows;
  for (const [key, raw] of params) {
    if (['select', 'order', 'limit', 'offset', 'or', 'and', 'on_conflict', 'columns'].includes(key)) continue;
    if (key.includes('.')) continue; // embedded-resource filter — ignored
    const dot = raw.indexOf('.');
    if (dot < 0) continue;
    let op = raw.slice(0, dot);
    let value = raw.slice(dot + 1);
    let negate = false;
    if (op === 'not') {
      negate = true;
      const d2 = value.indexOf('.');
      op = value.slice(0, d2);
      value = value.slice(d2 + 1);
    }
    const test = (row) => {
      if (!(key in row)) return true; // unknown column — do not filter on it
      const cell = row[key];
      switch (op) {
        case 'eq':
          return String(cell) === value;
        case 'neq':
          return String(cell) !== value;
        case 'in': {
          const list = value.replace(/^\(|\)$/g, '').split(',').map((s) => s.replace(/^"|"$/g, ''));
          return list.includes(String(cell));
        }
        case 'is':
          return value === 'null' ? cell === null || cell === undefined : String(cell) === value;
        case 'ilike':
        case 'like': {
          const needle = value.replace(/[%*]/g, '').toLowerCase();
          return String(cell ?? '').toLowerCase().includes(needle);
        }
        case 'gte':
          return String(cell) >= value;
        case 'lte':
          return String(cell) <= value;
        case 'gt':
          return String(cell) > value;
        case 'lt':
          return String(cell) < value;
        default:
          return true;
      }
    };
    out = out.filter((row) => (negate ? !test(row) : test(row)));
  }
  const order = params.get('order');
  if (order) {
    const [col, dir] = order.split(',')[0].split('.');
    if (out.length && col in out[0]) {
      out = [...out].sort((a, b) => (a[col] > b[col] ? 1 : a[col] < b[col] ? -1 : 0));
      if (dir === 'desc') out.reverse();
    }
  }
  return out;
}

/**
 * Install the Supabase fake on a browser context. Returns `calls`, a live log
 * of every faked request: { t, method, kind, name, url }.
 * `options.delayMs` adds latency to every data response (so loading states are
 * visible); `options.overrides(call, route)` may fulfil a request itself and
 * return true.
 */
export async function installSupabaseFake(context, db, options = {}) {
  const calls = [];
  const delay = (ms) => new Promise((r) => setTimeout(r, ms));
  const json = (route, status, body, headers = {}) =>
    route.fulfill({
      status,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'content-range', ...headers },
      body: body === undefined ? '' : JSON.stringify(body),
    });

  await context.route(`https://${SUPABASE_HOST}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    const path = url.pathname;

    if (method === 'OPTIONS') {
      return route.fulfill({
        status: 204,
        headers: {
          'access-control-allow-origin': '*',
          'access-control-allow-headers': '*',
          'access-control-allow-methods': '*',
        },
      });
    }

    let kind = 'other';
    let name = path;
    if (path.startsWith('/rest/v1/rpc/')) {
      kind = 'rpc';
      name = path.slice('/rest/v1/rpc/'.length);
    } else if (path.startsWith('/rest/v1/')) {
      kind = 'table';
      name = path.slice('/rest/v1/'.length);
    } else if (path.startsWith('/auth/v1/')) {
      kind = 'auth';
      name = path.slice('/auth/v1/'.length);
    } else if (path.startsWith('/storage/v1/')) {
      kind = 'storage';
    } else if (path.startsWith('/functions/v1/')) {
      kind = 'function';
      name = path.slice('/functions/v1/'.length);
    }
    const call = { t: Date.now(), method, kind, name, url: request.url() };
    calls.push(call);

    if (options.overrides && (await options.overrides(call, route))) return;
    if (options.delayMs && (kind === 'table' || kind === 'rpc')) await delay(options.delayMs);

    if (kind === 'auth') {
      if (name === 'user') return json(route, 200, fakeSession(db.user).user);
      if (name.startsWith('token')) return json(route, 200, fakeSession(db.user));
      return json(route, 200, {});
    }
    if (kind === 'storage') {
      if (method === 'GET') {
        // 1x1 transparent PNG
        return route.fulfill({
          status: 200,
          contentType: 'image/png',
          body: Buffer.from(
            'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
            'base64',
          ),
        });
      }
      // Batch signing (createSignedUrls) posts { paths: [...] } and expects an array back.
      let body = {};
      try {
        body = request.postDataJSON() || {};
      } catch {
        // no body
      }
      if (Array.isArray(body.paths)) {
        return json(
          route,
          200,
          body.paths.map((p) => ({ path: p, signedURL: `/object/sign/harness/${encodeURIComponent(p)}?token=harness`, error: null })),
        );
      }
      return json(route, 200, { signedURL: '/object/sign/harness/x.png?token=harness', Key: 'harness/x.png' });
    }
    if (kind === 'function') return json(route, 200, {});
    if (kind === 'rpc') {
      const fn = db.rpc[name];
      let args = {};
      try {
        args = request.postDataJSON() || {};
      } catch {
        // no body
      }
      return json(route, 200, fn ? fn(args) : []);
    }
    if (kind === 'table') {
      const accept = request.headers()['accept'] || '';
      const prefer = request.headers()['prefer'] || '';
      if (method !== 'GET' && method !== 'HEAD') {
        // Writes are swallowed: nothing is stored, nothing is sent anywhere.
        if (accept.includes('vnd.pgrst.object')) return json(route, 200, {});
        return json(route, method === 'POST' ? 201 : 200, []);
      }
      const all = applyFilters(db.tables[name] || [], url.searchParams);
      let rows = all;
      const range = request.headers()['range'];
      const limit = url.searchParams.get('limit');
      const offset = Number(url.searchParams.get('offset') || 0);
      if (range) {
        const [from, to] = range.split('-').map(Number);
        rows = all.slice(from, to + 1);
      } else if (limit) {
        rows = all.slice(offset, offset + Number(limit));
      }
      const headers = prefer.includes('count=')
        ? { 'content-range': `${rows.length ? `0-${rows.length - 1}` : '*'}/${all.length}` }
        : {};
      if (method === 'HEAD') return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'content-range', ...headers } });
      if (accept.includes('vnd.pgrst.object')) {
        if (rows.length === 0) {
          return json(route, 406, {
            code: 'PGRST116',
            details: 'The result contains 0 rows',
            hint: null,
            message: 'JSON object requested, multiple (or no) rows returned',
          });
        }
        return json(route, 200, rows[0], headers);
      }
      return json(route, 200, rows, headers);
    }
    return json(route, 200, {});
  });

  // Realtime sockets: accept and stay silent, so nothing leaves the machine.
  // Each one opened is recorded (kind 'realtime') so a check can assert that
  // a screen opens no live connection.
  await context.routeWebSocket(new RegExp(SUPABASE_HOST.replace(/\./g, '\\.')), (ws) => {
    calls.push({ t: Date.now(), method: 'WS', kind: 'realtime', name: 'websocket', url: ws.url() });
  });

  // Anything else off-origin (fonts, maps, analytics) is dropped.
  await context.route(
    (url) => url.hostname !== 'localhost' && url.hostname !== '127.0.0.1' && url.hostname !== SUPABASE_HOST,
    (route) => route.abort(),
  );

  return calls;
}

// -------------------------------------------------------------- launching

export const PHONE = {
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
  deviceScaleFactor: 1,
  userAgent:
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
};

export const DESKTOP = {
  viewport: { width: 1366, height: 850 },
  hasTouch: false,
  isMobile: false,
  deviceScaleFactor: 1,
};

/**
 * Open the app signed in as a fake user with a fake database
 * (`signedIn: false` to start signed out and go through the sign-in form).
 * Returns { browser, context, page, calls, db, errors, close }.
 */
export async function openApp({
  role = 'admin',
  device = PHONE,
  db,
  dbOptions = {},
  fake = {},
  path = '/',
  signedIn = true,
  // The three below are for the app-update check: a built copy of the app on
  // another address, with its real service worker, and a hook that runs before
  // the first page opens (to fake a route or the clock from the very start).
  baseUrl = APP_URL,
  serviceWorkers = 'block',
  prepare,
} = {}) {
  const { chromium } = loadPlaywright();
  const user = USERS[role];
  const database = db || fakeDb({ user, ...dbOptions });
  const browser = await chromium.launch();
  const context = await browser.newContext({ ...device, serviceWorkers });
  const session = fakeSession(user);
  // `signedIn: false` starts at the sign-in page; the fake's token endpoint
  // then signs the form in as this user (any password).
  if (signedIn) {
    await context.addInitScript(
      ([key, value]) => {
        try {
          if (!window.localStorage.getItem(key)) window.localStorage.setItem(key, value);
        } catch {
          // storage unavailable
        }
      },
      [STORAGE_KEY, JSON.stringify(session)],
    );
  }
  const calls = await installSupabaseFake(context, database, fake);
  if (prepare) await prepare(context);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`);
  });
  await page.goto(`${baseUrl}${path}`, { waitUntil: 'domcontentloaded' });
  return { browser, context, page, calls, db: database, errors, close: () => browser.close() };
}

// ------------------------------------------------------------ touch tools

/**
 * A real finger drag through Chromium's input pipeline (native scrolling,
 * overscroll and the page's touch handlers all run, unlike synthetic
 * TouchEvents dispatched from script). Positive `dy` moves the finger DOWN
 * (content scrolls up toward the top / pulls to refresh).
 */
export async function drag(page, { x = 195, y = 400, dx = 0, dy = 0, steps = 12, stepMs = 16, holdMs = 0, release = true } = {}) {
  const cdp = await page.context().newCDPSession(page);
  const point = (px, py) => [{ x: Math.round(px), y: Math.round(py), id: 1 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point(x, y) });
  for (let i = 1; i <= steps; i++) {
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: point(x + (dx * i) / steps, y + (dy * i) / steps),
    });
    await page.waitForTimeout(stepMs);
  }
  if (holdMs) await page.waitForTimeout(holdMs);
  // Touch state belongs to the CDP session, so the finger must be lifted (or
  // cancelled) on the same session that put it down.
  const finish = async (type) => {
    await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [] });
    await cdp.detach();
  };
  if (release) {
    await finish('touchEnd');
    return null;
  }
  return { end: () => finish('touchEnd'), cancel: () => finish('touchCancel') };
}

/** Scroll positions of the window and every element that is actually scrolled. */
export function scrollState(page) {
  return page.evaluate(() => {
    const scrolled = [];
    for (const el of document.querySelectorAll('body *')) {
      if (el.scrollTop > 0) {
        scrolled.push({ tag: el.tagName.toLowerCase(), cls: String(el.className).slice(0, 60), top: Math.round(el.scrollTop) });
      }
    }
    return { windowY: Math.round(window.scrollY), docHeight: document.documentElement.scrollHeight, scrolled };
  });
}

/** Count faked requests since `since` (ms epoch), optionally for one table/rpc name. */
export function countCalls(calls, { since = 0, name, kind } = {}) {
  return calls.filter((c) => c.t >= since && (!name || c.name === name) && (!kind || c.kind === kind)).length;
}
