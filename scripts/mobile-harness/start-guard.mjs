/**
 * The start guard: the app's main file does not arrive, and the screen must not
 * stay blank. (index.html, CLAUDE.md Gotcha #100)
 *
 * Until the main file has run, none of the app's own code exists: no error
 * screen, no update check. A page whose main file is gone (after a publish the
 * phone's saved page can point at a file that is no longer anywhere) used to be
 * a white screen that only closing the app could clear.
 *
 * Part 1 runs against the dev server:
 *
 *   HARNESS_APP_URL=http://127.0.0.1:5225 node scripts/mobile-harness/start-guard.mjs
 *
 *  - a normal start: the guard shows nothing and removes itself
 *  - the main file fails: one reload by itself, then a screen with a Reload
 *    button (never a second reload by itself), and the tap opens the app
 *  - no signal, or a server that does not answer: no reload by itself, nothing
 *    saved is removed, the screen says so
 *  - a slow start: "Still opening" with the button after 12 seconds, which
 *    goes away by itself when the app arrives
 *  - the app stops with an error while starting: the screen, with the error
 *  - what happened is on the App Updates card in Settings afterwards
 *
 * Part 2 uses two production builds and their real service workers
 * (`UPDATE_BUILDS=/path/a,/path/b`, or `--build` to make both here):
 *
 *  - the saved page is the old one and its main file is gone from the phone
 *    and from the server: the app loads itself again and opens on the new build
 *  - a file the main file needs fails once: one reload, and the app opens
 *  - it keeps failing: one reload, then the screen; Reload opens the app
 *
 * Nothing is saved anywhere. `SHOTS=<folder>` also writes screenshots.
 */
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { openApp, PHONE } from './harness.mjs';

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
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const NOTE_KEY = 'rcg-app-start-problem';

/** What the guard and the app have on screen right now. */
const look = (page) =>
  page
    .evaluate((noteKey) => {
      const boot = document.getElementById('boot');
      const button = document.getElementById('boot-reload');
      const style = boot ? getComputedStyle(boot) : null;
      const rect = button ? button.getBoundingClientRect() : null;
      let note = null;
      try {
        note = JSON.parse(localStorage.getItem(noteKey) || 'null');
      } catch {
        note = null;
      }
      return {
        drawn: document.getElementById('root')?.children.length || 0,
        guard: !!boot,
        visible: !!style && style.opacity === '1',
        onTop: !!style && Number(style.zIndex) > 0,
        screen: boot?.getAttribute('data-boot-screen') || null,
        title: document.getElementById('boot-title')?.textContent || '',
        text: document.getElementById('boot-text')?.textContent || '',
        more: document.getElementById('boot-more')?.textContent || '',
        // The loading symbol on the start screen: the cube, and the ring that turns.
        mark: !!boot?.querySelector('#boot-mark svg path'),
        ring: (() => {
          const ring = document.getElementById('boot-ring');
          return !!ring && getComputedStyle(ring).display !== 'none' && getComputedStyle(ring).animationName !== 'none';
        })(),
        buttonHeight: rect ? Math.round(rect.height) : 0,
        buttonWidth: rect ? Math.round(rect.width) : 0,
        note,
        version: document.documentElement.dataset.appVersion || null,
        main: ([...document.scripts].map((el) => el.src).find((src) => /assets\/index-|src\/main\.tsx/.test(src)) || '').split('/').pop(),
      };
    }, NOTE_KEY)
    .catch(() => null);

const waitFor = async (read, ok, ms = 8000, step = 150) => {
  const until = Date.now() + ms;
  let value = await read();
  while (!ok(value) && Date.now() < until) {
    await sleep(step);
    value = await read();
  }
  return value;
};

/** Counts page loads from the very first one. */
const loadCounter = () => {
  const state = { loads: 0 };
  return {
    state,
    attach: (context) =>
      context.on('page', (page) => {
        page.on('domcontentloaded', () => {
          state.loads += 1;
        });
      }),
  };
};

// ------------------------------------------------------- part 1: dev server

const MAIN = '**/src/main.tsx*';

async function partOne() {
  console.log('\n== Part 1: the screens (dev server) ==');

  // ---- a normal start
  {
    const counter = loadCounter();
    const app = await openApp({ role: 'field', device: PHONE, path: '/', prepare: (context) => counter.attach(context) });
    const { page } = app;
    const first = await look(page);
    const up = await waitFor(() => look(page), (v) => v && v.drawn > 0, 20000);
    await sleep(600);
    const after = await look(page);
    check('normal start: nothing of the guard is seen before the app draws', !!first && (!first.guard || (!first.onTop && !first.screen)), first ? `visible ${first.visible}, screen ${first.screen}` : 'no page');
    check('normal start: the app draws and the guard removes itself', !!up && up.drawn > 0 && !!after && !after.guard, after ? `drawn ${after.drawn}, guard left ${after.guard}` : '');
    check('normal start: no reload and nothing noted', counter.state.loads === 1 && !!after && after.note === null, `${counter.state.loads} load, note ${JSON.stringify(after?.note)}`);
    await app.close();
  }

  // ---- the main file does not arrive
  {
    const counter = loadCounter();
    const gate = { fail: true, asked: 0 };
    const app = await openApp({
      role: 'field',
      device: PHONE,
      path: '/',
      prepare: async (context) => {
        counter.attach(context);
        await context.route(MAIN, (route) => {
          gate.asked += 1;
          return gate.fail ? route.fulfill({ status: 404, contentType: 'text/plain', body: 'Not found' }) : route.continue();
        });
      },
    });
    const { page } = app;
    const screen = await waitFor(() => look(page), (v) => v && v.screen === 'file', 20000);
    await sleep(4000); // would a second reload by itself come? it must not
    const settled = await look(page);
    await shot(page, 'guard-main-file-gone');
    check('main file gone: the page loads itself again once', counter.state.loads === 2, `${counter.state.loads} loads`);
    check('... then shows a screen, on top, that says so', !!settled && settled.screen === 'file' && settled.onTop && settled.visible && /did not open/i.test(settled.title), settled ? `"${settled.title}" / "${settled.text}"` : 'nothing');
    check('... with a Reload button a thumb can hit', !!settled && settled.buttonHeight >= 44 && settled.buttonWidth >= 200, settled ? `${settled.buttonWidth}x${settled.buttonHeight}` : '');
    check('... and says what to do if it keeps happening', !!settled && /close RCG Work completely/i.test(settled.more));
    check('... with the cube above the words and no turning ring (nothing is loading)', !!settled && settled.mark && !settled.ring, settled ? `cube ${settled.mark}, ring ${settled.ring}` : '');
    check('... never a second reload by itself', counter.state.loads === 2 && !!screen, `${counter.state.loads} loads after 4 more seconds`);
    check('... and it is written down', !!settled?.note && settled.note.kind === 'file' && settled.note.action === 'shown' && /main\.tsx/.test(settled.note.detail), JSON.stringify(settled?.note));

    // The file is back (a publish finished, the signal returned): two quick taps.
    gate.fail = false;
    const before = counter.state.loads;
    await page.locator('#boot-reload').tap();
    await page.locator('#boot-reload').tap({ timeout: 1000 }).catch(() => {});
    const up = await waitFor(() => look(page), (v) => v && v.drawn > 0 && !v.guard, 25000);
    check('Reload (tapped twice) loads the page once and the app opens', !!up && up.drawn > 0 && counter.state.loads === before + 1, `${counter.state.loads - before} load, drawn ${up?.drawn}`);

    // Afterwards the App Updates card can say what happened.
    await page.evaluate(() => {
      window.history.pushState({}, '', '/settings');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    const line = await waitFor(
      () => page.locator('[data-testid="start-problem"]').first().textContent({ timeout: 500 }).catch(() => ''),
      (v) => !!v,
      15000,
      300,
    );
    await page.locator('[data-testid="start-problem"]').first().scrollIntoViewIfNeeded().catch(() => {});
    await shot(page, 'guard-settings-line');
    check('Settings > App Updates says what happened', /Last trouble opening the app/.test(line || '') && /did not arrive/.test(line || '') && /Reload was tapped/.test(line || ''), (line || '').replace(/\s+/g, ' ').slice(0, 150));
    await app.close();
  }

  // ---- no signal
  {
    const counter = loadCounter();
    const app = await openApp({
      role: 'field',
      device: PHONE,
      path: '/',
      prepare: async (context) => {
        counter.attach(context);
        await context.addInitScript(() => Object.defineProperty(Navigator.prototype, 'onLine', { get: () => false }));
        await context.route(MAIN, (route) => route.abort());
      },
    });
    const { page } = app;
    const screen = await waitFor(() => look(page), (v) => v && !!v.screen, 15000);
    await sleep(2500);
    await shot(page, 'guard-no-signal');
    check('no signal: it does not reload by itself', counter.state.loads === 1, `${counter.state.loads} load`);
    check('... and the screen says there is no signal', !!screen && screen.screen === 'offline' && /no signal/i.test(screen.title) && screen.buttonHeight >= 44, screen ? `"${screen.title}" / "${screen.text}"` : 'nothing');
    await app.close();
  }

  // ---- the phone says it has a signal, but the server does not answer
  {
    const counter = loadCounter();
    const app = await openApp({
      role: 'field',
      device: PHONE,
      path: '/',
      prepare: async (context) => {
        counter.attach(context);
        await context.route('**/version.json*', (route) => route.abort());
        await context.route(MAIN, (route) => route.abort());
      },
    });
    const { page } = app;
    const screen = await waitFor(() => look(page), (v) => v && !!v.screen, 15000);
    await sleep(2500);
    check('server does not answer: nothing saved is removed and it does not reload by itself', counter.state.loads === 1 && !!screen && screen.screen === 'offline', `${counter.state.loads} load, "${screen?.title || 'nothing'}"`);
    const before = counter.state.loads;
    await page.locator('#boot-reload').tap();
    await waitFor(async () => counter.state.loads, (v) => v > before, 15000);
    const again = await waitFor(() => look(page), (v) => v && !!v.screen, 15000);
    check('... Reload tries the page again and the screen comes back', counter.state.loads === before + 1 && !!again && again.screen === 'offline', `${counter.state.loads - before} load, "${again?.title || 'nothing'}"`);
    await app.close();
  }

  // ---- a slow start
  {
    // `openApp` hands the page over only once the main file has run, so the
    // page is picked up from the browser as soon as it exists and watched from there.
    const counter = loadCounter();
    let early = null;
    const opening = openApp({
      role: 'field',
      device: PHONE,
      path: '/',
      prepare: async (context) => {
        counter.attach(context);
        context.on('page', (p) => {
          early = p;
        });
        await context.route(MAIN, async (route) => {
          await sleep(16000);
          await route.continue().catch(() => {});
        });
      },
    });
    await waitFor(async () => early, (v) => !!v, 15000, 50);
    const page = early;
    const atFirst = await waitFor(() => look(page), (v) => !!v && v.guard, 5000, 50);
    await sleep(2600);
    const waiting = await look(page);
    await shot(page, 'guard-opening');
    check('slow start: nothing shows in the first moment', !!atFirst && !atFirst.visible && !atFirst.screen && atFirst.drawn === 0, `visible ${atFirst?.visible}`);
    check('... then "Opening", with no button yet', !!waiting && waiting.visible && !waiting.onTop && /opening/i.test(waiting.text) && !waiting.screen, waiting ? `"${waiting.title}" / "${waiting.text}"` : '');
    check('... under the loading symbol: the cube in its turning ring', !!waiting && waiting.mark && waiting.ring, waiting ? `cube ${waiting.mark}, ring ${waiting.ring}` : '');
    const slow = await waitFor(() => look(page), (v) => v && v.screen === 'slow', 14000);
    await shot(page, 'guard-still-opening');
    check('... after 12 seconds: "Still opening" with a Reload button', !!slow && /still opening/i.test(slow.title) && slow.buttonHeight >= 44 && slow.drawn === 0, slow ? `"${slow.title}" / "${slow.text}"` : 'nothing');
    check('... and the ring still turns (the app may yet arrive)', !!slow && slow.mark && slow.ring, slow ? `cube ${slow.mark}, ring ${slow.ring}` : '');
    const app = await opening;
    const up = await waitFor(() => look(page), (v) => v && v.drawn > 0 && !v.guard, 25000);
    check('... and when the app arrives the screen goes away by itself, with no reload', !!up && up.drawn > 0 && !up.guard && counter.state.loads === 1, `${counter.state.loads} load`);
    check('... and that it was slow is written down', !!up?.note && up.note.kind === 'slow' && up.note.action === 'shown', JSON.stringify(up?.note));
    await app.close();
  }

  // ---- the app stops with an error while starting
  {
    const counter = loadCounter();
    const app = await openApp({
      role: 'field',
      device: PHONE,
      path: '/',
      prepare: async (context) => {
        counter.attach(context);
        await context.route(MAIN, (route) =>
          route.fulfill({ status: 200, contentType: 'text/javascript', body: 'throw new Error("stopped while starting (test)");' }),
        );
      },
    });
    const { page } = app;
    const screen = await waitFor(() => look(page), (v) => v && !!v.screen, 16000);
    await shot(page, 'guard-error');
    check('stops with an error while starting: the screen, not a blank page', !!screen && screen.screen === 'error' && /did not open/i.test(screen.title) && screen.buttonHeight >= 44, screen ? `"${screen.title}"` : 'nothing');
    check('... with the error on it, and no reload by itself', !!screen && /stopped while starting/.test(screen.more) && counter.state.loads === 1, `${counter.state.loads} load`);
    check('... the cube stays, the ring does not turn', !!screen && screen.mark && !screen.ring, screen ? `cube ${screen.mark}, ring ${screen.ring}` : '');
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

/** Serves one of several build folders the way the live site does: a file that is not there is a 404. */
async function startSite(dirs, port = Number(process.env.GUARD_PORT || 5340)) {
  const site = { root: dirs[0], failing: null, failUntilPage: Infinity, pages: 0, missing: [] };
  const server = http.createServer((req, res) => {
    const pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const notFound = () => {
      site.missing.push(pathname);
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('Not found');
    };
    if (site.failing && site.failing.test(pathname) && site.pages <= site.failUntilPage) return notFound();
    let file = path.join(site.root, pathname);
    if (!file.startsWith(site.root)) return notFound();
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      if (path.extname(pathname)) return notFound();
      file = path.join(site.root, 'index.html');
      site.pages += 1; // the page itself was asked for: one more load
    }
    res.writeHead(200, {
      'content-type': TYPES[path.extname(file)] || 'application/octet-stream',
      'cache-control': pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
  return Object.assign(site, {
    url: `http://127.0.0.1:${port}`,
    publish: (i) => {
      site.root = dirs[i];
    },
    /**
     * A matching file is answered "not found": for good, or (`pageLoads`) only
     * during that many loads of the page from now.
     */
    fail: (pattern, pageLoads = Infinity) => {
      site.failing = pattern;
      site.failUntilPage = site.pages + pageLoads;
    },
    close: () => server.close(),
  });
}

const versionOf = (dir) => JSON.parse(fs.readFileSync(path.join(dir, 'version.json'), 'utf8')).version;
const mainOf = (dir) => (fs.readFileSync(path.join(dir, 'index.html'), 'utf8').match(/assets\/(index-[\w-]+\.js)/) || ['', ''])[1];

const worker = (page) =>
  page
    .evaluate(async () => {
      const r = await navigator.serviceWorker.getRegistration();
      return { controlled: !!navigator.serviceWorker.controller, active: r?.active?.state || null, waiting: r?.waiting?.state || null, installing: r?.installing?.state || null };
    })
    .catch(() => ({}));

/** The phone has lost its saved copy of one file (both the installed copy and the browser's own cache). */
async function forgetFile(context, page, name) {
  const removed = await page.evaluate(async (n) => {
    let count = 0;
    for (const key of await caches.keys()) {
      const cache = await caches.open(key);
      for (const request of await cache.keys()) {
        if (request.url.includes(n)) {
          await cache.delete(request);
          count += 1;
        }
      }
    }
    return count;
  }, name);
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.clearBrowserCache');
  await cdp.detach();
  return removed;
}

async function partTwo(dirs) {
  const versions = dirs.map(versionOf);
  const mains = dirs.map(mainOf);
  console.log(`\n== Part 2: real service workers ==\n   build A ${versions[0]}\n   build B ${versions[1]}`);
  if (versions[0] === versions[1] || !mains[0] || mains[0] === mains[1]) {
    check('the two builds are different', false, 'see the header of this file');
    return;
  }
  const hasGuard = dirs.every((dir) => /rcg-start-guard-reloaded/.test(fs.readFileSync(path.join(dir, 'index.html'), 'utf8')));
  check('both builds carry the start guard in the page', hasGuard, hasGuard ? '' : 'built from a branch without it: the cases below show the blank screen');
  const site = await startSite(dirs);

  const scenario = async (name, { installed = true } = {}, body) => {
    let app;
    try {
      site.publish(0);
      site.fail(null);
      site.missing.length = 0;
      const counter = loadCounter();
      app = await openApp({
        role: 'admin',
        device: PHONE,
        path: '/',
        baseUrl: site.url,
        serviceWorkers: 'allow',
        prepare: (context) => counter.attach(context),
      });
      const { page } = app;
      if (installed) {
        // First visit installs the worker; a second load puts the page under it.
        await waitFor(() => worker(page), (w) => w.active === 'activated' && !w.installing && !w.waiting, 60000, 400);
        await page.reload({ waitUntil: 'domcontentloaded' });
        await waitFor(() => worker(page), (w) => w.controlled, 15000, 250);
      }
      await waitFor(() => look(page), (v) => v && v.drawn > 0, 20000);
      await sleep(1200);
      counter.state.loads = 0;
      await Promise.race([
        body(app.page, app, counter.state),
        new Promise((_, reject) => setTimeout(() => reject(new Error('took longer than 90 seconds')), 90000)),
      ]);
    } catch (error) {
      check(name, false, `stopped: ${String(error.message || error).split('\n')[0]}`);
    } finally {
      await app?.close().catch(() => {});
    }
  };

  // ---- 1. The saved page is the old one; its main file is nowhere any more.
  await scenario('saved page is old, its main file is gone', {}, async (page, app, loads) => {
    await page.keyboard.press('Shift'); // in use: this is not about switching versions
    const removed = await forgetFile(app.context, page, mains[0]);
    site.publish(1); // the old build's files are gone from the server
    site.fail(/^\/sw\.js$/); // and the phone cannot fetch the new version's worker yet
    await page.reload({ waitUntil: 'domcontentloaded' }).catch(() => {}); // "opening the app"
    const end = await waitFor(() => look(page), (v) => v && v.drawn > 0 && !v.guard, 30000, 250);
    await sleep(1000);
    const seen = await look(page);
    await shot(page, 'guard-sw-old-page');
    check('saved page is old and its main file is gone from the phone and the server: the screen does not stay blank', !!seen && seen.drawn > 0, `removed ${removed} saved file, drawn ${seen?.drawn ?? 0}`);
    check('... it loaded itself again once, and opened on the new build', loads.loads === 2 && !!seen && seen.main === mains[1] && seen.version === versions[1], `${loads.loads} loads, running ${seen?.version}`);
    check('... and wrote down what happened', !!seen?.note && seen.note.kind === 'file' && seen.note.action === 'reloaded' && seen.note.detail === mains[0], JSON.stringify(seen?.note));
    check('... the server was asked for the missing file once', site.missing.filter((p) => p.endsWith(mains[0])).length === 1 && !!end, `${site.missing.filter((p) => p.endsWith(mains[0])).length} times`);
  });

  // ---- 2. A file the main file cannot start without fails once (weak signal).
  const vendor = fs.readdirSync(path.join(dirs[1], 'assets')).find((f) => /^vendor-react-.*\.js$/.test(f)) || '';
  await scenario('a needed file fails once', { installed: false }, async (page, app, loads) => {
    await page.evaluate(async () => {
      for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
      for (const key of await caches.keys()) await caches.delete(key);
    });
    const cdp = await app.context.newCDPSession(page);
    await cdp.send('Network.clearBrowserCache');
    await cdp.detach();
    site.publish(1);
    site.fail(new RegExp(vendor.replace(/[.]/g, '\\.')), 1); // during the next load of the page only
    await page.reload({ waitUntil: 'domcontentloaded' }).catch(() => {});
    const seen = await waitFor(() => look(page), (v) => v && v.drawn > 0 && !v.guard, 30000, 250);
    check('a file the main file needs fails on one load: one reload by itself and the app opens', !!vendor && !!seen && seen.drawn > 0 && loads.loads === 2 && seen.version === versions[1], `${loads.loads} loads, running ${seen?.version}`);
  });

  // ---- 3. It keeps failing: one reload, then the screen; Reload opens the app once the file is back.
  await scenario('a needed file keeps failing', { installed: false }, async (page, app, loads) => {
    await page.evaluate(async () => {
      for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
      for (const key of await caches.keys()) await caches.delete(key);
    });
    const cdp = await app.context.newCDPSession(page);
    await cdp.send('Network.clearBrowserCache');
    await cdp.detach();
    site.publish(1);
    site.fail(new RegExp(vendor.replace(/[.]/g, '\\.')));
    await page.reload({ waitUntil: 'domcontentloaded' }).catch(() => {});
    const screen = await waitFor(() => look(page), (v) => v && v.screen === 'file', 30000, 250);
    await sleep(3000);
    await shot(page, 'guard-sw-screen');
    check('it keeps failing: one reload by itself, then the Reload screen (no loop)', !!screen && screen.onTop && loads.loads === 2 && screen.buttonHeight >= 44, `${loads.loads} loads, "${screen?.title || 'blank'}"`);
    site.fail(null);
    await page.locator('#boot-reload').tap().catch(() => {});
    const seen = await waitFor(() => look(page), (v) => v && v.drawn > 0 && !v.guard, 30000, 250);
    check('... Reload opens the app once the file can be had', !!seen && seen.drawn > 0 && seen.version === versions[1], `running ${seen?.version}`);
  });

  site.close();
}

// ------------------------------------------------------------------- run

const buildArg = process.argv.includes('--build');
let builds = (process.env.UPDATE_BUILDS || '').split(',').map((s) => s.trim()).filter(Boolean);
if (buildArg && builds.length < 2) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'rcg-start-guard-'));
  builds = [path.join(base, 'a'), path.join(base, 'b')];
  for (const dir of builds) {
    console.log(`building ${dir} ...`);
    execFileSync('npx', ['vite', 'build', '--outDir', dir], { stdio: 'ignore', env: { ...process.env, GIT_DIR: '/nonexistent' } });
    await sleep(1500); // the version carries the time of day
  }
}

if (ONLY !== '2') await partOne();
if (ONLY !== '1') {
  if (builds.length >= 2) await partTwo(builds.slice(0, 2).map((dir) => path.resolve(dir)));
  else console.log('\n(Part 2 skipped: give UPDATE_BUILDS=<build a>,<build b> or --build)');
}

const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
