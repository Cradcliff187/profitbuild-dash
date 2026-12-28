/**
 * Estimate sync: reads the exported project workbooks with the app's OWN import code and writes
 * the day's plan. It changes nothing: no database, no Drive, no e-mail. See README.md.
 *
 *   node scripts/estimate-sync/run.mjs --xlsx <folder> --pull <estimate_actuals_pull.json> --state <state.json>
 *        --sent <estimate_sent_mail.json> --out <folder>
 *
 * --sent is the list of sent proposals (rcg-gdrive-monitor tools/estimate_sent_mail.py). Without it nothing can
 * be loaded: every job that would load is held as "not sent".
 *
 * plan.sends lists, for EVERY job the app has (won or not), the sends that are not on record yet; the
 * runner hands each to estimate_sends_record(). A job number seen only in the mail is included.
 */
import * as fs from 'fs';
import * as path from 'path';
import { importBudgetSheet, convertToEstimateLineItems, parseUploadedSheets, pickBudgetSheet } from '@/services/estimateImportService';
import { decideAll, isWon, renderReport, type AppProject, type JobInput, type ParsedWorkbook, type SentProof, type SyncLine } from './decide';

// Node has File but no FileReader; the import service reads through FileReader.
type ReadEvent = { target: { result: ArrayBuffer | string } };
(globalThis as unknown as { FileReader: unknown }).FileReader = class {
  onload: ((e: ReadEvent) => void) | null = null;
  onerror: (() => void) | null = null;
  readAsArrayBuffer(f: File) { f.arrayBuffer().then((b) => this.onload?.({ target: { result: b } }), () => this.onerror?.()); }
  readAsText(f: File) { f.text().then((t) => this.onload?.({ target: { result: t } }), () => this.onerror?.()); }
};

const arg = (name: string) => { const i = process.argv.indexOf(`--${name}`); return i > -1 ? process.argv[i + 1] : undefined; };
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const r5 = (n: number) => Math.round(n * 100000) / 100000;
const num = (s: unknown) => { const v = parseFloat(String(s ?? '').replace(/[$,\s]/g, '')); return Number.isFinite(v) ? v : null; };
const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

interface PullSheet { id: string; name: string; modified: string; xlsx?: string }
interface PullProject { number: string; sheets: PullSheet[] }
/** The fields of convertToEstimateLineItems' output that the sync stores. */
interface ImportedLine {
  category: string; description: string; quantity: number; unit?: string | null; costPerUnit?: number; pricePerUnit: number;
  markupPercent?: number | null; laborHours?: number | null; billingRatePerHour?: number | null; actualCostRatePerHour?: number | null;
}

/** The sheet's own "Total Contract": the label cell, with the figure in the cell under it. */
function readTotalContract(rows: string[][]): number | null {
  for (let r = 0; r < rows.length; r++) {
    for (let c = 0; c < rows[r].length; c++) {
      if (/^total contract$/i.test(String(rows[r][c] ?? '').trim())) return num(rows[r + 1]?.[c]);
    }
  }
  return null;
}

async function readWorkbook(file: string, sheet: { id: string; name: string; modified: string }): Promise<ParsedWorkbook> {
  const base: ParsedWorkbook = { sheetId: sheet.id, fileName: sheet.name, modified: sheet.modified, ok: false };
  try {
    const f = new File([fs.readFileSync(file)], path.basename(file), { type: XLSX_TYPE });
    const res = await importBudgetSheet(f, { mode: 'estimate', laborBillingRate: 75, laborActualRate: 35 });
    if (!res.success) return { ...base, error: (res.warnings || []).map((w) => w.code).join(', ') || 'not readable' };
    // Same column mapping as the estimate form's save.
    const lines: SyncLine[] = convertToEstimateLineItems(res.items).map((item: ImportedLine) => {
      const labor = item.category === 'labor_internal';
      return {
        category: item.category,
        description: String(item.description).trim(),
        quantity: r5(item.quantity),
        unit: item.unit || null,
        cost_per_unit: r5(item.costPerUnit || 0),
        price_per_unit: r5(item.pricePerUnit),
        markup_percent: item.markupPercent == null ? null : Math.round(item.markupPercent * 1000) / 1000,
        labor_hours: labor ? (item.laborHours || null) : null,
        billing_rate_per_hour: labor ? (item.billingRatePerHour || null) : null,
        actual_cost_rate_per_hour: labor ? (item.actualCostRatePerHour || null) : null,
      };
    });
    const { grid } = pickBudgetSheet(await parseUploadedSheets(f), 'estimate');
    const check = res.metadata.sheetCheck;
    return {
      ...base, ok: true, tab: res.metadata.sheetName ?? null,
      checkStatus: check?.status, sheetTotalCost: check?.sheetTotalCost ?? null, sheetTotalContract: readTotalContract(grid.rows),
      linesCost: r2(lines.reduce((s, l) => s + r2(l.quantity * l.cost_per_unit), 0)),
      linesPrice: r2(lines.reduce((s, l) => s + r2(l.quantity * l.price_per_unit), 0)),
      lines, leftOut: (res.metadata.excluded || []).length, rowIssues: check?.rowIssues || [],
      unnamedRows: lines.filter((l) => /^Row \d+ \(no description\)/.test(l.description)).length,
    };
  } catch (e) {
    return { ...base, error: String(e instanceof Error ? e.message : e).slice(0, 160) };
  }
}

async function main() {
  const xlsxDir = arg('xlsx'); const pullFile = arg('pull'); const stateFile = arg('state'); const outDir = arg('out') || '.';
  if (!xlsxDir || !pullFile || !stateFile) { console.error('Need --xlsx <folder> --pull <json> --state <json> [--out <folder>]'); process.exit(2); }
  const pull = JSON.parse(fs.readFileSync(pullFile, 'utf8'));
  const state: AppProject[] = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  const byNumber = new Map(state.map((p) => [p.project_number, p]));

  // Sent proposals, by job number. A mailbox that could not be read is reported, never ignored.
  const sentFile = arg('sent');
  const sentDoc = sentFile ? JSON.parse(fs.readFileSync(sentFile, 'utf8')) : { sends: [], mailboxes: [], errors: [{ user: '(none)', error: 'no --sent file given' }] };
  const sendsByJob = new Map<string, SentProof[]>();
  for (const s of (sentDoc.sends ?? []) as SentProof[]) {
    if (!sendsByJob.has(s.job)) sendsByJob.set(s.job, []);
    sendsByJob.get(s.job)!.push(s);
  }
  const mailboxes: string[] = (sentDoc.mailboxes ?? []).map((m: { user: string }) => m.user);
  const mailErrors: { user: string; error: string }[] = sentDoc.errors ?? [];

  const inputs: JobInput[] = [];
  let read = 0;
  for (const p of pull.projects as PullProject[]) {
    const project = byNumber.get(p.number);
    // Only won jobs can change the plan; the rest are counted, not read.
    if (!project || !isWon(project.status)) { inputs.push({ job: p.number, workbooks: [], sends: sendsByJob.get(p.number) }); continue; }
    const workbooks: ParsedWorkbook[] = [];
    for (const s of p.sheets) {
      const file = s.xlsx ? path.join(xlsxDir, s.xlsx) : '';
      if (!file || !fs.existsSync(file)) { workbooks.push({ sheetId: s.id, fileName: s.name, modified: s.modified, ok: false, error: 'not exported' }); continue; }
      workbooks.push(await readWorkbook(file, s)); read++;
    }
    inputs.push({ job: p.number, workbooks, sends: sendsByJob.get(p.number) });
  }
  // A sent proposal whose job has no folder in the pull is still a send to record (or to report, when
  // the app has no such job). Nothing about loading is decided for it.
  const inPull = new Set(inputs.map((i) => i.job));
  for (const [job, sends] of sendsByJob) {
    if (!inPull.has(job)) inputs.push({ job, workbooks: [], sends, sendsOnly: true });
  }

  const plan = decideAll(state, inputs);
  const day = (arg('day') || new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' }));
  const names = Object.fromEntries(state.map((p) => [p.project_number, p.name]));
  fs.mkdirSync(outDir, { recursive: true });
  let report = renderReport(plan, day, names);
  report += `\nSent mail read: ${mailboxes.length ? mailboxes.join(', ') : 'none'} (file names and headers only).`;
  if (mailErrors.length) report += `\n\n**Could not read: ${mailErrors.map((e) => `${e.user} (${e.error})`).join('; ')}.** A job whose proposal left from that mailbox shows as not sent until it can be read.`;
  report += '\n';
  const builtFrom = process.env.ESTIMATE_SYNC_BUILD ? JSON.parse(process.env.ESTIMATE_SYNC_BUILD) : null;
  fs.writeFileSync(path.join(outDir, 'plan.json'), JSON.stringify({ day, pulled_at: pull.pulled_at ?? null, builtFrom, mailboxes, mailErrors, names, ...plan }, null, 1));
  fs.writeFileSync(path.join(outDir, `Estimate sync - ${day}.md`), report);
  console.log(`workbooks read ${read} | won jobs in the app ${plan.counts.wonInApp} | load ${plan.counts.load} | changed ${plan.counts.changed} | held ${plan.counts.held} | waiting ${plan.counts.waiting} | unchanged ${plan.counts.unchanged} | has an estimate ${plan.counts.hasEstimate} | new sends ${plan.counts.newSends} on ${plan.sends.length} jobs | job number not in the app ${plan.notInApp.length} | no proof ${plan.noProof.length}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
