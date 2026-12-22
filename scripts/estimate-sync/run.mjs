// Bundles plan.ts (with the app's import code) and runs it in Node. No dependency is added:
// esbuild comes with Vite. The Supabase client import is swapped for a stub (see supabaseStub.ts).
import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const outfile = path.join(mkdtempSync(path.join(tmpdir(), 'estimate-sync-')), 'plan.cjs');

await build({
  entryPoints: [path.join(here, 'plan.ts')],
  bundle: true, platform: 'node', format: 'cjs', logLevel: 'error', outfile,
  alias: {
    '@/integrations/supabase/client': path.join(here, 'supabaseStub.ts'),
    '@': path.join(root, 'src'),
  },
});
const run = spawnSync(process.execPath, [outfile, ...process.argv.slice(2)], { stdio: 'inherit' });
process.exit(run.status ?? 1);
