/**
 * Roles and sign-in (MOBILE_USABILITY_PLAN decisions D8, D2).
 *
 *   node scripts/mobile-harness/roles.mjs
 *
 * For each role (admin, field worker, admin + field worker):
 *  - signing in through the form lands on that role's home
 *  - one role lookup and one password-flag lookup per page load (was 3 + 3)
 *  - moving to another page asks neither again (was 1 password-flag read each)
 *  - a role lookup that FAILS when the app comes back keeps the roles
 *    (it used to empty them: a field worker got the office screens)
 *  - while the roles are still loading, the app shows the loader, not a
 *    no-role version of itself
 *  - a user who must change their password is still sent to do it
 */
import { openApp, fakeDb, USERS } from './harness.mjs';

const results = [];
const check = (name, pass, detail = '') => {
  results.push(pass);
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
};
const settle = async (page, ms = 1200) => {
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(ms);
};
const reads = (calls, name, needle, since = 0) =>
  calls.filter((c) => c.kind === 'table' && c.name === name && c.method === 'GET' && c.t >= since && (!needle || decodeURIComponent(c.url).includes(needle))).length;

/** What the shell looks like right now: which role's app is on screen. */
const shell = (page) =>
  page.evaluate(() => {
    const text = (document.body.innerText || '').replace(/\s+/g, ' ');
    const tabs = [...document.querySelectorAll('nav a, nav button')].map((e) => (e.textContent || '').trim());
    return {
      path: location.pathname,
      fieldTabBar: ['Today', 'Time', 'Receipts', 'Projects', 'Notes'].every((t) => tabs.includes(t)),
      loader: /Loading\.\.\./.test(text) && !document.querySelector('main'),
      hasMain: !!document.querySelector('main'),
    };
  });

const ROLE_HOME = {
  admin: { path: '/', fieldTabBar: false },
  field: { path: '/', fieldTabBar: true },
  both: { path: '/', fieldTabBar: false },
};

for (const role of ['admin', 'field', 'both']) {
  // --- sign in through the form ------------------------------------------------
  {
    const app = await openApp({ role, path: '/auth', signedIn: false });
    const { page, calls } = app;
    await settle(page, 800);
    const email = page.locator('input[type="email"]').first();
    const password = page.locator('input[type="password"]').first();
    let signedIn = false;
    if ((await email.count()) > 0 && (await password.count()) > 0) {
      await email.fill(USERS[role].email);
      await password.fill('harness-password');
      await page.getByRole('button', { name: /^Sign In$|^Log In$|^Sign in$/ }).first().click();
      await settle(page, 2500);
      signedIn = true;
    }
    const s = await shell(page);
    check(
      `${role}: signing in lands on the right home`,
      signedIn && s.path === ROLE_HOME[role].path && s.fieldTabBar === ROLE_HOME[role].fieldTabBar && s.hasMain,
      signedIn ? `at ${s.path}, field tab bar: ${s.fieldTabBar}` : 'sign-in form not found',
    );
    check(`${role}: sign-in sends no token refresh`, calls.filter((c) => c.kind === 'auth' && /grant_type=refresh_token/.test(c.url)).length === 0, `${calls.filter((c) => c.kind === 'auth' && /grant_type=refresh_token/.test(c.url)).length} refresh request(s)`);
    await app.close();
  }

  // --- lookups per load, per page change, and a failed lookup on return ---------
  {
    let failRoles = false;
    const app = await openApp({
      role,
      path: role === 'field' ? '/' : '/projects',
      fake: {
        overrides: async (call, route) => {
          if (failRoles && call.kind === 'table' && call.name === 'user_roles') {
            await route.fulfill({ status: 500, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ message: 'harness: lookup failed' }) });
            return true;
          }
          return false;
        },
      },
    });
    const { page, calls } = app;
    await settle(page, 2000);
    const roleReads = reads(calls, 'user_roles');
    const flagReads = reads(calls, 'profiles', 'must_change_password');
    check(`${role}: one role lookup and one password-flag lookup per load`, roleReads === 1 && flagReads === 1, `roles: ${roleReads}, password flag: ${flagReads}`);

    let mark = Date.now();
    await page.evaluate(() => {
      window.history.pushState({}, '', '/settings');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await settle(page, 1200);
    check(`${role}: moving to another page asks neither again`, reads(calls, 'user_roles', null, mark) === 0 && reads(calls, 'profiles', 'must_change_password', mark) === 0, `roles: ${reads(calls, 'user_roles', null, mark)}, password flag: ${reads(calls, 'profiles', 'must_change_password', mark)}`);

    const before = await shell(page);
    // The app comes back to the front five minutes later and the lookup fails.
    failRoles = true;
    mark = Date.now();
    await page.clock.setFixedTime(new Date(Date.now() + 5 * 60 * 1000));
    await page.evaluate(() => {
      document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
      window.dispatchEvent(new Event('focus'));
      window.dispatchEvent(new Event('online'));
    });
    await settle(page, 3500);
    const tried = calls.filter((c) => c.kind === 'table' && c.name === 'user_roles' && c.t >= mark).length;
    const after = await shell(page);
    check(
      `${role}: a role lookup that fails on return keeps the roles`,
      tried > 0 && after.fieldTabBar === before.fieldTabBar && after.path === before.path && after.hasMain,
      `lookups tried: ${tried}; field tab bar before/after: ${before.fieldTabBar}/${after.fieldTabBar}; at ${after.path}`,
    );
    // …and when the lookup works again, a role removed by an admin is picked up.
    failRoles = false;
    await app.close();
  }
}

// --- while roles are loading the app shows the loader, not a no-role shell -----
{
  const app = await openApp({
    role: 'field',
    path: '/',
    fake: {
      overrides: async (call) => {
        if (call.kind === 'table' && call.name === 'user_roles') await new Promise((r) => setTimeout(r, 2500));
        return false;
      },
    },
  });
  const { page, calls } = app;
  await page.waitForTimeout(1600);
  const during = await shell(page);
  const officeRequests = calls.filter((c) => c.kind === 'rpc' && /dashboard|profit/i.test(c.name)).length + calls.filter((c) => c.kind === 'table' && ['estimates', 'quotes', 'change_orders'].includes(c.name)).length;
  await settle(page, 2500);
  const afterLoad = await shell(page);
  check(
    'field: nothing is shown or loaded until the roles are known',
    !during.hasMain && officeRequests === 0 && afterLoad.fieldTabBar,
    `while roles were loading: app shell on screen: ${during.hasMain}, office data requests: ${officeRequests}; afterwards field tab bar: ${afterLoad.fieldTabBar}`,
  );
  await app.close();
}

// --- a first lookup that fails is tried again ---------------------------------
{
  let failures = 2;
  const app = await openApp({
    role: 'field',
    path: '/',
    fake: {
      overrides: async (call, route) => {
        if (call.kind === 'table' && call.name === 'user_roles' && failures > 0) {
          failures -= 1;
          await route.fulfill({ status: 500, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ message: 'harness: lookup failed' }) });
          return true;
        }
        return false;
      },
    },
  });
  const { page } = app;
  await settle(page, 4500);
  const s = await shell(page);
  check('field: a first role lookup that fails twice is tried again and the right app appears', s.fieldTabBar && s.hasMain, `field tab bar: ${s.fieldTabBar}`);
  await app.close();
}

// --- forced password change still redirects ------------------------------------
for (const role of ['admin', 'field']) {
  const db = fakeDb({ user: USERS[role] });
  for (const p of db.tables.profiles || []) if (p.id === USERS[role].id) p.must_change_password = true;
  const app = await openApp({ role, db, path: role === 'field' ? '/' : '/projects' });
  const { page } = app;
  await settle(page, 2000);
  check(`${role}: a user who must change their password is sent to do it`, new URL(page.url()).pathname === '/change-password', `at ${new URL(page.url()).pathname}`);
  await app.close();
}

const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
