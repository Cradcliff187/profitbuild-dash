/**
 * App updates: one prompt, one button, and a tap that always ends in a reload.
 * (CLAUDE.md Gotcha #99, src/utils/appUpdate.ts)
 *
 * Part 1 runs against the dev server with a faked /version.json:
 *
 *   HARNESS_APP_URL=http://127.0.0.1:5225 node scripts/mobile-harness/app-update.mjs
 *
 *  - Settings card, admin phone: "latest version", "a new version is ready",
 *    "couldn't check", and that the floating prompt stays away while the card's
 *    own button is on screen
 *  - the prompt: exactly one, a real-size button, Later keeps it away for an
 *    hour, Update turns into "Updating" and reloads, a double tap reloads once
 *  - the prompt waits while a menu is open or something on the screen is
 *    half-typed, and shows once that is over
 *  - a browser that never answers the clean-up calls still reloads
 *  - field worker phone, admin desktop
 *
 * Part 2 uses two production builds and their real service workers, to prove
 * the app really lands on the other version, that it switches by itself when
 * reopened, and that it never does so while something is in progress (text
 * typed, a menu open, the camera just used, a second window, a short glance
 * away). Give it two build folders:
 *
 *   UPDATE_BUILDS=/path/to/build-a,/path/to/build-b node scripts/mobile-harness/app-update.mjs
 *
 * or pass `--build` to make both here (about a minute). The two must carry
 * different versions; `GIT_DIR=/nonexistent npx vite build --outDir <dir>`
 * stamps the time the way the production build does.
 *
 * Nothing is saved anywhere. `SHOTS=<folder>` also writes screenshots.
 */
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { openApp, PHONE, DESKTOP } from './harness.mjs';

const SHOTS = process.env.SHOTS || '';
const ONLY = process.env.ONLY || ''; // "1" or "2" to run one part
const results = [];
const check = (name, pass, detail = '') => {
  results.push(pass);
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
};
const shot = async (page, name) => {
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
};

// ------------------------------------------------------------ page readers

const PROMPT_WORDS = /new version|update available|did not finish|updating rcg work/i;

/** The update prompts on screen right now (their text). */
const prompts = (page) =>
  page.evaluate((source) => {
    const words = new RegExp(source, 'i');
    return [...document.querySelectorAll('[data-sonner-toast]')]
      .filter((t) => t.getAttribute('data-removed') !== 'true')
      .map((t) => (t.innerText || '').replace(/\s+/g, ' ').trim())
      .filter((t) => words.test(t));
  }, PROMPT_WORDS.source);

const allToasts = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('[data-sonner-toast]')]
      .filter((t) => t.getAttribute('data-removed') !== 'true')
      .map((t) => (t.innerText || '').replace(/\s+/g, ' ').trim()),
  );

/** The Settings card's row: phase, version, text, and the button in it. */
const row = (page) =>
  page.evaluate(() => {
    const el = document.querySelector('[data-testid="app-update-row"]');
    if (!el) return null;
    const button = el.querySelector('button');
    const box = button?.getBoundingClientRect();
    return {
      phase: el.getAttribute('data-update-phase'),
      version: el.getAttribute('data-current-version'),
      text: (el.innerText || '').replace(/\s+/g, ' ').trim(),
      button: button ? (button.innerText || '').trim() : null,
      buttonHeight: box ? Math.round(box.height) : 0,
      buttonDisabled: button ? button.disabled : null,
    };
  });

const waitFor = async (page, read, ok, ms = 8000, step = 150) => {
  const until = Date.now() + ms;
  let value = await read();
  while (!ok(value) && Date.now() < until) {
    await page.waitForTimeout(step);
    value = await read();
  }
  return value;
};

/** The app coming back to the front: both events a real resume fires. */
const comeBack = (page) =>
  page.evaluate(() => {
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
    window.dispatchEvent(new Event('focus'));
  });

/** The app going to the background, and coming back from it. */
const setVisibility = (page, value) =>
  page.evaluate((v) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v });
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
    if (v === 'visible') window.dispatchEvent(new Event('focus'));
  }, value);

/** Moves to another screen the way the app's own links do (no page load). */
const goInApp = (page, to) =>
  page.evaluate((target) => {
    window.history.pushState({}, '', target);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, to);

/**
 * Scrolls the Settings card's row to the middle of the screen and waits until
 * it stays there (the page resets its scroll once as it finishes loading).
 */
async function scrollRowIntoView(page) {
  let steady = 0;
  for (let i = 0; i < 12 && steady < 2; i++) {
    const inView = await page.evaluate(() => {
      const el = document.querySelector('[data-testid="app-update-row"]');
      if (!el) return false;
      const r = el.getBoundingClientRect();
      const ok = r.top >= 0 && r.bottom <= window.innerHeight;
      if (!ok) el.scrollIntoView({ block: 'center' });
      return ok;
    });
    steady = inView ? steady + 1 : 0;
    await page.waitForTimeout(250);
  }
}
const scrollToTop = (page) => page.evaluate(() => window.scrollTo(0, 0));

/** Counts real page loads (a move between screens inside the app is not one). */
function countLoads(page) {
  const state = { loads: 0 };
  page.on('domcontentloaded', () => {
    state.loads += 1;
  });
  return state;
}

/** The button inside the prompt. */
const promptButton = (page) =>
  page.locator('[data-sonner-toast]').filter({ hasText: PROMPT_WORDS }).locator('button[data-action]').first();

/** What the page shows after a screen's file failed to load. */
const missingScreen = (page) =>
  page
    .evaluate(() => {
      const card = document.querySelector('[data-testid="missing-file-screen"]');
      const button = card?.querySelector('button');
      const box = button?.getBoundingClientRect();
      const text = (document.body.innerText || '').replace(/\s+/g, ' ');
      return {
        card: !!card,
        loading: !!document.querySelector('[data-testid="missing-file-reloading"]'),
        oldError: /something went wrong/i.test(text),
        tryAgain: [...document.querySelectorAll('button')].some((b) => /^try again$/i.test((b.innerText || '').trim())),
        button: button ? (button.innerText || '').trim() : null,
        buttonHeight: box ? Math.round(box.height) : 0,
        text: card ? (card.innerText || '').replace(/\s+/g, ' ').trim() : '',
      };
    })
    .catch(() => ({ card: false, loading: true })); // the page is between loads

/** Answers "Not found" for one of the app's files while `state.on` (then `once` switches it off). */
function missingFile(pattern, { once = false } = {}) {
  const state = { on: false, hits: 0 };
  return {
    state,
    prepare: async (context) => {
      await context.route(pattern, (route) => {
        if (!state.on) return route.continue();
        state.hits += 1;
        if (once) state.on = false;
        return route.fulfill({ status: 404, contentType: 'text/plain', body: 'Not found' });
      });
    },
  };
}

const onScreen = (page, pathname, words) =>
  page
    .evaluate(
      ([p, w]) => location.pathname === p && new RegExp(w, 'i').test(document.body.innerText || '') && !document.querySelector('[data-testid="missing-file-screen"]'),
      [pathname, words],
    )
    .catch(() => false);

// -------------------------------------------------- part 1: faked version

/** Answers /version.json from `server`; `mode` 'offline' fails the request. */
function fakeVersion(server) {
  return async (context) => {
    await context.clock.install();
    await context.route(/\/version\.json(\?.*)?$/, (route) => {
      server.asked += 1;
      if (server.mode === 'offline') return route.abort();
      if (!server.version) return route.fulfill({ status: 404, body: 'not found' });
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ version: server.version, buildTime: new Date().toISOString() }),
      });
    });
  };
}

const NEWER = '2099.01.01 (build 000001)';

async function partOne() {
  console.log('\n== Part 1: the screens (dev server, faked version file) ==');

  // ---- admin, phone, Settings
  {
    const server = { version: null, asked: 0, mode: 'ok' };
    const app = await openApp({ role: 'admin', device: PHONE, path: '/settings', prepare: fakeVersion(server) });
    const { page } = app;
    await page.waitForSelector('[data-testid="app-update-row"]', { timeout: 30000 });
    const start = await row(page);
    const current = start.version;
    check('Settings shows the version this device is on', !!current && start.text.includes(current), start.text);

    // Same version on the server.
    server.version = current;
    await scrollRowIntoView(page);
    await page.getByRole('button', { name: /check for updates/i }).click();
    let r = await waitFor(page, () => row(page), (v) => v.phase === 'current');
    check('same version on the server: the card says latest version', r.phase === 'current' && /latest version/i.test(r.text), r.text);
    check('... and the button is Check for updates again', r.button === 'Check for updates' && r.buttonDisabled === false, r.button);
    check('... with no update prompt and no other notice', (await allToasts(page)).length === 0, JSON.stringify(await allToasts(page)));
    check('the button is a full-size target', r.buttonHeight >= 44, `${r.buttonHeight}px`);

    // The check cannot reach the server.
    server.mode = 'offline';
    await page.getByRole('button', { name: /check for updates/i }).click();
    r = await waitFor(page, () => row(page), (v) => v.phase === 'check-failed');
    check('no connection: the card says it could not check', r.phase === 'check-failed' && /couldn't check/i.test(r.text), r.text);
    check('... and offers Check for updates again', r.button === 'Check for updates' && r.buttonDisabled === false, r.button);
    server.mode = 'ok';

    // A different version on the server.
    server.version = NEWER;
    await page.getByRole('button', { name: /check for updates/i }).click();
    r = await waitFor(page, () => row(page), (v) => v.phase === 'available');
    check('new version on the server: the card says a new version is ready', r.phase === 'available' && /new version is ready/i.test(r.text), r.text);
    check('... names both versions', r.text.includes(NEWER) && r.text.includes(current), r.text);
    check('... and its button is Update now, full size', r.button === 'Update now' && r.buttonHeight >= 44, `${r.button} ${r.buttonHeight}px`);
    await page.waitForTimeout(1200);
    check('no floating prompt while the card button is on screen', (await prompts(page)).length === 0, JSON.stringify(await prompts(page)));
    check('admin sees the deploy status box', (await page.locator('[data-testid="deploy-status"]').count()) === 1);
    await shot(page, 'update-card-phone');

    // Scroll the card away: now the prompt carries the button.
    await scrollToTop(page);
    let p = await waitFor(page, () => prompts(page), (v) => v.length > 0, 5000);
    check('scrolled away from the card: one prompt appears', p.length === 1 && /new version is ready/i.test(p[0]), JSON.stringify(p));
    const box = await promptButton(page).boundingBox();
    check('the prompt button says Update and is a real-size target', (await promptButton(page).innerText()) === 'Update' && !!box && box.height >= 40, box ? `${Math.round(box.height)}px` : 'none');
    await shot(page, 'update-prompt-phone');

    // Coming back to the app again and again never adds a second one.
    let most = 0;
    for (let i = 0; i < 4; i++) {
      await page.clock.fastForward(61_000);
      await comeBack(page);
      await page.waitForTimeout(400);
      most = Math.max(most, (await prompts(page)).length);
    }
    check('coming back to the app four times: still one prompt', most === 1, `most at once: ${most}`);

    // Later.
    await page.locator('[data-sonner-toast]').filter({ hasText: PROMPT_WORDS }).locator('[data-close-button]').click();
    p = await waitFor(page, () => prompts(page), (v) => v.length === 0, 3000);
    check('closing the prompt removes it', p.length === 0, JSON.stringify(p));
    await page.clock.fastForward(5 * 60_000);
    await comeBack(page);
    await page.waitForTimeout(800);
    check('... it stays away on the next return to the app', (await prompts(page)).length === 0);
    await page.clock.fastForward(61 * 60_000);
    await comeBack(page);
    p = await waitFor(page, () => prompts(page), (v) => v.length > 0, 5000);
    check('... and comes back after an hour', p.length === 1, JSON.stringify(p));

    // Back at the card the prompt steps aside again.
    await scrollRowIntoView(page);
    p = await waitFor(page, () => prompts(page), (v) => v.length === 0, 3000);
    check('back at the card: the prompt steps aside', p.length === 0, JSON.stringify(p));

    // Update now, tapped twice.
    const loads = countLoads(page);
    const tapped = Date.now();
    await page.getByRole('button', { name: 'Update now' }).dblclick();
    r = await row(page).catch(() => null);
    check('Update now shows Updating at once', !r || (r.phase === 'updating' && r.buttonDisabled === true), r ? `${r.phase} ${r.button}` : 'already reloading');
    await waitFor(page, async () => loads.loads, (v) => v >= 1, 8000);
    const took = Date.now() - tapped;
    await page.waitForTimeout(1500);
    check('Update now reloads the app', loads.loads >= 1, `${took}ms`);
    check('a double tap reloads once', loads.loads === 1, `${loads.loads} reloads`);

    // The dev server cannot change its version, so the app comes back on the
    // same one: exactly the "update did not finish" case.
    await page.waitForSelector('[data-testid="app-update-row"]', { timeout: 30000 });
    await page.clock.fastForward(1000);
    p = await waitFor(page, () => prompts(page), (v) => v.length > 0, 8000);
    check('came back on the same version: it says the update did not finish', p.length === 1 && /did not finish/i.test(p[0]), JSON.stringify(p));
    check('... and offers Try again', (await promptButton(page).innerText().catch(() => '')) === 'Try again');
    await scrollRowIntoView(page);
    r = await waitFor(page, () => row(page), (v) => v && v.button === 'Try again', 5000);
    check('... the card says the same', !!r && /did not finish/i.test(r.text) && r.button === 'Try again', r?.text);
    await shot(page, 'update-did-not-finish-phone');
    await app.close();
  }

  // ---- a browser that never answers the clean-up calls
  {
    const server = { version: NEWER, asked: 0, mode: 'ok' };
    const app = await openApp({
      role: 'admin',
      device: PHONE,
      path: '/',
      prepare: async (context) => {
        await fakeVersion(server)(context);
        await context.addInitScript(() => {
          const never = () => new Promise(() => {});
          try {
            Object.defineProperty(window.caches, 'keys', { configurable: true, value: never });
          } catch {
            // no Cache Storage here
          }
          try {
            Object.defineProperty(navigator.serviceWorker, 'getRegistrations', { configurable: true, value: never });
          } catch {
            // no service workers here
          }
        });
      },
    });
    const { page } = app;
    await page.waitForLoadState('domcontentloaded');
    await page.waitForTimeout(1500);
    await page.clock.fastForward(4500);
    const p = await waitFor(page, () => prompts(page), (v) => v.length > 0, 8000);
    check('the prompt appears by itself after the app opens', p.length === 1, JSON.stringify(p));
    const loads = countLoads(page);
    const tapped = Date.now();
    await promptButton(page).click();
    const during = await waitFor(page, () => prompts(page).catch(() => []), (v) => v.some((t) => /updating rcg work/i.test(t)), 1500);
    check('tapping Update turns the prompt into Updating', during.some((t) => /updating rcg work/i.test(t)), JSON.stringify(during));
    // Each clean-up step gives up after 2.5 seconds; the fake clock has to be moved for them.
    for (let i = 0; i < 12 && loads.loads === 0; i++) {
      await page.clock.fastForward(1000).catch(() => {});
      await page.waitForTimeout(150);
    }
    check('a browser that never answers still gets reloaded', loads.loads === 1, `${loads.loads} reloads, ${Date.now() - tapped}ms`);
    await app.close();
  }

  // ---- the prompt keeps out of the way of work in progress
  {
    const server = { version: NEWER, asked: 0, mode: 'ok' };
    const app = await openApp({ role: 'admin', device: PHONE, path: '/', prepare: fakeVersion(server) });
    const { page } = app;
    await page.waitForTimeout(1500);
    await page.getByRole('button', { name: 'Open menu' }).first().click();
    await page.waitForTimeout(600);
    await page.clock.fastForward(4500);
    await page.waitForTimeout(1500);
    check('a menu is open: the prompt waits', (await prompts(page)).length === 0, JSON.stringify(await prompts(page)));
    await page.keyboard.press('Escape');
    let p = await waitFor(page, () => prompts(page), (v) => v.length > 0, 5000);
    check('... and shows once the menu is closed', p.length === 1, JSON.stringify(p));
    await app.close();
  }
  {
    const server = { version: NEWER, asked: 0, mode: 'ok' };
    const app = await openApp({ role: 'admin', device: PHONE, path: '/settings', prepare: fakeVersion(server) });
    const { page } = app;
    await page.waitForSelector('[data-testid="app-update-row"]', { timeout: 30000 });
    await scrollToTop(page);
    let p = await waitFor(page, () => prompts(page), (v) => v.length > 0, 5000);
    check('nothing in progress: the prompt is showing', p.length === 1, JSON.stringify(p));
    // No click first: the very first keystroke is what tells the app the
    // screen is being edited, and it must not cost that keystroke.
    const field = page.locator('#phone');
    await field.focus();
    await page.keyboard.type('513');
    const typed = await field.inputValue();
    check('the first character typed on a screen is kept', typed === '513', `value "${typed}"`);
    p = await waitFor(page, () => prompts(page), (v) => v.length === 0, 3000);
    check('something typed on the screen: the prompt steps back', p.length === 0, JSON.stringify(p));
    await goInApp(page, '/');
    p = await waitFor(page, () => prompts(page), (v) => v.length > 0, 5000);
    check('... and returns on the next screen', p.length === 1, JSON.stringify(p));
    await app.close();
  }

  // ---- a screen's file cannot be loaded (a newer build was published and this
  //      page is the old one: "Importing a module script failed" on an iPhone)
  const guide = /\/src\/pages\/KPIGuide\.tsx/;
  const openWith = async ({ role = 'admin', device = PHONE, startPath = '/', file, once = false }) => {
    const server = { version: null, asked: 0, mode: 'ok' }; // the page knows of no newer version
    const gone = missingFile(file, { once });
    const app = await openApp({
      role,
      device,
      path: startPath,
      prepare: async (context) => {
        await fakeVersion(server)(context);
        await gone.prepare(context);
      },
    });
    await app.page.waitForFunction(() => (document.querySelector('#root')?.children.length || 0) > 0, null, { timeout: 30000 });
    await app.page.waitForTimeout(1500);
    return { ...app, gone, server };
  };

  for (const [device, where] of [
    [PHONE, 'phone'],
    [DESKTOP, 'desktop'],
  ]) {
    // The file stays missing: one reload by itself, then a plain screen with a button.
    const app = await openWith({ device, file: guide });
    const { page, gone } = app;
    await page.keyboard.press('Shift'); // someone is using the app
    const loads = countLoads(page);
    gone.state.on = true;
    await goInApp(page, '/kpi-guide');
    await waitFor(page, () => missingScreen(page), (v) => v.card && !v.loading, 20000, 200);
    await page.waitForTimeout(800);
    const seen = await missingScreen(page);
    check(`admin, ${where}: a screen's file cannot be loaded: the app loads again by itself, once`, loads.loads === 1, `reloads ${loads.loads}, file asked for ${gone.state.hits} times`);
    check(
      `... still missing: a plain "did not load" screen with a Reload button (no dead "Try Again")`,
      seen.card && !seen.oldError && !seen.tryAgain && seen.button === 'Reload',
      seen.text || JSON.stringify(seen),
    );
    check('... the button is at least 44px tall', seen.buttonHeight >= 44, `${seen.buttonHeight}px`);
    await shot(page, `missing-file-${where}`);
    gone.state.on = false;
    await page.getByTestId('missing-file-screen').getByRole('button', { name: 'Reload' }).click();
    await waitFor(page, async () => loads.loads, (v) => v >= 2, 15000);
    const landed = await waitFor(page, () => onScreen(page, '/kpi-guide', 'total measures'), (v) => v, 25000, 300);
    check('... Reload loads the page again and opens the screen that was asked for', landed && loads.loads === 2, `reloads ${loads.loads}`);
    await app.close();
  }

  {
    // The file is missing once (the usual case: the page that comes back is the new one).
    const app = await openWith({ file: guide, once: true });
    const { page, gone } = app;
    await page.keyboard.press('Shift');
    const loads = countLoads(page);
    gone.state.on = true;
    await goInApp(page, '/kpi-guide');
    const landed = await waitFor(page, () => onScreen(page, '/kpi-guide', 'total measures'), (v) => v, 25000, 300);
    const after = await missingScreen(page);
    check('admin, phone: missing once: the screen opens after one reload, with no tap', landed && loads.loads === 1 && !after.card && !after.oldError, `reloads ${loads.loads}`);
    await app.close();
  }

  {
    // When the app must NOT load the page again by itself.
    const failNow = (page) => page.evaluate(() => window.dispatchEvent(new Event('vite:preloadError', { cancelable: true }))).catch(() => {});
    const app = await openWith({ startPath: '/settings', file: guide });
    const { page } = app;
    await page.waitForSelector('#phone', { timeout: 30000 });
    const loads = countLoads(page);
    await page.locator('#phone').click();
    await page.locator('#phone').pressSequentially('513');
    await failNow(page);
    await page.waitForTimeout(1200);
    check('text typed on the screen: a failed file does not reload the page', loads.loads === 0, `reloads ${loads.loads}`);
    const kept = await page.locator('#phone').inputValue().catch(() => '');
    check('... and what was typed is still there', kept === '513', `value "${kept}"`);

    await goInApp(page, '/');
    await page.waitForTimeout(600);
    await page.evaluate(() => Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false }));
    await failNow(page);
    await page.waitForTimeout(1200);
    check('no signal: a failed file does not reload the page (it might not come back)', loads.loads === 0, `reloads ${loads.loads}`);

    await page.evaluate(() => Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true }));
    await failNow(page);
    await waitFor(page, async () => loads.loads, (v) => v >= 1, 8000);
    check('nothing typed, signal back: the page loads again, once', loads.loads === 1, `reloads ${loads.loads}`);
    await page.waitForTimeout(1500);
    await failNow(page);
    await page.waitForTimeout(1500);
    check('... and not a second time straight after', loads.loads === 1, `reloads ${loads.loads}`);
    await app.close();
  }

  {
    // Field worker on a phone, tapping a tab whose file is missing once.
    const app = await openWith({ role: 'field', file: /\/src\/pages\/MyProjects\.tsx/, once: true });
    const { page, gone } = app;
    await page.keyboard.press('Shift');
    const loads = countLoads(page);
    gone.state.on = true;
    const tab = page.locator('a[href="/my-projects"]').first();
    if (await tab.count()) await tab.click();
    else await goInApp(page, '/my-projects');
    await waitFor(page, async () => loads.loads, (v) => v >= 1, 15000);
    const landed = await waitFor(
      page,
      () => page.evaluate(() => location.pathname === '/my-projects' && (document.querySelector('#root')?.innerText || '').length > 40 && !/something went wrong|did not load/i.test(document.body.innerText || '')).catch(() => false),
      (v) => v,
      25000,
      300,
    );
    check('field worker, phone: a tab whose file is missing opens after one reload, with no tap', landed && loads.loads === 1 && gone.state.hits === 1, `reloads ${loads.loads}`);
    await shot(page, 'missing-file-field');
    await app.close();
  }

  // ---- field worker, phone
  {
    const server = { version: NEWER, asked: 0, mode: 'ok' };
    const app = await openApp({
      role: 'field',
      device: PHONE,
      path: '/',
      dbOptions: { flags: { field_worker_v2: true } },
      prepare: fakeVersion(server),
    });
    const { page } = app;
    await page.waitForTimeout(1500);
    check('field worker: nothing shows before the first check', (await prompts(page)).length === 0);
    await page.clock.fastForward(4500);
    const p = await waitFor(page, () => prompts(page), (v) => v.length > 0, 8000);
    check('field worker: one prompt after the app opens', p.length === 1 && /new version is ready/i.test(p[0]), JSON.stringify(p));
    await shot(page, 'update-prompt-field-phone');
    const loads = countLoads(page);
    await promptButton(page).click();
    await waitFor(page, async () => loads.loads, (v) => v >= 1, 8000);
    check('field worker: Update reloads the app once', loads.loads === 1, `${loads.loads} reloads`);
    await app.close();
  }
  {
    const server = { version: NEWER, asked: 0, mode: 'ok' };
    const app = await openApp({
      role: 'field',
      device: PHONE,
      path: '/settings',
      dbOptions: { flags: { field_worker_v2: true } },
      prepare: fakeVersion(server),
    });
    const { page } = app;
    await page.waitForSelector('[data-testid="app-update-row"]', { timeout: 30000 });
    await scrollRowIntoView(page);
    const r = await waitFor(page, () => row(page), (v) => v.phase === 'available');
    check('field worker Settings: already says a new version is ready, without a tap', r.phase === 'available' && r.button === 'Update now', r.text);
    check('field worker Settings: no deploy status box', (await page.locator('[data-testid="deploy-status"]').count()) === 0);
    await app.close();
  }

  // ---- admin, desktop
  {
    const server = { version: NEWER, asked: 0, mode: 'ok' };
    const app = await openApp({ role: 'admin', device: DESKTOP, path: '/', prepare: fakeVersion(server) });
    const { page } = app;
    await page.waitForTimeout(1500);
    await page.clock.fastForward(4500);
    const p = await waitFor(page, () => prompts(page), (v) => v.length > 0, 8000);
    check('desktop: one prompt after the app opens', p.length === 1, JSON.stringify(p));
    await shot(page, 'update-prompt-desktop');
    const loads = countLoads(page);
    await promptButton(page).click();
    await waitFor(page, async () => loads.loads, (v) => v >= 1, 8000);
    check('desktop: Update reloads the app once', loads.loads === 1, `${loads.loads} reloads`);
    await app.close();
  }
  {
    const server = { version: NEWER, asked: 0, mode: 'ok' };
    const app = await openApp({ role: 'admin', device: DESKTOP, path: '/settings', prepare: fakeVersion(server) });
    const { page } = app;
    await page.waitForSelector('[data-testid="app-update-row"]', { timeout: 30000 });
    await scrollRowIntoView(page);
    const r = await waitFor(page, () => row(page), (v) => v.phase === 'available');
    await page.waitForTimeout(800);
    check('desktop Settings: the card carries the button, no prompt', r.button === 'Update now' && (await prompts(page)).length === 0, r.text);
    await shot(page, 'update-card-desktop');
    await app.close();
  }
}

// ------------------------------------------- part 2: real service workers

const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
};

/** Serves one of several build folders; `publish(i)` switches which one. */
async function startSite(dirs, port = Number(process.env.UPDATE_PORT || 5330)) {
  let root = dirs[0];
  let holdWorker = false;
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    if (holdWorker && url.pathname === '/sw.js') {
      res.writeHead(503);
      return res.end('busy');
    }
    let file = path.join(root, decodeURIComponent(url.pathname));
    if (!file.startsWith(root)) {
      res.writeHead(403);
      return res.end();
    }
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      if (path.extname(url.pathname)) {
        res.writeHead(404);
        return res.end('not found');
      }
      file = path.join(root, 'index.html');
    }
    res.writeHead(200, {
      'content-type': TYPES[path.extname(file)] || 'application/octet-stream',
      'cache-control': url.pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${port}`,
    publish: (i) => {
      root = dirs[i];
    },
    /** While held, a phone cannot download the new version in the background. */
    holdWorkerFile: (on) => {
      holdWorker = on;
    },
    close: () => server.close(),
  };
}

const versionOf = (dir) => JSON.parse(fs.readFileSync(path.join(dir, 'version.json'), 'utf8')).version;
/** The main script file a build's page loads; it differs from build to build. */
const bundleOf = (dir) => (fs.readFileSync(path.join(dir, 'index.html'), 'utf8').match(/assets\/index-[\w-]+\.js/) || [''])[0];

const worker = (page) =>
  page.evaluate(async () => {
    const r = await navigator.serviceWorker.getRegistration();
    return {
      controlled: !!navigator.serviceWorker.controller,
      active: r?.active?.state || null,
      waiting: r?.waiting?.state || null,
      installing: r?.installing?.state || null,
    };
  });

/** Taps whichever update button the prompt carries. False when none could be tapped. */
async function tapPromptUpdate(page) {
  for (const name of [/^update$/i, /^try again$/i, /^reload now$/i, /^update now$/i]) {
    const button = page.locator('[data-sonner-toast]').getByRole('button', { name }).first();
    if (await button.count()) {
      try {
        await button.click({ timeout: 3000 });
        return true;
      } catch {
        // covered by another notice; try the next
      }
    }
  }
  return false;
}

/**
 * Each case gets its own browser, starts on build A and has build B published
 * under it. After the service worker has changed hands, this test tool can no
 * longer start a page load itself (its request interception stalls; a browser
 * without interception has no such trouble), so nothing here navigates after
 * an update: the app's own reload is watched, and the build that is running is
 * read from the page.
 */
async function partTwo(dirs) {
  const versions = dirs.map(versionOf);
  const bundles = dirs.map(bundleOf);
  console.log(`\n== Part 2: real service workers ==\n   build A ${versions[0]}\n   build B ${versions[1]}`);
  if (versions[0] === versions[1] || !bundles[0] || bundles[0] === bundles[1]) {
    check('the two builds are different', false, 'see the header of this file');
    return;
  }
  const site = await startSite(dirs);

  const start = async ({ startPath = '/', role = 'admin' } = {}) => {
    site.publish(0);
    const app = await openApp({
      role,
      device: PHONE,
      path: startPath,
      baseUrl: site.url,
      serviceWorkers: 'allow',
      // A clock that can be moved, for "away for three minutes". Time still runs.
      prepare: (context) => context.clock.install(),
    });
    const { page } = app;
    // First visit installs the worker; a second load puts the page under it.
    await waitFor(page, () => worker(page).catch(() => ({})), (w) => w.active === 'activated' && !w.installing && !w.waiting, 60000, 400);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitFor(page, () => worker(page).catch(() => ({})), (w) => w.controlled, 15000, 250);
    await page.waitForTimeout(1500);
    return app;
  };

  /** 0 for build A, 1 for build B, -1 if it cannot be told. */
  const running = (page) =>
    page
      .evaluate(() => [...document.scripts].map((el) => el.src).find((src) => /assets\/index-/.test(src)) || '')
      .then((src) => bundles.findIndex((b) => src.endsWith(b)))
      .catch(() => -1);

  /** Waits for the app's own reload, then for the page to be up again. */
  const afterReload = async (page, loads, ms = 20000) => {
    await waitFor(page, async () => loads.loads, (v) => v >= 1, ms);
    await page.waitForFunction(() => (document.querySelector('#root')?.children.length || 0) > 0, null, { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(1500);
  };

  /** Someone is using the app (a key press): it must not switch under them. */
  const useTheApp = (page) => page.keyboard.press('Shift');

  /** Waits until build B is downloaded, then a few seconds more, and reports. */
  const stayedPut = async (page, loads) => {
    await waitFor(page, () => worker(page).catch(() => ({})), (w) => w.waiting === 'installed', 20000, 300);
    await page.waitForTimeout(4000);
    return { reloads: loads.loads, prompts: await prompts(page).catch(() => []), build: await running(page) };
  };

  const tapAndLand = async (page) => {
    const loads = countLoads(page);
    const ok = await tapPromptUpdate(page);
    await afterReload(page, loads);
    return ok && loads.loads >= 1 && (await running(page)) === 1;
  };

  /** Runs one case in its own browser; a crash or a stall is a failed check, not a dead run. */
  const scenario = async (name, options, body) => {
    let app;
    try {
      app = await start(options);
      await Promise.race([
        body(app.page, app),
        new Promise((_, reject) => setTimeout(() => reject(new Error('took longer than 100 seconds')), 100000)),
      ]);
    } catch (error) {
      check(name, false, `stopped: ${String(error.message || error).split('\n')[0]}`);
    } finally {
      await app?.close().catch(() => {});
    }
  };

  // ---- 1. using the app when a publish lands
  await scenario('after a publish, coming back to the app shows one prompt', {}, async (page) => {
    check('starts on build A, under its service worker', (await running(page)) === 0 && (await worker(page)).controlled);
    await useTheApp(page);
    site.publish(1);
    await comeBack(page);
    const first = await waitFor(page, () => prompts(page), (v) => v.length > 0, 20000, 250);
    let most = first.length;
    for (let i = 0; i < 12; i++) {
      await page.waitForTimeout(400);
      most = Math.max(most, (await prompts(page)).length);
    }
    check('after a publish, coming back to the app shows one prompt', first.length === 1 && most === 1, `most at once: ${most}`);
    await shot(page, 'sw-prompt');
    const loads = countLoads(page);
    const tapped = Date.now();
    const ok = await tapPromptUpdate(page);
    await waitFor(page, async () => loads.loads, (v) => v >= 1, 20000);
    const took = Date.now() - tapped;
    await afterReload(page, loads);
    const confirmation = (await allToasts(page).catch(() => [])).some((t) => /up to date/i.test(t));
    check('Update lands on the new build', ok && (await running(page)) === 1, `${took}ms from tap to reload`);
    check('... confirms it once it is done', confirmation);
    check('... under the new service worker, with no prompt left', (await worker(page)).controlled && (await prompts(page)).length === 0, JSON.stringify(await prompts(page)));
  });

  // ---- 2. Settings: Check for updates, then the card's own button
  await scenario('Check for updates after a publish', { startPath: '/settings' }, async (page) => {
    await page.waitForSelector('#app-updates', { timeout: 30000 });
    await useTheApp(page);
    site.publish(1);
    await page.evaluate(() => document.querySelector('#app-updates')?.scrollIntoView({ block: 'center' }));
    await scrollRowIntoView(page); // (the flow before this change has no such row; then this does nothing)
    await page.getByRole('button', { name: /check for updates/i }).click();
    let most = 0;
    for (let i = 0; i < 14; i++) {
      await page.waitForTimeout(400);
      most = Math.max(most, (await prompts(page)).length);
    }
    const r = await row(page);
    check('Check for updates after a publish: the card itself says a new version is ready', !!r && r.phase === 'available', r ? r.text : 'the card says nothing');
    check('... with no floating prompt on top of it', most === 0, `most at once: ${most}`);
    await shot(page, 'sw-settings-check');
    const loads = countLoads(page);
    const tapped = Date.now();
    let ok = true;
    try {
      await page.locator('#app-updates').getByRole('button', { name: /^update now$/i }).click({ timeout: 3000 });
    } catch {
      ok = await tapPromptUpdate(page);
    }
    await waitFor(page, async () => loads.loads, (v) => v >= 1, 20000);
    const took = Date.now() - tapped;
    await afterReload(page, loads);
    check('the update button lands on the new build', ok && (await running(page)) === 1, `${took}ms from tap to reload`);
  });

  // ---- 3. the downloaded version never takes over
  await scenario('the new version never takes over', {}, async (page) => {
    await useTheApp(page);
    site.publish(1);
    await comeBack(page);
    await waitFor(page, () => prompts(page), (v) => v.length > 0, 20000, 250);
    await waitFor(page, () => worker(page).catch(() => ({})), (w) => w.waiting === 'installed', 20000, 300);
    // The old version holding the new one back (it does while requests are in
    // flight) looks like this from the page: the message is sent, nothing happens.
    await page.evaluate(() => {
      ServiceWorker.prototype.postMessage = function () {};
    });
    const loads = countLoads(page);
    const tapped = Date.now();
    const ok = await tapPromptUpdate(page);
    await waitFor(page, async () => loads.loads, (v) => v >= 1, 20000);
    const took = Date.now() - tapped;
    await afterReload(page, loads);
    check('the new version never takes over: Update still lands on it', ok && loads.loads >= 1 && (await running(page)) === 1, `${loads.loads ? `${took}ms from tap to reload` : 'no reload'}`);
  });

  // ---- 4. nothing answers: no hand-over, no clean-up
  await scenario('nothing answers', {}, async (page) => {
    await useTheApp(page);
    site.publish(1);
    await comeBack(page);
    await waitFor(page, () => prompts(page), (v) => v.length > 0, 20000, 250);
    await page.evaluate(() => {
      const never = () => new Promise(() => {});
      ServiceWorker.prototype.postMessage = function () {};
      Object.defineProperty(window.caches, 'keys', { configurable: true, value: never });
      Object.defineProperty(navigator.serviceWorker, 'getRegistrations', { configurable: true, value: never });
    });
    const loads = countLoads(page);
    const tapped = Date.now();
    const ok = await tapPromptUpdate(page);
    await waitFor(page, async () => loads.loads, (v) => v >= 1, 25000);
    check('nothing answers: the tap still ends in a reload', ok && loads.loads >= 1, `${Date.now() - tapped}ms`);
    // Nothing could be cleared, so the old build is back. The app must say so.
    const p = await waitFor(page, () => prompts(page).catch(() => []), (v) => v.some((t) => /did not finish/i.test(t)), 15000, 300);
    check('... and the app says the update did not finish', p.some((t) => /did not finish/i.test(t)), JSON.stringify(p));
    await shot(page, 'sw-did-not-finish');
    check('... and Try again lands on the new build', await tapAndLand(page));
  });

  // ------------------------------------------------ switching by itself

  /** Use the app, leave it for `awayMs`, publish build B while away, come back. */
  const leaveAndReturn = async (page, { awayMs, whileUsing } = {}) => {
    await useTheApp(page);
    if (whileUsing) await whileUsing();
    await setVisibility(page, 'hidden');
    await page.clock.fastForward(awayMs);
    site.publish(1);
    const loads = countLoads(page);
    await setVisibility(page, 'visible');
    return loads;
  };

  // ---- 5. reopened after a few minutes away: no tap needed
  await scenario('reopened after three minutes away', {}, async (page) => {
    const loads = await leaveAndReturn(page, { awayMs: 3 * 60_000 });
    const started = Date.now();
    await waitFor(page, async () => loads.loads, (v) => v >= 1, 25000);
    const took = Date.now() - started;
    await afterReload(page, loads);
    const confirmation = (await allToasts(page).catch(() => [])).some((t) => /up to date/i.test(t));
    check('reopened after three minutes away: it switches by itself', loads.loads >= 1 && (await running(page)) === 1, `${loads.loads ? `${took}ms after coming back` : 'no reload'}, no tap`);
    check('... and says so once', confirmation);
    check('... with no prompt left', (await prompts(page)).length === 0);
  });

  // ---- 6. a short glance away is not a reopen
  await scenario('back after twenty seconds', {}, async (page) => {
    const seen = await stayedPut(page, await leaveAndReturn(page, { awayMs: 20_000 }));
    check('back after twenty seconds: no reload, one prompt', seen.reloads === 0 && seen.build === 0 && seen.prompts.length === 1, `reloads ${seen.reloads}, prompts ${seen.prompts.length}`);
    check('... and Update then lands on the new build', await tapAndLand(page));
  });

  // ---- 7. something typed on the screen
  await scenario('text typed on the screen', { startPath: '/settings' }, async (page) => {
    const loads = await leaveAndReturn(page, {
      awayMs: 3 * 60_000,
      whileUsing: async () => {
        const field = page.locator('input[type="text"], input:not([type])').first();
        await field.click();
        await field.pressSequentially('Sam');
      },
    });
    const seen = await stayedPut(page, loads);
    check('text typed on the screen: never reloads by itself', seen.reloads === 0 && seen.build === 0, `reloads ${seen.reloads}`);
    check('... and no prompt is put over it', seen.prompts.length === 0, JSON.stringify(seen.prompts));
    await goInApp(page, '/');
    const p = await waitFor(page, () => prompts(page), (v) => v.length > 0, 8000, 300);
    check('... the prompt shows on the next screen', p.length === 1, JSON.stringify(p));
    check('... and Update then lands on the new build', await tapAndLand(page));
  });

  // ---- 8. a menu or sheet open
  await scenario('a menu open', {}, async (page) => {
    const loads = await leaveAndReturn(page, {
      awayMs: 3 * 60_000,
      whileUsing: async () => {
        await page.getByRole('button', { name: 'Open menu' }).first().click();
        await page.waitForTimeout(500);
      },
    });
    const seen = await stayedPut(page, loads);
    check('a menu open: never reloads by itself, and no prompt over it', seen.reloads === 0 && seen.build === 0 && seen.prompts.length === 0, `reloads ${seen.reloads}, prompts ${seen.prompts.length}`);
    await page.keyboard.press('Escape');
    const p = await waitFor(page, () => prompts(page), (v) => v.length > 0, 8000, 300);
    check('... the prompt shows once the menu is closed', p.length === 1, JSON.stringify(p));
    check('... and Update then lands on the new build', await tapAndLand(page));
  });

  // ---- 9. the camera was just used (a photo is about to upload)
  await scenario('camera opened before leaving', {}, async (page) => {
    const loads = await leaveAndReturn(page, {
      awayMs: 3 * 60_000,
      whileUsing: () =>
        page.evaluate(() => {
          // What the camera hooks do: a file input that is never put in the page.
          const input = document.createElement('input');
          input.type = 'file';
          input.click();
        }),
    });
    const seen = await stayedPut(page, loads);
    check('camera opened before leaving: never reloads by itself', seen.reloads === 0 && seen.build === 0 && seen.prompts.length === 1, `reloads ${seen.reloads}, prompts ${seen.prompts.length}`);
    check('... and Update then lands on the new build', await tapAndLand(page));
  });

  // ---- 10. the app is open in a second window, with text typed there
  await scenario('open in a second window', {}, async (page, app) => {
    const second = await app.context.newPage();
    await second.goto(`${site.url}/settings`, { waitUntil: 'domcontentloaded' });
    await waitFor(second, () => worker(second).catch(() => ({})), (w) => w.controlled, 15000, 250);
    await second.waitForSelector('#app-updates', { timeout: 30000 });
    const field = second.locator('input[type="text"], input:not([type])').first();
    await field.click();
    await field.pressSequentially(' half typed');
    const typedBefore = await field.inputValue();
    const secondLoads = countLoads(second);
    const seen = await stayedPut(page, await leaveAndReturn(page, { awayMs: 3 * 60_000 }));
    check('open in a second window: it does not switch by itself', seen.reloads === 0 && secondLoads.loads === 0, `this ${seen.reloads}, other ${secondLoads.loads}`);
    // Now someone taps Update in the first window.
    const landed = await tapAndLand(page);
    await second.waitForTimeout(2500);
    const typed = await field.inputValue().catch(() => '(page gone)');
    check('... Update in one window lands it on the new build', landed);
    check('... and the other window keeps its half-typed text', secondLoads.loads === 0 && typed === typedBefore && typed.endsWith('half typed'), `reloads ${secondLoads.loads}, field "${typed}"`);
    check('... with no prompt put over it', (await prompts(second).catch(() => ['?'])).length === 0);
    await goInApp(second, '/');
    const there = await waitFor(second, () => prompts(second).catch(() => []), (v) => v.length > 0, 8000, 300);
    check('... the prompt shows there on the next screen', there.length === 1, JSON.stringify(there));
  });

  // ---- 11. opened right after a publish
  await scenario('opened right after a publish', {}, async (page) => {
    site.publish(1);
    const loads = countLoads(page);
    await page.reload({ waitUntil: 'domcontentloaded' }); // "opening the app": the old build shows first
    await waitFor(page, async () => loads.loads, (v) => v >= 2, 30000);
    await page.waitForFunction(() => (document.querySelector('#root')?.children.length || 0) > 0, null, { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(1500);
    check('opened right after a publish: it switches by itself before it is touched', loads.loads >= 2 && (await running(page)) === 1, `${loads.loads} loads, no tap`);
  });

  // ---- 12. signing out: the sign-in page takes the update
  await scenario('signed out', {}, async (page) => {
    await useTheApp(page);
    site.publish(1);
    await comeBack(page);
    await waitFor(page, () => worker(page).catch(() => ({})), (w) => w.waiting === 'installed', 20000, 300);
    let sawSignIn = false;
    page.on('framenavigated', (frame) => {
      if (frame === page.mainFrame() && frame.url().includes('/auth')) sawSignIn = true;
    });
    const loads = countLoads(page);
    await page.getByRole('button', { name: 'Open menu' }).first().click();
    await page.waitForTimeout(500);
    await page.locator('[data-sidebar="footer"] button').first().click();
    await page.getByRole('menuitem', { name: /sign out/i }).click();
    await waitFor(page, async () => loads.loads, (v) => v >= 1, 30000);
    await page.waitForFunction(() => (document.querySelector('#root')?.children.length || 0) > 0, null, { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(1500);
    // (This rig signs the fake user back in on every page load, so where the
    // app ends up afterwards says nothing. What matters: it reached the sign-in
    // page, reloaded there without a tap, and came back on the new build.)
    check('signed out: the sign-in page switches to the new build by itself', sawSignIn && loads.loads >= 1 && (await running(page)) === 1, `reached sign-in ${sawSignIn}, ${loads.loads} reload, no tap`);
  });

  // ---- 13-15. A screen's file is gone: the old build's files have left the
  //      server and are no longer in the phone's saved copy. On an iPhone this
  //      read "Importing a module script failed", with a Try Again that did nothing.
  const screenFileA = fs.readdirSync(path.join(dirs[0], 'assets')).find((f) => /^KPIGuide-.*\.js$/.test(f)) || '';
  const forgetSavedFile = (page, name) =>
    page.evaluate(async (n) => {
      let removed = 0;
      for (const key of await caches.keys()) {
        const cache = await caches.open(key);
        for (const request of await cache.keys()) {
          if (request.url.includes(n)) {
            await cache.delete(request);
            removed += 1;
          }
        }
      }
      return removed;
    }, name);
  /** Follows the page until it is on build B showing the KPI guide; notes what was on screen on the way. */
  const followToGuide = async (page, ms = 40000) => {
    const seen = { oldError: false, card: false, landed: false };
    const until = Date.now() + ms;
    while (Date.now() < until) {
      const s = await missingScreen(page);
      seen.oldError = seen.oldError || !!s.oldError;
      seen.card = seen.card || !!s.card;
      if ((await running(page)) === 1 && (await onScreen(page, '/kpi-guide', 'total measures'))) {
        seen.landed = true;
        break;
      }
      await page.waitForTimeout(300);
    }
    return seen;
  };

  await scenario("a screen's file is gone", {}, async (page) => {
    await useTheApp(page);
    site.publish(1);
    const removed = await forgetSavedFile(page, screenFileA);
    const loads = countLoads(page);
    await goInApp(page, '/kpi-guide');
    const seen = await followToGuide(page);
    check(`a screen's file is gone from the phone and the server: no dead "Something went wrong" screen`, removed >= 1 && !seen.oldError, `removed ${removed} saved file`);
    check('... the app loads again by itself and ends on the new build, on the screen that was asked for', seen.landed && loads.loads >= 1, `${loads.loads} reloads, no tap`);
  });

  await scenario("a screen's file is gone and the new version cannot be downloaded", {}, async (page) => {
    await useTheApp(page);
    site.holdWorkerFile(true);
    site.publish(1);
    await forgetSavedFile(page, screenFileA);
    const loads = countLoads(page);
    await goInApp(page, '/kpi-guide');
    await waitFor(page, () => missingScreen(page), (v) => (v.card && !v.loading) || v.oldError, 25000, 250);
    await page.waitForTimeout(1500);
    const seen = await missingScreen(page);
    check(
      '... when the new version cannot be downloaded in the background: one reload, then a plain screen with a Reload button',
      loads.loads === 1 && seen.card && !seen.oldError && !seen.tryAgain && seen.button === 'Reload' && seen.buttonHeight >= 44,
      `reloads ${loads.loads}; ${seen.text || JSON.stringify(seen)}`,
    );
    await shot(page, 'sw-missing-file');
    site.holdWorkerFile(false);
    const button = page.getByTestId('missing-file-screen').getByRole('button', { name: 'Reload' });
    const tapped = (await button.count()) > 0;
    if (tapped) await button.click();
    else await page.getByRole('button', { name: /^try again$/i }).first().click().catch(() => {});
    const after = await followToGuide(page, 30000);
    check('... Reload ends on the new build, on the screen that was asked for', tapped && after.landed, `${loads.loads} reloads`);
    site.holdWorkerFile(false);
  });
  site.holdWorkerFile(false);

  await scenario('the new version took over under an open page', {}, async (page) => {
    await useTheApp(page);
    site.publish(1);
    await comeBack(page);
    await waitFor(page, () => worker(page).catch(() => ({})), (w) => w.waiting === 'installed', 20000, 300);
    await useTheApp(page);
    const loads = countLoads(page);
    // Another window of the app takes the update: the saved files under this page are replaced.
    await page.evaluate(async () => {
      const r = await navigator.serviceWorker.getRegistration();
      r?.waiting?.postMessage({ type: 'SKIP_WAITING' });
    });
    await waitFor(page, () => worker(page).catch(() => ({})), (w) => !w.waiting && w.active === 'activated', 10000, 300);
    await page.waitForTimeout(1500);
    const kept = loads.loads === 0 && (await running(page)) === 0;
    await goInApp(page, '/kpi-guide');
    const seen = await followToGuide(page, 30000);
    check(
      'the new version took over under an open page (someone was using it): opening another screen lands on the new build, on that screen',
      kept && !seen.oldError && seen.landed,
      `page kept first: ${kept}; ${loads.loads} reload, no tap`,
    );
  });

  site.close();
}

function buildTwice() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'rcg-update-builds-'));
  const dirs = [path.join(base, 'a'), path.join(base, 'b')];
  for (const dir of dirs) {
    console.log(`building ${dir} ...`);
    execFileSync('npx', ['vite', 'build', '--outDir', dir, '--emptyOutDir'], {
      stdio: 'ignore',
      // No git: the build stamps the time, as the production build does, so the two differ.
      env: { ...process.env, GIT_DIR: path.join(base, 'no-git') },
    });
  }
  return dirs;
}

// --------------------------------------------------------------------- run

if (ONLY !== '2') await partOne();

let builds = (process.env.UPDATE_BUILDS || '').split(',').map((s) => s.trim()).filter(Boolean);
if (builds.length !== 2 && process.argv.includes('--build')) builds = buildTwice();
if (ONLY !== '1') {
  if (builds.length === 2) await partTwo(builds);
  else console.log('\n(Part 2 skipped: set UPDATE_BUILDS=<dirA>,<dirB> or pass --build)');
}

const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed} of ${results.length} checks passed`);
process.exit(failed ? 1 : 0);
