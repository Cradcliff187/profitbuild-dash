/**
 * Estimate import: reads the budget tab of a real workbook and checks itself
 * against the sheet's own Total Cost.
 *
 *   IMPORT_XLSX=<folder of .xlsx exports> node scripts/mobile-harness/import-guardrails.mjs
 *
 * The folder holds project workbooks exported from Google Sheets as Excel
 * (File > Download > Microsoft Excel), named "<job number>__...xlsx". They are
 * RCG's own job files and are NOT kept in this repo.
 *
 * Part 1 (every file, in the real browser): each workbook goes through the
 *   app's own importBudgetSheet(), the same call the dialog makes, in estimate
 *   mode and in change-order mode. Prints one line per workbook and a summary.
 *   IMPORT_EXPECT=<json> compares the result with an expected list.
 * Part 2 (the dialog, desktop and phone): drops three workbooks on
 *   Estimates > New > Import and checks what the reviewer sees.
 *   IMPORT_UI=<n1>,<n2>,<n3> picks them: one that matches, one with rows left
 *   out, one that does not match. SHOTS=<folder> writes screenshots.
 *
 * Supabase is faked by the harness; nothing is written anywhere.
 */
import fs from 'node:fs';
import path from 'node:path';
import { openApp, PHONE, DESKTOP } from './harness.mjs';

const DIR = process.env.IMPORT_XLSX;
if (!DIR || !fs.existsSync(DIR)) {
  console.log('SKIP  set IMPORT_XLSX to a folder of exported project workbooks (.xlsx)');
  process.exit(0);
}
const SHOTS = process.env.SHOTS || '';
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const ONLY = process.env.ONLY || '';
const files = fs.readdirSync(DIR).filter((f) => f.toLowerCase().endsWith('.xlsx')).sort();
const jobOf = (f) => (f.match(/^(\d{3}-\d{3})/) || [])[1] || f;

const results = [];
const check = (name, pass, detail = '') => {
  results.push(pass);
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
};
const settle = async (page, ms = 800) => {
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForTimeout(ms);
};
const shot = async (page, name) => {
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
};

// --- Part 1: every workbook through the app's own import call -----------------
const summary = [];
if (ONLY !== '2') {
  const app = await openApp({ role: 'admin', device: DESKTOP, path: '/estimates' });
  const { page } = app;
  await settle(page, 1500);
  for (const f of files) {
    const b64 = fs.readFileSync(path.join(DIR, f)).toString('base64');
    const row = await page.evaluate(
      async ({ b64, name }) => {
        const svc = await import('/src/services/estimateImportService.ts');
        const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
        const file = new File([bytes], name, {
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        });
        const one = async (mode) => {
          try {
            const r = await svc.importBudgetSheet(file, { mode });
            const c = r.metadata.sheetCheck || null;
            return {
              ok: r.success,
              tab: r.metadata.sheetName ?? null,
              lines: r.items.length,
              cost: r.metadata.computedTotals?.totalCost ?? null,
              status: c ? c.status : 'not_checked',
              sheetTotal: c ? c.sheetTotalCost : null,
              sections: c ? c.includedSections : [],
              coRows: c ? c.sectionTotals.change_order.rows : 0,
              leftOut: (r.metadata.excluded || []).length,
              rowIssues: c && c.rowIssues ? c.rowIssues.map((i) => `row ${i.rowIndex} ${i.name}`) : [],
              sections0: r.items.map((i) => i.section).filter((v, k, a) => a.indexOf(v) === k),
            };
          } catch (e) {
            return { ok: false, error: String(e && e.message ? e.message : e).slice(0, 90) };
          }
        };
        return { estimate: await one('estimate'), change: await one('change_order') };
      },
      { b64, name: f },
    );
    summary.push({ file: f, job: jobOf(f), ...row });
    const e = row.estimate;
    console.log(
      `${jobOf(f)}  ${e.error ? `REFUSED ${e.error}` : `${e.status.padEnd(14)} tab "${e.tab}"  ${e.lines} lines  read ${e.cost}  sheet ${e.sheetTotal}${e.rowIssues.length ? `  [${e.rowIssues.join('; ')}]` : ''}`}`,
    );
  }
  await app.close();

  const est = summary.map((s) => s.estimate);
  const count = (fn) => est.filter(fn).length;
  const withLines = count((e) => e.ok && e.lines > 0);
  console.log(
    `\nworkbooks ${summary.length} | budget tab found ${count((e) => !e.error)} | refused ${count((e) => !!e.error)} | with estimate lines ${withLines} | matched ${count((e) => e.ok && e.lines > 0 && e.status === 'matched')} | mismatch ${count((e) => e.ok && e.lines > 0 && e.status === 'mismatch')} | not checked ${count((e) => e.ok && e.lines > 0 && !['matched', 'mismatch'].includes(e.status))}`,
  );
  check('every workbook is read or refused with a reason (none crashes, none reads the proposal tab)',
    est.every((e) => e.error ? /No budget sheet tab|header/i.test(e.error) : !/proposal/i.test(e.tab || '')),
    est.filter((e) => e.error && !/No budget sheet tab|header/i.test(e.error)).map((e) => e.error).slice(0, 3).join(' | '));
  check('no estimate is imported without a check against the sheet',
    count((e) => e.ok && e.lines > 0 && !['matched', 'mismatch'].includes(e.status)) === 0);
  check('every mismatch names at least one row to look at',
    est.filter((e) => e.ok && e.lines > 0 && e.status === 'mismatch').every((e) => e.rowIssues.length > 0));
  check('change-order mode never returns the base estimate when the sheet has change-order rows',
    summary.every((s) => !(s.change.ok && s.change.coRows > 0) || (s.change.sections0.length === 1 && s.change.sections0[0] === 'change_order')));

  if (process.env.IMPORT_EXPECT) {
    const expect = JSON.parse(fs.readFileSync(process.env.IMPORT_EXPECT, 'utf8'));
    const got = Object.fromEntries(summary.map((s) => [(s.file.match(/^\d{3}-\d{3}__(.{8})__/) || [])[1], s.estimate]));
    let same = 0;
    const diff = [];
    for (const x of expect) {
      const g = got[x.key];
      if (!g) {
        diff.push(`${x.job}: no exported file`);
        continue;
      }
      const agrees = g.ok && g.status === x.status && Math.abs((g.cost ?? 0) - x.cost) <= 1 && g.lines === x.lines;
      if (agrees) same++;
      else diff.push(`${x.job}: exported file ${g.status || g.error} ${g.cost} (${g.lines}), cell values ${x.status} ${x.cost} (${x.lines})`);
    }
    check(`the exported Excel files read the same as the sheets' cell values (${same} of ${expect.length})`, diff.length === 0, diff.slice(0, 6).join(' | '));
  }
  if (SHOTS) fs.writeFileSync(path.join(SHOTS, 'import-summary.json'), JSON.stringify(summary, null, 1));
}

// --- Part 2: the dialog -------------------------------------------------------
if (ONLY !== '1') {
  const pick = (process.env.IMPORT_UI || '').split(',').map((s) => s.trim()).filter(Boolean);
  const fileFor = (job) => files.find((f) => f.startsWith(job));
  const [okJob, leftJob, badJob] = pick;
  if (!okJob || !leftJob || !badJob || ![okJob, leftJob, badJob].every(fileFor)) {
    console.log('SKIP  dialog checks: set IMPORT_UI=<matches>,<rows left out>,<does not match> to job numbers in the folder');
  } else {
    for (const [label, device] of [['desktop', DESKTOP], ['phone', PHONE]]) {
      const app = await openApp({ role: 'admin', device, path: '/estimates/new' });
      const { page, calls, errors } = app;
      await settle(page, 2000);
      const dialog = page.getByRole('dialog');
      const openImport = async () => {
        const button = page.getByRole('button', { name: /import/i }).first();
        if (device.hasTouch) await button.tap();
        else await button.click();
        await dialog.waitFor({ state: 'visible', timeout: 8000 });
      };
      const drop = async (job) => {
        // The drop area is off until the labor rates have loaded.
        await dialog.locator('input[type="file"]:not([disabled])').waitFor({ state: 'attached', timeout: 15000 });
        await dialog.locator('input[type="file"]').setInputFiles(path.join(DIR, fileFor(job)));
        await dialog.getByText(/Read from tab|Checks out|does not match|Not checked/i).first().waitFor({ timeout: 20000 });
        await page.waitForTimeout(500);
      };
      const text = () => dialog.innerText();
      const importButton = () => dialog.getByRole('button', { name: /^Import \d+ Items?$/ });
      const backToUpload = async () => {
        const back = dialog.getByRole('button', { name: /back|cancel|choose|another/i }).first();
        if (device.hasTouch) await back.tap();
        else await back.click();
        await page.waitForTimeout(400);
      };
      const writes = () => calls.filter((c) => c.kind === 'table' && c.method !== 'GET' && /estimate/.test(c.name)).length;

      await openImport();
      const before = writes();

      // 1. A workbook dropped whole: the budget tab is found and checks out.
      await drop(okJob);
      let t = await text();
      check(`${label}: ${okJob} whole workbook is read from its budget tab`, /Read from tab/i.test(t) && /budget/i.test(t) , (t.match(/Read from tab:?\s*([^\n]+)/i) || [])[1] || '');
      check(`${label}: ${okJob} checks out against the sheet's Total Cost`, /Checks out against the sheet/i.test(t), (t.match(/Every priced row[^\n]+/) || [])[0] || '');
      check(`${label}: ${okJob} Import is available`, await importButton().isEnabled());
      await shot(page, `${label}-1-${okJob}-checks-out`);
      await backToUpload();

      // 2. Contingency / change order / alternates are listed, not silently dropped or added in.
      await drop(leftJob);
      t = await text();
      check(`${label}: ${leftJob} checks out and lists what is on the sheet but not in the import`,
        /Checks out against the sheet/i.test(t) && /not in this import/i.test(t), (t.match(/On the sheet, not in this import[\s\S]{0,160}/i) || [''])[0].replace(/\s+/g, ' '));
      await shot(page, `${label}-2-${leftJob}-rows-left-out`);
      await backToUpload();

      // 3. A sheet that does not add up is stopped, with the row named.
      await drop(badJob);
      t = await text();
      check(`${label}: ${badJob} is flagged as not matching the sheet`, /does not match the sheet/i.test(t));
      check(`${label}: ${badJob} names the row to look at`, /Look at these rows first/i.test(t) && /Row \d+/.test(t), (t.match(/Row \d+,[^\n]+/) || [])[0] || '');
      check(`${label}: ${badJob} Import is blocked`, await importButton().isDisabled());
      await shot(page, `${label}-3-${badJob}-blocked`);
      if (device.hasTouch) await dialog.getByText(/Import anyway/i).tap();
      else await dialog.getByText(/Import anyway/i).click();
      check(`${label}: ${badJob} Import opens only after "Import anyway" is ticked`, await importButton().isEnabled());

      // The dialog fits the screen and has one scroll area.
      const fit = await page.evaluate(() => {
        const all = [...document.querySelectorAll('[role="dialog"]')];
        const d = all.find((el) => /Import Budget Sheet/.test(el.textContent || '')) || all[0];
        const r = d.getBoundingClientRect();
        return { left: Math.round(r.left), right: Math.round(r.right), bottom: Math.round(r.bottom), w: window.innerWidth, h: window.innerHeight };
      });
      check(`${label}: the dialog fits the screen`, fit.left >= 0 && fit.right <= fit.w + 1 && fit.bottom <= fit.h + 1, JSON.stringify(fit));
      check(`${label}: reviewing three workbooks wrote nothing`, writes() === before, `${writes() - before} writes`);
      await shot(page, `${label}-3b-${badJob}-import-anyway`);
      // 4. Import puts the lines into the estimate form (still nothing saved until the form's own Save).
      await backToUpload();
      await drop(okJob);
      t = await text();
      const price = (t.match(/Total Price\s*\n?\s*(\$[\d,]+\.\d{2})/) || [])[1] || '';
      const n = Number((t.match(/Import (\d+) Items?/) || [])[1] || 0);
      if (device.hasTouch) await importButton().tap();
      else await importButton().click();
      await page.waitForTimeout(1500);
      const formText = await page.evaluate(() => document.body.innerText);
      check(`${label}: Import closes the dialog and puts ${n} lines in the estimate form`,
        (await dialog.count()) === 0 && n > 0 && price !== '' && formText.includes(price), `form shows ${price}`);
      check(`${label}: still nothing written (the estimate is saved only by the form's own Save)`, writes() === before);
      await shot(page, `${label}-4-${okJob}-in-the-form`);
      const real = errors.filter((e) => !/favicon|manifest|ResizeObserver|Failed to load resource/i.test(e));
      check(`${label}: no errors on the page`, real.length === 0, real.slice(0, 2).join(' | '));
      await app.close();
    }
  }
}

const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
