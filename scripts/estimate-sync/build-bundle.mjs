// Builds the planner as ONE file that runs anywhere Node does, for the daily cloud job
// (rcg-gdrive-monitor, tools/estimate_sync/plan.bundle.cjs). The bundle is this repo's own import
// code compiled, not a second copy of it: rebuild and commit it there whenever budgetSheetParser,
// estimateImportService or scripts/estimate-sync change. Its first line says which commit it is.
//
//   node scripts/estimate-sync/build-bundle.mjs <out file>
import { build } from 'esbuild';
import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const outfile = process.argv[2];
if (!outfile) { console.error('Usage: node scripts/estimate-sync/build-bundle.mjs <out file>'); process.exit(2); }

const SOURCES = ['src/lib/budgetSheetParser.ts', 'src/services/estimateImportService.ts', 'scripts/estimate-sync/decide.ts', 'scripts/estimate-sync/plan.ts'];
const hash = createHash('sha256');
for (const f of SOURCES) hash.update(readFileSync(path.join(root, f)));
let commit = 'unknown';
try { commit = execSync('git rev-parse --short HEAD', { cwd: root }).toString().trim(); } catch { /* not a git checkout */ }
const stamp = { commit, sources: hash.digest('hex').slice(0, 16), built: new Date().toISOString().slice(0, 10) };

await build({
  entryPoints: [path.join(here, 'plan.ts')],
  bundle: true, platform: 'node', format: 'cjs', logLevel: 'error', outfile, minify: false, legalComments: 'none',
  banner: { js: `// estimate-sync planner, built from Cradcliff187/profitbuild-dash ${JSON.stringify(stamp)}. Do not edit: rebuild with scripts/estimate-sync/build-bundle.mjs.` },
  define: { 'process.env.ESTIMATE_SYNC_BUILD': JSON.stringify(JSON.stringify(stamp)) },
  alias: {
    '@/integrations/supabase/client': path.join(here, 'supabaseStub.ts'),
    '@': path.join(root, 'src'),
  },
});
console.log(`built ${outfile} ${JSON.stringify(stamp)}`);
