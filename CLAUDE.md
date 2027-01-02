# CLAUDE.md — RCG Work (ProfitBuild Dashboard)

This file is the canonical reference for Claude Code when working in this repository. Keep it accurate as the project evolves.

> **For operational playbooks — "how do I do X safely" (add a migration, run a backfill, inspect live data, ship to prod, debug a login loop, avoid the 1,000-row cap) — see [docs/OPERATIONS.md](docs/OPERATIONS.md).** That runbook is task/symptom-indexed and cross-links the rules and gotchas below rather than restating them.

---

## Project Identity

| Field | Value |
|-------|-------|
| **App name** | RCG Work |
| **Company** | Radcliff Construction Group (RCG) |
| **Type** | Construction project management & financial tracking PWA |
| **Supabase project ID** | `clsjdxwbsjbhjibvlqbz` |
| **GitHub repo** | https://github.com/Cradcliff187/profitbuild-dash.git |
| **Lovable project** | https://lovable.dev/projects/8ad59cd4-cdfa-472d-b4a1-52ac194e00f2 |
| **Production PWA** | rcgwork.com |
| **Default git branch** | `main` |

---

## Essential Commands

```bash
npm run dev            # Dev server → http://localhost:5225 (pinned, strictPort)
npm run build          # Production build → dist/
npm run lint           # ESLint on all TS files
npm run type-check     # tsc --noEmit (no build output)
npm run test           # Vitest unit tests
npm run pre-deploy     # type-check + safety checks + the in-app-navigation lint rule (run before pushing)
npm run lint:navigation # just the window.location rule (Gotcha #86)

# Database / maintenance
npm run create-test-project   # Seed sample data
npm run cleanup-test-data     # Remove seed data
npm run verify-migration      # Check bid-media migration alignment
npm run validate:kpis         # Validate KPI definitions
npm run sync:edge-kpis        # Sync edge function KPI context JSON
npm run upload:template       # Upload contract Word template to Storage
```

---

## Stack at a Glance

| Layer | Technology |
|-------|------------|
| Frontend | React 18.3 + TypeScript 5.8 + Vite 5 |
| UI | shadcn/ui (Radix UI) + Tailwind CSS 3 |
| State/data | TanStack Query v5 (server state) + React Hook Form + Zod |
| Routing | React Router v6 |
| Charts | Recharts (financial), gantt-task-react (scheduling) |
| PDF/Export | jsPDF, html2pdf.js, html2canvas |
| Mobile/PWA | Capacitor v7, vite-plugin-pwa, Workbox |
| Backend | Supabase (PostgreSQL, Auth, Storage, Edge Functions) |
| Email | Resend (via edge functions) |
| SMS | Textbelt (via edge functions) |
| AI features | Supabase edge functions → OpenAI API (gpt-4o-mini for reports, Whisper for audio) |
| File handling | PapaParse (CSV), XLSX, JSZip, react-dropzone |
| Sanitization | DOMPurify (HTML sanitization for user-provided embeds) |

---

## Source Structure

```
src/
├── components/          # UI components (24 subdirectories)
│   ├── ui/              # 66 shadcn/ui base components — do NOT edit these directly
│   ├── dashboard/       # Dashboard widgets
│   ├── notes/           # Shared note components (NoteComposer [Rule 15], NoteCard, NoteInput [legacy, desktop only], NoteLightbox, VoiceNoteButton, MentionTextarea)
│   ├── notifications/   # NotificationBell (in-app mention notifications)
│   ├── schedule/        # Gantt chart, field schedule (FieldTaskCard, FieldTaskSection, FieldMediaGallery, FieldDocumentsList, FieldQuickActionBar)
│   ├── time-tracker/    # Field worker time tracking
│   ├── time-entries/    # Admin time entry management
│   ├── time-entry-form/ # Shared time entry form (rebuilt unified version, includes NotesField)
│   ├── reports/         # Report builder & templates
│   ├── contracts/       # Contract generation & management
│   ├── payment-applications/ # AIA G702/G703 billing (SOV, payment apps, PDF export)
│   └── ...              # (13 more feature directories)
├── pages/               # 37 route pages (one per major view)
├── hooks/               # 50+ custom React hooks
├── utils/               # 50+ utility/calculation modules
├── types/               # 24 TypeScript type definition files
├── lib/
│   ├── kpi-definitions/ # KPI schema, business rules, benchmarks
│   └── featureFlags.ts  # Env-based feature flags
└── integrations/
    └── supabase/        # Supabase client + generated types
```

---

## Backend: Supabase

**31 Edge Functions** deployed (verify with `mcp list_edge_functions` or `npx supabase functions list --project-ref clsjdxwbsjbhjibvlqbz`). Source lives in `supabase/functions/`.

| Group | Functions |
|-------|-----------|
| Auth | `send-auth-email`, `forgot-password`, `admin-create-user`, `admin-reset-password`, `admin-delete-user`, `admin-disable-user`, `admin-enable-user` |
| Notifications | `send-receipt-notification`, `send-training-notification` |
| SMS | `send-sms`, `check-sms-status`, `check-sms-quota`, `process-scheduled-sms`, `get-textbelt-key` |
| Media/AI | `enhance-caption`, `transcribe-audio`, `generate-media-report`, `generate-video-thumbnail` |
| AI (live) | `ai-report-assistant` (heavily used — Reports AI), `enrich-estimate-items` (live estimate import), `scan-receipt` (receipt pre-fill — Rule 41; v4, verify_jwt true, deployed via MCP Oct 27 2026; Claude or OpenAI) |
| Contracts | `generate-contract` (template-driven subcontractor project agreement; .docx placeholder substitution via JSZip) |
| Sales | `lead-alert` (website contact-form screen → text + e-mail; `verify_jwt` false, gated by `x-lead-alert-key`; pg_cron `lead-alert-poll` every minute; **deployed version 8, from the repo via MCP Dec 13 2026: fraud stage + text gate — Rule 49**; `index.ts` + `signals.ts` deploy together; screen runs on OpenAI `gpt-4o` because no `ANTHROPIC_API_KEY` is set) |
| Invoices | `generate-invoice` (template-driven client invoice; mirrors generate-contract pipeline), `generate-invoice-description` (OpenAI gpt-4o-mini ≤150-word work-summary from approved estimate) |
| QuickBooks (CSV flow, live) | `quickbooks-connect`, `quickbooks-callback`, `quickbooks-sync-customer`, `quickbooks-sync-project`, `quickbooks-bulk-sync-customers`, `quickbooks-bulk-sync-projects`, `quickbooks-backfill-ids` |
| QuickBooks API (**in-dev — not production**) | `quickbooks-sync-receipt`, `quickbooks-sync-transactions` |
| Shared | `_shared/brandedTemplate.ts`, `_shared/quickbooks.ts` |

**Removed (Apr 15, 2026):** `ai-project-assistant` (unused, replaced by `ai-report-assistant`), `parse-estimate-import` (dead — live path is `enrich-estimate-items`). Both deleted via `npx supabase functions delete <name> --project-ref clsjdxwbsjbhjibvlqbz`.

**Removed (Apr 19, 2026):** `generate-subcontractor-contract` (orphan — deployed direct-to-Supabase in Nov 2025, entrypoint `/source/index.ts` with no repo structure, zero UI callers, superseded by the repo-managed `generate-contract` function built Dec 2025). Deleted via CLI.

**Stubbed, pending deletion (Jul 31, 2026):** `tmp-storage-put` — temporary secret-gated helper from the field-media E2E test (seeded 2 test photos into `project-media` for the SYS-TEST sandbox report-email test). Now a bare 410 stub with no Supabase client. MCP has no delete tool, so remove via `npx supabase functions delete tmp-storage-put --project-ref clsjdxwbsjbhjibvlqbz` (or the dashboard) whenever CLI auth is available. Also still deployed and dead: `generate-video-thumbnail` (Gotcha #75e) — delete both in one CLI session.

### Critical: Functions That Use `_shared/brandedTemplate.ts`

These four functions MUST be deployed together with the shared file via Supabase MCP:

| Function | verify_jwt | Pinned version |
|----------|------------|----------------|
| `send-auth-email` | false | 114 |
| `send-receipt-notification` | false | 97 |
| `send-training-notification` | false | 46 |
| `generate-media-report` | true | 128 |

### Critical: `admin-disable-user` / `admin-enable-user` Pinned Versions

| Function | verify_jwt | Pinned version | Notes |
|----------|------------|----------------|-------|
| `admin-disable-user` | true | 102 | Cascades `payees.is_active=false` for the linked internal payee (best-effort; payee failure does NOT roll back the auth disable). See Architectural Rule 11. |
| `admin-enable-user` | true | 1 | Inverse of `admin-disable-user` (May 2 2026). Unbans auth → flips `profiles.is_active=true` + clears `deactivated_at`/`deactivated_by` → best-effort flips `payees.is_active=true`. Rolls back the unban on profile failure. Invoked from the **Reactivate User** menu item. See Architectural Rule 11. |

### Critical: AI Report Assistant Version

The `ai-report-assistant` function uses a generated `kpi-context.generated.ts` file that must be deployed alongside `index.ts`. After any KPI definition changes, run `npm run sync:edge-kpis` to regenerate it.

| Function | verify_jwt | Pinned version | AI Model | API Key Secret |
|----------|------------|----------------|----------|----------------|
| `ai-report-assistant` | true | 101 | `gpt-4o-mini` (OpenAI) | `OPENAI_API_KEY` |

**Guarded since version 101 (Dec 23 2026, Rule 54). Never deploy a version without the caller check.** Versions up to 100 answered anyone who held the website's public key (`verify_jwt` accepts that key and the code checked no user) and ran every query with the service key. Version 101 refuses anyone who is not a signed-in admin or manager before it reads the question (`refuseUnlessAdminOrManager`, same pattern as `scan-receipt`). What was done on Dec 23 2026, in order: the service key's EXECUTE on `execute_ai_query` / `get_database_schema` was revoked (the assistant answered "Sorry, I encountered an error" to everyone for about 40 minutes); the guarded source was run on the Supabase preview copy built for PR #260 (public key 401, made-up token 401, signed in with no role 403, field worker 403, admin and manager let through); PR #260 was merged at 14:33:55 UTC and version 101 was live 57 seconds later; production then refused the public key (401 on an empty and on a real question); only then was the grant put back (migration `20261223144226_resume_ai_report_assistant_database_access`), and the public key was refused again afterwards. **Not checked that day:** a full question asked by a signed-in admin on production (no sign-in was possible from the session). **Two facts tell you the state at any time:** (1) which code is live: an empty question sent with the public key answers 401 from guarded code and 200 `Query is required` from unguarded code; (2) whether the assistant is on: `SELECT has_function_privilege('service_role', 'public.execute_ai_query(text)', 'execute');`. If (1) ever answers 200, revoke first and fix second: the steps are at "IF THE AI FUNCTION EVER ANSWERS THE PUBLIC KEY AGAIN" in [docs/close-public-key-access.sql](docs/close-public-key-access.sql).

**Model history:** Switched from Lovable AI Gateway (`google/gemini-3-flash-preview` via `LOVABLE_API_KEY`) to direct OpenAI API in v5.0.0 (Apr 2026). Reasons: Lovable gateway had 6+ week deployment lag, Gemini Flash preview-tier had inconsistent SQL generation, and `OPENAI_API_KEY` was already configured for 3 other edge functions.

**SQL validation (v5.1.0):** Generated SQL is validated against the live database schema before execution. If the AI hallucinates a column name (e.g., `expenses.total_cost` instead of `expenses.amount`), the validator catches it and auto-corrects with a focused re-prompt containing only the relevant table's actual columns. This eliminates column-not-found errors without needing more few-shot examples.

**Deployment note:** Lovable does NOT reliably auto-deploy this function on git push. Always deploy via Supabase CLI (`supabase functions deploy ai-report-assistant`) or MCP after changes. The file size (~135KB across index.ts + kpi-context.generated.ts) may exceed MCP tool parameter limits — prefer CLI deployment. See "Managing Edge Functions" below for the full CLI flow. **Seen Dec 2026: a merge to `main` deploys it.** The Supabase GitHub integration redeploys edge functions to production within about a minute of a merge (function update times follow the merge times of PRs #249, #250, #252, #257, #259 and #260 by 41 to 83 seconds), and it deploys a PR's functions to that PR's preview branch, where they can be called and tested before the merge. Version 101 went out this way, byte for byte from the repo. Still confirm with the function list after a merge, and deploy by CLI if the version did not move.

### Managing Edge Functions

Three deployment paths, in order of preference:

**1. Normal flow — push to GitHub, Lovable auto-deploys**
```bash
git push origin <branch>
```
Works for most functions. **Does NOT reliably work for `ai-report-assistant`** — see below.

**2. CLI (preferred for anything Lovable won't pick up)**
```bash
# List all functions with current versions
npx supabase functions list --project-ref clsjdxwbsjbhjibvlqbz

# Deploy a single function (bundles files in supabase/functions/<name>/)
npx supabase functions deploy <name> --project-ref clsjdxwbsjbhjibvlqbz

# Delete a function (verified Apr 15, 2026 — works without interactive prompts)
npx supabase functions delete <name> --project-ref clsjdxwbsjbhjibvlqbz
```
CLI authentication uses a cached token from a prior `npx supabase login` — check memory for auth state before assuming. If CLI fails with auth errors, run `npx supabase login` first. **Known gotcha:** a BOM character in `.env.local` has historically blocked CLI deploys (strip with `sed -i '1s/^\xEF\xBB\xBF//' .env.local`).

**3. MCP direct deploy (emergency bypass)**
- Tool: `mcp__supabase__deploy_edge_function`
- Requires sending full file content inline — **MCP parameter limits can truncate large functions** (e.g. `ai-report-assistant` at ~135KB). Prefer CLI for anything over ~60KB.
- After deploy, push to GitHub to keep source in sync.

**MCP does NOT expose a delete tool.** Edge function deletions MUST go through CLI (option 2) or the Supabase dashboard.

### Version Pinning — Two Layers

**Layer 1: Dependency imports inside function source.** Always pin explicit versions, never floating ranges:
```typescript
// Good
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.4";
// Bad — floating versions break across environments and between Lovable vs. CLI deploys
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
```
Lovable and direct CLI deploys can resolve `@2` to different minor versions, causing subtle breakage only one path catches.

**Layer 2: Deployed function version numbers.** Supabase increments an integer version on every deploy. For the five critical functions below, **pin the current production version in this doc** so drift is visible on sight. After every deploy of these functions, update the version number in the tables above.

Always read full file contents (no truncation) before deploying via MCP. See `.cursorrules` for the complete deployment checklist.

---

## Database Migrations

**417 sequential migrations** in `supabase/migrations/` (as of Dec 31, 2026). File naming: `{UTC_timestamp}_{name}.sql`.

### Critical Migration Rules

#### 1. ALL local migration files MUST be placeholders

Every `.sql` file in `supabase/migrations/` must contain **only** the placeholder comment — never real SQL. The actual SQL lives in the Supabase database; local files exist solely to keep the file count in sync.

```sql
-- Applied via Supabase dashboard since the actual SQL is already in your database.
```

**Why:** Supabase validates migrations sequentially. Since early migrations are placeholders (comments that don't create tables), any later file with real SQL will fail with errors like `relation "projects" does not exist` because the tables it references were never created in that validation context.

**Health check — no real SQL in migration files:**
```bash
for f in supabase/migrations/*.sql; do
  content=$(grep -v '^--' "$f" | grep -v '^$' | head -1)
  [ -n "$content" ] && echo "HAS REAL SQL: $(basename $f)"
done
```

#### 2. No BOM characters in migration files

Migration files must not contain UTF-8 BOM (`\xEF\xBB\xBF`). BOMs cause Supabase syntax errors during deployment.

```bash
# Check for BOMs:
grep -rl $'\xEF\xBB\xBF' supabase/migrations/ | wc -l  # should be 0
```

#### 3. File count must match database

After applying any migration via `mcp_supabase_apply_migration`, immediately create a matching placeholder file locally:

```sql
-- Query to get exact recorded name:
SELECT version, name FROM supabase_migrations.schema_migrations
ORDER BY version DESC LIMIT 1;
```

```bash
# Then create the file:
# supabase/migrations/{version}_{name}.sql
# Content: -- Applied via Supabase dashboard since the actual SQL is already in your database.
```

Local file count MUST match database migration count — mismatches cause CI/CD deployment failures (manifests as a misleading "Failed to bundle function" error).

**Health check — file count:**
```sql
SELECT COUNT(*) FROM supabase_migrations.schema_migrations;
```
Compare to: `ls supabase/migrations/*.sql | wc -l`

---

## Feature Flags

### Database-Gated (table: `feature_flags`)

| Flag | Status | What it controls |
|------|--------|-----------------|
| `quickbooks_auto_sync` | ❌ **DISABLED** | QB Settings card, "Sync from QB" button, Sync History, Backfill modal |
| `crew_dispatch_board` | ✅ **ON globally** (Oct 27 2026, decided by Chris) | Admin Crew Dispatch board at `/dispatch` + its sidebar entry (field-worker redesign PR 2) |
| `field_worker_v2` | ✅ **ON globally** (Oct 27 2026, decided by Chris) | Field-worker experience v2 (Rule 35): five-tab IA, Today project-first hero (Next Stop → "Your last site" fallback), NextStopChip, FieldTimeLanding, no visible timer. Validated end-to-end 2026-07-15 (docs/testing/FIELD_WORKER_V2_VALIDATION_RUNS.md) |

| `receipt_scan` | ✅ **ON globally** (Oct 27 2026, decided by Chris) | AI pre-fill of amount / vendor / date on Add Receipt (Rule 41). Pre-fill only, never gates Save. |
| `time_entry_note_required` | ✅ **ON globally** (turned on by Chris, Dec 16 2026) | A note is required on a time entry for any work order and for job 225-065 (Rule 50). Never for sick, vacation or holiday time. Asked in a pop-up when left blank. |
| `estimates_out` | ❌ **OFF globally**; ON for Chris's two accounts (Dec 28 2026) | The Estimates out page (`/estimates-out`, Sales), the "Estimate sent" card on a job (Rule 56) and the job's "Next step" card with Log touch (Rule 57). Admin and manager only either way. |
| `sales_finds` | ❌ **OFF globally**; ON for Chris's two accounts (Dec 31 2026) | The Finds page (`/finds`, Sales): what the sales scout found, with yes / no / later (Rule 58). Admin and manager only either way. |

*(Two more DB rows exist: `quickbooks_integration` has zero code consumers — dormant; `google_drive_import` gates the Drive import.)*

Re-enable with: `UPDATE feature_flags SET enabled = true WHERE flag_name = 'quickbooks_auto_sync';`

**Per-user overrides (Jul 2026):** `feature_flag_user_overrides` (`flag_id → feature_flags`, `user_id → auth.users`, `enabled`, UNIQUE per flag+user) lets a flag be ON for specific users while OFF globally (or vice versa). Resolution = override row wins, else global `enabled`. Client-side resolution via the `useDbFeatureFlag(flagName)` hook (reads global + own override; RLS lets every user read only their own override rows, admins read all). Admin UI at `/settings/feature-flags` (global toggles + per-user overrides + audit trail). Every change to `feature_flags.enabled` or any override row is logged to `feature_flag_audit` by the SECURITY DEFINER trigger `log_feature_flag_change()` — do NOT write audit rows from app code, and don't add flag state changes through paths that bypass these two tables.

**Global ON means everyone — individuals only matter as explicit force-OFFs (Oct 27 2026, decided by Chris).** All three rollout flags were flipped ON globally, then per-user ON overrides were added for the intended testers; Chris chose to keep the global ON. The rule going forward: when a flag is ON globally, do not reason about individuals — the only override worth creating is `enabled=false` to carve one person OUT (rare). ON overrides under a global ON are no-ops and just clutter (the 18 rows from Oct 27 are harmless and were left in place). When a flag is OFF globally, overrides are the rollout list. The admin page (PR #218) confirms every global toggle with the count of active users it changes, labels each global row "Everyone without an override follows this", and shows a dashed hint when overrides match the global value. The resolver is the pure `resolveFeatureFlag()` in [useDbFeatureFlag.ts](src/hooks/useDbFeatureFlag.ts) (override wins, else global, NULL ⇒ off), pinned by `featureFlagResolution.test.ts`. The hook also caps retries at 1 — AppLayout holds every field-only user on the loader until `field_worker_v2` resolves, so the default 3-retry backoff cost ~7s on a flaky connection before falling back to flag-off.

### Environment-Based (`.env` / Vite)

| Variable | Status | Controls |
|----------|--------|---------|
| `VITE_FEATURE_SCHEDULE` | ✅ Enabled | Gantt schedule view |
| `VITE_FEATURE_AIA_BILLING` | ✅ Enabled | AIA G702/G703 payment applications (Billing tab in Project Detail) |
| `VITE_FEATURE_CONTRACTS` | ✅ Enabled | Subcontractor contract generation — hides the "Generate Contract" button in `QuoteViewRoute` and `Quotes.tsx` when set to `false`. Kill-switch only; edge function + storage pipeline remain intact. |

---

## Key Architectural Rules

### 1. Database-First Financials
All financial calculations (margins, totals, projections) live in PostgreSQL triggers and functions — **not** in frontend code. Both `projectFinancials.ts` and `margin.ts` have been **deleted** — read financial data directly from the `projects` table and `reporting.project_financials` view. Use `actual_margin` (not the deprecated `current_margin`) and `adjusted_est_margin` (not the deprecated `projected_margin`). The deprecated columns still exist in the DB but all code references use the new names exclusively.

### 1a. Canonical `ProjectStatus` Type
`src/types/project.ts` is the **single source of truth** for `ProjectStatus`. All other type files (`profit.ts`, `profitAnalysis.ts`) import from it. **Never** define project status literals in other files — always import `ProjectStatus` from `@/types/project`.

### 2. Reporting Views
- `reporting.project_financials` — Primary source for all project financial reports (53 columns: core financials, margins, estimates, cost composition flags)
- `reporting.training_status` — Training completion data for reports

### 3. Reports Use the Builder
Training reports, time reports, and all other module reports integrate with the main report builder at `/reports` — there are **no separate report pages** for individual modules.

### 4. Toast Notifications
100% migrated to `sonner`. Use `toast` from `"sonner"` everywhere. **Never** use the old Radix toast / `useToast` hook.

### 5. Component Library
Use shadcn/ui components from `src/components/ui/`. Do not edit these base components directly — wrap or compose them in feature directories instead.

### 6. Project Categories
- `construction` — Normal jobs; visible across all views
- `system` — Internal tracking (SYS-000, 000-UNASSIGNED)
- `overhead` — Expense/receipt allocation only. Eight overhead projects exist:
  - `001-GAS` Gas Expense, `002-GA` General & Administrative, `003-AM` Auto Maintenance,
    `004-TOOL` Tools, `005-MEAL` Meals & Entertainment, `006-SICK` Sick Time,
    `007-VAC` Vacation Time, `008-HOL` Holiday Time

Field workers only see construction projects in the mobile time tracker.

### 6a. Project → Category Lock (overhead projects)
The `projects.default_expense_category` column (added Apr 2026) lets an overhead project declare a single forced expense category. When set, every expense on that project is forced to that category — by trigger at the DB level, by override in the CSV importer, and by a locked Category dropdown in the manual `ExpenseForm`. **Three layers**, so the rule survives any future code path.

| Project | Forced category |
|---|---|
| `001-GAS` | `gas` |
| `003-AM` | `vehicle_maintenance` |
| `004-TOOL` | `tools` |
| `005-MEAL` | `meals` |
| `006-SICK`, `007-VAC`, `008-HOL` | `labor_internal` |
| `002-GA` | *(intentionally NULL — G&A spend is heterogeneous)* |

**Implementation:**
- DB trigger `enforce_project_default_expense_category` on `expenses` (BEFORE INSERT/UPDATE) silently rewrites `category` when the project has a forced default. No error raised — the data just lands correctly.
- `enhancedTransactionImporter.ts` performs the same override before write, populating a `project_default_category` matchLog entry.
- `ExpenseForm.tsx` disables the Category dropdown and shows "Locked to … for project XXX-YYY" when an overhead project with a forced category is selected.
- `ExpenseImportModal.tsx` preview shows a "Will be set to … (rule for XXX-YYY)" hint per row.

**Verification SQL:**
```sql
-- Should return 0 misaligned for every project with a forced category
SELECT p.project_number, COUNT(*) FILTER (WHERE e.category != p.default_expense_category) AS misaligned
FROM projects p LEFT JOIN expenses e ON e.project_id = p.id
WHERE p.default_expense_category IS NOT NULL
GROUP BY p.project_number;
```

### 6b. CSV Import Categorization Precedence (May 2026)

`enhancedTransactionImporter.ts` decides an imported expense's `category` in this fixed precedence chain. Earlier wins:

1. **QB account → user DB mapping** (`quickbooks_account_mappings` table — admin-managed via `AccountMappingsManager`)
2. **QB account → static map** (`ACCOUNT_CATEGORY_MAP` in [importCore.ts](src/utils/importCore.ts))
3. **QB account → `resolveQBAccountCategory`** (additional static rules)
4. **Description keyword match** (text scan for `labor`, `subcontractor`, `material`, `lumber`, etc.)
5. **Project-default-category override** — Rule 6a. Forces overhead-project categories regardless of the above. Net effect: overhead projects always win even if the QB account or description suggested something else.
6. **Payee-type fallback** — NEW. Only fires when `category === OTHER` AND a payee was matched with a known `payee_type`. Mapping lives in `PAYEE_TYPE_TO_CATEGORY` at the top of `enhancedTransactionImporter.ts`:
   - `subcontractor` → `subcontractors`
   - `material_supplier` → `materials`
   - `equipment_rental` → `equipment`
   - `permit_authority` → `permits`
   - `internal_labor` → `labor_internal`
   - `management` → `management`
   - `other` → no override (leaves OTHER)
7. **Default OTHER** — last resort.

**Why payee-type sits at #6, not earlier**: QB account mappings are more specific than payee type (a subcontractor billing materials should categorize as MATERIALS via the QB account, not SUBCONTRACTOR via payee type). The fallback exists for the common case where the QB account path is generic (`Job Expenses`, `Cost of Goods Sold`) and the description has no trigger keyword — without the fallback, every such row falls to OTHER even though the matched payee tells us exactly what it is.

**Match log entry**: `algorithm: 'payee_type_fallback'`, `decision: 'auto_matched'`, `confidence: 80`. Surfaces in the post-import "Match log" debug view alongside `project_default_category`.

**Common pitfall**: do NOT add the payee-type fallback to the manual `ExpenseForm` or as a DB trigger. The user explicitly chooses category in the form and may have accounting reasons to mark a subcontractor's row as `other` (or any non-default). Auto-rewriting in those paths would silently override their intent. The override only runs in the CSV importer where the user is confirming bulk machine-suggested categories, not at point-of-data-entry.

**Verification**: after import, expenses imported under construction projects with known payee types should NOT be `other` unless the QB account mapping explicitly said so. Spot-check:
```sql
-- Construction-project expenses categorized as 'other' that have a known payee type:
-- ideally zero rows post-rule-6b, except where the QB account mapping legitimately said 'other'
SELECT e.id, e.expense_date, p.project_number, py.payee_name, py.payee_type, e.account_full_name
FROM expenses e
JOIN projects p ON p.id = e.project_id
JOIN payees py ON py.id = e.payee_id
WHERE p.category = 'construction'
  AND e.category = 'other'
  AND py.payee_type IN ('subcontractor', 'material_supplier', 'equipment_rental', 'permit_authority')
  AND e.transaction_type IN ('bill', 'expense', 'check')
ORDER BY e.expense_date DESC;
```

### 7. Receipts vs. Expenses
Receipts are **documentation only** — they do NOT feed financial calculations. Financial data comes from direct expense entry or QuickBooks CSV import.

### 8. AIA G702/G703 Payment Applications
AIA billing uses a three-layer data model: **Schedule of Values (SOV)** → **Payment Applications** → **Payment Application Lines**. The SOV is generated once from an approved estimate via the `generate_sov_from_estimate()` RPC. Each payment application creates G703 lines with cumulative progress via the `create_payment_application()` RPC. All financial calculations (line totals, retainage, G702 summary roll-ups) are handled by PostgreSQL triggers — **never** in frontend code. Approved change orders auto-append to the SOV via a trigger on `change_orders`. The feature is gated behind `VITE_FEATURE_AIA_BILLING`.

**Key tables**: `schedule_of_values`, `sov_line_items`, `payment_applications`, `payment_application_lines`
**Key RPC functions**: `generate_sov_from_estimate()`, `create_payment_application()`
**Key triggers**: `calculate_payment_line_totals` (line-level), `calculate_payment_application_totals` (roll-up to G702), `add_change_order_to_sov` (auto-append CO lines)
**PDF storage**: Generated G702/G703 PDFs are saved to Supabase Storage (`project-documents` bucket, path `{projectId}/aia-billing/`) and cross-referenced in both `payment_applications` (via `g702_pdf_url`/`g703_pdf_url`) and `project_documents` (for the Documents tab). Follows the same pattern as `reportStorageUtils.ts`.

### 9. Field Worker Project View (Field Schedule)
The field schedule (`/field-schedule/:projectId`) is the primary interface for field workers on mobile. It uses a **tab-based layout** with four tabs: Tasks, Notes, Media, Docs. Each tab shows a count badge.

**Key components:**
- `FieldScheduleTable` → `FieldTaskSection` (collapsible groups: Today/Active, This Week, Upcoming, Completed) → `FieldTaskCard` (expandable with Add Note + Mark Complete buttons; Add Note opens shared `NoteComposer` sheet — see Rule 15)
- `FieldQuickActionBar` — sticky bottom bar with Note / Camera / Attach buttons. Note opens the shared `NoteComposer` sheet (Rule 15); Camera/Attach are snap-and-forget quick-capture (Rule 14)
- `FieldMediaGallery` — read-only photo/video grid using `useProjectMedia` → `PhotoLightbox`/`VideoLightbox`
- `FieldDocumentsList` — filtered to field-relevant types only: `drawing`, `permit`, `license`, `specification`. Does **NOT** show contracts, reports, or receipts.

**Notes architecture (decomposed, unified Apr 18 2026 — see Rule 15):**
- `useProjectNotes` hook — query, mutations, upload (shared by every composer + timeline)
- `NoteComposer` — **single composer component** for mobile surfaces (bar, task card). Owns textarea + mentions + voice + attach + submit. See Rule 15.
- `NoteCard` — variant-based renderer (`'default'` | `'compact'`)
- `NoteInput` — legacy composer still used by desktop `ProjectNotesTimeline` resizable-panel layout. Slated for eventual replacement by `NoteComposer presentation="inline"`.
- `VoiceNoteButton` — self-contained audio recording + Whisper transcription (used internally by `NoteComposer`, and externally by legacy `NoteInput` via `voiceNoteSlot`)
- `ProjectNotesTimeline` — timeline shell with `hideComposer` prop (mobile Notes tab passes `hideComposer` so the bar is the sole entry point)

**Task card interaction model:** Tap to expand → see admin notes, then tap "Add Note" (opens sheet composer with `taskName` context) or "Mark Complete". Notes are created as project notes with task-name prefix (e.g., `**Framing:** North wall done`). No accidental completion — checkbox was replaced with a deliberate "Mark Complete" button.

**Time entry notes:** The `ManualTimeEntryForm` includes a `NotesField` component. Notes are stored in `expenses.description`. Auto-generated time range patterns in old entries are stripped via regex when loading for edit.

### 10. @Mention Tagging & In-App Notifications
Users can @mention team members in project notes. Tagged users see a notification badge.

**Mention format:** Stored inline as `@[Display Name](userId)` in `note_text`. Display layer parses tokens and renders as styled spans. Resolved on submit via `resolveMentions()` in `mentionUtils.ts`.

**Key tables:**
- `note_mentions` — junction table: `note_id` → `project_notes`, `user_id` → `auth.users`. Enables indexed "notes mentioning me" queries.
- `user_notifications` — generic notification store: `user_id`, `type` ('mention'), `title`, `body`, `link_url`, `is_read`, `reference_id`, `reference_type`. Designed for future notification types (approvals, training, etc.). Realtime enabled.

**Key components:**
- `MentionTextarea` — textarea that detects `@` keystrokes, shows filtered employee list. Mobile: bottom Sheet. Desktop: floating dropdown. Uses `useMentionableUsers` hook (queries `payees` where `is_internal=true`, `is_active=true`, `user_id IS NOT NULL`).
- `NotificationBell` — bell icon in mobile header with orange dot when unread mentions exist.
- `Mentions` page (`/mentions`) — lists unread notifications. Tap → navigates to `/field-schedule/{projectId}?tab=notes`. Mark individual or all as read.
- Sidebar: "Mentions" nav item with `badgeCount` (visible to all users).

**Data flow:** Note created → `useProjectNotes.addNote` resolves mentions → inserts `note_mentions` + `user_notifications` rows → real-time subscription fires → `useUnreadMentions` (TanStack Query with shared key) updates all instances (bell, sidebar, mentions page) → optimistic cache update on mark-as-read for instant UI response.

**Mentionable users:** Sourced via the `get_mentionable_employees()` SECURITY DEFINER RPC, which returns one row per role-holder regardless of payee state — see Architectural Rule 11 below. Display name resolution: `payees.payee_name` → `profiles.full_name` → email local-part.

### 12. Bounded `expenses` Queries (Apr 16, 2026)
The `expenses` table is growing past 1,000 rows (1,278 at time of writing). **PostgREST's default row cap is 1,000**, so any unbounded `.from('expenses').select(...)` without `.eq()`/`.in()`/`.range()` silently drops rows — the original symptom was the All Expenses search "078" returning 5 rows instead of 8.

**Three correct patterns for reading expenses:**

1. **Global list / search / filter** — use the `public.expenses_search` view via `useExpensesQuery` hook ([src/hooks/useExpensesQuery.ts](src/hooks/useExpensesQuery.ts)):
   - The view denormalizes `expenses + payees + projects` into one row per non-split expense with a single lowercased `search_text` column.
   - `WITH (security_invoker = on)` so RLS from underlying tables still applies (admins see everything, field workers see only their rows).
   - Hook uses `useInfiniteQuery` with `.range()` pagination, `count: 'exact'`, and maps filter state to PostgREST `.ilike`/`.in`/`.gte`/`.lte` clauses.
2. **Project-scoped reads** — always use `.eq('project_id', projectId)`. Filtered example: [src/hooks/useProjectData.tsx](src/hooks/useProjectData.tsx) (`.eq('project_id', projectId).eq('is_split', false)`).
3. **Counts / aggregates** — use `.select('*', { count: 'exact', head: true })` with filters. Example: [src/hooks/useUnapprovedExpensesCount.ts](src/hooks/useUnapprovedExpensesCount.ts).

**`ExpensesList` dual-mode**: when the `expenses` prop is provided it renders pre-filtered data (project route). When omitted it falls through to `useExpensesQuery` — the All Expenses page at `/expenses` relies on this.

**Admin-only exception (partially resolved Apr 16, 2026; regression caught Apr 18)**: `BulkExpenseAllocationSheet` applies server-side `.eq('is_split', false)` + `.range(0, 9999)` + `.order('expense_date', desc)` to its candidates query. The `is_split` + ordering fixes are real wins. However, `.range(0, 9999)` does NOT actually raise the server cap in this project (see Gotcha #23 correction) — the candidate list silently truncates at 1,000 rows. At 1,288 non-split expenses today the sheet is missing ~288 candidate rows. Flagged as a Medium Priority fix: loop pagination in the query (the pattern `ExpenseExportModal` now uses), or push an RPC that returns only un-correlated expenses server-side.

### 13. Cost Bucket Views on Cost Tracking (Apr 16, 2026 — SUPERSEDED May 21, 2026 by Rule 28)

> **Superseded.** The Buckets/Detail **tab toggle** and its components —
> `CostBucketView`, `CostBucketSummaryStrip`, `BucketHeaderRow`, `BucketEmptyState`, and the
> 1635-line `LineItemControlDashboard` table — were **deleted** when Cost Tracking was merged
> into a single **Cost Analysis** page (PR #99). See **Rule 28** for the current model.
>
> Still true and unchanged: the `useProjectCostBuckets` → `useLineItemControl` data chain, and
> the dynamic **labor cushion** `LaborCushionState` zones (🟢 `under_est` intact / 🟡
> `in_cushion` eroding, `remaining = bakedIn − (actual − estHours) × actual_cost_rate` / 🔴
> `over_capacity`). The "Other" bucket's recategorize-CTA data-hygiene signal also survives
> (now via `UnallocatedRow` + `RecategorizeOtherBucketSheet` on the unified page).

### 14. Global Mobile Action Bar (Apr 16, 2026; Note button migrated to NoteComposer Apr 18)

**[FieldQuickActionBar](src/components/schedule/FieldQuickActionBar.tsx)** is the single project-scoped capture/note affordance on mobile. Rendered ONCE in [ProjectDetailView](src/components/ProjectDetailView.tsx) — persistent bottom bar visible across every project detail route (`/projects/:id`, `/control`, `/documents`, etc.). Replaced the fragmented mix of per-page FABs and per-card inline inputs.

**Three-button standard** (Slack / WhatsApp / Linear convergent pattern):

| Button | Action | Flow |
|---|---|---|
| **Note** | Opens shared [`NoteComposer`](src/components/notes/NoteComposer.tsx) in `presentation="sheet"` — full composer with mentions, voice mic, and the in-composer Attach menu (Take Photo / Record Video / Upload File) | See Rule 15 |
| **Camera** | `useCameraCapture().capturePhoto()` direct call | Fast in-the-moment photo capture that lands as an attachment-only note with empty text — no composition |
| **Attach** | Hidden `<input type="file" accept="image/*,video/*,.pdf,...">` → native sheet | Same snap-and-forget pattern as Camera but for any file type |

**Why Camera + Attach stay as independent bar buttons** (instead of being folded into NoteComposer): they serve the *snap-and-forget* workflow (no text, no composition — just drop a photo/file and move on). Forcing users into a sheet for a zero-text note would be a regression. The composer is for **compose-and-send**; the bar's Camera/Attach are for **capture-only**.

**Sticky override for inline use**: `FieldQuickActionBar`'s outer div is `position: fixed bottom-0`. When a caller wants it inline, override with `[&>div:first-child]:!static [&>div:first-child]:!shadow-none` utilities. Bottom sheets render in Radix Portal at document root regardless of trigger position.

**Content padding**: the project detail main wrapper gets `pb-20` on mobile so scrollable content never ends up hidden behind the bar.

**Not rendered on `/field-schedule/:id`** — that route is outside `ProjectDetailView` and renders its own bar. If you add a new project-scoped mobile route, prefer putting it inside `ProjectDetailView`'s Outlet so it inherits the bar automatically.

### 15. Unified `NoteComposer` (Apr 18, 2026)

**[`NoteComposer`](src/components/notes/NoteComposer.tsx)** is the single composer surface for creating a project note. Replaces three parallel implementations that previously drifted independently: `FieldQuickActionBar`'s inline Note sheet, `FieldTaskCard.TaskActions`'s cramped per-task composer, and the top-of-tab `NoteInput` card on the Notes tab.

**Contract**:

```tsx
<NoteComposer
  projectId={...}
  taskName?={...}              // optional — prepends "**{taskName}:** " to stored note_text
  presentation="inline"|"sheet" // sheet opens in a bottom Sheet; inline embeds
  open={...} onOpenChange={...} // for sheet presentation
  onSubmitted?={...}
  placeholder?={...}
  enableVoice?={true} enableAttach?={true}
/>
```

**Internal behavior**: owns text/mentions/voice/attachment/submit. Uses `useProjectNotes` for mutations (no prop-drilled handlers), `useMentionableUsers` for @ suggestions, `useCameraCapture` for photos, `useVideoCapture` for videos, built-in `VoiceNoteButton`. On submit: `resolveMentions` → optional task prefix → optional `uploadAttachment` → `addNote`.

**Attach = single paperclip → labeled menu** (Take Photo / Record Video / Upload File). Each option routes to its dedicated capture hook or a docs-only file input:

- **Take Photo** → `useCameraCapture` (`accept="image/*"` — native picker offers camera OR library)
- **Record Video** → `useVideoCapture` (`accept="video/*"`)
- **Upload File** → hidden input (`accept=".pdf,.doc,.docx,.xls,.xlsx,.txt"`, docs only)

**Why separate code paths behind one button**: a combined `accept="image/*,video/*,.pdf,..."` input is flaky — iOS Safari sometimes drops the "Take Video" affordance, Android's combined picker deprioritizes camera access. Each hook is already tuned for its job; one visible affordance + three focused code paths beats one button with one compromised input.

**Three trigger points today**:

| Surface | Trigger | taskName |
|---|---|---|
| `FieldQuickActionBar` Note button | Tap opens composer sheet | none |
| `FieldTaskCard.TaskActions` "Add Note" button | Tap-expand task → tap Add Note → sheet opens | task name ⇒ `**Demo:** ...` |
| `ProjectNotesTimeline` desktop panel (not yet migrated) | — | — |

**NOT migrated yet**: `ProjectNotesTimeline` desktop timeline still uses the older `NoteInput` component (resizable panel layout). Fine for now; a future consolidation can evaluate whether `NoteComposer presentation="inline"` is a drop-in replacement.

**`ProjectNotesTimeline.hideComposer` prop**: callers whose surface already provides a note-entry path (`FieldSchedule.tsx:256` — has the bottom bar) pass `hideComposer` so the timeline renders list-only. Prevents two composers on one screen.

**Common pitfall**: don't prop-drill `addNote` or `uploadAttachment` handlers through to `NoteComposer` — it owns its mutations via `useProjectNotes` internally. Parents use `onSubmitted` (a void callback) for side effects like closing their own sheet or scrolling.

**Task-prefix format preserved exactly**: `**{taskName}:** {text}`. For attachment-only notes, the fallback body is the attachment type label (`Photo`, `Video`, or `{fileName}`) — matches the pre-existing `FieldTaskCard` "**Demo:** Photo" pattern and extends it to video/file.

### 16. Quote View / Edit / Compare Anatomy (Apr 21, 2026)

The quote detail surfaces (project-scoped `/projects/:id/estimates/quotes/:quoteId` and sidebar `/quotes` → View) share one presentational decomposition. The old "wrap the entire 1,638-line `QuoteForm` in `mode='view'`" pattern is **removed** from both surfaces — it bled pre-decision selection UI (competing-vendor "Quote Coverage" column, line-item checkboxes, project/estimate dropdowns) into post-approval views and rendered the contracts list twice. `QuoteForm` is now used only for `new` and `edit`.

**Four presentational cards compose the view** (all in [src/components/quotes/](src/components/quotes/)):

| Component | Role |
|---|---|
| [QuoteViewHero](src/components/quotes/QuoteViewHero.tsx) | Vendor identity · signed cost variance vs estimate (the "screaming number") · margin-if-accepted % with target-band coloring · `Status` pill (`QuoteStatusSelector`) · Edit / Contract / Compare buttons · Edit guard dialog when quote is accepted AND has a generated contract |
| [QuoteCoverageCard](src/components/quotes/QuoteCoverageCard.tsx) | Per-line-item EST → QUOTED → Δ rows; scope pills (Labor/Materials); rollup totals footer; amber "Unmatched" badge on quote_line_items with no `estimate_line_item_id` link |
| [QuoteDocumentsCard](src/components/quotes/QuoteDocumentsCard.tsx) | Unified doc home. **Quote from vendor** section: reuses existing `QuoteAttachmentUpload`, opens the PDF in the shared `PdfPreviewModal` (not a new tab). **Generated contracts** section: versioned list sorted `version DESC`, latest marked "Current" in orange, older versions fold into a "Show N previous versions" chevron. Uses `contracts.version` (integer, already in schema) and `contracts.status='superseded'` for labeling. |
| [QuoteNotesCard](src/components/quotes/QuoteNotesCard.tsx) | Auto-hides when empty. Renders `rejection_reason` + `notes` with labeled sections. |

**Peer comparison** — [QuoteComparisonPeer](src/components/quotes/QuoteComparisonPeer.tsx) replaces the old `QuoteComparison.tsx` (deleted). The old view was single-quote-vs-estimate margin math duplicated by the new hero. The peer view is genuinely different: per-line-item leaderboards ranking every quote that references the same `estimate_line_item_id`. Summary strip: lines-you-bid, with-competition, peer-vendors, you're-lowest-on. Per-line cards: rank badge (`#1 of N`), status pills, Lowest/You badges, delta-vs-estimate on each row, click-through to peer's view.

**Helpers live in [src/utils/quoteFinancials.ts](src/utils/quoteFinancials.ts)** — all client-side, no new queries needed (`useProjectContext().quotes` already has the full project set):
- `getSignedCostVariance(quote, estimates)` → powers the hero variance. Returns `status: 'under' | 'over' | 'on' | 'none'` — `'on'` is for exact-match cost (zero variance with a real baseline), `'none'` is for truly missing baseline. Don't conflate these.
- `getMarginIfAccepted(quote, estimates)` → margin %, target margin, status band (excellent / on-target / marginal / loss). Margin baseline is `getEstimateLineItemPrice` (customer sell), not cost.
- `getQuotePeersByLineItem(quote, allQuotes, estimates)` → per-line leaderboard data structure
- `countLineItemPeerQuotes(quote, allQuotes)` → # distinct OTHER quotes sharing ≥1 line item. Used to gate the `Compare vs N peers` button and the `QuotesTableView` 3-dot menu option.

**Two routes, same composition**:
- `/projects/:id/estimates/quotes/:quoteId` → [QuoteViewRoute](src/components/project-routes/QuoteViewRoute.tsx) (URL-based; Edit/Compare navigate to URLs)
- `/projects/:id/estimates/quotes/:quoteId/compare` → [QuoteComparePeerRoute](src/components/project-routes/QuoteComparePeerRoute.tsx) (peer leaderboard with URL-based navigation back to view)
- `/quotes` → [src/pages/Quotes.tsx](src/pages/Quotes.tsx) — in-page `view` state machine (`list` | `create` | `edit` | `view` | `compare`), uses the same four cards in `view` and the same peer component in `compare`

**Peer gating at line-item level** — [QuotesTableView.tsx](src/components/QuotesTableView.tsx) 3-dot menu's `Compare vs peers` item uses `countLineItemPeerQuotes`, not estimate-level count. Cross-estimate-version peer matching is NOT supported (schema has no `estimate_line_item_family_id`). If that becomes important, add the column via trigger on estimate revision — don't fall back to fuzzy (description, category) matching.

**Common pitfalls**:
1. Don't add back `QuoteForm mode="view"` on `/quotes` or the project-scoped route — that reintroduces the duplicate contracts list and the pre-decision selection UI.
2. `quote_line_items.estimate_line_item_id` can be null; `getQuotePeersByLineItem` filters these out silently. The Coverage card surfaces them as "Unmatched" so the PM knows the linkage is missing — leave that visible.
3. Gotcha #25 applies here too: both the actions cell AND the status cell in `QuotesTableView` need `<div onClick={e => e.stopPropagation()}>` wrappers. Row-click now opens View (not Compare) — without the guards, any click inside those cells navigates the page before Radix can open its popover.

### 11. Employees vs Payees (Apr 2026)

> **Users are the employees.** An employee is an `auth.users` row with at least one `user_roles` entry. The internal `payees` row (`is_internal=true`) is a **shadow record** that exists only to satisfy FK constraints on 7 accounting tables (`expenses`, `contracts`, `change_order_line_items`, `quotes`, `receipts`, `pending_payee_reviews`, `projects.owner_id`).

**The bridge is one column:** `payees.user_id` (uuid, nullable, FK to `auth.users(id)`, `ON DELETE SET NULL`). Setting it links the accounting record to the auth user. Nothing else makes the connection.

**Why this isn't collapsed into one table:** 600+ live expense rows reference internal payees. The accounting ledger is load-bearing history; we cannot rename or delete `payees`.

#### The unified surfaces

| Surface | What it does | Source |
|---|---|---|
| `/role-management` → Users & Roles table (single table) | One row per user with columns for Roles, **Messages**, **Expense & time setup**, Password, Sign-in, Actions. The three employee-facing attributes sit side-by-side: **Roles** (access), **Messages** (clickable On/Off toggle — backed by `profiles.can_be_mentioned`, defaults On if user has any role), **Expense & time setup** (payee state: Enabled / Not enabled (optional) / Required red for field workers / Unattached / Retired) with inline quick-fix buttons (Enable / Set up / Attach / Retire / Restore / Delete). The 3-dot menu has Edit / Reset Password / **Deactivate User** / Delete User. | Joins existing `get_user_auth_status` (users list) with `get_employees_audit()` keyed by `user_id`; Messages toggle writes via `set_user_can_be_mentioned(target_user_id, value)` SECURITY DEFINER RPC (admin-gated) |
| `@mention` autocomplete | Lists every active role-holder for any authenticated caller | `get_mentionable_employees()` RPC (SECURITY DEFINER bypasses cross-user RLS on profiles/auth.users) |
| `CreateUserModal` | Creates auth user → role. Auto-creates a linked internal payee **only when role is `field_worker`** (they log labor → expenses need `payee_id`). Admins/managers don't get an auto-payee — they don't need one unless they become project owners or receive expense allocations, and the admin can add one on demand from Role Management via the "Set up" ghost button in the Employee record column. | client-side after `admin-create-user` succeeds |
| `admin-disable-user` edge function (v102) | Bans auth → flips `profiles.is_active` → best-effort flips `payees.is_active=false` for the linked internal payee. Payee step is non-blocking; auth disable is the source of truth. Invoked from the **Deactivate User** menu item. | edge function |
| `admin-enable-user` edge function (v1, May 2 2026) | Inverse: unbans auth → flips `profiles.is_active=true` + clears `deactivated_at`/`deactivated_by` → best-effort flips `payees.is_active=true`. Rolls back the unban if the profile update fails so state stays internally consistent. Invoked from the **Reactivate User** menu item, which appears in the 3-dot menu only when `user.is_active === false`. | edge function |
| `PayeeForm` for `is_internal=true` payees | Banner + locked fieldset; only Notes editable. Redirects to Role Management. | UI lock |
| `/payees` page | Defaults to **excluding** internal employees. Selecting **Internal Labor** in the Type filter reveals them read-only (locked by `PayeeForm`). No separate toggle — the type filter is the single control. | `PayeesList` filter |

**UI surface history:** An earlier pass used a separate "Accounting Linkage" / "Employees" card above the Users & Roles table. That duplicated the user list and forced admins to mentally merge two views. Collapsed into the single Users & Roles table Apr 15, 2026 ([src/components/role-management/EmployeeAuditSection.tsx](src/components/role-management/EmployeeAuditSection.tsx) is still in the repo but unused — safe rollback point if needed).

#### Structural guardrails (DB level)

- **`idx_payees_user_id_internal_unique`** — unique partial index `ON payees(user_id) WHERE is_internal AND user_id IS NOT NULL`. Prevents a single auth user from having more than one linked internal payee. Auto-create handlers treat `23505` as benign (no-op success).
- `payees.user_id` FK → `auth.users(id) ON DELETE SET NULL` — deleting an auth user nulls the payee link but preserves the payee row + its expense history.
- **`sync_payee_provides_labor_on_role_change`** trigger (May 8, 2026) — fires on `user_roles` INSERT/DELETE for `role='field_worker'`. When a user gains/loses `field_worker`, automatically updates their LINKED payee's `provides_labor` to match. Touches:
  - `is_internal=true` payees (W2 employees) → flip to match
  - `is_internal=false AND payee_type='subcontractor' AND provides_labor=true` (sub-as-field-worker) → flip to match
  - Skips other linked vendor records (material_supplier, etc.). Skips unlinked payees (`user_id IS NULL`). No-ops when adding/removing `admin` or `manager` roles.

  Closes the role↔payee desync class. Symptom: admin gains `field_worker` role but stays `provides_labor=false` on their existing internal payee → page shows "Enabled" but they cannot clock time because `MobileTimeTracker`'s team-members picker filters `provides_labor=true`. Without this trigger, every role-change required admins to manually flip the payee. Now it's automatic and DB-enforced regardless of which code path adds/removes the role. Mirrors Rule 6a's pattern.

#### Common pitfalls

1. **Only field workers get auto-payees.** Admins and managers do not. They're allowed to have a payee (for project-owner assignments or occasional expense allocations) but the auto-create flow will not make one — it would clutter WorkerPicker and create unnecessary accounting records. Admin can add one on demand via Role Management → "Add anyway".
2. **`NO_PAYEE` is only a problem for field workers.** In `EmployeeAuditSection`, admin/manager users without a payee render in the collapsed "other users" section as valid, not as "needs attention". Field workers without a payee are red.
3. **Don't add an `app_role` enum value without UI guards.** `manager` exists but has zero assignments today; sidebars and time-entry forms already gate on `isManager`.
4. **Don't query `payees` directly for "who can be @mentioned".** The view of truth is the RPC. Querying payees misses role-holders whose payee row is missing or unlinked.
5. **Don't edit internal payees from `PayeeForm`.** They're locked. Use Role Management. The lock prevents drift between the auth side and the accounting side.
6. **Retire is the default soft-delete; hard Delete is reference-gated.** Role Management exposes two destructive actions on an Unattached employee record: **Retire** (flips `is_active=false`, always safe) and **Delete permanently** (hard `DELETE FROM payees`, which Postgres blocks via the 7 FK constraints if anything references it). The UI doesn't pre-check — the DB is the source of truth. On FK violation (`23503`) the hook translates the error into plain language and tells the admin to use Retire instead. The unique partial index on `(user_id) WHERE is_internal AND user_id IS NOT NULL` keeps "one active internal payee per user" invariant; inactive/retired ones are fine.
7. **Reactivation must flip all three flags — never reach into the Supabase dashboard** (added May 2 2026 after a real incident). Disabling a user via `admin-disable-user` writes three places: `auth.users.banned_until`, `profiles.is_active=false` (+ `deactivated_at`/`deactivated_by`), and (best-effort) `payees.is_active=false`. The Supabase auth dashboard's "Unban user" button only clears the first — the user remains stuck inactive in the app because `/role-management` reads `profiles.is_active` (via `get_user_auth_status`). Always reactivate via the **Reactivate User** menu item in the 3-dot menu (which calls `admin-enable-user` — see edge-function table above) so all three flags flip together. If you find yourself reaching for the Supabase dashboard's Unban button, stop — use the app UI instead. If a user is already in the half-unbanned state from a past dashboard click, the in-app Reactivate button is idempotent and will reconcile them.

#### Verifying linkage health (admin SQL)

```sql
-- "Needs attention" count:
--   PAYEE_NOT_LINKED or PAYEE_INACTIVE (always a problem), plus
--   NO_PAYEE for field workers only (admins/managers without payees are valid)
SELECT COUNT(*)
FROM public.get_employees_audit()
WHERE linkage_status IN ('PAYEE_NOT_LINKED', 'PAYEE_INACTIVE')
   OR (linkage_status = 'NO_PAYEE' AND 'field_worker' = ANY(roles));
-- Expect zero.
```

### 17. Unified Navigation Chrome (Apr 21, 2026)

Three navigation drift points were closed in one session:

**Breadcrumbs** — single [AppBreadcrumbs](src/components/layout/AppBreadcrumbs.tsx) component renders hierarchical context. Never `aria-current` on intermediate items — only on the terminal. Hidden when `items.length < 2` (a single crumb duplicates the PageHeader title). On mobile it's gated to `items.length >= 4` on project drill-in — at 3 the section selector pill already carries the identity, and stacking them makes the header too dense. The helper [useProjectBreadcrumbs](src/components/layout/useProjectBreadcrumbs.ts) reads `useLocation` + `useParams` and resolves quote/estimate labels from the `quotes`/`estimates` arrays already loaded by `useProjectData` — no extra fetches.

All 4 pre-existing ad-hoc breadcrumb renders ([BranchBidDetail.tsx](src/pages/BranchBidDetail.tsx), [Quotes.tsx](src/pages/Quotes.tsx), [AllRevenuesLineItemsReport.tsx](src/pages/AllRevenuesLineItemsReport.tsx), [AllExpensesLineItemsReport.tsx](src/pages/AllExpensesLineItemsReport.tsx)) migrated to the shared component. Do NOT render the primitive `<Breadcrumb>` directly in new code — always use `AppBreadcrumbs`.

**URL-driven state on sidebar pages** — `/quotes`, `/expenses`, `/projects` used to be in-page `useState<'list' | 'view' | 'edit' | ...>` machines that broke F5, deep-links, and shareable URLs. They are now URL-driven:
- `/quotes` → list; `/quotes/new` → create; `/quotes/:id` → view (the 4 presentational cards from Rule 16); `/quotes/:id/edit`; `/quotes/:id/compare` (peer leaderboard). All 5 routes mount the same `Quotes.tsx` — it derives `view` from `useParams` + `useLocation` and syncs `selectedQuote` from `quotes` by URL id via a `useEffect`. Preserves existing optimistic status updates.
- `/projects/new` → standalone route ([ProjectNew.tsx](src/pages/ProjectNew.tsx)) wrapping `ProjectFormSimple`.
- `/expenses?tab=overview|list|invoices|import-history` — `useSearchParams`, omits `tab` from URL on default (overview) for clean URLs.
- `/projects/:id/control?view=buckets|detail` — same pattern. Still reads localStorage as fallback when URL has no param (preserves returning-user preference without cluttering URL).

**Section selector fix** — [ProjectDetailView.tsx](src/components/ProjectDetailView.tsx) mobile now derives `currentSection` from `segments[2]` (position after `projects`/`:id`). Was reading `segments[segments.length-1]`, which collapsed to `"new"` / `:id` on deep routes and fell through `getSectionLabel`'s "Overview" default. Breadcrumbs surfaced the bug; this fix keeps the pill honest.

### 18. Schedule URL Unification + Role Access (Apr 21, 2026)

`/projects/:id/schedule` is now the **canonical schedule URL**. Behavior:

- Mobile (`useIsMobile()`) → [MobileScheduleView](src/components/schedule/MobileScheduleView.tsx) — the Tasks / Notes / Media / Docs tab experience lifted from the old `FieldSchedule.tsx` page. Uses `?tab=` query for active tab (matches the `/field-schedule?tab=notes` pattern mention notifications already depend on).
- Desktop → unchanged Gantt (`ProjectScheduleView`).

Legacy `/field-schedule/:projectId` is a `<Navigate>` redirect (`LegacyFieldScheduleRedirect` wrapper in [App.tsx](src/App.tsx)) preserving the query string so mention-notification deep-links like `/field-schedule/X?tab=notes` land on `/projects/X/schedule?tab=notes`. **Old `src/pages/FieldSchedule.tsx` is deleted.**

**Field-worker role access** — the AppLayout guard that bounces field workers from `/projects/*` to `/time-tracker` has a **single exemption**: `/projects/:id/schedule` (matched by `/^\/projects\/[^/]+\/schedule(\/|$|\?)/`). Other sub-routes (`/expenses`, `/control`, `/billing`, `/changes`, `/estimates`) are still blocked. Consequences:

- Field workers land on the canonical schedule URL correctly (redirect preserves their workflow).
- ProjectDetailView's mobile section-selector sheet is filtered by role via `getNavigationGroups({ isFieldWorker })` in [projectNavigation.ts](src/components/project-detail/projectNavigation.ts) — items carry a `fieldWorkerSafe` flag; field workers see only flagged items (today just Schedule). Prevents broken-dead-end UX where tapping Expenses would bounce them back.
- ProjectDetailView mobile header's back arrow routes to `/time-tracker` for field workers (not `/projects`, which would redirect them anyway).

When you add a new project sub-route that field workers should reach, you must: (a) mark the corresponding `NavItem` with `fieldWorkerSafe: true`, AND (b) widen the AppLayout exemption regex. Both — doing only one creates a broken nav entry.

### 19. Mobile Capture Bar Storage Routing (Apr 21, 2026)

[FieldQuickActionBar](src/components/schedule/FieldQuickActionBar.tsx)'s three buttons were all miswiring through `project_notes` (creating empty-text notes with `attachment_url`), silently. Fixed routing:

| Surface | File type | Writes to | Visible on |
|---|---|---|---|
| **Camera (bar)** | image only (`accept="image/*"`) | `project_media` via `uploadProjectMedia()` (captures `navigator.userAgent` as `device_model`, attempts `getCurrentPosition` for GPS) | Media tab |
| **Attach (bar)** | image / video | `project_media` via `uploadProjectMedia()` (no GPS — these are usually from library, not fresh captures) | Media tab |
| **Attach (bar)** | PDF / Word / Excel / txt | `project_documents` via `uploadProjectDocument()` with `document_type: 'other'` | Docs tab (new "Field Attachments" section) |
| **NoteComposer internal attach menu** | any | `note-attachments` bucket via `useProjectNotes.uploadAttachment` (unchanged) | Notes timeline, inline with the note's text |

Key artifacts:
- New: [`uploadProjectDocument()`](src/utils/projectDocumentUpload.ts) — sibling of `uploadProjectMedia`, same rollback-on-DB-failure pattern, `{projectId}/attachments/{timestamp}-{sanitizedName}` path.
- `FieldQuickActionBar` invalidates both `['project-media', projectId]`/`['project-media-count', projectId]` AND `['project-documents', projectId]`/`['project-docs-count', projectId]` on every upload — Gotcha #27 fanout.
- [FieldDocumentsList](src/components/schedule/FieldDocumentsList.tsx) and `MobileScheduleView`'s docs-count query both include `'other'` in the type filter so field-attached PDFs are visible. New "Field Attachments" section label in FieldDocumentsList.

**Principle** — the bar's Camera/Attach are "capture and forget" flows. A raw photo with no words belongs in Media. NoteComposer's internal attach is the "compose and send" flow — a photo captioned "drywall finished, punctures need patching" belongs on the Notes timeline with that text. Don't collapse these surfaces.

### 20. Note-Attached Media on the Media Tab (Apr 21, 2026)

**Read-side UNION**, not a data migration. [`getProjectMediaList`](src/utils/projectMedia.ts) loads `project_media` as before, then queries `project_notes` for rows with non-null `attachment_url` and `attachment_type IN ('image','video')`, maps them to the `ProjectMedia` shape with `source: 'note'`, and merges both lists sorted by `taken_at ?? created_at`. No schema change, no dual-write.

Note-sourced `ProjectMedia` rows have:
- `id: \`note:${noteId}\`` — prefix so downstream code can distinguish. `MediaCommentsList` keyed on this id returns no rows (correct — the note IS the thread).
- `caption`: set to the note's `note_text`.
- `note_id`, `note_text`: populated for deep-linking.
- No `latitude`/`longitude`/`device_model`/`duration` (note attachments don't carry EXIF).

[PhotoLightbox](src/components/PhotoLightbox.tsx) guards when `source === 'note'`:
- No Delete button (ambiguous ownership; the note is the parent record).
- No Caption button (the note text IS the caption).
- No MediaCommentForm/List (the note is the conversation thread).
- Info badge: "Shared in a project note — edit or delete from the Notes tab."

[MobileScheduleView](src/components/schedule/MobileScheduleView.tsx)'s media tab badge count uses `Promise.all` of `project_media` + note-attachments so it stays honest. **Known limitation**: no realtime subscription on `project_notes` for the Media tab — updates land on next refocus (TanStack Query staleTime). Low-priority follow-up if realtime becomes important.

**Don't migrate existing note-attachments to `project_media`** — the buckets' URL conventions (`note-attachments` stores public URLs in `attachment_url`; `project_media.file_url` stores storage *paths* that the app signs at read time — note the `project-media` bucket itself is actually public as of Jul 2026, the signed-URL flow is app convention) and metadata shape are different. The read-side merge is the long-term design.

### 21. Timeline Story View Polish (Apr 21, 2026)

[TimelineStoryView](src/components/TimelineStoryView.tsx) was rebuilt. The previous `h-40 object-cover` killed portrait-phone photos and left empty gray blocks where thumbnails failed. The new version:

- `max-h-[360px] object-contain` on thumbnails with `bg-black/5` letterbox — natural aspect preserved for every device.
- Sticky date headers with semantic labels (`Today` / `Yesterday` / `Friday, Apr 10` / `April 10, 2026` for out-of-year), `Apr 10, 2026 · 2 items` subcaption.
- Vertical spine (1px gray) with orange-ringed dot markers on each entry.
- Entry header strip: time (tabular-nums) + chips — `Video` / `From note` / device label via [`formatDeviceLabel`](src/utils/formatDeviceLabel.ts) (`"iPhone · Safari"` — NOT the raw 4-line UA, which still lives in the DB for forensics).
- Human-readable location (`location_name` preferred; falls back to compact "GPS" pill when only coords are present; lightbox still shows precise coords).
- Hover/focus affordances with `focus-visible:ring-2` for keyboard nav.
- Empty state message when no media in the period.

Raw UA is still stored on upload (all pipelines set `device_model: navigator.userAgent`). Only the display layer formats. Never render `device_model` raw — always through `formatDeviceLabel(raw)`.

### 22. Leads Detail Page Mirrors Project Detail Shape (Apr 23, 2026)

Leads was the last area still using pre-April-2026 mobile patterns (raw page header, `MobileTabSelector` dropdown for tabs, single-file attach, no sheet composer). This session brought it to parity with the Project Detail experience.

**New siblings in [src/components/bids/](src/components/bids/)**:

| Component | Sibling of | Delta |
|---|---|---|
| [`BidQuickActionBar`](src/components/bids/BidQuickActionBar.tsx) | [`FieldQuickActionBar`](src/components/schedule/FieldQuickActionBar.tsx) | Same Note / Camera / Attach three-button `fixed bottom-0` shape. Note opens `BidNoteComposer`. Camera navigates to the existing GPS-aware `/leads/:id/capture` page (not in-place). Attach uses `useBidMediaUpload.upload` which auto-routes by MIME into `bid_media` with `file_type` image/video/document. |
| [`BidNoteComposer`](src/components/bids/BidNoteComposer.tsx) | [`NoteComposer`](src/components/notes/NoteComposer.tsx) | Textarea + `VoiceNoteButton` + Send. `presentation="inline" \| "sheet"`. **Does NOT support @mentions** (no `bid_note_mentions` table), **does NOT support note-attachments** (`bid_notes` has no `attachment_url` column). Those are explicitly out of scope — Camera/Attach on the bar cover the capture-and-forget flow. |

**[BidNotesTimeline](src/components/BidNotesTimeline.tsx) `hideComposer` prop** mirrors [`ProjectNotesTimeline.hideComposer`](src/components/ProjectNotesTimeline.tsx) from Rule 15. Mobile surfaces pass `hideComposer` so the bar's sheet is the sole entry point.

**Mobile tab strip matches [`MobileScheduleView`](src/components/schedule/MobileScheduleView.tsx), not `MobileTabSelector`.** The detail page uses a custom horizontal tab strip with count badges (`Notes N`, `Media N`, `Docs N`) via `useBidNotes` + `useBidMedia`. Use `MobileTabSelector` dropdown ONLY for list pages (Expenses, Projects); detail-page tabs with badges use the strip pattern.

**Row-action semantics on [EstimateActionsMenu](src/components/EstimateActionsMenu.tsx)** clarified:
- **Duplicate Estimate** → `navigate('/projects/:id/estimates/new?sourceEstimateId=...')` → `EstimateForm`'s auto-copy effect populates line items **locally**. DB write only on explicit Save.
- **New Estimate for Project** → `navigate('/projects/:id/estimates/new')` → blank form scoped to this estimate's project.
- Previous implementation called `create_estimate_version` RPC on menu click, which eagerly persisted a row. Cancel then left an orphan draft. Now both actions are cancel-safe (see Gotcha #39).
- **Version lineage** (`parent_estimate_id`) is only created via the `New Version` button on [ProjectEstimatesView](src/components/ProjectEstimatesView.tsx). Duplicate now creates an independent standalone copy — different semantics, both intentional.

**Multi-file bulk upload** on mobile Attach surfaces: `BidQuickActionBar`, `FieldQuickActionBar`, and `BidDocumentUpload` all accept `multiple` now. `BidMediaBulkUpload` was already bulk on desktop. Sequential upload loop per file (not parallel — hook state races), aggregated toast for batches > 1. **Toast ownership lives with the caller, not the hook** — see Gotcha #42. Camera buttons stay single-shot by design (device camera, "take one photo now" mental model).

**Mounting pattern for `BidQuickActionBar`** (PR #37, May 2026). The bar MUST render as a SIBLING of `MobilePageWrapper`, not a child. Wrap the page return in `<>...</>` and put `<BidQuickActionBar>` after `</MobilePageWrapper>`. Mounting it inside the wrapper breaks `position: fixed bottom-0` anchoring on iOS Safari — the bar floats mid-screen on tall pages instead of pinning to the viewport bottom. See Gotcha #41 for the diagnosis.

**Mobile Media tab is single-affordance** (PR #38, May 2026). On mobile the only way to add files is the bottom bar's Attach button (multi-file via `<input multiple>`). Two visible affordances were trimmed:
- `BidMediaBulkUpload` ("Upload Files" card next to the tab row) is gated behind `!isMobile` in [BranchBidDetail.tsx](src/pages/BranchBidDetail.tsx). Bulk capability stays via the bar's Attach; the rich per-file progress card stays as the desktop affordance (where there's no bottom bar).
- The grid/list view toggle in [BidMediaGallery](src/components/BidMediaGallery.tsx) is gated behind `!isMobile`. Mobile locks to grid (Google Photos / Apple Photos pattern). The toggle's two icon buttons used to fight the filter pills for ~80px of width on a 393px viewport — clipping "Videos (N)" once counts grew to 2+ digits. Hiding it lets the filter pills own the row regardless of count length.

**Camera divergence is intentional.** `FieldQuickActionBar` Camera = native picker → upload (~2 toasts, no dedicated page). `BidQuickActionBar` Camera = `navigate('/leads/:id/capture')` → dedicated GPS-aware preview/caption page. The dedicated page is heavier but fits the lead-documentation workflow where explicit GPS capture has business value (you're photographing a physical site for a quote). Field captures already happen on a known project site, so the lighter pattern wins there. Don't try to collapse them — the divergence is by design.

### 23. `PageHeader.mobileActions` Contract (May 2026)

`PageHeader` was historically a desktop-first component: `actions` (a ReactNode of buttons in the right-rail) was silently dropped on mobile. Pages that needed actions on phones invented per-page workarounds — fixed FABs, inline action strips, or just lost the action. Audit found Dashboard's "Refresh" and Reports' "+ New Report" disappeared on mobile entirely with no fallback.

The contract is now explicit: pages pass two slots.

```tsx
<PageHeader
  icon={LayoutDashboard}
  title="Dashboard"
  description="Overview of projects and activities"
  actions={
    <Button variant="ghost" size="sm" onClick={handleRefresh} disabled={isRefreshing}>
      <RefreshCw className={cn("h-4 w-4 mr-2", isRefreshing && "animate-spin")} />
      Refresh
    </Button>
  }
  mobileActions={[
    { label: isRefreshing ? "Refreshing..." : "Refresh", icon: RefreshCw, onClick: handleRefresh, disabled: isRefreshing },
  ]}
/>
```

**Rendering:**
- Desktop (≥768px): `actions` ReactNode renders unchanged in the right-rail (legacy behavior preserved).
- Mobile + no `mobileActions`: AppLayout's mobile header already shows the page title; PageHeader renders only the orange accent line (legacy mobile behavior preserved).
- Mobile + `mobileActions` provided: a slim right-aligned row with a `MoreVertical` (`⋮`) button renders above the accent line. Tapping opens a Radix `DropdownMenu` with each action as a `min-h-[44px]` item (touch target compliant).

**Dev-mode warn:** If `actions` is set but `mobileActions` is undefined on mobile, PageHeader logs once per mount via `useEffect`:
```
[PageHeader] "Dashboard" has `actions` but no `mobileActions` — actions are not surfaced on mobile.
```
This is intentional friction so future page authors don't silently lose mobile actions. To opt out, either provide `mobileActions=[]` (empty array suppresses the warn) or use a FAB pattern outside the header.

**`PageHeaderMobileAction` type:** `{ label, icon?, onClick, disabled?, variant?, divider? }`. `divider: true` renders a `DropdownMenuSeparator` BEFORE the item — use to group destructive actions or grouped sub-actions away from the primary list.

**Common pitfall:** wrapping the desktop `actions` content in `<div className="hidden sm:flex">…</div>` doesn't help — the wrapper is still present so the dev-warn doesn't fire, but no actions render on mobile. Use `mobileActions` instead. Existing FAB patterns (Projects, Expenses, Leads) are still valid for primary "+ Create" actions; the kebab is for secondary actions.

### 24. `isFieldWorkerOnly` vs `isFieldWorker` (May 2026)

`RoleContext` exposes both `isFieldWorker` (the user has the `field_worker` role at all) and `isFieldWorkerOnly` (the user has `field_worker` AND NOT `admin` AND NOT `manager`). They look interchangeable but they are NOT — picking the wrong one causes admin users with the field_worker role attached (a real configuration: an admin who occasionally clocks time) to see the field-worker-only UX instead of admin tools.

| Use case | Gate |
|---|---|
| "Hide admin tools from this user because they're a field worker" | `isFieldWorkerOnly` |
| "Show field-worker-aware UI affordances even to admins who happen to clock time" | `isFieldWorker` |

**Concrete examples:**

`isFieldWorkerOnly` (defensive — restrict admin tools):
- Slim project card variant (admins want the rich KPI card even if they have field_worker too)
- "Receipts" sidebar deep-link entry (admins reach receipts via Time Tracker tab strip)
- Hide "Edit Project" pencil button on `ProjectDetailView` (admins still need to edit)
- Hide section selector dropdown on `ProjectDetailView` (admins navigate the full project)
- AppLayout role-based redirects (admin should not be bounced to `/time-tracker`)
- Default status filter on `/projects` (admins want unfiltered)
- Hide "+ New Project" FAB (admins still create projects)
- `useSmartNavigation` project-card routing (May 22, 2026) — tapping a project card on mobile (`MobileListCard` in `ProjectsList`) routes admin/manager users to `/projects/:id` (full detail) and field-worker-only users to `/field-media/:id`. Originally gated on `isFieldWorker`, so an admin who also held the field role was sent to `/field-media/:id` instead of project details. Now `isFieldWorkerOnly`. Field-only users never reach this path on `/projects` anyway — they get the slim card → `handleViewDetails` → `/projects/:id/schedule` (matching the Time Tracker FAB). The same hook also drives the post-capture nav on `FieldPhotoCapture`/`FieldVideoCapture`, so admin+field now lands on `/projects/:id` there too.
- Project header back-arrow fallback (PR [#167](https://github.com/Cradcliff187/profitbuild-dash/pull/167), Jul 16 2026) — **was** `navigate(isFieldWorker ? "/time-tracker" : "/projects")`. Chris (admin **+** field_worker) reported "back buttons take me to old time tracker": `isFieldWorker` was true for him → `/time-tracker`, and [TimeTracker.tsx](src/pages/TimeTracker.tsx) gates the NEW `FieldTimeLanding` on `isFieldWorkerOnly`, so he fell through to the OLD `MobileTimeTracker`. Now: natural back — `navigate(-1)` when `location.key !== 'default'`, else `isFieldWorkerOnly ? '/' : '/projects'`. **The `/time-tracker` branch is removed entirely**, so no account can reach the old tracker from this button.

`isFieldWorker` (informational — adapt UI for any user with the role):
- `getNavigationGroups({ isFieldWorker })` filters to `fieldWorkerSafe` items in the mobile section sheet — admins-who-clock would still want to see Schedule prioritized

**Symptom of getting it wrong:** an admin loads `/projects` on mobile and sees the field-worker slim cards (no financials) instead of the rich KPI cards. Or an admin gets bounced from `/` to `/time-tracker`. Both happened during R3 development before `isFieldWorkerOnly` was introduced. If you see either symptom, grep for `isFieldWorker` in the file and consider whether the gate should be `isFieldWorkerOnly`.

### 25. Invoice Generation Pipeline (May 2026)

A near-1:1 sibling of the contract pipeline (Architectural Rule §1 + the contract-modal pattern), kept deliberately separate so the AIA G702/G703 jsPDF flow stays untouched.

**Trigger rule** (load-bearing, do not change without re-reading): an invoice can ONLY be generated once a `project_revenues` row exists. The Generate Invoice action is a row action on `RevenuesList` — there's no path to create an invoice from a project that has no booked revenue. The user enters the revenue first (via `RevenueForm` or CSV import), then generates the invoice document from it.

**Three layers**:

1. **Storage**: `invoice-templates` private bucket holds `rcg-invoice-template.docx` with `{{TOKEN}}` placeholders. Re-upload via `npm run upload:invoice-template` (script reads `docs/rcg-invoice-template.docx`). The Supabase CLI's `storage cp ss:///` works with `SUPABASE_ACCESS_TOKEN` PAT alone — does NOT need the service role key. Re-upload requires a `--yes`-flagged `rm` first because PostgreSQL trigger `storage.protect_delete()` blocks direct `DELETE FROM storage.objects`.

2. **Edge functions**:
   - [`generate-invoice`](supabase/functions/generate-invoice/index.ts) — fork of `generate-contract`. Same JSZip + `replacePlaceholders` + `normalizePlaceholderRuns` pipeline. Inserts `invoices` row + `invoice_revenues` junction row (Phase-2-ready for aggregation) + `project_documents` cross-link with `document_type: 'invoice'`. Internal reference format: `INV-{ClientInitials}-{ProjectNumberDigits}-{NN}`.
   - [`generate-invoice-description`](supabase/functions/generate-invoice-description/index.ts) — small (~165 lines) OpenAI `gpt-4o-mini` call (uses existing `OPENAI_API_KEY` secret). Takes `{projectId, estimateId?}`, finds the approved current-version estimate's line items, returns `{description: string, reason: 'ok'|'no_approved_estimate'|'no_line_items'|'error'}`. Returns blank string when no approved estimate exists — the modal toasts and leaves the description blank for manual entry.

3. **Frontend**:
   - [`InvoiceGenerationModal`](src/components/invoices/InvoiceGenerationModal.tsx) — 3-step stepper (configure → preview → complete), accordion sections for Bill To / Project / Invoice Details. **Auto-draft from estimate** button calls the AI hook on demand; user can edit afterward.
   - [`useInvoiceData`](src/hooks/useInvoiceData.ts) — Promise.all of project + revenue + clients + company_settings. Composes `InvoiceFieldValues`. Critical: `formatProjectNameNumber(...,null)` — pass `null` for client name to avoid duplicating the customer between Project field and Bill To. (Originally passed `project.client_name`; the docx then rendered `[225-005] Project Name - Client Name` while Bill To also showed `Client Name`, redundant and pushed Project field to wrap on three lines.)
   - [`RevenuesList`](src/components/RevenuesList.tsx) — row 3-dot menu shows `View Invoice` (Print/Save as PDF + Download DOCX, mirroring `InvoiceGenerationSuccess`'s desktop+mobile split) when `latest_invoice` is loaded. New always-visible **Doc** column shows green `FileCheck2` icon when an invoice has been generated, em-dash placeholder otherwise. Mobile cards get a green `DOC` badge.
   - [`Expenses.tsx`](src/pages/Expenses.tsx) — `fetchRevenues` now does a 4th query against `invoice_revenues` join with embedded `invoices` rows, builds `latestInvoiceMap` and `invoiceCountMap` (latest by `version DESC`), merges into `ProjectRevenue`. Lazy-loads only — Phase 2 may want a server-side view if revenues per page exceeds the 1000-row cap.

**Database**:
- `invoices` (mirrors `contracts` shape: `internal_reference UNIQUE`, `version`, `status` CHECK constraint, `field_values jsonb`, `docx_url`, `pdf_url`, FK on `project_id` ON DELETE RESTRICT, `client_id` ON DELETE SET NULL).
- `invoice_revenues` junction (`invoice_id` ON DELETE CASCADE, `revenue_id` ON DELETE RESTRICT). One row per revenue in Phase 1; multiple rows per invoice when Phase 2 ships aggregation.
- `delete_related_project_documents_invoice()` trigger BEFORE DELETE — mirrors the contracts cascade pattern; matches `project_documents.file_url = OLD.docx_url|pdf_url`.
- RLS: admin/manager full access, field workers blocked. Field-worker route allowlist (Gotcha #44) does not include any invoice path.

**Out of scope (Phase 2)**:
- Multi-revenue aggregation UI (data model already supports it)
- AIA tab "Generate Invoice" button (AIA stays as-is)
- PDF generation (currently `outputFormat: 'pdf' | 'both'` produces docx only with a console warning — same as the contract function)
- Email-send via Resend
- QuickBooks bidirectional sync

**UX consistency contract**: any new surface that shows a generated invoice must use the same two helpers as `RevenuesList`'s `openInvoicePreview` and `downloadInvoiceDocx`, OR the same two `InvoiceGenerationSuccess.tsx` button handlers. Desktop = Print/Save as PDF (Google Drive `gview` preview) + Download DOCX. Mobile = Download DOCX only. Don't add a third path; if you find yourself wanting one, factor the two helpers into a shared util first.

**Common pitfalls**:
- Parent components like `Expenses.tsx` maintain their OWN hardcoded copies of column lists (`defaultColumns` + `allColumns`) for `localStorage` migration. When you add a column to `REVENUE_COLUMNS` in `RevenuesList.tsx` or `EXPENSE_COLUMNS` in `ExpensesList.tsx`, you must also add it to the parent's hardcoded arrays AND the `expenseColumnDefinitions`/`revenueColumnDefinitions` for the `ColumnSelector` count display. Symptom of forgetting: column appears in the table but the counter shows wrong total like `Columns (11/10)`. See Gotcha #50.
- Don't re-add `- ClientName` to the project field on invoices. Bill To already carries the customer; duplicating it forces line-wrap in a tight cell and just looks redundant.
- The `invoice-templates` bucket is private (no policies). Only the edge function (service role) can read it. Don't attempt to fetch the template from the frontend.

### 26. Header-Level Discount on Estimates / Quotes / Change Orders (May 20, 2026)

Internal discount at the header (one per estimate/quote/CO), not at the line-item level. `discount_type` ∈ {`'percent'`, `'fixed'`}, `discount_value` numeric. `discount_amount` is computed and persisted by DB triggers — never written from the frontend, never derived in JS at read time.

**Tables**: `estimates`, `quotes`, `change_orders` (all three carry `discount_type` / `discount_value` / `discount_amount`).

**Triggers do the math** (per Architectural Rule 1):
- `compute_estimate_totals_for_id(uuid)` and `compute_quote_totals_for_id(uuid)` recompute `total_amount` + `discount_amount` whenever a line item or the parent discount changes.
- AFTER triggers fire on both the line-items table (line changes) AND the parent table (discount changes).
- `sync_change_order_totals` extended to apply the discount to `client_amount` + `margin_impact`. **Cost is unchanged by discount** — that's the entire point. Discount is a margin concession, not a cost concession.

**Customer PDFs unchanged**: line items still render at full price; the final Total already reflects the discount because PDFs read `total_amount` which the trigger has already discounted. NO discount line is added to the PDF. This is by design — the discount is a silent concession.

**Internal UI shows it**:
- Composer: shared [`DiscountInput`](src/components/forms/DiscountInput.tsx) (percent / fixed $ toggle, live computed-dollar preview), wired into `EstimateForm`, `QuoteForm`, `ChangeOrderForm`.
- Read: [`EstimateSummaryCard`](src/components/EstimateSummaryCard.tsx) recomputes profit / margin / contingency from the discounted subtotal; [`QuoteViewHero`](src/components/quotes/QuoteViewHero.tsx) shows the discount under the variance block; [`ProjectEstimatesView`](src/components/ProjectEstimatesView.tsx) shows `− $X discount` inline on estimate cards.

**Carry-forward on versioning**: `create_estimate_version()` RPC carries forward `discount_type` + `discount_value` to the new version alongside line items. See Architectural Rule 27.

**Approved estimate → project**: when a discounted estimate is approved, the existing `update_project_contracted_amount` chain reads `total_amount` from the estimate, which the trigger already wrote with the discount applied. So `projects.contracted_amount` carries the discounted figure. Contingency follows automatically.

**Deferred follow-up — AIA SOV mismatch**: `generate_sov_from_estimate()` and `add_change_order_to_sov` use pre-discount line totals. On a project using BOTH AIA billing AND a discounted estimate/CO, the SOV's `original_contract_sum` will not match `projects.contracted_amount`. Zero affected projects at ship time. Future fix needs a UX decision (scale lines / inject discount line / block the combo). See [docs/DISCOUNT_FEATURE_PLAN.md](docs/DISCOUNT_FEATURE_PLAN.md#open-items-deferred-to-a-future-pass).

**Common pitfalls**:
- Don't compute `subtotal - discount_amount` in the frontend — `total_amount` already accounts for it. Subtracting again produces wrong margins.
- Don't write `discount_amount` directly. The triggers overwrite on next recompute; you'll fight a phantom.
- `DiscountInput`'s toggle is per row, not global. The previously-saved mode (percent vs fixed) is restored on edit.
- `discount_value` semantics depend on `discount_type`: at `'percent'` it's the percent (e.g. `5` = 5%); at `'fixed'` it's the dollar amount. The single `discount_amount` column is the computed dollar value regardless of mode — always trust that for math.

### 27. `create_estimate_version` Re-points Quote FKs (May 20, 2026)

When a new estimate version is created via the `create_estimate_version()` RPC, every `quote_line_items.estimate_line_item_id` that referenced a line on the SOURCE version is updated to point at the corresponding new line on the NEW version. Accepted quotes carry forward; they don't get orphaned.

**Why this matters** (the bug before May 20, 2026): prior behavior silently orphaned accepted quotes whenever someone clicked "Create New Version" on an approved estimate. The quote stayed pointing at the now-superseded line, so the cost-tracking dashboard + `actual_cost` rollup lost the quoted commitment without any error or warning. A live audit found 5 such orphans across 2 projects (225-012 ×3, 225-037 ×2). 4 were repaired in a one-shot data migration; the 5th had no v2 equivalent line and needs manual UI resolution.

**Pairing algorithm**: PL/pgSQL `FOR` loop ordered by `(sort_order, id)`. For each source line, the RPC `INSERT`s a copy into the new estimate, captures the new id, and `UPDATE`s `quote_line_items` pointing at the source line to point at the new id. Deterministic when `sort_order` is duplicated within the source estimate ("first occurrence wins").

**What's NOT re-pointed**: quotes that already pointed to a DIFFERENT estimate version (not the source). Correct — we only re-point quotes that were on the source.

**What's NOT supported**:
- Lines that are dropped in the new version: no target to re-point to, orphan stays. Manual data hygiene call.
- Lines renamed/split/merged: the RPC is a 1:1 copy, so this can't happen via versioning. If a future "scaling versioning" mode breaks the 1:1, the pairing logic needs rethinking.

**Common pitfalls**:
- Do NOT add a "one accepted quote per estimate_line_item" guard at the data layer assuming it must hold. After re-pointing, it IS possible for two quotes that were each accepted on different versions of the same line to converge on the same new line. A live data-hygiene issue on 225-037 (A&B Flooring + Grey Street both accepted on v2's Flooring line, $19,672 quoted vs $10,688 estimate) demonstrates this. Resolution is a PM-level decision (reject one), not a code change.
- Don't assume the source estimate's line `id`s remain valid after versioning — they do (the source isn't touched), but `quote_line_items` rows now point at the NEW estimate's line ids. If you're debugging "why did this quote's FK move", check the parent estimate's `parent_estimate_id` chain — the quote followed a newer version via this RPC, which is correct.

**Extended to expense correlations + labor columns (Jun 1, 2026 — see Gotcha #65)**: the same copy loop now ALSO re-points `expense_line_item_correlations.estimate_line_item_id` (allocated actuals carry forward like quotes) AND carries forward the labor columns (`labor_hours`/`billing_rate_per_hour`/`actual_cost_rate_per_hour`) the copy had been silently dropping.

**Rewritten Jul 14, 2026 (field-worker redesign PR 2b — fixes the delete-after-repoint bug, Gotcha #69):**
the RPC is now `create_estimate_version(source_estimate_id uuid, new_version_number int DEFAULT NULL, p_line_items jsonb DEFAULT NULL)` (the old 2-arg signature was DROPPED — an added defaulted param is a new overload in Postgres, and keeping both made 1-arg calls ambiguous). Two paths:
- **`p_line_items IS NULL` (legacy)**: copy every source line + re-point dependents onto the copy — unchanged, except the re-point set now also includes `crew_day_assignments.estimate_line_item_id`.
- **`p_line_items` provided (form path)**: inserts the CALLER's line items directly (no throwaway copies), and re-points `quote_line_items` + `expense_line_item_correlations` + `crew_day_assignments` from each element's `source_line_item_id` to the new line (with an ownership guard — the source line must belong to `source_estimate_id`). `EstimateForm` uses this path: `handleCopyFromChange` stamps `sourceLineItemId` on every seeded item (and now also carries the labor columns it used to drop), and the save branch passes the ACTUAL seeded source (`copyFromEstimate`, falling back to root) — not always root as before. The form's old DELETE-copies-then-reinsert block is gone.
- `EstimatesCardView.createNewVersion` no longer calls the RPC eagerly on click (it re-pointed production FKs onto a draft the user might never save — Gotcha #39 family); it navigates to `/projects/:id/estimates/new?sourceEstimateId=...` like every other versioning surface.

### 28. Cost Analysis page — EFC model, single Cost Tracking surface (May 21, 2026, PR #99)

Cost Tracking (`/projects/:id/control`) is **one progressive-disclosure page** — the old
Forecast/Detail tab split is gone. [ProjectControlRoute](src/components/project-routes/ProjectControlRoute.tsx)
renders [ProjectForecastView](src/components/cost-tracking/efc/ProjectForecastView.tsx) directly (no tabs).
Supersedes Rule 13. **Same data source, no DB/backend change** — it's a UI reframe over the
existing `useLineItemControl → useProjectCostBuckets` chain.

**Expected Final Cost (EFC) model** — [useProjectEFC](src/hooks/useProjectEFC.ts) composes
`useProjectCostBuckets`:
- Per line: `EFC = max(actual, committed, plan)` — `actual` = allocated expense cost
  (correlations; **quote correlations resolve to their estimate line** via `useLineItemControl`),
  `committed` = Σ accepted-quote cost, `plan` = estimate/CO line cost. Never under-projects.
- Per category: `expectedCost = max(categorySpend, Σ lineEFC)` — unallocated spend counts, never
  lost or double-counted.
- Project Expected Cost = Σ category expectedCost; **Projected Margin = Contract − Expected Cost**.

**Labor cushion as a 2nd margin** (continues Rule 13's cushion concept):
`pl.marginWithOpp = projectedMargin + laborOpportunity.remaining`. The header shows BOTH
**Projected Margin** (labor costed at the rate-we-gave = `cost_per_unit`) and **Margin + Labor
Opp** (credits the eroding cushion = `(cost_per_unit − actual_cost_rate) × hours`, i.e.
`estimate_financial_summary.total_labor_cushion`). The cushion is **NOT** in the projected
margin — it's the gap up to `max_gross_profit_potential`, realized only if labor lands at the
actual rate; as hours are consumed `remaining` shrinks (zone under_est→in_cushion→over_capacity)
so marginWithOpp slides down to meet projectedMargin. Header is **always 4-across** on desktop
when a cushion exists (`grid-cols-4`); 3-col with no Margin+Opp card when there's no cushion.
Shared zone→{label,color} map: [cushionZone.ts](src/components/cost-tracking/efc/cushionZone.ts)
`CUSHION_ZONE`, used by both `ProjectPLHeader` and `LaborOpportunityPanel` so they never drift.

**Page anatomy** (top → bottom, all in `src/components/cost-tracking/efc/`):
1. `ProjectPLHeader` — Contract · Expected Cost · Projected Margin · Margin + Labor Opp.
2. `CostAnalysisActionStrip` — "Things to do" chips derived from EFC data (N lines over budget ·
   $over; N external lines with no quote; $X unassigned) + **By Risk / By Category** sort +
   **Allocate** + **Export CSV** ([costAnalysisExport.ts](src/components/cost-tracking/efc/costAnalysisExport.ts)).
   Folds the old Detail tab's attention banner, risk grouping, and CSV export.
3. `EFCCategorySection` → `EFCLineRow` (expandable). Row expand = the old Detail drawer's drill-in:
   accepted quote, allocated-expense list, Est/Quoted/Allocated/Remaining variance.
   `correlatedExpenses` + `acceptedQuotes` are threaded onto `CostBucketLineItem` → `EFCLine`
   (don't refetch in the row).
4. `LaborOpportunityPanel` inline on the Labor section; `UnallocatedRow` → **Allocate** (lines
   exist) or **Recategorize** (zero-line categories like Other → `RecategorizeOtherBucketSheet`).

**Allocation** — `ProjectLineAllocationSheet` + the SHARED matcher
[expenseAllocation.ts](src/utils/expenseAllocation.ts) `matchExpenseToLine` (also used by
`ExpenseAllocationSheet` + `BulkExpenseAllocationSheet`). **SUGGESTS only, never silent-writes**
(tiers: payee→accepted-quote 95, sole-category-line 85, payee↔description keyword 65; ambiguous →
manual pick). Gate: `isProjectVisibleByCategory(project)` — construction + the SYS-TEST sandbox;
overhead gets no Allocate (category-locked).

**Manual line override on the auto-allocate surfaces (PR #133, Jun 1 2026)**: both auto-suggest
sheets let you reassign the matched line. `BulkExpenseAllocationSheet` rows carry a per-row
**Allocate To** picker — every line on the expense's project, **all categories** (not just the
matcher's category-compatible set) — so a bad auto-match can be reassigned inline instead of only
skipped (previously the row showed the single suggestion read-only with just an accept/skip
checkbox). The Cost Analysis → Allocate slide-out (`ProjectLineAllocationSheet`) got the same
treatment: its per-row picker now lists **all** project lines (any category) and every uncorrelated
expense shows as a row — previously its dropdown was category-filtered AND expenses whose category
had no line were hidden behind a "recategorize" empty state (that empty state now means only "the
project has no estimate/quote/CO lines yet"). The per-expense `ExpenseAllocationSheet` ("Match to
Line Items") already listed every line in a searchable list. Same principle on all three:
**category-aware *suggestion*, unrestricted *manual* choice.** An override writes
`auto_correlated=false` / `confidence_score=null` + a "manually reassigned" note; an untouched row
stays `auto_correlated=true` with its confidence.

Same PR also hardened two things: (1) **version resolution** — the bulk + single sheets now resolve
the project's estimate the same way the read side does (approved → current → latest), so they can't
allocate to a version Cost Analysis won't read. Was `is_current_version` only, which silently
disagreed with the read side whenever an approved estimate wasn't the current version (and would
mint the same orphan class as the versioning bug below). (2) **bounded correlations read** —
`ExpenseAllocationSheet` previously did an unbounded `select('*')` on the whole correlations table
(Gotcha #23; dropped the error too); it's now two project-scoped reads (lines shown here + this
expense's own correlations, unioned). Still TODO from the review: idempotent batch insert
(`onConflict`) so one 23505 doesn't abort the batch; dedup the category map; and the bigger
**estimate-versioning expense-correlation orphan** data fix (see below).

**Status vocabulary — ONE AXIS PER SIGNAL (Sep 8 2026).** Current files: [useProjectEFC.ts](src/hooks/useProjectEFC.ts)
(`deriveLineStatus`, `isOver`), [lineDisplay.ts](src/components/cost-tracking/efc/lineDisplay.ts) (pill + subtitle),
`CostLineTable` / `CostLineDetail` / `CostKpiStrip` / `CostOverview` (the component names earlier in this rule are
the PR #99 generation and are gone). The status pill answers exactly one question — **how far along is this
line** — `Plan → Committed → In progress → Billed → Final`. `billed` = non-labor spend reached
`max(committed, plan)`; **labor never reads Billed** (reaching budgeted hours is not completion — it stays
In progress until marked Final); **Final wins over every other state** (a descoped line reads Final, not Plan).
The **budget verdict is a separate signal**: `line.isOver = efc − plan > 0.005`, rendered as the red Δ, the red
row border, the "Over budget" badge on the detail page, and the **Issues** KPI count — one definition, four
surfaces. Before this, the pill mixed both axes AND graded against a different baseline than Δ: 225-136's
Flooring sub (quote $5,948 on a $5,500 plan, billed in full) read **"On plan" in green beside a red +$448**,
Issues said **0 · on track**, and the two descoped labor lines (final $0) read **"Plan"** like a line that
hadn't started. Pinned by [lineDisplay.test.ts](src/components/cost-tracking/efc/__tests__/lineDisplay.test.ts)
on those exact rows. Don't put a budget word back in the pill, and don't let any surface define "over" as
anything but `isOver`.

**Labor subtitles never invent hours.** `lineSubtitle` used to back-derive hours from allocated dollars when
no time was logged (`actual / costRate`) — 225-136's Cleaning line showed **"17.3 of 26.7 hrs"** with ZERO time
entries (its $1,300.67 was a sub bill + Home Depot receipts allocated to a labor line). Hours now come only from
correlated time entries; dollars with no hours read `0 of 26.7 hrs logged · $1,300.67 allocated`. Same class
as Rule 37's "fabricated information" rule.

**Descoped labor (final $0) leaves the cushion model** (`fetchLaborCushionRaw`): its hours/cushion/actual-cost
are subtracted from the estimate-summary totals (and final-$0 CO labor rows are filtered). Without this, "N hrs
left" counted hours that will never be worked AND the line's cushion was credited into Margin + Labor Opp on top
of the $0 EFC that already returns the whole plan to margin — a double count. Final-at-a-cost lines stay in
(their hours are real; only the dollars are pinned).

**A labor-providing subcontractor's $0 time entries do NOT consume the internal-labor budget — decided by
Chris, Sep 8 2026.** The cushion's `actualHours` reads `expenses.category = 'labor_internal'` only, so time
logged by a labor-providing sub (Gotcha #68 — 225-136 has 30.75 hrs by Christopher L Radcliff, filed under
`subcontractors` at $0) is invisible to "N of M hrs", and the Rule 34 auto-correlation trigger never links
those entries to a labor line (category mismatch). **This is correct**: he is paid as a subcontractor and his
cost is captured by his sub bill (the $862.50 on that job), not by an hourly internal rate — counting the
hours would double-count against a budget that his bill already hits under `subcontractors`. Don't widen the
cushion to `is_time_entry = true`, and don't add a labor-providing-sub exception to the trigger's category
guard.

**A labor line's spend is split by HOW it got here — time entries vs. bills & receipts (Sep 9 2026).**
The cost-line detail page (`CostLineDetail`, same component on phone and desktop) used to group EVERY
correlated expense by payee under "Labor by employee": 225-136's Cleaning line listed **Amazon.com, Home
Depot, Harbor Freight and Menards as employees at 0 hrs** beside Chris's $862.50 sub bill. Those rows are
real and correctly allocated (the PM put a sub's bill + supplies on the internal-labor line because that is
how the work actually got done — the same shape exists on 225-013/014/031/048/049), but they are not
anyone's labor. `CostBucketCorrelatedExpense` now carries `isTimeEntry` (`expenses.is_time_entry`, the
Gotcha #68 definition) and `category`, threaded from `useLineItemControl`'s two correlation selects.
[`splitLaborSpend`](src/components/cost-tracking/efc/lineDisplay.ts) partitions a labor line into
**`employees`** (time entries rolled up per person: hours + cost) and **`bills`** (everything else), and
the detail page renders them as two sections — "Time logged" and "Bills & receipts on this line · $X" —
with the Spent tile reading `N hrs logged · M bills`. The header cards on a labor line are **Crew / Hours**
(no "Vendor", and no red "Quote status: None on file" — internal labor never has a quote). `lineVendor`
on a labor line is the crew with logged time, never the payee on a bill. A labor-providing sub who logs
time (hours at $0) renders in Time logged with a **Sub** badge and a note that their cost arrives on
their bill — the trigger keeps such entries off labor lines today, but a manual allocation must read as
hours-with-no-cost, not free labor. `lineSubtitle` names both when they diverge (`10 of 26.7 hrs · 16.7
to go · $300.00 in bills`). Pinned by `lineDisplay.test.ts` on the exact 225-136 rows. **Don't** merge the
two sections back into one payee rollup, and don't infer "labor" from the LINE's category — only
`is_time_entry` says an expense is someone's time.

**Retired in PR #99** (deleted): `LineItemControlDashboard` (1635 lines), `CostBucketSummaryStrip`,
`CostBucketView`, `BucketHeaderRow`, `BucketEmptyState`. Net −2,095 lines.

**Common pitfalls**:
- Don't reintroduce a tab toggle — it's one page. **By Risk / By Category** sorts in place (By
  Risk floats overrun lines up + categories by overage).
- `expenseAllocation.ts` is financials-critical and shared by 3 surfaces — re-validate all three
  if you touch it. Allocations must stay human-confirmed (never silent-write) — with ONE sanctioned
  exception: dispatch-derived auto-allocation of time entries (Rule 34, Jul 2026), where the admin's
  intent was captured explicitly at dispatch time and the trigger-written correlation stays visible
  and reassignable in every allocation surface.
- `marginWithOpp` uses `remaining` (eroding), not `bakedIn` (original) — don't swap them, or it
  stops decreasing as the cushion is eaten.
- Mobile: header is margin-leads stacked; line rows tap-to-expand; ≥44px touch targets.

### 29. Document & Media Classification (May 24, 2026, PR #113)

Editing a document's name/type/description used to be reachable ONLY from the `Drawings` / `Permits`
/ `Licenses` sub-tabs of the Documents Hub (`ProjectDocumentsTable` → `DocumentDetailsSheet`, admin/
manager only). The Hub **defaults to the `All` sub-tab**, which renders a different component
([`ProjectDocumentsTimeline`](src/components/ProjectDocumentsTimeline.tsx)) — so `'other'`-typed docs
(the bulk Drive imports) were unreachable by the editor on the web. Now:

- **`ProjectDocumentsTimeline`** surfaces an **"Edit details"** row-menu item (both mobile + desktop
  blocks), gated `isAdmin || isManager` and only for `item.type === 'document'` (the full
  `project_documents` row already rides on `item.metadata`). Reuses `DocumentDetailsSheet` — do NOT
  rebuild an editor. The sheet now also invalidates `['project-documents-timeline', projectId]`.
- **Document-type taxonomy** — `project_documents.document_type` is **free-text in the DB** (not an
  enum), and edge functions already wrote values the TS `DocumentType` union never declared (`invoice`
  from `generate-invoice`, `aia-g702`/`aia-g703` from the AIA PDF export). The union + `DOCUMENT_TYPE_LABELS`
  + Lucide icon/color maps in [src/types/document.ts](src/types/document.ts) / [src/utils/documentFileType.ts](src/utils/documentFileType.ts)
  now cover all of them. The editor dropdown iterates a curated `ASSIGNABLE_DOCUMENT_TYPES`
  (drawing/permit/license/contract/specification/report/**invoice**/**quote**/other) — AIA types get
  labels so they render correctly but are **never hand-assignable** (system-generated). The Select also
  always includes the doc's *current* type so a non-assignable (AIA) doc still displays its label.
  `QuoteAttachmentUpload` now writes `document_type: 'quote'` going forward (no backfill).
- **Image/video classification** — new nullable `project_media.category` column (8-value construction
  taxonomy: `progress / before / after / issue / materials / site / safety / other`; CHECK-constrained,
  NULL = unclassified). New [`MediaDetailsSheet`](src/components/media/MediaDetailsSheet.tsx) (file name
  + caption + category) wired into `PhotoLightbox` / `VideoLightbox` for admin/manager on
  `source !== 'note'` media (field workers keep the existing caption-only flow; note-sourced media stays
  non-editable per Rule 20). `ProjectMediaGallery` gained category **filter pills** + a per-item badge.
  `updateMediaMetadata` extended to write `file_name` + `category`.

**Common pitfalls**: don't put the editor back behind only the type-filtered sub-tabs — `'other'`/
invoice docs only live in `All`. Keep `DocumentType` and its label/icon `Record`s in lockstep (they're
full `Record<DocumentType,…>`, so a missing key fails `type-check` loudly — that's the safety net).

**`ASSIGNABLE_DOCUMENT_TYPES` ⊅ `FIELD_DOCUMENT_TYPES` — retyping can move a doc off the surface you're
on (Jul 16, 2026, PR [#169](https://github.com/Cradcliff187/profitbuild-dash/pull/169))**. The editor
offers drawing/permit/license/**contract**/specification/**report**/**invoice**/**quote**/other;
[`FieldDocumentsList`](src/components/schedule/FieldDocumentsList.tsx) renders only
`drawing/permit/license/specification/other`. So an admin retyping a doc to contract/report/invoice/
quote from the FIELD list watched it vanish under their finger — no toast, no explanation, reads as
data loss. `DocumentDetailsSheet.onSaved` now passes `{document_type, file_name}` back (a no-arg
`() => void` is still assignable, so existing callers are untouched) and the field list toasts
"Moved to Documents". **Any surface that filters documents by type must handle this** — either
constrain its editor's type list or explain where the row went. Don't fix it by widening
`FIELD_DOCUMENT_TYPES`; contracts and invoices do not belong in a field worker's doc list.

### 30. Labor Cushion on Approved Change Orders (May 24, 2026, PR #114)

A change order is an incremental estimate, and the labor-cushion model (Rules 13/28) now treats it as
one. **No DB change was required** — `change_order_line_items` already carried the cushion columns
symmetrically with `estimate_line_items`, and `labor_cushion_amount` is a **`GENERATED ALWAYS`** column
(`labor_hours × (billing_rate_per_hour − actual_cost_rate_per_hour)` for `labor_internal` lines). Only
the form inputs and the project rollup were ever wired (estimate-only). Now:

- **[ChangeOrderForm](src/components/ChangeOrderForm.tsx)** — for `labor_internal` lines, auto-populates
  billing/actual rates from `useInternalLaborRates` via `createLaborLineItemDefaults` (mirrors
  `EstimateForm.updateLineItem`), tracks `labor_hours = quantity` and `billing_rate = cost_per_unit`,
  and persists the three input columns. The generated column derives the cushion on write.
- **[ChangeOrderLineItemTable](src/components/ChangeOrderLineItemTable.tsx)** — compact per-line cushion
  popover (hours / billing $/hr / actual $/hr / live cushion) on labor lines, desktop + mobile.
- **[useProjectCostBuckets](src/hooks/useProjectCostBuckets.ts)** `fetchLaborCushionRaw` — folds
  **APPROVED**-CO labor into the cushion denominators: `estHours += coHours`, `bakedIn += coCushion`,
  capacity recomputed from combined estimate+CO components (`combinedHours + combinedCushion /
  effectiveActualRate`). `fetchEstimateLineItemMeta` also merges approved-CO labor so CO labor rows show
  their own cushion in Cost Analysis. CO approve/save invalidates `['project-cost-buckets']`.

**Why it's a correctness fix, not just upside**: the cushion's `actualHours` is project-wide (every
`labor_internal` expense), but `estHours`/`capacity`/`bakedIn` were estimate-only — so labor added via a
CO and then worked made the model read a false overrun and erode the cushion. Folding approved-CO labor
into the denominator fixes that.

**Scope**: approved COs only (drafts aren't real scope — mirrors `contracted_amount`). Estimate-screen
KPIs reading `estimate_financial_summary` (e.g. `max_gross_profit_potential`) remain estimate-only; this
targets the **project** cushion in Cost Analysis. The cushion erosion math itself
(`computeLaborCushionState`) is unchanged.

### 31. Contingency Draw-Down Model on Change Orders (May 26, 2026, PR #117)

A change-order line can be **funded from the project contingency reserve** instead of billed to the
client. Replaces the old "bill contingency to client" (re-bill) behavior. Funding is **per-line**, so one
CO can mix additive scope and contingency-funded scope.

**The two behaviors of a contingency-funded line:**
1. Its **COST draws the reserve down** (`contingency_remaining -= line cost`).
2. It is **NOT billed to the client** — it does **not** raise `contracted_amount` (client_amount += $0 for that line).

Its cost still hits the books (`cost_impact`, `adjusted_est_costs`), so project margin drops by the cost —
which is exactly the economic meaning of spending the reserve. Additive lines behave as before (bill their
price, raise the contract).

**Schema** (migration `20260526181236_contingency_drawdown_model`, applied to production; local file is a
placeholder per the migration rules):
- `change_order_line_items.funded_by_contingency` (bool, default false)
- `change_orders.contingency_drawdown` (numeric, default 0) — the rolled-up cost drawn from the reserve.

**Triggers / functions (all per Rule 1 — math lives in Postgres):**
- `sync_change_order_totals()` (on `change_order_line_items`) and `sync_change_order_totals_for_id(uuid)`
  (called by the discount-change trigger) — **must stay in lockstep**. Both now compute: `client_amount` =
  Σ additive-line price − discount (**additive-only**; contingency lines contribute $0); `cost_impact` =
  Σ all-line cost; `contingency_drawdown` = Σ contingency-line cost. **Discount applies only to additive
  billing.**
- `calculate_contingency_remaining(uuid)` is the **single source of truth**: `contingency_amount −
  Σ(approved-CO contingency_drawdown)`, clamped `≥ 0`. Reserve from the approved current-version estimate
  (fallback: most recent approved).
- `calculate_project_margins()` **delegates** reserve math to `calculate_contingency_remaining()` — it no
  longer computes it inline. This **eliminated a dual-writer bug**: previously `calculate_project_margins`
  (full reserve) and `update_contingency_remaining` (reserve − billed) wrote `projects.contingency_remaining`
  with different formulas, and last-writer-won, so draw-down never stuck. See Gotcha #26.
- `add_change_order_to_sov()` **omits** contingency-funded lines from the SOV and never raises
  `original_contract_sum` for them (contingency work is not client-billable).
- The BEFORE trigger `calculate_change_order_margin_impact` (sets `margin_impact = client_amount −
  cost_impact`) is unchanged and stays consistent because `client_amount` is now additive-only.

**Frontend:**
- [ChangeOrderLineItemTable](src/components/ChangeOrderLineItemTable.tsx): per-line **"Fund from
  contingency"** checkbox (desktop + mobile); totals are model-aware (additive client price vs. contingency
  cost draw); contingency lines show their drawn **cost** (not price) as the line total.
- [ChangeOrderForm](src/components/ChangeOrderForm.tsx): the old "Bill Contingency to Client" amount input
  is **gone**, replaced by a read-only reserve summary + **over-draw validation** (blocks save when Σ
  contingency-line cost > available reserve; for an approved CO being edited it adds that CO's own current
  draw back before comparing). Persists `funded_by_contingency` per line and `contingency_drawdown` on the CO.
- [ChangeOrdersList](src/components/ChangeOrdersList.tsx): "Remaining Contingency" reads
  `projects.contingency_remaining` directly (the prior `− totalContingencyBilled` double-subtraction is
  removed); the per-CO column now shows `contingency_drawdown`.
- Project Overview header (`ProjectOperationalDashboard`) shows **Contingency** / **Contingency used** cells
  (gated on `contingency_amount > 0`), shipped in the same PR.

**Deprecated, do not use for new logic:** `change_orders.contingency_billed_to_client` and
`change_orders.includes_contingency`. Both columns still exist (legacy data) but are **read by no
calculation** anymore. KPI definitions in `src/lib/kpi-definitions/` still name them — a follow-up should add
a `contingency_drawdown` KPI and run `npm run sync:edge-kpis`.

**Common pitfalls:**
- Don't write `client_amount`/`cost_impact`/`contingency_drawdown` and expect them to stick from the
  frontend alone — the line-item sync trigger recomputes them on every line change. Write the line items
  (with `funded_by_contingency`); the triggers own the roll-up.
- Don't re-introduce a "bill contingency to client" amount field. The model is per-line funding now, not a
  CO-level dollar amount.
- `calculate_contingency_remaining` clamps at 0, so the frontend over-draw guard is the real protection
  against drawing more than the reserve holds — keep it.
- A contingency-funded line with price > 0 still bills $0; the price is informational only. Don't sum
  `total_price` for client billing — sum additive lines only (the trigger already does).

### 32. Schedule = work only; Materials live on a Procurement surface (Jun 1, 2026)

The Gantt / field schedule is a projection of `estimate_line_items` (approved current estimate) +
`change_order_line_items` (approved COs) — there is **no `schedule_tasks` table**. Scheduling state
(phases, single-task completion, task notes) is stored as JSON in the `schedule_notes` text column.

**Schedulable categories** — only WORK categories become Gantt/field tasks:
[`SCHEDULABLE_CATEGORIES`](src/utils/scheduleNotes.ts) = `subcontractors`, `labor_internal`,
`permits`, `equipment`, `other`. **`materials` and `management` are excluded**: materials are
procurement (not a work duration), and management is assumed-present overhead. The filter is applied
in **both** loaders (`useScheduleTasks` for mobile field schedule, `ProjectScheduleView` for the
desktop Gantt/table) — change both or neither.

**One parser, no drift** — [`parseScheduleNotes`](src/utils/scheduleNotes.ts) is the single reader of
`schedule_notes` (`{ phases?, completed?, notes? }`). Both loaders MUST use it. A prior bug had the
desktop loader silently dropping the single-phase `completed` flag, so completions set on mobile (or
in `TaskEditPanel`) never showed on desktop, and re-opening `TaskEditPanel` showed the box unchecked
and **wrote `completed:false` on save — silently reverting completion**. Don't reintroduce a bespoke
`JSON.parse` of `schedule_notes`; route through the helper.

**Materials & Procurement** — [`useProjectMaterials`](src/hooks/useProjectMaterials.ts) reads the
`materials` line items from the same approved sources and exposes procurement tracking via **real
columns** (migration `add_material_procurement_tracking`): `procurement_status`
(`not_ordered|ordered|in_production|shipped|delivered`, CHECK-constrained), `expected_delivery_date`,
`need_by_date`, `is_long_lead`. NOT JSON — these are first-class columns on both line-item tables,
consistent with how `scheduled_start_date`/`schedule_notes`/`dependencies` already live there. Surfaced
by [`ProjectMaterialsList`](src/components/materials/ProjectMaterialsList.tsx) + `MaterialProcurementSheet`
(edit gated to admin/manager). Mounted as a drill-down on the field project hub (`MobileScheduleView`,
Rule 37) and a third view toggle on desktop (`ProjectScheduleView`). Long-lead items sort first and render as
**informational milestone diamonds** on the Gantt (id prefix `material:`, `isDisabled`, ignored by the
drag/click handlers) so a casework/door delivery is visible next to the work it gates without being a
duration bar.

**COST IS ADMIN/MANAGER-ONLY on the materials surface (Jul 16, 2026, PR [#169](https://github.com/Cradcliff187/profitbuild-dash/pull/169))** —
`ProjectMaterialsList` gates unit cost, line total, AND the project-wide materials-spend cell in the
summary strip behind `isAdmin || isManager`. Field workers see `Qty N` + procurement status + need-by
+ expected delivery: **what is coming and when, never what it cost**. This surface is mounted on the
field project hub, so before the gate a worker could read the whole materials budget off their phone
(it was only hidden by accident — the Materials tab sat off-screen in the old horizontally-scrolling
strip at 390px). Don't remove the gate to "simplify"; don't add a cost column to a field-visible
materials view. **It is a UX boundary, not a security boundary** — same distinction as the AppLayout
route allowlist (Gotcha #44). `estimate_line_items.cost_per_unit` stays readable via the API to anyone
who can read the rows, and field workers MUST read those rows for the schedule. The durable fix is a
cost-omitting field view mirroring `crew_day_assignments_field_view` (Rule 34) — queued, not built.

**Known limitation (consistent with pre-existing behavior)**: `create_estimate_version` copies only
financial columns — it has never carried scheduling state forward, and procurement state is the same.
A new estimate version starts with scheduling/procurement reset; both only drive the UI once the
version is approved/current. Don't "fix" this by special-casing procurement — fix the whole
scheduling-carry-forward question deliberately if it ever matters.

### 33. Unified List Filters — `EntityFilterBar` (Jun 9, 2026, PR [#146](https://github.com/Cradcliff187/profitbuild-dash/pull/146))

Every list page's filter UI renders through one shared component:
[`EntityFilterBar`](src/components/filters/EntityFilterBar.tsx) (+ [`filterTypes.ts`](src/components/filters/filterTypes.ts)
and [`dateRangePresets.ts`](src/components/filters/dateRangePresets.ts)). Replaced 11 bespoke
per-page filter implementations (net −1,267 lines). Desktop = search input + facet popovers +
active-filter chips + result count; mobile = a single filter Sheet. Layout is responsive at every
width (fixed in the same PR).

**Adapter pattern — the bar never owns canonical state.** Pages keep their existing typed
`FilterState` (so the `*ExportModal`s and query hooks stay untouched) and adapt at the edge:
declare a `FilterFieldDef[]`, map state to a plain `FilterValues` bag, and apply `onChange`
patches back into the typed state. Seven field kinds: `search`, `text`, `multiSelect`
(`searchable` swaps checkboxes for a cmdk list), `select`, `dateRange` (preset pills),
`numberRange` (`prefix: "$"`), and `period` — which wraps the app-wide `TimePeriodFilter` for
surfaces whose state is a single `TimePeriodValue` (Expenses, Invoices) so pagination semantics
are preserved.

**Consumers (11)**: `BidFilters`, `ClientFilters`, `EstimateSearchFilters`, `ExpensesList`,
`PayeeFilters`, `ProjectFilters`, `QuoteFilters`, `ReceiptSearchFilters`, `RevenuesList`,
`TimeEntrySearchFilters`, `WorkOrderFilters`. Same PR added a **"Submitted By"** facet on the
Receipts tab (`useReceiptFiltering.submittedBy`, matches `receipts.user_id`).

**Common pitfalls**:
- Don't build a new bespoke filter row on a list page — declare `FilterFieldDef`s and mount
  `EntityFilterBar`. If a control type is missing, extend the `FilterFieldDef` union (and
  `emptyValueForField` + `isFieldActive` + the bar's renderer) so every page gets it.
- Don't move canonical filter state into the bar — the page's typed `FilterState` stays the
  source of truth; the bar only reads the value bag and emits patches.
- `multiSelect` popovers use the proper `<CommandList>` shell — keep Gotcha #48's wheel-isolation
  invariant if you touch them.
- The MOBILE sheet was rebuilt Nov 27 2026 (Rule 48): chips for short sets, a full-height picker for
  long ones, fixed header/footer. Don't nest a capped scroll box inside the sheet again (Gotcha #40).

### 34. `crew_day_assignments` — the per-day dispatch store (Jul 13, 2026, field-worker redesign PR 1)

The source of truth for **who is on what project on which day**. One row = one person dispatched to
one project for one work date. Provenance: the field-worker experience audit
([docs/audits/2026-07-12-field-worker-experience.md](docs/audits/2026-07-12-field-worker-experience.md)
§3 on branch `audit/field-worker-experience`) — per-person-per-day existed nowhere in the schema
(`project_assignments` is dormant and undated; `schedule_notes` and `expenses` were rejected as
carriers per §3's cost/benefit). A minimal new table was the locked design decision.

**Schema** (applied to production 2026-07-13; the local migration file is a placeholder per the
Critical Migration Rules): `id uuid PK`, `user_id → auth.users ON DELETE CASCADE`,
`project_id → projects ON DELETE CASCADE`, `work_date date NOT NULL`, `start_time time NULL`,
`task_note text NULL`, `admin_notes text NULL`, `created_at`/`created_by`, `updated_at`/`updated_by`.
Indexes: `(user_id, work_date)`, `(project_id, work_date)`, plus single-column FK-covering indexes
on `created_by` and `updated_by` (the `admin-delete-user` hard-delete path fires their
`ON DELETE SET NULL` actions). `updated_at` is maintained by the house `update_updated_at_column()`
BEFORE UPDATE trigger; **`created_by`/`updated_by` are writer-set** — nothing at the DB layer
populates them, so PR 2's write paths must set both explicitly. Note: RLS is row-level, so a field
worker CAN read `admin_notes` on their own rows — if that column must ever become internal-only,
it needs a column-omitting view or a separate table, not RLS.

**Multiple rows per `(user_id, work_date)` are VALID — do NOT add a unique constraint or index on
it.** A worker can be dispatched to two projects on the same day (e.g. morning/afternoon split).
This is a locked product decision, same class as Gotcha #57's "don't enforce one-accepted-quote-per-line".

**Query pattern for a user's day:**
```sql
SELECT * FROM crew_day_assignments
WHERE user_id = ? AND work_date = ?
ORDER BY start_time NULLS LAST, created_at;
```

**RLS** (the DB is the security boundary — the AppLayout allowlist is UX-only per Gotcha #44):
SELECT = own rows (`user_id = auth.uid()`) OR admin/manager read all; INSERT/UPDATE = admin/manager
only; DELETE = admin only. All via the existing `has_role()` SECURITY DEFINER helper, mirroring the
`project_assignments` policy pattern.

**Consumers & the field-view convention (PR 2a, Jul 13 2026):** the admin Crew Dispatch board
(`/dispatch`, behind `crew_dispatch_board`) is the only reader/writer of the BASE table.
**Field-worker code paths must query `crew_day_assignments_field_view`** — a `security_invoker`
view exposing every column EXCEPT `admin_notes` (base-table RLS still applies, so field workers get
only their own rows). Admin/manager paths query the base table directly. `admin_notes` is
admin-only by construction; `task_note` is the crew-visible channel (the task + FYIs like gate
codes). Field-worker UI arrives in PR 3 behind `field_worker_v2`.

**Crew fan-out (PR [#165](https://github.com/Cradcliff187/profitbuild-dash/pull/165), Jul 15
2026):** the AssignmentSheet's CREATE mode dispatches several workers in one save — a "Crew"
chips row + checkbox picker (with informational "already at 225-xxx" same-day hints, never
blocking). The save is a single batch insert of one row PER worker with identical fields (incl.
the schedule-task link); the notification trigger fires per row so every worker gets their own
ping, and day-of edits/auto-allocation stay per-person. **There is deliberately NO crews entity**
(locked with Chris, Jul 2026) — "Copy last week" covers recurring crews; a saved-crews table
needs new evidence (the same combo picked daily) before it earns a build. Edit mode stays
single-worker: a chip = one row.

**Optional task links + dispatch-driven auto-allocation (PR 2b, Jul 14 2026):** assignments carry
OPTIONAL dual FKs `estimate_line_item_id` / `change_order_line_item_id` (CHECK at most one set,
both `ON DELETE SET NULL` — a deleted/superseded line degrades the assignment to project-level,
never destroys the dispatch row). The board's schedule chips set BOTH the `task_note` **text
snapshot** AND the FK; unlinking clears the FK but keeps the snapshot (the note is what the
dispatcher said — it never mutates retroactively). `create_estimate_version` re-points assignment
links across versions like quotes/correlations (Rule 27). **Auto-allocation**: the
`auto_correlate_time_entry_from_dispatch` AFTER INSERT trigger on `expenses` fires for
`is_time_entry` rows — when the worker (resolved `payees.user_id`, fallback `expenses.user_id`)
has EXACTLY ONE task-linked assignment for (person, project, `expense_date`) whose line category
matches the expense category, it inserts the `expense_line_item_correlations` row
(`correlation_type` estimated/change_order, `confidence_score` 95, `auto_correlated` true, note
citing the assignment id). Ambiguous / no link / category mismatch → no write; the existing
suggestion sheets handle it. **This is the sanctioned auto-write exception to Rule 28's
"allocations suggest, never silent-write"** — admin intent was captured explicitly at dispatch
time, and the row stays visible/reassignable in every existing allocation surface. The durable
attribution lives in the correlation (which versioning re-points), so the assignment link only
needs to be valid at the moment the time entry lands. Resolution rule: the board's task picker
(`useProjectDayTasks`) uses the SAME source rule as both schedule loaders (latest APPROVED
estimate by `date_created` + approved COs, SCHEDULABLE_CATEGORIES) — keep all three in lockstep.

**Deliberately untouched:** the subcontractor vs W-2 payee model — `payees`, `WorkerPicker`,
`enforce_time_entry_category_from_payee`, `sync_payee_provides_labor_on_role_change`, and all
related sync logic are unchanged. Assignments reference `auth.users` directly, not payees.

### 35. Field-Worker Experience v2 (Jul 14 2026, field-worker redesign PR 3, behind `field_worker_v2`)

For **pure field workers** (`isFieldWorkerOnly`) with `field_worker_v2` ON, the app becomes a
five-tab IA: **Today `/` · Time `/time-tracker` · Receipts `/receipts` · Projects `/my-projects` ·
Notes `/notes`** — bottom `FieldTabBar` + persistent `NextStopChip` mounted once in
[AppLayout.tsx](src/components/AppLayout.tsx) (chip is a direct child of `<main>` so sticky works;
the chip's own `sticky top-0` pins it flush under the mobile fixed header because main's `pt-[67px]`
IS the header clearance — sticky offsets resolve against the scroll container's padding-inset content
edge, so do NOT pass a top offset at the mount site (a `!top-[67px]` override double-counted the
padding, pushed the chip to y=134, and occluded every page heading — validation §5.4 FAIL, fixed
Jul 2026); tab bar is a sibling of the scroll container per Gotcha #41; main gets `pb-20`). **On a phone the chip is `fixed`, not sticky (Dec 16 2026, Gotcha #98b)** — the sticky notes here describe tablets and up. Flag
OFF = byte-identical to the pre-PR-3 app.
**The chip is NOT rendered on `/projects/:id/*`** — ProjectDetailView is `h-full` with its own
header + internal scroll, so a sticky chip both overlapped the project header and added phantom
outer scroll; the project header already names the site. On those routes ProjectDetailView lifts
its own `FieldQuickActionBar` above the tab bar (`!bottom-[calc(64px+env(safe-area-inset-bottom))]`
wrapper + `pb-40` content) so the two bottom bars stack instead of colliding. Under the v2 shell
the app sidebar starts collapsed (`SidebarProvider defaultOpen`) and PDV's one-item section rail is
force-collapsed for field-only users. **Field-only users get the tabbed field schedule at EVERY
width** ([ProjectScheduleRoute](src/components/project-routes/ProjectScheduleRoute.tsx) branches on
`isMobile || isFieldWorkerOnly`) — iPads land on the desktop side of `useIsMobile()`'s 768 break
and used to hand field crews the admin Gantt with drag-edit affordances.

- **Routing**: `/` renders [IndexGate](src/pages/IndexGate.tsx) — field-only+flag → `TodayHome`,
  everyone else → Dashboard. `/time-tracker` renders [TimeTracker](src/pages/TimeTracker.tsx) —
  field-only+flag → `FieldTimeLanding` (entry-first: Add entry, Copy yesterday / last Friday batch,
  weekly summary + day dots, recent entries — plus `?date=` day selection, Rule 39), else the
  unchanged tabbed `MobileTimeTracker`.
  `/today` stays as the admin/manager **dogfood door** (same TodayHome, any role with flag ON).
- **Today hero always resolves to a project (Jul 15 2026, per Chris — "the project view is what's
  critical on mobile")**: assigned → Next Stop card (unchanged); NO assignment → **"Your last
  site"** fallback ([LastProjectCard](src/components/today/LastProjectCard.tsx) +
  `useLastWorkedProject` in todayData.ts — the newest time-entry project that is still
  approved/in_progress AND category-visible; expenses are the ground truth of "where they
  worked"); no usable history → the Browse-projects empty card (→ `/my-projects`, not
  `/projects`). The fallback query is `enabled`-gated so it only fires once assignments resolve
  to zero. Quick actions are **Log time · Receipt · Note · Projects** — the original "Time clock"
  slot was removed: it duplicated the Time tab directly below it and re-promoted the deliberately
  demoted timer (see next bullet); don't add it back.
- **Timer has NO visible affordance under v2 (Jul 15 2026)** — the evidence Rule 35 originally
  demanded arrived: 355/356 time entries in the prior 90 days (all 5 workers) were quarter-hour
  manual-form values; live clock-in was used exactly once. Per Chris, every v2 timer entry point
  was removed (Today quick action, FieldTimeLanding header menu + "Open timer" footer link).
  **Sep 9 2026 — the timer is retired app-wide** (decided by Chris: "the goal was to sunset
  that when we put in the feature flag for the Today page"). `TimerPage` / `/time-tracker/timer`
  are deleted, the `timerOnly` prop is gone, and `MobileTimeTracker` (admins, managers, flag-off
  field workers) is now Entries + Receipts only — no clock-in/out, no lunch prompt, no
  post-clock-out receipt prompt, no `localStorage['activeTimer']` (the AuthContext registry
  entry stays so any legacy cached value is still cleared on sign-out). Role Management →
  Active Timers stays as the cleanup surface for rows opened before the retirement (Gotcha #79).
  Don't re-add a timer without new usage evidence.
- **Assignment detail is the canonical assignment surface** (`/my-day/:assignmentId`, PR
  [#167](https://github.com/Cradcliff187/profitbuild-dash/pull/167), Jul 16 2026) —
  [AssignmentDetail](src/pages/AssignmentDetail.tsx): date · start time · project identity · the
  **FULL untruncated `task_note`** · `ProjectAddressLocator` · Call owner · "Open project schedule".
  **Everything representing an assignment routes here** — the notification tap AND the Today cards
  ([AssignmentHeroCard](src/components/today/AssignmentHeroCard.tsx) /
  [TomorrowSection](src/components/today/TomorrowSection.tsx) now navigate `/my-day/:id`, not
  `/projects/:id/schedule`). **Why it exists**: the notification's `link_url` is `/` and the cards
  jumped straight to the schedule — which never renders the dispatch note or start time — so a
  worker had *nowhere* to read their own assignment ("takes me right to projects and I can't see the
  details"). Unlike the Today hero it works for **any** date, so a future-dated ping resolves.
  Reads via `useAssignmentById` (todayData.ts) on `crew_day_assignments_field_view` (Rule 34 — never
  the base table from field code). **Notification routing deep-links off `reference_id` +
  `reference_type='crew_day_assignment'`, NOT `link_url`** — the trigger still stores `/`, and **no
  DB change was needed**: the detail screen reads the note live, so the trigger's `left(task_note,120)`
  body stays a preview only. Same house rules as Today: zero realtime, no `getUser()`, plain
  useQuery, read-only. Note `type='assignment'` renders a `CalendarClock` icon in
  [Mentions.tsx](src/pages/Mentions.tsx) (which is the "Notifications" page) and skips the
  mention-only `?tab=notes` suffix.
- **Self-assignments are silent by design** — `notify_crew_assignment_change()` guards
  `NEW.user_id IS DISTINCT FROM v_actor`, so dispatching to *yourself* writes NO notification. This
  is correct, but it makes self-testing look broken ("I got no message"). **To test pings, dispatch
  to a different worker.**
- **Allowlist (Gotcha #44)**: `/`, `/receipts`, `/my-projects`, `/notes`, `/my-day/:assignmentId`
  are allowed ONLY when the
  flag is on; `/today` + `/time-tracker/*` unconditionally. Blocked field workers bounce to `/`
  (flag on) or `/time-tracker` (flag off).
- **Sidebar under v2**: field-only users lose the Time Tracker + Receipts sidebar entries (tabs own
  them); the sidebar keeps only what tabs don't cover (Training, Mentions, Field Media, Settings).
- **Auth discipline (Gotchas #53-56/#63 — the reason this PR was isolated)**: every v2 surface has
  ZERO realtime subscriptions and never calls `auth.getUser()` on mount paths; flags/data via plain
  TanStack queries (staleTime 60s, focus refetch). Keep it that way. The formerly-queued shared-side
  debt is CLEARED (Jul 17 2026): Create/EditTimeEntryDialog, the two Admin*TimeEntrySheets,
  WorkerPicker, and MobileTimeTracker's clock-in/out all read `useAuth()` context now — zero
  `auth.getUser()` on any time-entry save/mount/timer path (see Gotcha #63). The v2 pages'
  defer-mount of the dialogs stays as cheap deferral.
- **Time-tracking surfaces are mobile + iPad first (Chris's standing rule)**: design and verify at
  390 / 768 / 1024. iPad is a first-class target — deliberate `md:`/`lg:` layouts, never a stretched
  phone strip. `useIsMobile()` breaks at 768 (iPads land on the DESKTOP side) — use Tailwind
  breakpoints, not the hook, for layout decisions on these surfaces.
- "Unread" on the Today week strip = unread notifications (`useUnreadMentions` — the hook reads ALL
  `user_notifications` types); there is no per-note read tracking, don't invent one casually.
- **In-app assignment notifications are LIVE (Jul 14 2026 — the in-app half of PR 4, pulled
  forward)**: the SECURITY DEFINER trigger `notify_crew_assignment_change()` on
  `crew_day_assignments` writes `user_notifications` (`type:'assignment'`, `link_url:'/'`) on
  INSERT / reassignment (old worker "removed" + new worker "new") / detail changes (date, time,
  project, task_note) / DELETE. Noise rules baked in: self-writes silent, `admin_notes`-only edits
  silent (admin-note activity never leaks to workers), removal/cancel pings only for today-or-future
  dates. The bell + sidebar badge + `/mentions` page (retitled "Notifications") render them via the
  existing rail; the page appends `?tab=notes` ONLY for `type:'mention'`. No realtime (Gotcha #53) —
  new pings surface on next navigation/focus, and mark-as-read clears optimistically. **PR 4 is now
  SMS-only** (Textbelt deep-link on same-day changes).

### 36. `ProjectAddressLocator` is the canonical address affordance (Jul 14 2026, PR 3)

Never inline a pin-icon + maps `<a>` again — render
[`ProjectAddressLocator`](src/components/projects/ProjectAddressLocator.tsx)
(`address`, `variant: 'card' | 'header-chip' | 'header-badge-icon' | 'header-inline'`,
`onAddAddress?`, `className?`).
It owns the maps deep-link (`https://www.google.com/maps/search/?api=1&query=…`), Copy-to-clipboard,
per-variant empty states (it NEVER returns null), and aria labels. Adopted in `ProjectDetailView`
(mobile header = **header-inline** — pin + FULL wrapping address text, always glanceable, tap opens
the directions/copy sheet; per Chris Jul 2026 the address must never hide behind an icon-only tap
on mobile — the pin-only badge variant remains available for tighter surfaces; desktop header =
chip — always rendered; the old `isOverviewRoute` suppression is deleted) and the Overview card
(= card variant). `projects.address` is one free-text
column (no city/state/zip split); `payees.phone_numbers` is likewise free text despite the plural
name — parse with `firstUsablePhone()` ([todayData.ts](src/components/today/todayData.ts)), never
assume structure.

### 37. Field project view is a HUB + drill-downs, not tabs (Jul 16 2026, PR [#169](https://github.com/Cradcliff187/profitbuild-dash/pull/169))

[`MobileScheduleView`](src/components/schedule/MobileScheduleView.tsx) (`/projects/:id/schedule` on
mobile, and at EVERY width for `isFieldWorkerOnly` — `ProjectScheduleRoute` branches on
`isMobile || isFieldWorkerOnly`) renders a **hub**: dispatch hero → peer drill-down rows (Schedule ·
Photos & video · Drawings & docs · Materials · Notes), each opening full-viewport. It replaced a five-tab strip
that was **a second tab bar nested inside the app's `FieldTabBar`** — the same interaction pattern
twice, 500px apart, in two visual languages. At 390px that strip also scrolled horizontally, parking
**Materials off the right edge with no affordance**: a shipped feature undiscoverable on the device it
was built for. Don't reintroduce a tab strip here; one navigation layer per screen.

**One project home for every role (Aug 2026, PR [#201](https://github.com/Cradcliff187/profitbuild-dash/pull/201) + pill-removal follow-up):**
on mobile, `/projects/:id` now REDIRECTS here (`ProjectOverviewRoute`, gated in lockstep with the
`scheduleView` flag — flag-off keeps the mobile Overview and its nav entry, avoiding a redirect loop),
retiring the separate mobile Overview dashboard. Admin/manager users get a **money-pulse hero**
(Contract/Estimate, PO #, contingency used, final margin when closed, tappable needs-attention chips)
plus a **"Manage" row section** (Cost analysis · Estimates & quotes · Change orders · Expenses ·
Billing (AIA) · All documents) composed from the `useProjectContext()` outlet data — **zero new
queries**, preserving the field-path house rules (no realtime, no auth calls). Combo users
(admin + field_worker) see the dispatch hero AND the money pulse stacked (Rule 24 additive); pure
field workers see no cost data on this surface (UX gate — RLS remains the security boundary). The
mobile section sheet drops its Overview entry (`projectNavigation.ts`, same flag gate), and the
section-selector pill is **hidden on the Job section itself** — the hub rows cover every sheet
destination, so the pill there was duplicate chrome. The pill REMAINS on drilled-in sections
(Expenses, Estimates, …) as the one-tap lateral move between sections. Desktop Overview and Gantt
are unchanged; the `?tab=` contract is unchanged. Both row lists render through the shared `HubRow`
so field and admin rows can't drift. Pinned by `projectNavigation.test.ts`. **Deferred**: the
money-pulse/needs-attention derivations deliberately mirror `ProjectOperationalDashboard` inline —
extracting shared helpers into `projectDashboard.ts` is queued with the design-kit convergence pass.

**The `?tab=` URL contract is UNCHANGED** — `?tab=schedule|notes|media|docs|materials` still selects
the section, so assignment/mention notification deep-links and the legacy `/field-schedule/:id`
redirect (Rule 18) land exactly where they always did. The param now picks a **sub-page** (full
viewport, back row, push nav so the device Back gesture returns to the hub) instead of a tab. Absent
means the hub; the pre-hub `?tab=tasks` aliases to the schedule sub-page (`LEGACY_TAB_ALIASES`).

**Alignment with the Today home is the point** (Rule 35): the hero answers the question, payload beats
counts, and the layout mirrors Today exactly — `mx-auto max-w-2xl md:max-w-3xl lg:max-w-5xl` +
`lg:grid-cols-3` (tasks in the main column, "On this job" in the rail), `Skeleton` loading, error card
with **Try again** (wired to `useScheduleTasks`'s exported `loadTasks`), and the dispatch note in
Today's `border-l-2 border-primary bg-primary/5` block. Tailwind breakpoints only — never
`useIsMobile()` (it breaks at 768 and buckets iPads as desktop).

**The hero is one nav button to `/my-day/:assignmentId`** — Rule 35's "everything representing an
assignment routes here" applies to this surface too. It's the only place a worker gets the date, Call
owner, and the untruncated note for ANY date. Backed by `useProjectDayAssignment` (todayData.ts) on
`crew_day_assignments_field_view` (Rule 34 — never the base table from field code); it takes the
EARLIEST row when someone is dispatched twice to one site in a day, and renders NOTHING when there's
no assignment (an admin browsing a project would otherwise always see an empty state).

**House rules** (Gotchas #53/#54/#55/#56/#63): the field path now has **ZERO realtime** — verified
live via `supabase.getChannels() === []` + `realtime.conn === "no socket"`.
[`useScheduleTasks`](src/components/schedule/hooks/useScheduleTasks.ts) was the last violation and its
subscription is **removed** (Jul 16 2026): it opened an **unfiltered** `postgres_changes` channel on
`estimate_line_items` + `change_order_line_items` under the hardcoded name `'schedule-changes'`, so any
admin editing any estimate on any project reloaded this worker's task list, on the exact auth-loop
shape Rule 35 forbids. Replaced with a visibility/focus refetch; `loadTasks` is held in a **ref, not a
dep** — callers pass `projectStartDate ?? new Date()`, so its identity changes every render on a
project with no start date and depending on it would re-register the listeners each time. The Gantt
never imported this hook (it has its own correctly-scoped `schedule-updates-${projectId}` channel), so
this could not regress it. **Don't add a channel back here.** Caveat: the removal is proven, the focus
refetch is **not instrumented** — supabase-js binds `fetch` at construction and never routes through
`window.fetch`, and `performance.getEntriesByType('resource')` doesn't record its calls either, so the
browser pane can't observe it. Real check: background the PWA and reopen.

**Freshness is invalidation-driven, not subscription-driven.** The hub's counts read
`['project-notes-count'|'project-media-count'|'project-docs-count', projectId]` — the exact keys
`FieldQuickActionBar` and `useProjectNotes` already invalidate — so a note/photo/attachment from the
bar updates the hub instantly (verified live: 2 → 3, no reload). Remote changes land on focus refetch
(60s staleTime). Don't "fix" perceived staleness by adding a channel.

**Known bug, not fixed here:** [`FieldScheduleTable`](src/components/schedule/FieldScheduleTable.tsx)
has no **Overdue** group — `isDateInRange` needs today inside the window and `isThisWeek` needs
`date > today`, so a past-due incomplete task falls through to **"Upcoming"**. `Upcoming` now defaults
open (tasks are the payload; on most projects Today/Active and This Week are empty, so a collapsed
Upcoming meant opening the schedule and seeing zero tasks); `Completed` stays closed.

**Schedule is a PEER ROW, not the payload** (decided Jul 16 2026 on evidence, PR
[#170](https://github.com/Cradcliff187/profitbuild-dash/pull/170)). Of 65 schedulable lines on active
construction projects, **2 have ever been marked complete**; only **2 of 18** active projects have
dated tasks; and the inline list was actively misleading (bulk-defaulted `Jun 1 – Jun 8` on every
line, in the past, filed under "Upcoming"). Revealed preference agrees: dispatch shipped crew fan-out
+ notifications + auto-allocation in Jul 2026 while estimate scheduling went untouched — **dispatch IS
the scheduling model here**, and it's the hero. Same evidentiary bar as the timer removal (355/356).
The Gantt is unaffected (desktop only). **This is reversible** — if estimate scheduling ever gets
adopted, promote the row back to inline. Revisit on evidence, not on principle.

**Everything that POINTS at this route must call it a job, not a schedule.** Renaming the destination
and not tracing its referrers is how "Open project schedule" survived on
[AssignmentDetail](src/pages/AssignmentDetail.tsx) while opening the hub. The full referrer set —
check it if you rename again: `AssignmentDetail` ("Open job"), `MobileTimeTracker`'s FAB + its
`ProjectScheduleSelector` sheet ("Open a Job"), `NextStopChip`, `LastProjectCard`, `MyProjects`,
`Projects.tsx` (identity-only, no claim → fine), and
[ProjectOperationalDashboard](src/components/ProjectOperationalDashboard.tsx)'s **"Schedule" pulse
card**, which keeps its accurate label and instead deep-links `?tab=schedule` on mobile so it lands on
what it names (desktop needs no param — that route IS the Gantt). Grep
`` /schedule` `` before assuming you've found them all.

**The mobile section label is "Job", not "Schedule"** (`getSectionLabel(section, isMobile)` +
`getNavigationGroups({ isMobile })` + **`useProjectBreadcrumbs(..., isMobile)`** — **keep all three in
lockstep** or the pill, the nav sheet, and the breadcrumb trail disagree about one section. The
breadcrumb was missed initially and stayed invisible only because the mobile trail is gated to 4+
crumbs while schedule stops at 3.) Note "Job" coexists with AppLayout's generic **"Project Details"**
header — that's a level up (it names the whole `/projects/*` tree, not the section) and is
intentional; "job" and "project" are synonyms on site, and the destination's own three labels (pill,
"ON THIS JOB", row blurbs) agree with each other. `/projects/:id/schedule` serves two screens (Rule 18 — one URL, two layouts): a Gantt
on desktop, which really is a schedule, and this hub, which is the whole job with the schedule as one
row inside it. Calling the section "Schedule" on mobile meant **Schedule contains Schedule**. The label
follows the LAYOUT, not the URL. Do NOT "fix" the phone/desktop naming split by renaming globally
(breaks the Gantt's truth) or by splitting routes (breaks every `?tab=` deep-link for no payoff).

**Delete STAYS on the field docs list, admin/manager-only** (revisited Jul 16 2026). It was briefly
removed on the reasoning that destroying a construction document from a phone is all downside and the
Documents hub does it properly — **that reasoning was wrong on the facts**: admins do triage documents
from the field, and cleanup-in-place is exactly what Rule 29 existed to enable. Forcing a nav hop to
the hub to act on a row you're already looking at is friction with no safety payoff (the confirm
dialog is the guard). Field workers never see it — `canEdit = isAdmin || isManager` gates Edit and
Delete together. Don't remove it again without evidence that admins aren't using it.

**Do NOT repeat the "unnamed Drive imports" claim — it is false** (checked Jul 16 2026). Rule 29
describes a PAST problem with names like `Migrated from Drive: 1za1Ck…`; **zero** `project_documents`
rows have such a `file_name` today. That string lives in `description`, and
[`getDocumentDisplayDescription`](src/utils/documentFileType.ts) already returns null for it, so it
never renders. The 171 `other` rows are well-named (`Plan-Integrative Medicine.pdf`, `UC Midtown 1st
Floor.pdf`, `Bon Secours Mercy Health (BSMH) - Work Order 369661.pdf`). **The real issue is
misclassification**: many are plainly drawings/proposals sitting under `other`, so they surface in the
field list's "Field Attachments" section instead of "Plans & Drawings". Fix is admin retyping via the
editor (Rule 29), or a reviewed bulk retype — NOT a filename heuristic, which would just be guessing.

**`project_documents.version_number` is a DEAD column — no longer displayed** (Jul 16 2026). Nothing
in the codebase ever writes it — not the upload path, not the editor — so every row sits at the DB
default and all 224 field-visible docs share ONE distinct value. It used to render anyway:
`DocumentDetailsSheet` showed "Version: v1" and `ProjectDocumentsTable` showed a `v1` badge. **Both
displays are removed** — that was fabricated information, same class as the old "Upcoming" bug,
answering "is this the current drawing?" (the highest-stakes question on a field doc surface) with a
number that means nothing. **Don't restore either display unless revisioning is actually wired**, and
don't treat the column's existence as evidence the feature exists. Revisioning itself is unbuilt and
needs a process decision first (does RCG receive revised sets? who uploads? how is supersession
marked?) — not a schema guess.

**`project_documents.expires_at` — now settable** (fixed Jul 16 2026). It previously had NO writer
anywhere in the app, so it was null on all 11 permits/licenses and the expiry warnings in
`FieldDocumentsList` + `ProjectDocumentsTable` were unreachable code. `DocumentDetailsSheet` now
exposes an **Expires** date input, gated to `permit`/`license` (nothing else expires, and the field
would be noise on 213 of 224 docs). Retyping away from permit/license **clears** the date, so a
stale expiry can't drive a warning on a doc that no longer expires.

**A line item's DESCRIPTION becomes the task name on the field schedule** (Jul 16 2026). There is no
separate task-name field — `useScheduleTasks:182` is literally `const taskName = item.description;`,
projected straight onto `FieldTaskCard`. So whatever an estimator types in a description is what the
crew reads as their work. **This mechanism is permanent; treat it as the constraint when writing
estimate descriptions.**

**Severity: currently zero, and NOT an active practice** (validated Jul 16 2026 — an earlier note in
this file overstated it). Historical `labor_internal` lines named "Cushion at $75 labor rate" exist on
~8 projects, which would have shown the internal labor-rate assumption to crews. But: the **newest is
dated 2025-12-07** (7 months stale), every one sits on a `complete`/`cancelled`/stale-`estimating`
project, and field workers' list is `.in('status', ['approved','in_progress'])` — so they cannot even
reach them. All **23** labor lines on active projects are clean work names (Demo, Framing, Ceilings,
Flooring, Painting). Don't re-raise this as a live incident.

**Do NOT "fix" it with a keyword filter.** Hiding tasks whose name matches `/cushion/i` would silently
drop real work ("Install cushioned flooring") from a crew's schedule — and a hidden task is work that
doesn't get done, with nobody noticing. Same trap as a `Plan-*` filename heuristic for document
retyping. Guessing from text and then hiding or rewriting is worse than the thing it fixes.

### 38. Contacts — multiple role-tagged people per client/payee (Jul 17 2026)

The `contacts` table holds N contacts per client OR payee (CHECK `num_nonnulls(client_id, payee_id) = 1`,
both FKs `ON DELETE CASCADE`). Columns: `name/title/email/phone`, optional `role`
(`billing/estimating/project_management/site/signatory/insurance/sales/other`), `is_primary`
(partial unique: one primary per parent), `is_active`. RLS = admin/manager only, all four commands.
Backfilled Jul 17 2026 from the flat fields (25 client + 53 payee primaries). Spec:
[docs/CONTACTS_FEATURE_PLAN.md](docs/CONTACTS_FEATURE_PLAN.md).

**The flat columns (`clients.contact_person/email/phone`, `payees.contact_name/contact_title/email/phone_numbers`)
stay** — they're the last link of every consumer's fallback chain, NOT deprecated-and-dropped (Gotcha #19 philosophy).
Resolution goes through [`resolveContact`](src/utils/contactResolution.ts): active role match → active primary → null
(caller falls back to flat fields). Wired into [`useInvoiceData`](src/hooks/useInvoiceData.ts) (Bill To: `billing` chain)
and [`useContractData`](src/hooks/useContractData.ts) (signatory: `signatory` chain). `ContactQuickPick` chips in the
invoice/contract modals appear only when a parent has 2+ active contacts.

**Surfaces**: `ContactsCard` (CRUD) on `ClientDetailsModal` + `PayeeDetailsModal` (hidden for `is_internal` payees —
employees are auth users per Rule 11, never directory contacts). `QuickAddPayee` writes the flat fields AND a primary
contact row (best-effort, non-blocking). Query keys: `['contacts', 'client'|'payee', id]` — `useContacts` mutations
invalidate them; `ContactQuickPick` shares the same keys deliberately (Gotcha #27).

**Common pitfalls**:
- Don't write a role-resolution chain inline — use `resolveContact` so all pipelines agree.
- Don't add contacts UI for internal payees, and don't source @mentions from `contacts`
  (mentions come from `get_mentionable_employees()` only — Rule 11 pitfall 4).
- Field workers have zero `contacts` access by RLS. The field "Call owner" button still reads
  `payees.phone_numbers` (Rule 36). If crews ever need site contacts, build a column-safe view
  mirroring `crew_day_assignments_field_view` — don't widen the RLS.
- QB customer sync still reads the flat client fields (unchanged, deliberate).

### 39. Week strip = day selector; Today signals, Time fixes (Jul 26 2026, PR [#185](https://github.com/Cradcliff187/profitbuild-dash/pull/185))

The day dots on BOTH week strips are tap targets, not decoration. Backfill — not editing — is the
job they serve: **174 of the last 375 time entries were filed after the work date, 82 of them 2+
days late**. "Which days do I still owe" is the question; the answer has to be one tap from fixed.

**Dot states live in [`weekDayState.ts`](src/components/field-time/weekDayState.ts) — the single
definition**, imported by both [`WeeklySummary`](src/components/field-time/WeeklySummary.tsx) (Time)
and [`ThisWeekStrip`](src/components/today/ThisWeekStrip.tsx) (Today). This file previously told you
to keep two hand-maintained copies "in visual lockstep"; the compiler does that now. Three states:

| State | Mark | Rule |
|---|---|---|
| `logged` | filled primary | ≥1 own time entry |
| `needs-time` | amber outline | no entry **and** day is **past** **and** (weekday **or** has an assignment) |
| `idle` | muted | everything else |

**Today is NEVER `needs-time`** (decided with Chris — "only once the day is done, nothing cute"). A
warning colour that appears every morning is one crews learn to ignore. **"Assigned" folded into
`needs-time`** — it was its own amber state for a signal that fired 3 times in 90 days; what
assignment data actually contributes is making a WEEKEND day count as expected. Pinned by
`weekDayState.test.ts` on fixed dates — don't relax either rule without changing those tests
deliberately.

**Time tab owns day selection via `?date=YYYY-MM-DD`** (Rule 17's URL-driven pattern): selecting a
day swaps "Recent entries" for that day's entries and retargets the primary button to `Add entry for
Tue, Jul 21`, seeding `CreateTimeEntryDialog`'s new `defaultDate`. In-page day changes use
`setSearchParams(..., { replace: true })` so catching up on three days doesn't cost three back taps.
It is a **state of the page**, deliberately NOT a sheet or a sub-page — a second nav layer would
hide the strip that shows where the next gap is (Rule 37's "one navigation layer per screen").

**Today's dots navigate to `/time-tracker?date=…` and Today edits nothing.** Same reasoning that
pulled the "Time clock" quick action off Today (Rule 35): one home per capability. Putting an edit
sheet on Today would fork the approval/lock rules across two surfaces.

`invalidateFieldTimeQueries` now also invalidates `TODAY_WEEK_TIME_KEY` — both strips render the
same dot states off the same entries, so a save on Time must move the dot on Today (Gotcha #27).

**Common pitfalls**: don't re-add a per-surface dot map; don't make Today edit in place; don't add a
count badge or notification off `needs-time` (an unlogged day off reads amber until the PTO entry is
filed — correct as a quiet nudge, wrong as a nag).

**Week browsing (Jul 30 2026, PR [#188](https://github.com/Cradcliff187/profitbuild-dash/pull/188))**:
`WeeklySummary` is also the WEEK BROWSER — optional `weekLabel` / `onPrevWeek` / `onNextWeek` /
`nextWeekDisabled` props render ‹ › chevrons beside the label ("This week" → "Jul 21 – 27");
`FieldTimeLanding` drives them with `weeksBack` state, and the weekly total, dots, and
hours-per-project all follow the browsed week (the data hooks were already keyed on week-date
strings, so browsing is pure parameterization — no new queries). The header row (label + chevrons)
stays mounted THROUGH loading so rapid week-stepping is never blocked. Interplay rules: `?date=`
day selection is week-independent (tapping a past week's day opens it in the same inline day view;
a selected day simply isn't highlighted while a week not containing it is shown), and Add/Copy
actions stay pinned to REAL today regardless of the browsed week. #188 originally shipped a
`DayEntriesSheet` drill-in; it was deleted in-flight when #185's inline day view landed first —
the sheet pattern lost on merit (a second nav layer hides the strip), don't resurrect it.

### 40. Line-item `quantity` is numeric(15,5) — dollar-derived hours must round-trip (Aug 26 2026, PR [#204](https://github.com/Cradcliff187/profitbuild-dash/pull/204))

Dollar-sourced labor imports derive hours by division ([`deriveLaborHours`](src/services/estimateImportService.ts):
$2,000 / $75 = 26.6667 hr). `quantity` used to be `numeric(10,2)`, so Postgres silently rounded
26.6667 → 26.67 and every dollar-derived labor line drifted **+$0.25 cost / +$0.31 price** when the
generated columns recomputed from the rounded value — estimate 225-136 showed **$32,501.24** instead
of the intended **$32,500.00** (caught by Chris eyeballing the totals row; re-baselined to $32,500.00
after the fix). `estimate_line_items.quantity` and `quote_line_items.quantity` are now
**`numeric(15,5)`**, mirroring the 5-dp `cost_per_unit`/`price_per_unit` that solved this same class
of bug for rates (`change_order_line_items.quantity` was already unconstrained numeric).

- `deriveLaborHours` rounds to 5dp **client-side** so preview math === persisted math; pinned by
  [`estimateImportService.test.ts`](src/services/__tests__/estimateImportService.test.ts).
- [`formatQuantityWithUnit`](src/utils/units.ts) shows up to 5 fraction digits so qty × rate
  visibly multiplies out to the line total.
- **Migration note**: the six generated total columns (`total`/`total_cost`/`total_markup` × 2
  tables) reference `quantity`, and four views reference those columns
  (`estimate_financial_summary`, `reporting.estimate_line_items_quote_status` + its
  `estimate_quote_status_summary` rollup, `reporting.internal_labor_hours_by_project`). ALTERing
  `quantity`'s type again means drop views → drop generated columns → alter → re-add verbatim →
  recreate views → re-grant (the full DDL is kept at [docs/widen-line-item-quantity-precision.sql](docs/widen-line-item-quantity-precision.sql) — the migration file itself is a placeholder like every other, see Gotcha #2).
- **Pitfall**: never round `quantity` to 2dp client-side before save, and never "clean up" a
  many-decimal quantity on an imported labor line — those digits are what make the dollars exact.

### 41. Receipt scan pre-fill — amount / vendor / date from the photo (Oct 27 2026, behind `receipt_scan`)

Plan + rationale: [docs/RECEIPT_SCAN_PLAN.md](docs/RECEIPT_SCAN_PLAN.md). **The scan is a PRE-FILL, never a
gate.** Save never waits on it, nothing auto-saves, no payee is ever auto-created, and every scanned value
goes through the same validation as a typed one. Flag off (the default) is byte-identical to the pre-feature
modal.

**Pieces:**
- [`scan-receipt`](supabase/functions/scan-receipt/index.ts) edge function (`verify_jwt` true AND resolves a real
  user — the anon JWT alone is rejected). **Two vision providers behind one `Extraction` shape** (v3, Oct 27 2026):
  Claude (`ANTHROPIC_MODEL = claude-opus-5-5`, raw `/v1/messages`, `output_config.format` json_schema, effort
  `low`, `fallbacks: "default"`) and OpenAI (`OPENAI_MODEL = gpt-4o`, strict `json_schema`, temperature 0). Per
  request: `SCAN_PROVIDER` env (`anthropic`|`openai`) wins, else Anthropic when `ANTHROPIC_API_KEY` is set, else
  OpenAI. Added the day the OpenAI org ran out of credits mid-rollout (every OpenAI-backed feature went dark at
  once); `meta.provider` on each scan says which one answered. A provider billing failure
  (`insufficient_quota` / `credit_balance_exhausted` / "credit balance is too low") returns
  `error_code: 'credits_exhausted'` and the chip says so plainly instead of "Couldn't read it". The isolate **never decodes image bytes** (Gotcha #75): the phone
  resizes to ≤1600px JPEG via `compressImage` and the function forwards base64 untouched (2M-char cap).
  Server-side sanity: `is_receipt=false` ⇒ nothing prefills; `subtotal+tax` within $0.02 of `total` floors
  confidence at 0.95, a mismatch caps it at 0.5 (amber "check the amount"); totals ≤0 or >$50k dropped; dates
  outside [now−120d, now+1d] dropped — EXCEPT a **year repair** (v4, Oct 27 2026): the user turn now carries
  "Today's date is YYYY-MM-DD" and the prompt says to copy the printed year digit for digit, because gpt-4o read a
  plainly printed "10/19/2026" as **2023** on the very first live scan (training-era year prior). When the printed
  month/day land in the window under this year or last year, the date is kept at that year with confidence capped
  at 0.6 and `dropped` records `date_year_repaired:2023-10-19->2026-10-19`; anything else still drops.
- [`vendorMatch.ts`](supabase/functions/scan-receipt/vendorMatch.ts) — a **pure module** (no Deno imports) bundled
  into the function AND unit-tested from vitest
  ([receiptVendorMatch.test.ts](src/utils/__tests__/receiptVendorMatch.test.ts)). `normalizeVendor()` must stay in
  lockstep with the pre-normalized seed rows in `payee_aliases`. Tiers: `alias_exact` → `brand` (model's `brand`
  field, the franchised-gas-station fix: "TIMMY TOM'S SHELL" → Shell Gas on first visit) → `alias_token`
  (whole-word token run inside the printed name: "BILLY BOBS BP" ⊃ "BP") → `name` → `fuzzy` (Jaro-Winkler ≥ 0.85)
  → `none`. The candidate pool is filtered to the payee types the modal's `PayeeSelector` can display
  (`allowedPayeeTypes` in the request) so the scan never selects a vendor the picker can't show.
- `payee_aliases` table (`alias` normalized + UNIQUE, `match_mode` exact|token, `source` seed|learned|manual,
  `hit_count`). **Learned aliases are always `exact`** (RLS enforces it for non-admins) — a bad `token` alias
  misfires on every receipt containing that word, so token mode is seed/admin only. A worker's correction wins
  over a token hit from then on. `increment_payee_alias_hit(uuid)` is service-role-only.
- `receipts.ocr_status` / `receipts.ocr_data` — what the scan said (`extraction`, `vendorMatch`, `normalized`,
  `meta`) plus `user_kept` (what was actually saved). The weekly accuracy SQL is in the plan doc; run it before
  widening the flag.
- Client: [`useReceiptScan`](src/hooks/useReceiptScan.ts) (flag via `useDbFeatureFlag`, 15s client timeout, request
  id guards retakes, offline ⇒ skipped, no realtime / no `getUser()`), wired into
  [`AddReceiptModal`](src/components/time-tracker/AddReceiptModal.tsx): `ScanStatusChip` under the photo, green
  ring on prefilled Amount / Date, "Vendor from scan" line, and — on no match — "Receipt says: X" with **Add as
  new vendor** (opens the existing `QuickAddPayee` with the name pre-typed via the new `quickAddDefaultName` /
  `quickAddOpen` props on `PayeeSelector`). A field the worker has typed into is never overwritten by a late
  result (`touchedRef`). The modal gained a **Date** field (same `captured_at` semantics the Edit dialog already
  used; back-dated receipts store local noon so the day never shifts across timezones).
- **Alias learning on Save**: if the scan read a vendor string and the worker saved a different payee than it
  suggested (or it had none), insert `payee_aliases(alias = normalized.vendor, payee_id = saved, exact, learned)`.
  Best-effort, 23505 ignored, never blocks the save.

**Pitfalls**: don't add a `token` alias from app code; don't widen `allowedPayeeTypes` without widening the
modal's `filterPayeeTypes` to match; don't make Save wait on `receiptScan.status`; don't put image decoding in
the function. No benchmark was run before shipping (no CLI/OpenAI credentials in the build session) — the flag
is Tom-only precisely so production receipts are the benchmark; read `ocr_data` before flipping it globally.

---

### 42. Leads never take a project number — they LINK to jobs (Nov 6 2026)

**The rule (Chris, control-tower addendum 2026-11-05):** a lead (`branch_bids` row) never gets a
project number. Numbers are minted only the way they are today — when Matt creates the job
folder and the tracker sync pushes the row into `projects`. A lead is **linked** to one or more
existing jobs. Estimates with no lead keep working exactly as before (nothing links estimates to
leads today; `branch_bids.estimate_id` is a dormant column with zero rows set — leave it).

**What shipped:**
- **`branch_bid_projects`** — the link table (`branch_bid_id`, `project_id`, `created_at`,
  `created_by`; UNIQUE pair; both FKs `ON DELETE CASCADE`; RLS identical to `branch_bids` =
  admin/manager on all four commands). One lead ↔ many jobs (Body Alive → 225-193 **and** 225-194).
- **`branch_bids.project_id` is a MIRROR of the earliest link**, maintained by the
  `sync_branch_bid_primary_project` AFTER INSERT/DELETE trigger on the link table. Unlinking the
  first job promotes the next; unlinking the last clears it. Never write `project_id` from app code.
- **`branch_bids.source`** (NOT NULL, default `unknown`; CHECK over the 11 values in
  [`LEAD_SOURCES`](src/types/bid.ts)) + **`source_detail`** (free text). Required in the New Lead
  dialog; a column + facet on the list; plain words everywhere via
  [`formatLeadSource`](src/utils/leadLabels.ts) ("Website form", never `website_form`).
- **`branch_bids.stage`** (NOT NULL, default `new`; `new → talking → site_walk →
  estimate_requested → closed`) + **`closed_reason`** / **`closed_at`** / **`closed_by`**. The DB CHECK
  `(stage = 'closed') = (closed_reason IS NOT NULL)` is the invariant; `buildStageUpdate()` mirrors
  it client-side and [`LeadStageControl`](src/components/bids/LeadStageControl.tsx) forces a reason
  dialog on close. **Closed leads are hidden from the list by default** (`openState: 'open'` is the
  resting filter — the bar shows no chip for it; `closed` / `all` show one).
- **"Link to job" replaces "Convert to Project"** on the lead page.
  [`LinkProjectDialog`](src/components/bids/LinkProjectDialog.tsx) searches EXISTING projects by
  number/name (candidates filtered by `isProjectVisibleByCategory` — construction + work orders only)
  and links one or more via [`useLeadProjectLinks`](src/hooks/useLeadProjectLinks.ts). The dialog
  itself only links. **Amended Nov 24 2026 (Rule 46):** the hand-off now mints a number — the
  **Create job** button on `LinkedJobsCard` opens [`CreateJobDialog`](src/components/bids/CreateJobDialog.tsx),
  which calls the `sales_create_job` RPC: next number via `get_next_project_number()`, project row
  at `estimating`, link, lead → `estimate_requested`. Matt's tracker stays the source of truth for
  the number; a disagreement is settled by renumbering the app row to match the sheet.
- **`generateProjectNumber()` THROWS on error** — the "225-<last 3 digits of the clock>" fallback and
  the dead `generateProjectNumberSync` are deleted. Callers: `ProjectFormSimple` (`/projects/new`)
  and `QuickWorkOrderForm`; both already catch + toast and create nothing. `get_next_project_number`
  is called from nowhere else in `src/`, `supabase/functions/`, or `scripts/`.
- **Lead detail page** is now hero + edit sheet, not disabled inputs:
  [`LeadHero`](src/components/bids/LeadHero.tsx) (stage pill · source · client · type · address via
  `ProjectAddressLocator` · linked-job chips with unlink) + [`LeadEditSheet`](src/components/bids/LeadEditSheet.tsx)
  (form state seeded on open, NOT inside the query fn — the old page re-seeded on every focus refetch
  and wiped half-typed edits). `PageHeader` uses `mobileActions` (Rule 23) on both Leads pages; the
  list's Export was unreachable on mobile before.
- Leads list: Stage + Source columns (storage keys bumped to `bids-visible-columns-v2` /
  `bids-column-order-v2` so existing users see them), "Linked Jobs" shows every link, pipeline stat
  cards (Open · Needs first touch · Estimate requested · Closed this month), CSV export carries
  Stage / Closed Reason / Source / Source Detail / all linked jobs. Column metadata + filter defaults
  live once in [`leadListConfig.ts`](src/components/bids/leadListConfig.ts).
- All five `auth.getUser()` calls in the Leads area now read `useAuth()` (Gotcha #63).

**Migration:** readable SQL in [docs/leads-project-linking.sql](docs/leads-project-linking.sql)
(applied via MCP `apply_migration`; the file under `supabase/migrations/` is the usual placeholder).
Additive only, every statement idempotent. Backfill: Body Alive → `website_form` /
`estimate_requested` / links 225-193 + 225-194; Ant Fitness inserted closed (`we_passed`, 10/22, fixed
id `7c1f3b2e-…`); The Cathedral (converted to 225-120 in May, job complete) closed as
`linked_to_job`; everything else keeps the defaults. The two test leads were already soft-deleted.

**Counter drift found during this work** (`project_counter` at 225175 while jobs ran to 225-205) was
fixed the same day at the database level — see Rule 43. Nothing in the Leads area depends on it.

**Superseded in part by Rule 44 (Nov 7 2026):** the `LeadHero` + Notes/Media/Docs tabs are gone; the
record/hub layout, the person, owner, next step and timeline live there.

**Common pitfalls:** the ONLY create path under `/leads` is `CreateJobDialog` → `sales_create_job`
(never a second button, never a direct `projects` INSERT, never from the sales chat by raw SQL); don't write
`branch_bids.project_id` directly (the trigger owns it); don't put a `token`-style enum in the DB for
source/stage (they're text + CHECK so a new value is one ALTER); don't surface closed leads by
default; don't call `auth.getUser()` on a Leads save path.

### 43. Project numbering is self-healing; admins only ever move it FORWARD (Nov 6 2026)

**The failure it closes:** numbers were minted two ways — `get_next_project_number()` (in-app New
Project / Quick Work Order) and explicit INSERTs from the tracker sync (`rcg-project-sync`, Matt's
job folders) — and only the first moved `system_settings.project_counter`. The counter sat at
`225175` while jobs ran to **225-205**; the next in-app create would have been handed `225-176`,
collided on `projects_project_number_key`, and burned one counter value per attempt. The Settings
card's old "Sync to highest" button only fixed it when someone remembered to click (and only looked
at the last 100 rows by `created_at`). Three rows also carried a stale `sequence_number`
(225-015 → 16, 225-049 → 53, 225-149 → 146): the trigger derived it only when NULL, so a renumber
never updated it.

**The model now (migration `project_numbering_self_healing`, readable copy in
[docs/project-numbering-self-healing.sql](docs/project-numbering-self-healing.sql)):**
`projects.project_number` TEXT is the source of truth; the counter is a floor that can never sit
below it.
- `format_project_number(counter)` → `225-NNN`, padded to **at least** 3 digits so it does not wrap
  at 999 (`225-1000`, not `225-000`). `max_project_sequence()` parses the number text (regex
  `^225-\d{3,}$`), never the `sequence_number` column.
- `set_project_sequence_number()` (existing BEFORE INSERT OR UPDATE trigger) now re-derives
  `sequence_number` on every insert AND renumber when the suffix is numeric; non-numeric suffixes
  (`001-GAS`, `SYS-TEST`) keep what they have. The three drifted rows were repaired in the migration.
- **`advance_project_counter`** AFTER INSERT OR UPDATE OF `project_number` — any number assigned by
  any path (tracker sync, manual SQL, renumber) moves the counter up to it. Forward only.
- `get_next_project_number()` takes `FOR UPDATE` on the settings row (serializes concurrent
  creates), starts from `GREATEST(counter, 225000 + max in use) + 1`, and steps past anything already
  taken. The counter is advanced even if the caller's INSERT then fails — that is a skipped number,
  which is fine (numbers were never promised to be gap-free).
- Admin RPCs (both `has_role(auth.uid(),'admin')`-gated, SECURITY DEFINER, `anon` revoked):
  `get_project_numbering_status()` → `{counter, highest_sequence, highest_in_use, next_number}` and
  `set_next_project_number(p_next_sequence)` — "start the next project at 225-NNN". It accepts any
  value **above** the highest in use (skipping ahead to start a new block is allowed) and raises on
  anything at or below it. The Settings → Project Numbers card ([Settings.tsx](src/pages/Settings.tsx))
  reads and writes only through these two RPCs; the old direct `system_settings` writes and the
  Sync button are gone. Client helpers + the forward-only mirror live in
  [projectNumbering.ts](src/utils/projectNumbering.ts), pinned by `projectNumbering.test.ts`.

**Common pitfalls:**
- Don't write `system_settings.project_counter` from app code again — go through
  `set_next_project_number`. Don't add a "sync" button; the trigger is the sync.
- Don't read `sequence_number` as truth for "highest number"; parse `project_number` (the RPC does).
- Don't let a UI accept a next number ≤ highest in use "with a warning" — the DB raises anyway.
- `numberGeneration.ts` used to export a `formatProjectNumber` with a stale `125-` prefix; it is
  deleted. Use `formatProjectSequence` / `formatProjectCounter` from `projectNumbering.ts`.

### 44. Leads are a CRM record: person · owner · next step · ONE timeline (Nov 7 2026)

Plan + evidence: [docs/LEADS_CRM_PLAN.md](docs/LEADS_CRM_PLAN.md); readable SQL:
[docs/leads-crm-record.sql](docs/leads-crm-record.sql) (migration `20261107164112_leads_crm_record`).
Supersedes the Notes / Media / Docs tab layout and the `LeadHero` card from Rule 42's PR #220.

**Chris's standing rule for this area (Nov 7 2026): no automated decision-making.** Stage, close
reason, next step, owner — a person writes every one. Code may DERIVE and LOG (attention flags,
`last_contact_at`, a history row when someone changes a stage) but never move a lead, close it,
or schedule a chase on its own. The 10/23 sales design's chase cadence / "went quiet" / mail logger
are therefore NOT built; if they ever are, they must propose, not act.

**Schema (additive):**
- `branch_bids` + `contact_id → contacts` (the person; a prospect may have no client — the contacts
  CHECK is now `num_nonnulls(client_id, payee_id) <= 1`), `owner_user_id`, `next_step`,
  `next_step_due` (DATE), `size_band` (CHECK over `LEAD_SIZE_BANDS`), `last_contact_at`.
- **`lead_timeline`** — one row per touch. `target_type` (lead · job · client; only `lead` is written
  today, the others are reserved) + `target_id` (no FK: leads soft-delete and the row is history),
  `kind` (note · call · email_in · email_out · text · meeting · site_walk · stage_change · link ·
  file · draft), `occurred_at`, `body`, `user_id`, `written_by`, `attachments` jsonb
  (`{media_id, file_type, file_name}` refs into `bid_media`), `metadata` jsonb, unique partial
  indexes on `gmail_message_id` / `agent_key` for a future idempotent logger. RLS admin/manager.
- Triggers (all SECURITY DEFINER, all LOG-only): `sync_lead_last_contact` (newest human-kind touch →
  `branch_bids.last_contact_at`, recomputed on delete), `log_lead_stage_change` (AFTER UPDATE OF
  stage/closed_reason → a `stage_change` row with `{from,to,closed_reason}`),
  `log_lead_project_link` (link/unlink → a `link` row). `bid_notes` was backfilled into the timeline
  and is **no longer read by anything** — leave the table, don't write to it.

**Read model** — [`useLeadTimeline`](src/hooks/useLeadTimeline.ts) UNIONs `lead_timeline` rows with
`bid_media` uploads that no touch references (Rule 20's read-side pattern — no dual-write; media
attached to a touch resolves its URL from the `bid_media` row). Zero realtime. `addTouch` is the
only write path for touches and ALSO writes the lead's next step when the composer changed it.

**Surfaces:**
- Desktop `/leads/:id` = a record, not tabs: left [`LeadFactsCard`](src/components/bids/LeadFactsCard.tsx)
  (person first · stage pill · source · client · type · size · address · ONE pencil → `LeadEditSheet`),
  center [`TouchComposer`](src/components/bids/TouchComposer.tsx) (kind chips · words · voice ·
  paperclip · **next step asked on every save**) over [`LeadTimeline`](src/components/bids/LeadTimeline.tsx)
  (filter chips replace the tabs), right [`NextStepCard`](src/components/bids/NextStepCard.tsx) ·
  [`LinkedJobsCard`](src/components/bids/LinkedJobsCard.tsx) (the ONLY home of "Link to job") ·
  [`LeadEstimatesCard`](src/components/bids/LeadEstimatesCard.tsx).
- Mobile `/leads/:id` = hub + drill-downs (Rule 37) via `?tab=activity|media|documents|jobs`
  (`notes`/`docs` alias): compact facts hero with **Call · Text · Directions**, the Next-step card,
  peer rows through the shared [`HubRow`](src/components/ui/hub-row.tsx) (extracted from the project
  hub), and the bottom bar **Log touch · Camera · Attach** ([`BidQuickActionBar`](src/components/bids/BidQuickActionBar.tsx)).
  The tab strip, the kebab duplicates, the Docs-tab dropzone (`BidDocumentUpload hideUploader`) and
  the duplicate "View Details" card action are gone. The header carries NO actions on either viewport.
- `/leads` list: tiles are **Overdue · Due today · New, unanswered · Stale 14 days** (tap = filter);
  default order is attention ([`compareLeadsByAttention`](src/utils/leadAttention.ts), pinned by
  `leadAttention.test.ts`); columns Next step / Last contact / Owner / Person (storage keys bumped to
  `-v3`); facets Needs + Owner; intake asks for the **person** ([`ContactPicker`](src/components/bids/ContactPicker.tsx)
  matches email → phone → name before it creates), size band, and a first step that defaults to
  "Reply" by the next business day — a prefilled field the person can change, not automation.
- Sidebar: Leads moved from ESTIMATING to a **SALES** group (`Handshake` icon).

**Retired:** `BidNotesTimeline`, `BidNoteComposer`, `useBidNotes`, `LeadHero`.

**Common pitfalls:** don't add a `chase`/auto-close/auto-stage trigger (see the standing rule); don't
re-add tabs or a second composer; don't write `last_contact_at`; don't query `bid_notes`; when a
lead needs a person, use `ContactPicker` (prospects allowed) — never a free-text name field; keep
`TOUCH_KINDS` in lockstep with the DB CHECK on `lead_timeline.kind`.
### 45. A project carries its own source and main contact (Nov 11 2026)

*(Numbered 45 because open PR #222 — the Leads CRM record — already uses 44.)*

**Why:** only 3 of 205 construction projects had a linked lead, and nothing on a project could say
where the job came from or who the person was. Requiring a lead record to hold a source would mean
fabricating closed leads for old jobs and polluting the lead pipeline numbers. So — the way
Salesforce / HubSpot / Jobber model it — **source is a field on the job**, and a lead only fills it in.

**Schema** (readable SQL in [docs/project-source-and-contact.sql](docs/project-source-and-contact.sql);
applied to production Nov 11 2026 as `20261111215035_project_source_and_contact`; trigger verified on
SYS-TEST in a rolled-back block — an empty job inherits, a job with its own source is kept): four nullable columns on `projects` — `source` (lead-source
vocabulary, CHECK-constrained; **NULL = not set**), `source_detail` (free text: a campaign, or a
person who is not a contact), `source_contact_id` and `primary_contact_id` (both → `contacts`,
`ON DELETE SET NULL`). The `inherit_lead_facts_to_project` AFTER INSERT trigger on
`branch_bid_projects` copies a lead's source / detail / `contact_id` onto the job **only where the
job's field is empty** — it never overwrites, and a lead whose source is `unknown` contributes none.

**UI:**
- [`ProjectPeopleCard`](src/components/projects/ProjectPeopleCard.tsx) — two quiet rows (Contact with
  tap-to-call / email, Source with a chip per linked lead) + one Edit/Add button. Mounted in the
  desktop Overview key-facts card under the address, and on the mobile hub under the money pulse.
  **Admin/manager only** — `contacts` and `branch_bids` are admin/manager by RLS, so it returns null
  for field-only users (they keep Call owner on the assignment screen; don't widen the RLS).
- [`ProjectPeopleSheet`](src/components/projects/ProjectPeopleSheet.tsx) — the one editor. `mode="single"`
  edits contact + source (contact picked from the client's people, "Add a new person" inline, "Same as
  contact" one-tap for the referrer). `mode="bulk"` sets **source only** on many projects and refuses to
  save without one. The mode is explicit, never inferred from the id count — a bulk action with one row
  selected must not clear that project's contact.
- Projects list: **Source** facet with "Not set" (`matchesSourceFilter`) and a **Set source** bulk
  action, both hidden from field-only users.
- Pure helpers + tests: [`projectSource.ts`](src/utils/projectSource.ts) (`PROJECT_SOURCES` excludes
  `unknown`; `buildProjectPeoplePatch` never writes `unknown`).
- The job-site field is labelled **"Job site address"** on the new-project, edit-project and
  quick-work-order forms. The client's billing address stays on the client and the invoice only.

**Shipped ahead of its migration (now applied).** `hasProjectPeopleColumns(project)` checks whether the columns are
present on a `select('*')` row; the card, the Source facet and the bulk action all gate on it, so
before the SQL is applied they render nothing and after it they appear with no further deploy.
Once the migration is confirmed live everywhere, the guard is harmless and can stay.

**Pitfalls:** don't route a project's source through a fabricated lead; don't bulk-set contacts
(they differ per client); don't show the client's billing address on the project page; nothing here
is required — a job may have a source with no person, a person with no source, or neither. The lead
screens were deliberately not touched: PR #222 rewrites them (and already added
`branch_bids.contact_id` in production). Relabel the lead address field there, not here.

---

### 46. Sales desk functions · numbering truth · estimates are not a system of record (Nov 24 2026)

Decided by Chris, Nov 24 2026, after the Buckeye Home Health lead showed the gaps. Readable SQL:
[docs/sales-desk-functions.sql](docs/sales-desk-functions.sql) (migration `20261124144250_sales_desk_functions`).

**One write path, shared by the app and the RCG Sales chat.** The `rcg-sales` skill had promised eleven
`sales_*` Postgres functions that were never built, so the chat fell back to raw SQL (and wrote to
`bid_notes`, which PR #222 stopped reading). They exist now, as SECURITY DEFINER wrappers over the existing
tables. **They record what a person said; none decides anything** — no stage moves on a clock, no close on
silence, no chase (Rule 44's standing rule).

| Function | Does |
|---|---|
| `sales_find_or_add_contact(name, email, phone, client_id, title, notes, written_by)` | match e-mail → phone (digits) → name+company; fills blanks on a match; prospects allowed |
| `sales_log_touch(target_type, target_id, kind, occurred_at, summary, body, gmail_message_id, agent_key, written_by, attachments, metadata)` | one `lead_timeline` row; idempotent on `gmail_message_id` / `agent_key`; kinds note·call·email_in·email_out·text·meeting·site_walk·file·draft (stage_change/link are trigger-only) |
| `sales_create_lead(name, source, contact_id, client_id, address, project_type, job_type, size_band, owner_user_id, source_detail, description, written_by)` | stage `new`; same open name+contact twice is one lead; `owner_user_id` required when no user is signed in (becomes `created_by`) |
| `sales_update_lead(lead_id, patch jsonb, written_by)` | facts only (name, description, address, project_type, job_type, size_band, source, source_detail, client_id, contact_id, owner_user_id); rejects stage/next-step keys |
| `sales_set_stage(lead_id, stage, reason, written_by)` | a person moved it; `closed` needs a reason (DB CHECK) |
| `sales_set_next_step(lead_id, text, due_date, owner_user_id, written_by)` | the one field that drives the list; leads only (jobs/clients have no next_step column) |
| `sales_create_job(lead_id, job_name, client_id, client_name, address, project_type, written_by)` → `(job_id, job_number)` | **the hand-off**: `get_next_project_number()`, project at `estimating`, `branch_bid_projects` link (triggers: primary mirror, Rule 45 inherit, `link` row), lead's prospect contact attached to the client, lead → `estimate_requested` if earlier. Needs a client (`client_id`, or `client_name` to find-or-create). **Creates NO estimate row.** |
| `sales_request_estimate(...)` | the skill's name for the same thing; alias of `sales_create_job` |
| `sales_list_due(since)` | every open lead with `attention` (overdue → due_today → new_unanswered → stale → no_next_step → none, mirroring `leadAttention.ts`), person, owner, linked jobs |
| `sales_pipeline()` | jsonb: open by stage, open leads, closes last 30 days, touches last 7 days. **Leads only** — no project/estimate statuses |

Caller gate `sales_assert_caller`: a signed-in user must be admin/manager; a caller with no `auth.uid()`
(service role, the chat on a direct connection) is allowed; EXECUTE revoked from `anon`. Attribution: the
transaction setting `sales.written_by` is read by the log-only triggers (`log_lead_stage_change`,
`log_lead_project_link`) so trigger rows name the writer, not just `app`. Output columns of the hand-off are
`job_id`/`job_number` on purpose (PL/pgSQL would read `project_id` as its own OUT variable inside the
`ON CONFLICT` clause). Smoke-tested in a rolled-back transaction on production before apply.

**Numbering (Rule 42/43, restated):** the app mints at the hand-off; **Matt's tracker sheet is the source
of truth** for the number and for every project status. If the sheet and the app disagree, the app row is
renumbered to match (`advance_project_counter` keeps the counter ahead either way; the tracker sync's
"In App" flag follows). Nothing in the Leads area and nothing the sales chat does may INSERT a `projects`
row directly.

**An estimate's STATUS is not a sales signal; WHEN it was sent is on record (reworded Dec 28 2026, after
Rules 53 and 55).** Pricing happens in the `rcg-bid` workbook and the PDF in Drive; no estimate has been typed
into the app since Sep 24 2026, and one loaded from its budget sheet stays `draft` after it was sent and won.
So nothing may read `estimates.status` as a sales signal, and there is still no promised-by column, no chase
cadence and no auto-close of the 85 `sent` rows (they may be closed by hand, never by code). Project statuses
follow Matt's sheet via the tracker sync. What the app DOES hold is the fact that a proposal went out:
`estimate_sends`, one row per message, for every job, won or not (Rule 55). That table is the only sent date:
do not add a `sent_at` to `estimates`. *As first written (Nov 24 2026) this paragraph said "no `sent_at`" and
"estimates are not a system of record"; Rule 53 (Dec 22) then made the send a recorded fact, and the two read
as a contradiction. Reworded on Chris's "Do your best let's finish" (Dec 28 2026), taking call 1 of
docs/ESTIMATES_OUT_REVIEW.md section 10.6 as recommended there.*

**`lead-alert` lives in the repo now** ([supabase/functions/lead-alert/index.ts](supabase/functions/lead-alert/index.ts),
transcribed from deployed v6; deploy from here next time). It reads ONLY the website's `contact_submissions`
table; a direct e-mail to info@ is invisible to it. The `20261120141617_lead_alert_email_source` migration
(applied outside this repo) added `email_*` settings columns and `lead_alert_forms.source` for a mailbox
source — **off and not deployed** as of Nov 24 (`email_enabled=false`, 0 email forms). If that source is
finished, it must only LOG and propose, per Rule 44.

**The `rcg-sales` skill must be updated to match** — see [docs/rcg-sales-skill-update.md](docs/rcg-sales-skill-update.md)
for the function table to paste into `C:\Dev\rcg-skills\skills\rcg-sales\SKILL.md` (the repo for that skill
is not reachable from the app's cloud sessions).

**Common pitfalls:** don't add a `sales_*` function that changes stage or next step on its own schedule;
don't let the chat write tables directly again; don't create estimates from the hand-off; don't widen the
caller gate to field workers; keep `sales_list_due`'s attention CASE in lockstep with `getLeadAttention()`.

### 47. Weekly timesheet — one person per week, Team roster for admins (Nov 24 2026)

Decided by Chris, Nov 24 2026: the **payroll week is Monday–Sunday**; **40 hours is the weekly target for
employees**; labor-providing subcontractors get a plain total (no target, no overtime split). **Nov 27 2026:
an empty finished weekday is flagged for subcontractors too** — anyone with access to log time is expected to.
Replaces the old `WeekView` (deleted), which listed every worker's entries in one mixed feed under
one mixed total on a Sunday–Saturday week, and `WeeklySummary` (deleted; dots, no target).

- **One model**: [`buildWeekSheet`](src/components/timesheet/timesheetModel.ts) (pure, unit-tested) derives
  per-day Paid Hours, day state, regular / overtime / time-off against 40, pending ids and the "to check" list
  from a week of entries. Every surface renders it, so My week and Team → person cannot disagree. Hours are the
  DB values (Gotcha #17); day "needs time" still comes from `getWeekDayState` (Rule 39 — never today).
- **Checks were sized on 90 days of real entries (338 rows)**: start before 5 AM (2 rows), one entry over
  12 hrs (1 row), overlap, rejected ⇒ critical (red). Missing weekday, overtime ⇒ warn (amber). "Over 6 hrs, no
  lunch" is 13% of rows, so it is a per-row hint only and never a check — don't promote it.
- **Surfaces**: [`WeekSummaryCard` + `WeekDayList`](src/components/timesheet/WeekSheet.tsx) (presentational).
  `FieldTimeLanding` (field-only, v2) uses them in place of `WeeklySummary` + "Recent entries"; the strip is
  still the `?date=` day selector (Rule 39). [`TimesheetWeek`](src/components/timesheet/TimesheetWeek.tsx)
  mounts under the tabbed tracker's **Timesheet** toggle: **My week** (anyone with `field_worker`) and **Team**
  (admin/manager only — roster from `provides_labor` payees so a person with zero hours still shows, problems
  first, tap → that person's sheet → **Approve week**, same write as Time Approvals, confirm when critical
  checks exist).
- Worker kind = `payees.is_internal` (`false` ⇒ sub). Team reads are admin/manager by RLS; field workers never
  get the Team tab. All query keys start `field-time-` so `invalidateFieldTimeQueries` covers them. No
  realtime, no `getUser()` (Rule 35).
- **Empty-day wording (decided by Chris, Nov 24 2026)**: an empty **Saturday or Sunday reads "Off"**; an empty
  **Monday–Friday never does** — a weekday should carry a project, sick, vacation or holiday entry, so it reads
  "No time logged" — amber + in the check list once the day is over, for employees AND subcontractors (the
  first build muted it for subs; Chris reversed that Nov 27 2026 — don't re-add a `kind === "sub"` exemption in
  `buildWeekSheet`). A dispatched weekend day with nothing logged also reads "No time logged".
  Every empty day carries an Add button. The first build printed "Off" on a sub's empty Monday, which read as
  if a time-off entry existed — don't put "Off" back on a weekday.
- **Not built**: worker sign-off, GPS, admin "add entry for someone else" from the roster (use Time Entries).
- **Admin is the primary view (decided by Chris, Nov 27 2026)**: anyone with admin or manager — including
  admin + field_worker — lands on **Team**, with My week one tap away. `TeamTimesheet` (same file) is the Team
  roster on its own, mounted on `/time-entries` (Rule 48).

### 48. Admin mobile review: Team week first, dense rows, one filter sheet (Nov 27 2026)

Chris's report: the admin Time Entries / Receipts tabs on a phone were a flat feed of tall cards (two per screen,
date and times hidden behind a tap, Approve only inside an expanded card) and the shared filter sheet was "wonky".

- **`/time-entries` on mobile opens on Team week** (`TeamTimesheet` from
  [TimesheetWeek.tsx](src/components/timesheet/TimesheetWeek.tsx) — roster, problems first, tap a person, Approve
  week). A two-button toggle switches to **All entries** (`?view=all`). Desktop is unchanged (table). Field-only
  users cannot reach this page (Gotcha #44). Edits from the Team week go through `AdminEditTimeEntrySheet` via the
  `toListItem` mapper in [TimeEntries.tsx](src/pages/TimeEntries.tsx); every write on the page refreshes BOTH caches
  (`useTimeEntries` + `invalidateFieldTimeQueries`) because the two views read the same rows (Gotcha #27).
- **All entries / Receipts are dense rows under a date header**
  ([TimeEntriesCardView](src/components/TimeEntriesCardView.tsx),
  [ReceiptsCardView](src/components/receipts/ReceiptsCardView.tsx)): everything an approver needs is on the row
  (date, start–end, lunch, note / thumbnail, vendor, submitter), pending rows carry Approve + Reject inline, row tap
  opens edit (time) or the photo (receipt). No expand/collapse — don't bring the tall cards back. No sticky date
  headers: `MobilePageWrapper`'s `overflow-x-hidden` makes it the sticky scrollport, so `sticky` would not stick.
- **Mobile filter sheet** ([EntityFilterBar](src/components/filters/EntityFilterBar.tsx), all Rule 33 consumers):
  fixed header (title · Reset · close) and fixed footer ("Show N results") around ONE scrolling body
  (`touch-pan-y` — the bottom-sheet variant is `touch-none`, so the scroller must opt back in). Short option sets
  (≤ `CHIP_OPTION_LIMIT`, not searchable) are tap chips; long/searchable ones are a summary row that opens a
  full-height `MobilePicker` inside the same sheet. The picker is a plain list with substring search, **not cmdk**:
  cmdk's keyboard highlight painted the first row solid orange, which read as "selected" on a touch screen.
  Optional `quickFilters` prop renders one-tap chips beside the Filters button on mobile (Pending / This week on
  Time Entries, Pending on Receipts). Desktop popovers are untouched.

### 49. Nobody is texted about a website form unless it passed a fraud screen (Dec 13 2026)

Decided by Chris, Dec 13 2026, after two fake-customer forms were texted to both phones (Serah Crowell 12/13 as "lead",
Travis Julian 11/23 as "may not fit"). Since go-live on Nov 16 those were the ONLY two texts the alert had sent.
Readable SQL: [docs/lead-alert-fraud-stage.sql](docs/lead-alert-fraud-stage.sql) (migration `20261213233806_lead_alert_fraud_stage`).

**`lead-alert` fraud stage, deployed version 8** ([index.ts](supabase/functions/lead-alert/index.ts) + [signals.ts](supabase/functions/lead-alert/signals.ts)):
every screened form gets a verdict AND a separate fraud call (`clear` / `suspect` / `fraud`).

- **Code reads the signs, the model weighs them, code owns the gate.** `readSignals()` (pure module, unit-tested by
  [leadAlertSignals.test.ts](src/utils/__tests__/leadAlertSignals.test.ts)) reads facts off the form: free e-mail with
  a number, phone area code outside 513/283/859/937/326/812/930/606, no address / ZIP / permit number, placeholder
  organization, an offer to send files or photos, a link. They go to the model in a `<signals>` block. **No single sign
  is a verdict** — real leads write from gmail (Buckeye, Scott Fluegel) and from out-of-town phones (Bryan Cannon, 404).
- **`textGate(verdict, fraud)` is the only rule for a text**: `lead`/`lead_not_fit` AND `fraud = clear` → text + e-mail
  (reply-to = sender). `lead`/`lead_not_fit` with `suspect`/`fraud`, or `unscreened` → **held**: e-mail only, subject
  "HELD, possible fraud, not texted", the signs listed, **no reply-to**. `not_lead`/`junk` → quiet.
- **Daily digest** (first poll after 4 PM ET, only when there is something to list): one e-mail of every form set aside
  without its own e-mail, so a wrongly screened lead is seen within a day. `lead_alert_forms.digested_at`,
  `lead_alert_settings.last_digest_on`.
- **Screen down**: the form is held as "not screened" and the health contacts get ONE text about the system (never
  about a form), at most every six hours (`screen_alerted_at`).
- **Replay before changing a prompt**: `{"action":"replay"}` screens every stored form and `{"action":"screen"}` one;
  both change nothing, send nothing, and take optional `instructions` / `fraud_instructions` in the body, so a new
  prompt is tried on real forms BEFORE it is saved. Call through `net.http_post` with the key read from settings
  (same shape as the cron job), then read `net._http_response`.
- Settings levers without a deploy: `screen_instructions` (verdict part) and the new `fraud_instructions` (fraud part).
  The fraud stage itself is always appended and cannot be switched off from settings. Owner rulings now carry each
  ruled form's signs to the model.
- **Pass bar used at ship time** (25 stored forms): the three ruled leads (Body Alive, Medicare One Stop, Bryan Cannon)
  text; Serah, Travis and every ruled junk form do not.

**Pitfalls:** don't add a verdict to the texted set, and don't text on `unscreened` again; don't let code alone call
fraud from one sign; don't put a reply-to on a held e-mail; don't change either prompt without a replay; the made-up
`test_lead` is forced to `clear` on purpose (it proves texts arrive). Still true from Rule 46: the function reads only
the website's form table.

### 50. A time entry on a work order, or on job 225-065, needs a note (Dec 16 2026, behind `time_entry_note_required`)

Decided by Chris, Dec 16 2026. The worker can type the note in the form's notes box as before, or leave it and be
asked in a pop-up on Save. Flag off is exactly the old form. In the 90 days before, all 22 time entries on 225-065
(Misc. UC Projects) had no note.

**Corrected the same day.** The job is **225-065**; 225-165 was given by mistake. And **time off never needs a note**:
the first build asked for one on sick, vacation and holiday time, because the database stores every overhead bucket
(006-SICK, 007-VAC, 008-HOL, 002-GA, 001-GAS …) and SYS-000 as `project_type = 'work_order'`. A work order, for this
rule, is what the Work Orders page lists: that type on a real job (`category = 'construction'`).

- **One definition**: [`timeEntryNoteRule.ts`](src/utils/timeEntryNoteRule.ts) (pure, unit-tested).
  `getNoteRequirement(project, flagOn)` checks, in this order: a PTO project number (`isPTOProject`) ⇒ `null`, always,
  even if `category` was not loaded; `project_type = 'work_order'` and `category` not `overhead` / `system` ⇒
  `'work_order'`; number in `NOTE_REQUIRED_PROJECT_NUMBERS` (today `['225-065']`) ⇒ `'project'`; else `null`.
  `hasNote()` trims: one character that is not a space is enough. **Adding a job is one line in that array** — that
  also works for an overhead bucket (G&A time on 002-GA does not ask today; add `'002-GA'` if it should).
- **Where it runs**: the shared [`ManualTimeEntrySheet`](src/components/time-entry-form/ManualTimeEntrySheet.tsx),
  so worker add, worker edit, admin add and admin edit are all covered by one check in `handleSave`. It applies to
  everyone, and to an old entry with no note when someone edits it. The note is asked **last**: only when worker,
  project, date and hours would already pass the caller's own checks.
- **The form**: [`NotesField`](src/components/time-entry-form/fields/NotesField.tsx) shows a "Required" pill and
  one line saying why. The form reads the job's type with its own small query
  ([`useTimeEntryNoteRule`](src/hooks/useTimeEntryNoteRule.ts)), not from the picker's list: a worker's picker
  lists only jobs open today, and an entry being edited may sit on a job that has left it.
- **The pop-up**: [`NoteRequiredDialog`](src/components/time-entry-form/NoteRequiredDialog.tsx) — its own text
  box, Back and Save entry. Save entry is off until there is a note. Save entry saves the entry in the same step.
  Whatever was typed is also written into the form's notes box, so it is still there after Back or a failed save
  (Gotcha #89).
- **Copy yesterday / last Friday** ([`CopyDayEntriesSheet`](src/components/field-time/CopyDayEntriesSheet.tsx)):
  a copy carries the source entry's note. A checked entry that needs a note and has none is marked "Needs a note",
  and Copy asks for it with the same pop-up, one entry at a time, before anything is copied.
- **Not covered, on purpose**: the admin weekly grid on Expenses (`TimesheetGridView`, writes its own description),
  CSV import, and anything written outside the app. **It is a screen rule**: nothing in the database enforces it.

**Pitfalls**: keep the pop-up pinned near the top of the screen (on a phone the keyboard covers the bottom half);
place it with `inset-x-4 mx-auto`, never a translate (Gotcha #72); keep it above z-60 (Gotcha #73); a tap outside
must not close it (the second tap of a double tap on Save lands there); the flag is asked for only while a sheet
is open (`{ ask: open }`, Gotcha #90a); don't decide the rule from the picker's list or from the expense category;
never test `project_type = 'work_order'` alone to mean "a work order" (it also matches time off and every overhead
bucket), and a test fixture for a PTO project must use the stored shape (`work_order` / `overhead`). Check:
`scripts/mobile-harness/note-required.mjs`; unit tests `src/utils/__tests__/timeEntryNoteRule.test.ts`.

### 51. Estimate import proves itself against the sheet; a loaded record links back to its sheet (Dec 22 2026)

Decided by Chris, Dec 22 2026: "let's fix this and don't let it fall short. Put your guardrails in place" and, for anything
moved into the app from a project sheet, "link directly back to that document ... You can't have bullshit that's fake."

- **The import** ([budgetSheetParser.ts](src/lib/budgetSheetParser.ts), [estimateImportService.ts](src/services/estimateImportService.ts),
  [ImportEstimateModal](src/components/estimates/ImportEstimateModal.tsx), PR #256): the budget tab is picked by its header
  (`pickBudgetSheet`), never by position (tab 1 of every project workbook is the proposal). Rows from the header down to the
  sheet's "Total Cost" row are tagged `base` / `contingency` / `change_order` / `alternate`, and `checkAgainstSheetTotal`
  finds which sections add up to the sheet's own Total Cost. `matched` = green; `mismatch` = Import is off until the reviewer
  ticks "Import anyway", and `findRowIssues` names each row whose Total cell is not Labor + Material + Sub. Rows on the sheet
  but not in the import are listed. The Change Order form passes `mode="change_order"`. A workbook with no budget tab is refused.
- **Never** loosen the check to make a sheet pass, add a fallback that imports an unchecked total, or put the modal back on
  "first tab". A sheet that does not add up is a sheet problem for a person to fix.
- **Link back** (migration `20261222174939_estimate_source_sheet_link`, readable SQL in
  [docs/estimate-source-link.sql](docs/estimate-source-link.sql)): seven nullable `source_*` columns on `estimates` and
  `change_orders` (sheet id, sheet URL, tab, file name, the Total Cost it was checked against, when, and the sheet's modified
  time). Nothing calculates from them. A DB CHECK allows only a `https://docs.google.com/spreadsheets/d/` URL, and
  [`SourceSheetLink`](src/components/estimates/SourceSheetLink.tsx) renders only such a URL (`isSheetUrl`). Read through
  [`useSourceSheets`](src/hooks/useSourceSheets.ts) (one bounded request for the ids on screen), not through the estimate
  mappers. Shown on a project's Estimates tab; the drag-and-drop import does not fill them yet (it has no sheet address),
  only a load from Drive does.
- **Test**: `scripts/mobile-harness/import-guardrails.mjs` with `IMPORT_XLSX=<folder of exported project workbooks>` (RCG's
  files, never committed). Dec 22 2026 on 230 real exports: 226 read from their budget tab, 4 refused, 172 of 178 estimates
  equal the sheet total, 6 stopped with the row named; the dialog passes 26 of 26 on desktop and phone. That run also found
  that the phone estimate form had an Import button whose dialog was never mounted.

### 52. Estimate sync: one write path, the checks live in the database (Dec 22 2026)

Decided by Chris, Dec 22 2026: the job "will probably run daily going forward" to keep the app up to date, and an estimate
loaded from a sheet goes in **only when it equals the sheet's Total Cost and Total Contract, as a draft, with a link back**.
How to run it: [scripts/estimate-sync/README.md](scripts/estimate-sync/README.md).

- **One write path**: `estimate_sync_load(payload, written_by, dry_run)` (migration `20261222181213_estimate_sync_functions`,
  readable SQL in [docs/estimate-sync-functions.sql](docs/estimate-sync-functions.sql)), the same shape as the `sales_*`
  functions (Rule 46). It re-checks everything itself: the project exists and is won (approved / in progress / complete); the
  lines add to the sheet's Total Cost and Total Contract within 5 cents; the estimate lands as a draft with no contingency; the
  link is built from the sheet id. It answers `loaded`, `unchanged`, `changed` (the sheet was edited after the load) or `held`
  with a reason. **It never touches an estimate that exists**: a job with any estimate is left to a person.
  `estimate_sync_state()` returns what the job reads. Signed-in callers must be admin or manager; `anon` is revoked.
- **The plan** ([decide.ts](scripts/estimate-sync/decide.ts), pure and unit-tested by
  [estimateSyncDecide.test.ts](src/utils/__tests__/estimateSyncDecide.test.ts); [plan.ts](scripts/estimate-sync/plan.ts) reads
  the exported workbooks with the app's own `importBudgetSheet`, never a copy of the parser). Lists: `load`, `changed`, `held`,
  `waiting`. The workbooks come from the read-only `estimate-actuals.yml` workflow in `rcg-gdrive-monitor` (`xlsx=yes`).
- **First load, Dec 22 2026**: 19 draft estimates ($984,723.54 cost, $1,269,585.94 price, 97 lines), all carrying
  `source_checked_at = '2026-12-22T18:02:00Z'`. Held that day: 225-111 (a $0 approved estimate already in the app), 225-162
  and 225-178 (cost matches, Total Contract does not). The contract check was added because of those two.
- **A draft changes no project figure.** `calculate_project_margins` reads only approved and sent estimates. Approving a
  loaded draft is a person's step, and it sets the project's contract amount from the estimate.
- **Pitfalls**: don't insert a sheet-sourced estimate any other way; don't make the sync refresh or replace an estimate (it
  flags, a person decides); don't write notes on a loaded estimate (estimate notes print as scope on a customer PDF); don't
  give the function a contingency percent (the sheet has none; 10% would be an invented reserve). Known and not fixed here:
  an estimate's date shows one day early in Eastern time on the project Estimates tab and in the estimate form
  (`useProjectData` reads the date-only column with `new Date()`, which is UTC midnight; seen Dec 22 2026, stored 12/22, shown 12/21).

### 53. An estimate from a sheet needs proof it was sent; the daily run (Dec 22 2026)

Decided by Chris, Dec 22 2026, 1:30 PM: "You got to make sure that the estimate actually got sent ... It could be Tony's email, it
could be Chris's email, really, any of those ... but it needs to be like, here's the estimate." A budget sheet is only "the
estimate" once the proposal went out to the customer.

- **The rule (one definition, twice)**: proof = a SENT message from an RCG mailbox, to at least one address outside RCG, carrying a
  PDF whose file name starts with the job number and says Proposal or Estimate ("225-210 UC Health EAP - Proposal.pdf"), or says
  Revised followed by a date ("225-202 UC Emil Frank 3rd Floor - Revised 12_4_2026.pdf", added Dec 28 2026). A forward
  inside the company, mail to Matt's or Chris's personal address, an invoice, a sub's proposal or another job's file is not proof.
  `isProofOfSend()` in [decide.ts](scripts/estimate-sync/decide.ts) and `estimate_sync_valid_sends()` in the database are the same
  rule: change both or neither, and add the case to [proofCases.ts](scripts/estimate-sync/proofCases.ts) first (Rule 55).
  `estimate_sync_load` answers `held / not_sent` without it, whatever calls it.
- **`estimate_sends`** (migration `20261222184245_estimate_sends_and_sent_proof`, readable SQL in [docs/estimate-sends.sql](docs/estimate-sends.sql)
  and [docs/estimate-sync-functions.sql](docs/estimate-sync-functions.sql)): one row per message that carried an estimate (who sent
  it, when, to and cc, subject, attachment name, the message ids). `origin` is `mailbox` (found by the sync) or `app` (reserved for
  sending from RCG Work). Admin and manager can read it; there is no insert, update or delete policy: rows are written only by
  (and, since Dec 28 2026, set aside only by `estimate_send_set_aside`, Rule 56)
  `estimate_sync_load`, `estimate_sync_record_sends` (which adds proof to an estimate already loaded from that sheet and never
  touches the estimate) and, since Dec 28 2026, `estimate_sends_record` (any job, Rule 55). Nothing calculates from it. Shown on a project's Estimates tab by
  [`EstimateSentLine`](src/components/estimates/EstimateSentLine.tsx) through [`useEstimateSends`](src/hooks/useEstimateSends.ts);
  a sheet-loaded estimate with no row reads "No record that this estimate was sent to the customer."
- **What is read from mail**: headers and attachment FILE NAMES of sent mail only, never a body or an attachment, from matt@, tony@,
  chris@ and don@ (`tools/estimate_sent_mail.py` in `rcg-gdrive-monitor`); mail to or about counsel is skipped before anything is kept.
- **The daily run** lives in `rcg-gdrive-monitor` (`.github/workflows/estimate-sync.yml`), because that repo holds the cloud Google
  key and is one the RCG Daily starter can start. It runs this repo's planner as ONE compiled file,
  `tools/estimate_sync/plan.bundle.cjs`, built by [build-bundle.mjs](scripts/estimate-sync/build-bundle.mjs). **After any change to
  `budgetSheetParser.ts`, `estimateImportService.ts` or `scripts/estimate-sync/`, rebuild the bundle and commit it there**; its
  first line and every day's report name the commit it was built from. Started at 5:45 AM Eastern by the RCG Daily database
  (`starter_jobs`, job `estimate-sync`, `mode=live`); a run started by hand is a plan run that writes nothing.
- **"Changed" means the estimate part of the sheet moved** (its Total Cost differs from what was loaded, or it no longer adds up).
  A newer modified time alone is not a change: expenses and hours are logged on the same tab every day.
- **First check, Dec 22 2026**: 15 of the 19 loaded drafts have proof (all from Matt's mailbox). None found for 225-067, 225-076,
  225-151, 225-191; they stay listed in every day's report until a person finds the send or takes the draft out.
- **Pitfalls**: don't loosen the rule to make a job pass (no "subject mentions the job" fallback); don't read message bodies; don't
  write `estimate_sends` from app code other than the future send-from-the-app function; don't let the sync delete an estimate for
  lack of proof (it lists, a person decides); don't treat `changed` as "modified".

### 54. The website's public key reaches nothing; reports are admin and manager only (Dec 23 2026)

Decided by Chris, Dec 23 2026 ("close the public access", "Do it"). Readable SQL, checks and undo:
[docs/close-public-key-access.sql](docs/close-public-key-access.sql) (migrations `20261223135856_close_public_key_access`,
`20261223140532_pause_ai_report_assistant_database_access` and `20261223144226_resume_ai_report_assistant_database_access`).

**What was open.** The public (anon) key ships inside the website. With it and no sign-in, a caller could read every expense
(3,146 rows), the activity feed and six other tables, **delete expenses**, write change-order lines, run every report, run any
SELECT through `execute_ai_query`, run `delete_project_cascade`, and list or delete the vendor quote files. Two causes: Supabase
gives the public key every table privilege and EXECUTE on every function by default, and an old rule said "a user with no roles
can access everything", which is true of a caller who is not signed in.

- **The public key now has one privilege**: SELECT on `company_branding_settings` (the sign-in page asks for it before anyone is
  signed in; it returns no row, as before). No other table, view, sequence or function in `public`. Proven from outside with the
  real key: expenses, a report, the AI query function and the project delete all answer 401.
- **New objects stay closed.** Default privileges for `postgres` no longer grant the public key anything in `public`, and new
  functions no longer get PUBLIC execute. A new function is callable by signed-in users and the service key. **If a signed-out
  screen ever needs a table or function, grant it by name in that migration and say why.** An extension installed later may need
  `GRANT EXECUTE ... TO authenticated` on its functions.
- **`reports_assert_caller()`** is the one rule for report data: a signed-in caller must be admin or manager; the service key
  and a direct connection pass. `execute_simple_report` calls it first. A field worker who calls the report engine gets
  "Reports are for admins and managers".
- **`can_access_project()` is false for a caller who is not signed in.** Twelve row rules that were true for such a caller were
  moved from role `public` to `authenticated` (conditions unchanged).
- **`weekly_labor_hours` and `estimate_financial_summary` run with the caller's rights** (`security_invoker = on`), like the
  other two public views. The report engine still reads them as the owner.
- **`execute_ai_query`, `get_database_schema` and the three `ai_*` helpers are for the AI edge function only.** No signed-in
  user can call them. The assistant's own database access was switched off until its guarded version (101) was live and
  seen to refuse the public key, then switched back on the same day: see "Critical: AI Report Assistant Version" above.
- **Checked, not assumed**: the change was rehearsed in a transaction that rolled itself back, then applied. A real admin and a
  real field worker see the same row count in every table before and after (same checksum); the admin's reports and Profit
  Analysis return the same rows.

**Still true, decide separately:** a SIGNED-IN account with no roles still gets full access (`NOT has_any_role(auth.uid())` in
about 30 row rules, and the sidebar's `roles.length === 0`). Removing an account's last role widens its access. No such account
exists, and sign-up is off in Supabase Auth (checked Dec 23 2026). `get_profit_analysis_data()` still answers any signed-in
user, because the Projects page calls it for every role.

**Pitfalls:** never `GRANT ... TO anon` or `TO PUBLIC` to make an error go away; never add a SECURITY DEFINER function that
trusts a caller with no `auth.uid()` unless `anon` cannot run it; an edge function with `verify_jwt` true is NOT signed-in-only
(the public key passes the gateway), so a function that uses the service key must resolve the user itself, as `scan-receipt`
does; never deploy `ai-report-assistant` without its caller check, and if it is ever seen to answer the public key, revoke
the service key on the two AI functions before anything else. Check any time with the two queries under CHECKS in the docs file.

**Approval prompts.** `.claude/settings.json` is committed (the rest of `.claude/` stays ignored). It lists the Supabase
database tools (read, run SQL, apply a migration, logs, advisors) that run without an approval prompt in any session opened on
this repo. Chris, Dec 23 2026: "Everything equals approved. There's no need to ask me." Deploying an edge function, creating a
branch or project, and pausing the project are not on the list.

### 55. One record of when an estimate went out: a send belongs to the JOB (Dec 28 2026)

Chris, Dec 27 2026: "one rule for 'this e-mail is the estimate', one record of when it went out, and one place in the app where I
can see every estimate that is out and unanswered, including jobs with no lead and jobs not won yet." Review, evidence and the four
calls: docs/ESTIMATES_OUT_REVIEW.md (PR #232). Built on his "Do your best let's finish" (Dec 28), each call taken as that review
recommended. Readable SQL, checks and undo: [docs/estimate-sends-one-record.sql](docs/estimate-sends-one-record.sql) (migration
`20261228034529_estimate_sends_one_record`) and [docs/estimate-sync-functions.sql](docs/estimate-sync-functions.sql).

**The failure it closes.** Rule 53's record could only sit beside an estimate loaded from its sheet, and that happens only once a
job is won. A job still at Estimating (73 of them that day) had nowhere to hold "the proposal went out", so the weekday mail check
kept its own marks on the job's timeline: two records of one fact, by two rules, neither complete (10 sends in one and not the
other, 29 the other way round).

- **`estimate_sends.project_id` is required; `estimate_id` is optional.** A send is on record for any construction job. The
  estimate is filled in when the job has one loaded from its sheet (`estimate_sync_load` ties the job's earlier sends to it), and
  is cleared, not cascaded, when that estimate is deleted: taking a draft out no longer erases the proof it was sent. One row per
  job + mailbox + message + file name.
- **`estimate_sends_record(payload, written_by)`** records sends for one job, whatever its status. Same rule
  (`estimate_sync_valid_sends`), same caller gate as the other sync functions, `anon` revoked. It writes `estimate_sends` and
  nothing else: no estimate, no project, no status, no next step (Rule 44).
- **The planner lists `sends` for every job the app has** ([decide.ts](scripts/estimate-sync/decide.ts) `decideSends`), comparing
  message by message with what `estimate_sync_state()` reports in `sends_on_file`. It used to compare counts, so one send on file
  and a different one in the mail looked like nothing new. Loading an estimate is still for won jobs only. A sent proposal whose
  job number the app does not have is listed (`notInApp`), never recorded.
- **One list of examples for the rule**: [proofCases.ts](scripts/estimate-sync/proofCases.ts). vitest runs it through
  `isProofOfSend()`; `npx tsx scripts/estimate-sync/print-proof-cases-sql.ts` prints a query that runs it through the database
  function and returns the cases it gets wrong. Dec 28 2026: 35 of 35 agree. **Before changing the rule, add the case, then
  replay the rule over the stored rows** (the check is in the docs file): that day all 26 sends on file still passed.
- **"Revised" (call 4).** The rule now takes the word Revised followed by a date. It missed 225-202's revised proposal of Dec 4
  2026 because that file name says neither Proposal nor Estimate. "Revised" before any other word ("Revised Drawings") is refused.
  The trade: a revised drawing set named with a date and sent to a customer would count as a send. A person can set a send aside.
- **Backfill, one time**: the 45 sends the mail check had marked on jobs went through the rule. 44 pass, 16 were already on record,
  28 were added (24 on jobs at Estimating). The one refused went only to Matt's personal mail. 26 rows on 16 jobs became 54 on 40.
- **Sends are counted as messages** (`messageCount`): two proposal files in one e-mail are one send with two files.
- **Still to change outside this repo** (each its own PR): the reader and runner in `rcg-gdrive-monitor` (search for "revised",
  call `estimate_sends_record`, rebuilt bundle), and the mail check in `rcg-skills` (stop marking sends, read the app's list).
  Until the first lands, new sends on jobs at Estimating are not picked up by the daily job; the table and functions are ready.

**Known wrong row, left for a person:** job 225-221 ("Psych Door Replacement") carries a May 11 2026 send of "225-221 UC 1st floor
Rigeway Refresh - Proposal.pdf", 206 days before that job existed. The number on the file looks mistyped (225-121 is "UC 1st floor
Business Center"). The rule cannot know that. It is not deleted: setting a send aside is a person's act (Rule 56: open the job's
Estimates tab, "Set aside", say why).

**Pitfalls:** don't write `estimate_sends` except through the three functions (and the future send-from-the-app function); don't
make `estimate_id` required again or the FK cascading; don't judge "is this the estimate" anywhere else (the Python reader casts a
wide net, the database decides); don't compare sends by count; don't let recording a send move a status, a stage or a next step.

### 56. Estimates out: one page for every estimate that is out; a person can set a send aside (Dec 28 2026, behind `estimates_out`)

Chris, Dec 27 2026: "one place in the app where I can see every estimate that is out and unanswered, including jobs with no lead and
jobs not won yet", and, on an estimate sent more than once, "the later send should read as the current one, the follow-up count
should start from it, every send should stay on record." Built on his "Do your best let's finish" (Dec 28). Readable SQL, checks and
undo: [docs/estimates-out.sql](docs/estimates-out.sql) (migration `20261228041327_estimates_out`).

- **"Out" is defined once, in the database.** `sales_estimates_out()` returns every construction job whose status is Estimating,
  with its **current send** (the newest message not set aside), how many messages carried it, the days since, the newest contact
  logged after it (`heard_at`: an e-mail in, a call, a text, a meeting or a site walk, on the job or on a lead linked to it) and
  `quiet` (14 days or more since the later of the two). The 14 lives in that function and nowhere else; there is no 3 / 10 / 21 / 45
  ladder. A job leaves the list only when its status changes, which follows Matt's sheet (Rule 46). The app works none of it out
  again: [`estimatesOut.ts`](src/utils/estimatesOut.ts) only counts, filters and orders what the function returned.
- **The page**, `/estimates-out` ([EstimatesOut.tsx](src/pages/EstimatesOut.tsx), Sales group, admin and manager): tiles are counts,
  never dollars (Out, Quiet, Heard from since, No send on record) and a tap filters; the list rests on longest out first; jobs with
  no send stay closed until asked for; a row opens the job's Estimates tab; Back keeps the tile, the search and the order. One
  request, no live listener.
- **On the job**: [`JobEstimateSendsCard`](src/components/estimates/JobEstimateSendsCard.tsx) sits at the top of the Estimates tab,
  for a job with no estimate in the app as much as any other. It reads `estimate_sends` by JOB: the current send, the earlier ones
  one tap away, the ones set aside with their reason, and a read-only list of what is logged on the job (the `lead_timeline` rows
  whose target is the job; nothing showed them before). On the phone hub the Estimates row reads "Sent Oct 22, 2026 · second send".
- **Setting a send aside is a person's act.** `estimate_send_set_aside(send_id, reason, restore)` takes a signed-in admin or manager
  and a reason. A caller with no user (a job, the chat) is refused, and the service key cannot run it at all. It goes by MESSAGE
  (every file that message carried), and writes a note on the job's timeline saying who did it and why. A send set aside stays on
  record, so the daily job never records it again (`estimate_sync_state` reports it with `set_aside`); it is not the current send,
  is not counted, and is not proof for loading an estimate (`estimate_sync_load` in the database, `liveProofsFor` in the planner).
  Put back undoes it and is logged the same way.
- **The flag** gates the page, the menu entry, the card and the hub line. Off, none of them asks the database for anything.
- **Menu highlight**: an entry lights up on a whole path segment now (`/estimates` no longer lights up on `/estimates-out`).
- **Nothing here acts** (Rule 44): no stage moves, nothing closes, no follow-up is set. A next step and an owner for a job with no
  lead are Rule 57.

**Pitfalls:** don't work out "current", "quiet" or the day counts in the app, and don't add a second number beside the 14; don't let
anything but a signed-in person set a send aside, and never delete a send to correct it; don't show dollars on the tiles; don't
put a live listener on the page; a new screen that shows sends reads `set_aside_at` and leaves those out
(`summarizeSends` does); after any change under `scripts/estimate-sync/` rebuild the bundle in `rcg-gdrive-monitor` (Rule 53).
Check: `scripts/mobile-harness/estimates-out.mjs`; unit tests `estimatesOut.test.ts`, `estimateSends.test.ts`,
`estimateSyncDecide.test.ts`.

### 57. A job with no lead gets its own next step and owner; a touch can be logged on a job (Dec 28 2026, behind `estimates_out`)

Call 2 of docs/ESTIMATES_OUT_REVIEW.md, taken as that review recommended on Chris's "Do your best let's finish" (Dec 28). Only 2 of
the 73 jobs at Estimating are linked to a lead, so "who follows this up, and when" had nowhere to live for the other 71. Readable
SQL, checks and undo: [docs/job-next-step.sql](docs/job-next-step.sql) (migration `20261228044423_job_next_step`).

- **Where it lives**: `job_next_steps`, ONE ROW PER JOB (next step, due date, owner). Not on `projects` (field workers read project
  rows, and every write there fires the project triggers) and not on a made-up lead (Rule 45). Admin and manager can read it; it has
  no write policy and is written only by `sales_set_job_next_step(project_id, text, due_date, owner_user_id, written_by)`. All three
  values are given each time; all three empty removes the row.
- **A person writes every value** (Rule 44). The function takes the app and the Sales chat (it records what a person said) and
  **refuses the mail check by name**: call 3 was "the mail check keeps proposing", so its writer name cannot set a next step here.
  Nothing sets a date on a clock.
- **One rule for which next step a job shows**, in `sales_job_next_step(project_id)`: the job's own when it has one, otherwise the
  next step of an OPEN lead linked to it (`on: 'lead'`), otherwise none. `state` (overdue, due today) is derived there from the due
  date. The Estimates out list carries the same answer as each job's `next_step`; the app does not work it out again.
- **On the job**: [`JobNextStepCard`](src/components/estimates/JobNextStepCard.tsx) under the Estimate sent card: the step, its due
  mark, the owner, Edit, Done (clears the step, keeps the owner, opens Log touch) and **Log touch**, which writes one
  `lead_timeline` row whose target is the job (same table and shape as a touch on a lead) and saves the next step typed with it.
  A job with an open lead keeps its follow-up on the lead: the card shows it, says so, links to the lead and edits nothing.
- **On the Estimates out page**: a fifth tile, Follow-up due (overdue or due today); each row says "Next: ... · due · who", or "No
  next step"; an order by follow-up date. A reply, call or meeting logged on the job is what "Heard from since" and "quiet" read.
- `sales_set_next_step` (Rule 46) is unchanged and is still for leads.

**Pitfalls:** don't put a next step on `projects`, and don't make a lead to hold one; don't write `job_next_steps` except through
the function; don't let an unattended job set a next step (the mail check is refused, and a new one must be refused the same way);
don't show a job's own step and its lead's step side by side (one rule, one answer); don't clear what was typed before the save is
known to have worked (Gotcha #89); the dialogs with a text box stay pinned near the top on a phone (Rule 50's lesson).
Checks: `scripts/mobile-harness/job-next-step.mjs`, `estimates-out.mjs`; unit tests `estimatesOut.test.ts`.

### 58. Finds live in RCG Work: a find stays listed until a person answers it; a yes makes a lead (Dec 29 2026, behind `sales_finds`)

Chris, Dec 29 2026, looking at the board's Sales page: "I thought we did a daily run for sales leads. I'm not seeing any. Where are
those stored at and how do I know about them?" and "We need to show these longer and then I can manage them either in daily dash or
rcgwork ... I want to see all leads at first." Hand-off from the RCG Sales chat the same day; built on his "You should be executing
the handoff". Readable SQL, checks and undo: [docs/sales-finds.sql](docs/sales-finds.sql) (migration `sales_finds`).

**What was wrong (checked Dec 29 2026).** The scout ran every weekday and wrote every find into `sales_finds` in the BOARD's
database (RCG Daily, `vsxqixckopkzartjzqgd`): 100 rows since Nov 3. No code read that table. A find was on the board for one
morning, from the day's note, and only when it scored 3 or more (58 of the 100 never were). The only way to answer was to type yes /
no / later with the id in a chat: in eight weeks, no answer on any of the 100, and 14 dated bids passed their date unanswered. A yes
had nowhere to go, because leads, next steps and jobs are in this database.

- **Where finds live**: `sales_finds`, here, beside the leads. Admin and manager can read it; it has no write policy and is written
  only through the functions below. The first seventeen columns are the board's table as it was, so the scout's call is unchanged.
  The ids were kept in the copy (the daily notes cite a find by its id). The board's own table is kept, not dropped; nothing
  should write to it once the scout is switched.
- **One write path** (same shape and caller gate as Rule 46; `anon` revoked on all of it):

  | Function | Does |
  |---|---|
  | `sales_add_find(...16 values...)` | the scout's door, unchanged from the board's. A find seen again has its facts refreshed and its answer left alone; it updates before it inserts, so a find seen again does not use up an id |
  | `sales_list_finds(p_all)` | the read, as jsonb: every find with its `state`, days left, the client it looks like, and the lead a yes made with that lead's stage, close reason and jobs. A no or a ran-out find older than 90 days is left out unless `p_all` |
  | `sales_answer_find(find_id, answer, reason, note, later_until, lead, written_by)` | a PERSON's answer: `yes` · `no` · `later` · `clear`. The app, or the Sales chat recording what Chris said. The scout, the socials read, the mail check and the Monday review are refused by name |
  | `sales_answer_finds(find_ids[], ...)` | one `no`, `later` or `clear` for several finds, all or none. Never a yes |
  | `sales_import_finds(rows, written_by)` | the copy from the board's database, ids kept, facts only. Service key only; refuses a signed-in user |

- **Where a find stands is defined once, in `sales_list_finds`**: `yes` · `no` · `later` (a person said later and the date has not
  come) · `ran_out` (no answer, or a later that came back, and its due date has passed) · `waiting` (everything else). **Nothing is
  written on a clock** (Rule 44): "ran out" is read, not stored, so a find answered the next day reads as answered. A find with no
  date never runs out by itself; that was left that way on purpose. The app works none of it out again:
  [`salesFinds.ts`](src/utils/salesFinds.ts) only counts, filters, orders and words what the function returned.
- **A yes makes a LEAD, never a job**, in the same step: the lead (source by kind: bid → `bid_board`, social → `social`, signal →
  `outreach`; source detail "Find #N · source"), its next step with the date the person gave, the scout's first move saved on the
  lead as a held `draft` touch, and the find's `lead_id`. Only `next_step_due` is required (and `owner_user_id` when no user is
  signed in). A bid still needs a client before it can take a number, so the hand-off stays Create job on the lead (Rule 46).
  Before this, the lead was made only once the first move had been sent, which left a yes with no owner and no date.
- **A no takes one of nine reasons** (`not_our_work`, `too_small`, `too_big`, `too_far`, `too_late`, `cant_bid`, `not_this_owner`,
  `already_on_it`, `other`; "other" needs a few words). The reason is what the scoring rules learn from. `already_on_it` is not a
  judgement of the find and must not count against its owner, source or kind of work. **A later needs the date it comes back.**
- **"Looks like a client"** is a likeness worked out on read (a client's whole name inside the find's owner or title) and stored
  nowhere. The yes form offers it ticked; the person can untick it.
- **The outcome of a yes is the lead's own record** (stage, close reason, linked jobs), reported by `sales_list_finds`. The board
  table's free-text `outcome` column, which nothing ever filled, was not carried over.
- **The page**, `/finds` ([Finds.tsx](src/pages/Finds.tsx), Sales group, admin and manager): tiles are counts, never dollars
  (Waiting · Has a due date · Scored 3 and up · Scored under 3 · Answered or ran out) and a tap narrows the list; it **rests on
  every find that is waiting, whatever its score**, dated finds first by date, then score. A row opens the find in full
  ([FindDetailSheet](src/components/finds/FindDetailSheet.tsx)) with Yes, Later and No at the bottom; each opens its short form
  **inside the same sheet** ([FindAnswerForms](src/components/finds/FindAnswerForms.tsx)), so there is one layer on the screen.
  After an answer the next find opens. Several finds can be ticked for one No or one Later. The open find is in the address
  (`/finds?find=96`, set with replace so the list does not jump: Gotcha #80), so the board and the chat can link to one. A stated
  value (`value_text`, the source's words, not RCG's price) shows only inside the find. One request, no live listener.
- **A lead made from a find links back** ("See the find" on the lead's facts card), read off the source detail the yes wrote
  (`findIdFromLeadSource`); no request.
- **The board** (`rcg-daily`) keeps a count and a link only. It may not read this database (its own rule), so the count reaches it
  through the day's Sales note, which the scout writes.
- **Status, Dec 31 2026**: applied to production as `20261231204927_sales_finds` (rehearsed first in a transaction that rolled
  back). The 102 finds then in the board's table were copied with `sales_import_finds`, ids kept (highest 109); the same sum over
  every fact column was taken in both databases and is equal (the check is in the docs file). Three answers given in the board's
  table that morning (finds 96, 100 and 107, all no, Chris by voice in the Co-Work Manager chat) were carried across through
  `sales_answer_find` with his words as the note. That day: 85 waiting (one with a due date), 14 ran out, 3 no. **The scout was
  switched the same day**: the scheduled tasks "RCG Sales - daily scout" and "RCG Sales - Monday pipeline review" name this database
  in their own prompts (both run in the cloud), and the scout's note carries "N waiting, M with a date" for the board. The first
  scout run here was Jan 1 2027 (finds 111 and 112), and the board's Sales card read "87 waiting, 2 with a date" from its note.
  **Not switched: "RCG Sales - socials read"**, which runs on the office PC. A task that needs a computer takes a new prompt only
  on that computer (Claude desktop app, the task, Edit): a change sent from a cloud session is refused. Its prompt is ready in
  rcg-skills `skills/rcg-sales/references/socials-read-task-prompt.md`. Until it is saved, that task still adds its finds to the
  board's table, and **the two tables no longer share ids**: its Jan 1 run wrote board ids 110 and 111, copied here the same day
  as 110 and 113 (111 here is another find), facts equal by sum. To copy later ones, hand `sales_import_finds` the board's rows
  with `id` set to the next free id here (it refuses an id that names another find); the day's doc then cites the board's id,
  not this page's. The copy never carries an answer by itself. Since that evening the board's table refuses a new answer (yes, no, later, the
  note) and its error names `sales_answer_find` here, so a chat still following the old instructions cannot leave one where
  nothing reads it (board migration `sales_finds_answers_moved`, record in rcg-daily `schema/applied/`); facts can still be added
  there. The board's page was uploaded to Netlify that day too, so its Sales page carries the link to `/finds`.

**Pitfalls:** don't write `sales_finds` except through the functions; don't let anything unattended answer a find (a new task
must be refused by name the same way); don't close, hide or re-score a find on a clock; don't make a job from a yes; don't hide
finds under 3 by default, and don't show dollars on the tiles or anywhere on the list; don't work out "waiting" or "ran out" in
the app; don't put the answer forms in a dialog over the sheet (a sheet is z-60, a dialog z-50: Gotcha #73); a new no reason is
added to the table CHECK, to both lists in `sales_answer_find` and `sales_list_finds`, and to `NO_REASON_LABELS`; the scout keeps
one fixed name per source and one writer name (the board's rows carry four spellings of each). Checks:
`scripts/mobile-harness/finds.mjs` (99 checks, desktop and phone); unit tests `salesFinds.test.ts`. Not checked on a real phone.

---

## TypeScript Configuration

```json
// tsconfig.json key settings (not strict)
{
  "noImplicitAny": false,   // any types are tolerated
  "skipLibCheck": true,     // ignore node_modules type errors
  "strictNullChecks": false // null/undefined not strictly checked
}
```

Path alias `@/*` → `src/*` — use it for all internal imports.

---

## Code Conventions

- **Components**: PascalCase files, functional + hooks only (no class components)
- **Utilities**: camelCase files
- **Types**: PascalCase interfaces in `src/types/`
- **Hooks**: `use` prefix, live in `src/hooks/` or co-located in component directories
- **No premature abstraction**: Keep code simple; don't over-engineer for hypothetical future needs
- **ESLint**: React Hooks rules enforced; no unused variables
- **PWA service worker**: Disabled in dev mode — no stale cache issues during development

---

## Git & Deployment

- **Default branch**: `main`
- **Frontend deployment**: **Manual via Lovable's Publish dialog.** This project does NOT have auto-deploy enabled (verified May 4 2026 — Lovable account has no auto-deploy toggle, and a 6-hour gap was observed between merging four PRs to main and clicking Publish, during which production stayed on the prior build). Every release requires opening Lovable and clicking Publish. For admins, the Settings → App Updates card shows a "Publish pending" amber indicator when `main` has commits newer than the deployed `buildTime` from `/version.json`. See [docs/WORKFLOW.md](docs/WORKFLOW.md) for the canonical end-to-end flow.
- **Pre-deploy check**: `npm run pre-deploy` (lint + type-check + custom safety checks). Now also runs in CI on every PR via `.github/workflows/pr-checks.yml` and gates merge via the `main-protection` ruleset.
- **Branch protection**: a Repository Ruleset is active on `main`. Humans must PR; only the `lovable-dev` GitHub App (commits as `gpt-engineer-app[bot]`) can push directly. See [docs/WORKFLOW.md](docs/WORKFLOW.md).
- **Never force-push** to `main` (blocked by the ruleset for humans).
- **Commit format**: `feat:`, `fix:`, `docs:`, `style:`, `refactor:`, `test:`, `chore:`

### Edge Function Change Workflow

Note: edge functions DO ship via push when Lovable picks them up — but this is unreliable (especially for `ai-report-assistant` per the deployment note above). Always verify via `npx supabase functions list` after a push.

```
Normal:  local edit → PR (gated by CI) → squash-merge → Lovable picks up edge fn changes
                                          → CLICK PUBLISH IN LOVABLE for frontend to go live
Emergency: edit locally → MCP direct deploy edge fn → verify → push to sync
Major:    feature branch → test on Sandbox SYS-TEST project → merge to main → publish
```

---

## Environment Variables (`.env`)

`.env` is **git-ignored** (untracked as of Apr 2026). Each developer must create their own locally. Required variables:

```env
VITE_SUPABASE_URL=https://clsjdxwbsjbhjibvlqbz.supabase.co
VITE_SUPABASE_ANON_KEY=<anon key>
VITE_FEATURE_SCHEDULE=true
VITE_FEATURE_AIA_BILLING=true
```

### Supabase Edge Function Secrets

Set in Supabase Dashboard → Settings → Edge Functions → Secrets:
- `OPENAI_API_KEY` — OpenAI API key (required for AI report assistant, caption enhancement, estimate enrichment, audio transcription; receipt scan when no Anthropic key)
- `ANTHROPIC_API_KEY` — optional. When set, `scan-receipt` uses Claude instead of OpenAI (Rule 41). `SCAN_PROVIDER=openai|anthropic` forces one.
- `ResendAPI` — Resend email service API key (required)
- `TEXTBELT_API_KEY` — Textbelt SMS key (required for SMS features)

---

## Documentation Map

| File/Location | Purpose |
|--------------|---------|
| `README.md` | Setup, architecture, deployment, troubleshooting |
| `PRODUCT_OVERVIEW.md` | Comprehensive feature documentation (all 8 modules) |
| `.cursorrules` | Cursor IDE pointer to `CLAUDE.md` + Cursor-specific MCP tool names |
| `.claude/settings.json` | Shared Claude Code settings: the database tools that run without an approval prompt (Rule 54) |
| `docs/close-public-key-access.sql` | What the public key could reach, the SQL that closed it, checks, undo, and how to turn the AI assistant back on |
| `docs/estimate-sends-one-record.sql` | Sends belong to the job (Rule 55): the table change, the one-time backfill, checks, undo |
| `docs/estimates-out.sql` | Estimates out (Rule 56): the read function, setting a send aside, the flag, checks, undo |
| `docs/job-next-step.sql` | A next step and an owner for a job with no lead (Rule 57): the table, the two functions, checks, undo |
| `docs/sales-finds.sql` | Finds in RCG Work (Rule 58): the table, the five functions, the flag, checks, undo |
| `scripts/estimate-sync/proofCases.ts` | The one list of examples for "this e-mail is the estimate", checked against the planner and the database |
| `supabase/FEATURE_FLAGS_STATUS.md` | Current feature flag states |
| `DEV_CLEAN_RELOAD.md` | Clearing stale dev cache (service worker) |
| `docs/` | 200+ documentation files organized by feature area |
| `docs/_archived/` | Historical plans and outdated docs |
| `docs/audits/` | Completed audit reports |
| `docs/CONTRACT_MIGRATIONS_APPLIED.md` | Contract feature migration log |

---

## Ongoing Maintenance Checklist

Use this list when doing periodic documentation reviews:

### After Each Major Feature
- [ ] Update `PRODUCT_OVERVIEW.md` module section
- [ ] Update `README.md` if new edge functions, scripts, or env vars added
- [ ] Update `.cursorrules` if new edge function pinned versions change
- [ ] Update `supabase/FEATURE_FLAGS_STATUS.md` if feature flags change
- [ ] Move implementation plan docs to `docs/` or `docs/_archived/` once shipped

### After Each Database Migration
- [ ] Verify local migration file count matches DB: `SELECT COUNT(*) FROM supabase_migrations.schema_migrations`
- [ ] Verify the local file is a **placeholder only** (no real SQL) — see "Critical Migration Rules" above
- [ ] Verify no BOM characters: `grep -rl $'\xEF\xBB\xBF' supabase/migrations/ | wc -l` should be 0
- [ ] Update `docs/DATABASE_TABLES_REFERENCE.md` if new tables/columns added

### After Edge Function Deploys
- [ ] Update `.cursorrules` pinned version numbers for the 4 branded-email functions
- [ ] Verify function status ACTIVE in Supabase dashboard

### Quarterly
- [ ] Review `docs/_archived/` — delete truly obsolete docs
- [ ] Check dependency versions in `package.json` for security updates
- [ ] Verify feature flags table reflects current production state
- [ ] Update this `CLAUDE.md` with anything that has changed

---

## Known Quirks & Gotchas

1. **"Failed to bundle function" error** — Usually a migration count mismatch, not a syntax error. Check migration alignment first.

2. **"relation does not exist" in migrations** — A migration file contains real SQL instead of a placeholder comment. Since earlier migrations are placeholders that don't create tables, any later file with real SQL will fail. Fix: convert the file to a placeholder (`-- Applied via Supabase dashboard...`). Run the health check in "Critical Migration Rules" to find offenders.

3. **BOM characters in migration files** — UTF-8 BOM bytes (`\xEF\xBB\xBF`) at the start of `.sql` files cause Supabase syntax errors. Some editors (notably Windows editors) add BOMs silently. Always check after bulk edits.

4. **Lovable vs. Supabase MCP deployment** — Floating version imports (`@2`) may resolve differently. Always pin exact versions.

5. **PWA cache in dev** — Service worker is disabled in dev. If you see stale UI, see `DEV_CLEAN_RELOAD.md`.

6. **Drag-and-drop uses `@hello-pangea/dnd`** — The maintained fork of `react-beautiful-dnd`. Legacy `react-beautiful-dnd` was removed (Apr 2026).

7. **QuickBooks is UI-hidden** — The `quickbooks_auto_sync` feature flag is disabled. The edge functions and DB schema exist but the UI is hidden.

8. **`projectFinancials.ts` was removed** — The deprecated utility file (`src/utils/projectFinancials.ts`) containing `calculateProjectFinancials()` and `calculateMultipleProjectFinancials()` was deleted in Apr 2026. The `ProjectWithFinancials` interface was relocated to `src/types/projectFinancials.ts`. Read financial data from the DB directly.

9. **Time entries store as `timestamptz`** — Always in UTC. Display in local browser timezone. The existing pattern is correct; do not add explicit timezone conversion unless improving the time entry form.

10. **Schedule uses `gantt-task-react`** — The Gantt chart is rendered by `gantt-task-react` in `ProjectScheduleView.tsx`. A legacy `frappe-gantt` implementation was cleaned up (Apr 2026).

11. **ESLint `no-unused-imports` rule does not exist in `typescript-eslint`** — The rule `@typescript-eslint/no-unused-imports` was removed from `eslint.config.js` because it doesn't exist in the `typescript-eslint` plugin (even v8+). The existing `@typescript-eslint/no-unused-vars` rule already catches unused imports. If you need a dedicated unused-imports rule, install `eslint-plugin-unused-imports` separately.

12. **AIA billing cumulative chain** — Payment applications are cumulative. Each new application's `previous_work` (G703 Col D) is auto-populated from the prior certified application's `total_completed`. Deleting or modifying a certified application will break the chain for subsequent apps. Only draft applications should be editable.

13. **`_shared/transactionProcessor.ts` was deleted** — Was a 36KB unused file with zero imports. Removed in Apr 2026 audit cleanup.

14. **`get-textbelt-key` is intentional admin functionality** — Despite the "delete me" comment in the function, `SMSSettings.tsx` actively uses it for admin key retrieval. Do not delete without removing the SMSSettings consumer first.

15. **HTML sanitization uses DOMPurify** — `TrainingViewer.tsx` sanitizes `embed_code` via DOMPurify with `ADD_TAGS: ['iframe']` to allow video embeds while blocking XSS. Any new `dangerouslySetInnerHTML` usage must also sanitize.

16. **Supabase queries must destructure `error`** — Always use `const { data, error } = await supabase...`. In TanStack Query `queryFn`, throw the error. In `useEffect` fetches, `console.error` + return. Never silently discard the error.

17. **Hours terminology is standardized** — Two canonical terms: **"Paid Hours"** (`expenses.hours`, after lunch deduction) and **"Gross Hours"** (`expenses.gross_hours`, total shift duration). Never use "net hours", "total hours", or "worked hours" for paid hours. The `weekly_labor_hours` view column is `paid_hours` (renamed from `total_hours` in Apr 2026). The KPI ID `expense_net_hours` is kept for backwards compatibility but the display name is "Paid Hours".

18. **App version uses `__APP_VERSION__` not `VITE_APP_VERSION`** — Lovable's build environment overrides `VITE_*` env vars. The version is defined as `__APP_VERSION__` in `vite.config.ts` (via `define`) to prevent Lovable from injecting `0.0.0`. Declared in `src/vite-env.d.ts`. **Lovable's build env doesn't expose git** — so `getVersion()` always falls through to its catch block in production. Format is `YYYY.MM.DD (build HHMMSS)` (e.g. `2026.05.04 (build 031355)`); only local dev / non-Lovable builds get the `(build {sha})` form. The HHMMSS suffix exists specifically because the previous fallback (`(build latest)`) collided across same-day deploys, breaking the `/version.json` update check (see Gotcha #46). If you ever see two builds with the same version string, suspect the fallback was reverted.

19. **Bids → Leads is UI-only (Apr 2026)** — User-facing strings, route paths (`/leads/*`), nav, and page titles all say "Lead". The DB layer is **intentionally unchanged**: tables (`branch_bids`, `bid_media`, `bid_notes`), columns (`bid_id` FKs), storage buckets (`bid-media`, `bid-documents`), TanStack Query keys (`['bid-media', bidId]`), and TS types in `src/types/bid.ts` (`BranchBid`, `BidMedia`, `BidNote`) all keep their legacy names. Renaming buckets in Supabase is non-trivial (object copy + RLS rewrite + URL rebuild) — skipped because the labels are the only thing users see. Old `/branch-bids/*` URLs redirect to `/leads/*` via the `LegacyBidRedirect` wrapper in `App.tsx`, which uses `useParams()` because `<Navigate>` doesn't interpolate route params. **Do NOT "finish the rename" by touching DB names** — it's a coordination cost with zero functional gain.

20. **Project → Category lock for overhead projects (Apr 2026)** — See "Key Architectural Rules → 6a." Three layers (DB trigger + importer + form) enforce that an expense's `category` matches `projects.default_expense_category` whenever the project has one set. The trigger silently overrides; never raises. Common pitfall: writing test SQL like `INSERT INTO expenses (project_id='001-GAS', category='materials')` will succeed but the row's category will be `gas` after the trigger runs. Verify with the SQL in section 6a.

21. **Supabase preview branches are usable for risky work — but local migration files are placeholder-only, so a fresh branch comes up `MIGRATIONS_FAILED`** (Apr 2026). The branch DB still gets ~290 of the 343 migrations replayed (anything that landed via Lovable's dashboard before this codebase moved to the placeholder convention). For most schema work — including all of Architectural Rule 11's new RPCs/index — that's enough. Workflow: `mcp create_branch` → seed test data with `execute_sql` → `apply_migration` to branch + production with the same SQL → develop UI on a git feature branch → `npx supabase functions deploy` for any edge function changes → push → PR → `delete_branch` to stop the $0.01344/hr meter. Do **not** call `merge_branch` — the MIGRATIONS_FAILED state blocks it, and we manage schema changes the existing way (via `apply_migration` on production).

22. **Internal employees are accounting plumbing, not a user-facing concept (Apr 2026)** — See Architectural Rule 11. The bridge from auth user → internal payee is a single nullable column (`payees.user_id`) with no auto-sync. Cleanup added a unique partial index, two SECURITY DEFINER RPCs (`get_mentionable_employees`, `get_employees_audit`), an Accounting Linkage section in `/role-management`, locked editing of internal payees in `PayeeForm`, default-hidden internal payees in `/payees`, auto-create payee on user creation in `CreateUserModal`, and cascade-deactivate in `admin-disable-user` (v102). Common pitfall: querying `payees` directly to determine "who can be @mentioned" — use `get_mentionable_employees()` instead, since it returns role-holders even when their payee row is missing or unlinked.

23. **PostgREST hard 1,000-row cap on every query (corrected Apr 18, 2026)** — See Architectural Rule 12. The original Apr 16 writeup claimed `.range(0, 9999)` "raises the cap to 10,000" as a tactical band-aid. **That is wrong in this project.** This Supabase project has `db-max-rows = 1000` set at the PostgREST server layer, which OVERRIDES any client-side `.range()` greater than 1,000. Verified live Apr 18: `supabase.from('expenses').select('id', { count: 'exact' }).range(0, 9999)` returns `count: 1289, data.length: 1000`. Same for `expenses_search`. The failure mode is invisible — no error, PostgREST just returns the first 1,000 rows. Correct fix patterns (pick one): (1) route through `public.expenses_search` + `useExpensesQuery` (paginated via `useInfiniteQuery` in 50-row pages — the canonical All Expenses path), (2) push the aggregation server-side into an RPC (what `get_expense_category_rollup` + `get_expense_dashboard_stats` do for ExpenseDashboard), or (3) loop `.range(from, from + 999)` until a short page in the client (what `ExpenseExportModal` does for its one-shot CSV snapshot). Do NOT pass `.limit()` as a fix — it makes the cap WORSE, not better. The old band-aid `.range(0, 9999)` call sites are a silent-failure class of bug — grep for them and verify each is either correct (paginated loop) or flagged as a known truncation point.

25. **Row-click + Radix trigger in cells — must `stopPropagation` (Apr 16, 2026)** — When a `<TableRow>` has a navigation `onClick` handler (e.g. `handleViewDetails`), ANY cell containing an interactive Radix child (DropdownMenu, Popover, Select, Dialog trigger) must stop propagation at the `<TableCell>` level: `onClick={(e) => e.stopPropagation()}`. Radix's open/close is driven by PointerEvents and does NOT block React's DOM click bubbling — so without the guard, the row's `onClick` fires on the next microtask, navigates the page, and tears down the just-opened Radix portal before the user sees it. Symptom is "I click the dropdown and nothing happens" (really: "the dropdown opened for 10ms then the page navigated away"). Existing pattern in [src/components/ProjectsTableView.tsx:1414](src/components/ProjectsTableView.tsx:1414) covers `actions` and `status`; if you add a new row-level navigation pattern or a new interactive cell, extend the guard. This bit us on Apr 16 when the `status` cell was missing from the list.

26. **Contingency sync chain (Apr 16, 2026)** — `projects.contingency_amount` and `projects.contingency_remaining` are NOT columns you should ever write to directly. They are maintained by the `update_contingency_remaining()` trigger function, which is polymorphic across `estimates` and `change_orders` via `TG_TABLE_NAME`:
    - On `estimates` INSERT/UPDATE: syncs `contingency_amount` ONLY when `NEW.status = 'approved' AND NEW.is_current_version = true` (guard prevents draft/superseded edits from corrupting approved state). Always refreshes `contingency_remaining` via `calculate_contingency_remaining()`.
    - On `change_orders` INSERT/UPDATE/DELETE: refreshes `contingency_remaining` only (amount is owned by the estimate).
    - The frontend reads `projects.contingency_amount` and `projects.contingency_remaining` directly — no view indirection needed for this field. This is deliberate per Architectural Rule 1.
    - **Common pitfall**: when debugging contingency display issues, don't assume the frontend is stale — check if `projects.contingency_amount` is NULL first. Backfill with: `UPDATE projects p SET contingency_amount = e.contingency_amount, contingency_remaining = calculate_contingency_remaining(p.id) FROM estimates e WHERE e.project_id = p.id AND e.status = 'approved' AND e.is_current_version = true;` (safe to re-run).
    - **When adding sync for other estimate-derived columns** (e.g. if another `projects` field ends up NULL despite the estimate having data), follow this same polymorphic trigger pattern rather than creating a new one. Future-proofing: the `guard` condition (`status = 'approved' AND is_current_version = true`) is the important invariant to preserve.
    - **UPDATE (May 26, 2026, PR #117 — Rule 31):** `calculate_contingency_remaining()` is now the SINGLE source of truth: `contingency_amount − Σ(approved-CO contingency_drawdown)`, clamped ≥ 0. The prior **dual-writer bug** is fixed — `calculate_project_margins()` used to recompute `contingency_remaining` inline (always full reserve) and would overwrite whatever `update_contingency_remaining` wrote, so contingency draw-down never stuck (225-007 disagreed $3,250 vs $0). `calculate_project_margins` now **delegates** to `calculate_contingency_remaining()`, so both writers agree. The backfill SQL above is still valid but the `calculate_contingency_remaining(p.id)` it calls now subtracts approved-CO draw-down.

27. **Direct Supabase writes bypass TanStack Query invalidation (Apr 18, 2026)** — Any `supabase.from(X).update/delete/insert(...)` fired from a component that does NOT go through TanStack Query's mutation layer (`useMutation`) leaves every active `useQuery` / `useInfiniteQuery` against table X serving stale cached data until the next natural refetch (focus, remount, or staleTime expiry). Symptom: write succeeds (toast confirms, DB is correct) but the UI still shows the pre-write state. Users reach for F5. Two canonical fixes shipped today:
    - **`ExpensesList.refreshAll()`** — helper inside `src/components/ExpensesList.tsx` that calls both `onRefresh()` (parent state for Dashboard/Export) and `expensesQuery.refetch()` (the `['expenses-search', filters]` key in global mode). Wired into all 6 mutation sites: bulk actions, row delete, approve/reject, allocation, reassign, split. Fixed the "bulk update category doesn't refresh until F5" complaint.
    - **`useProjectData` migrated to `useQuery`** — `src/hooks/useProjectData.tsx` now owns a single `useQuery` keyed on `['project-data', projectId]`. `loadProjectData` is a thin wrapper around `queryClient.invalidateQueries({ queryKey: ['project-data', projectId] })`. Every existing caller (13 consumers of the outlet context) continues to work unchanged; the return shape is preserved byte-for-byte. `handleSaveQuote` awaits `loadProjectData()` before navigating so the destination page sees fresh data. `staleTime: 30 * 1000` matches `useExpensesQuery`.
    - **Rule for future work**: when adding a direct Supabase write (no `useMutation`), grep the target table for `useQuery`/`useInfiniteQuery`/`queryKey` usage. If any query key references that table, your `onSuccess` handler MUST invalidate it. If no query key exists yet, ask whether the read side should be owned by TanStack before adding more direct-write code. Reference patterns that do this correctly: `useScheduleOfValues`, `usePaymentApplications`, `useProjectMedia`, `ProjectDocumentsTable`, `useExpensesQuery`, now `useProjectData`.

28. **`npm run type-check` was silently checking nothing — fixed Apr 19, 2026** — The root `tsconfig.json` has `"files": []` and project references to `tsconfig.app.json` + `tsconfig.node.json`. When you run `tsc --noEmit` against the root config, the empty `files` array means TypeScript checks zero files and exits 0. The script in `package.json` was `tsc --noEmit` — vacuously passing on every invocation. Lovable's CI / `vite build` was the only thing actually catching errors, so type-check failures only surfaced after push. **Fixed**: script now `tsc --noEmit -p tsconfig.app.json` (commit `0555871`). When checking a similar project's type-check, ALWAYS verify the script targets the actual app tsconfig. Symptom that should trigger suspicion: `npm run type-check` returns in <1 second on a 200K-line codebase.

29. **Generic arrow function in `.tsx` requires trailing comma — `<T,>` not `<T>`** — Both esbuild (vite) and tsc parse `<T>` in TSX context as JSX element opening tag. The trailing comma `<T,>` disambiguates. Pattern: `const fn = async <T,>(arg: ...) => {...}`. Alternative: `<T extends unknown>` works too. The `paginatedAll` helper added to all importer paths uses `<T,>`. Don't trust `tsconfig.json` `tsc --noEmit` to catch this — the broken type-check script (Gotcha #28) hid it for an entire session before Lovable's CI build surfaced it.

30. **Regenerate Supabase types after applying RPCs / views via MCP** — The generated `src/integrations/supabase/types.ts` doesn't auto-update when you `apply_migration` or create new views/RPCs. Call `mcp generate_typescript_types` after any DB schema change that exposes new tables/views/RPCs to PostgREST. Without this, consumer code gets `error TS2769: No overload matches this call. Argument of type '"new_view_name"' is not assignable to parameter of type '"old_view_only_list"'`. The Apr 19 session shipped 4 RPCs (`get_employees_audit`, `set_user_can_be_mentioned`, `get_expense_dashboard_stats`, `get_expense_category_rollup`) and 1 view (`expenses_search`) before regenerating; ~10 consumer-side type errors accumulated. The generated file is large (~140KB) — write it to `src/integrations/supabase/types.ts` and commit. **MCP tool returns it as `{"types": "..."}` JSON** — extract the `.types` field, don't write the JSON wrapper.

31. **Lovable's "Update site info for publish" dialog force-pushes to main and strips unrelated tags** — discovered Apr 19, 2026 after PR #25 (iOS icon fix) was reverted by commit `368c37b "Update site info for publish"`. The Publish dialog in the Lovable editor is NOT a passive reflection of `index.html` — it's an authoritative writer that commits directly to the repo on save. It manages a specific subset of `<head>` tags and **deletes everything it doesn't recognize** when rewriting the file. Mid-session conflict mode: PR #26 was open when the user clicked Done in the dialog, Lovable force-pushed to main, PR #26 became unmergeable, and PR #25's iOS fixes were silently reverted on main.

    **Tags Lovable's Publish dialog MANAGES (do not edit via code — next dialog save will rewrite):**
    - `<title>`
    - `<meta name="description">`
    - `<meta property="og:title">`, `og:description`, `og:image`, `og:type`, `og:url` (if dialog has the field)
    - `<meta name="twitter:card">`, `twitter:title`, `twitter:description`, `twitter:image`, `twitter:site`
    - `<meta name="author">`
    - `<link rel="icon">` (browser favicon) — dialog strips these and relies on `/favicon.ico` fallback

    **Tags Lovable's Publish dialog IGNORES (safe to edit via code — survive dialog saves):**
    - `<link rel="apple-touch-icon">` (all 5 variants including `apple-touch-icon-precomposed`)
    - `<meta name="apple-mobile-web-app-title">`, `apple-mobile-web-app-capable`, `apple-mobile-web-app-status-bar-style`
    - `<meta name="mobile-web-app-capable">`
    - `<meta name="theme-color">`
    - `<link rel="manifest">`
    - Everything outside the `<head>` block (scripts, styles, body content)

    **Rule for future sessions:** when asked to change anything in `<head>` that the Publish dialog manages (title, OG, Twitter, description, favicon links, author), redirect the user to edit it in Lovable's Publish dialog rather than touching `index.html`. Code changes to those tags are ephemeral. When the fix IS in an IGNORED tag (iOS home-screen icon, apple-mobile-web-app-title, manifest), PRs are durable. PR #27 (`fix/ios-icon-restore`) re-applied only the iOS-specific tags from PR #25 for this exact reason — OG/Twitter/favicon link changes from PR #26 were abandoned because Lovable would overwrite them.

    **Diagnostic:** if `index.html` in main contains a Lovable R2 URL for og:image (`pub-*.r2.dev/...lovable.app-<timestamp>.png`) or `@lovable_dev` in twitter:site, the user has run the Publish dialog recently.

32. **Zero variance ≠ no baseline in quote helpers (Apr 21, 2026)** — `getSignedCostVariance` in [src/utils/quoteFinancials.ts](src/utils/quoteFinancials.ts) returns four statuses: `'under' | 'over' | 'on' | 'none'`. Don't collapse `'on'` (baseline exists, signed delta is exactly zero) into `'none'` (baseline missing, nothing to compute). Earlier shape of this helper did exactly that — any quote that matched its estimate to the penny rendered as "No baseline" in the hero, which is informationally wrong (the quote is literally on-estimate, that's a clean result). The fix distinguishes the two cases: `baseline === null` → `'none'`, `signedAmount === 0` with a real baseline → `'on'`. The hero renders `'on'` as `$0.00 / On estimate`. The `CostVarianceResult` type in the same file had to widen its union — if you add new consumers, handle all four statuses, not three.

33. **`QuoteForm mode="view"` is dead on the primary detail routes (Apr 21, 2026)** — `/projects/:id/estimates/quotes/:quoteId` ([QuoteViewRoute](src/components/project-routes/QuoteViewRoute.tsx)) and `/quotes` → View ([Quotes.tsx](src/pages/Quotes.tsx) view branch) both bypass `QuoteForm` entirely and compose the four cards in [src/components/quotes/](src/components/quotes/). If you're tempted to swing `QuoteForm mode="view"` back in for "a quick fix," stop — it brings back (a) a duplicate contracts list, because the form internally renders contracts AND the route used to wrap a second contracts `<Card>` around it, (b) the competing-vendor "Quote Coverage" column which is decision-support UI that loses meaning post-approval, and (c) checkboxes on line items the user can't change. `QuoteForm` is still correct for `new` / `edit` — the selection UI earns its keep there. Related: the old [QuoteComparison.tsx](src/components/QuoteComparison.tsx) was deleted (it was single-quote-vs-estimate margin math now rendered inline in the hero). [QuoteComparisonPeer.tsx](src/components/quotes/QuoteComparisonPeer.tsx) replaces it with something genuinely different — per-line-item peer leaderboards. Types `ComparisonData` + `MarginComparisonData` were deleted from [src/types/quote.ts](src/types/quote.ts) at the same time (only `QuoteComparison.tsx` consumed them).

34. **Field-worker `/projects/*` gate has ONE exemption — keep it narrow (Apr 21, 2026)** — [AppLayout.tsx](src/components/AppLayout.tsx) redirects field workers off `/projects/*` to `/time-tracker`. After the schedule URL merge (Rule 18), `/projects/:id/schedule` is exempt via `/^\/projects\/[^/]+\/schedule(\/|$|\?)/`. When you add a new project sub-route field workers should reach (say `/projects/:id/daily-log`), TWO changes are required: (1) extend the exemption regex in AppLayout, AND (2) mark the corresponding `NavItem` in [projectNavigation.ts](src/components/project-detail/projectNavigation.ts) as `fieldWorkerSafe: true`. Doing only one creates a broken UX — either a sheet nav item that bounces the user back to `/time-tracker` mid-tap, or a reachable URL that doesn't appear in the nav. The mobile section-selector sheet filters by role via `getNavigationGroups({ isFieldWorker })`.

35. **Mobile bar Camera/Attach route by MIME — never through useProjectNotes (Apr 21, 2026)** — See Architectural Rule 19. The [FieldQuickActionBar](src/components/schedule/FieldQuickActionBar.tsx) bar buttons (Camera, Attach) go through `uploadProjectMedia()` (images/videos → `project_media` → Media tab) or `uploadProjectDocument()` (other files → `project_documents` with `document_type: 'other'` → Docs tab). They do NOT call `useProjectNotes.uploadAttachment` — that path creates an empty-text note row in `project_notes`, which is wrong for the "snap and forget" flow and hides the capture from Media/Docs. The composer's internal attach menu (inside NoteComposer sheet) is the ONLY surface that should write to `note-attachments`, because those attachments travel with a user's note text. If you add a new mobile capture affordance, decide up-front: is this "capture and forget" (→ Media/Docs pipelines) or "compose and send" (→ note-attachments)? Both are valid; wiring one through the wrong pipeline silently disappears the file from where users expect to find it.

36. **Note-attached media is a read-side UNION, not a data migration (Apr 21, 2026)** — See Architectural Rule 20. [`getProjectMediaList`](src/utils/projectMedia.ts) loads `project_media` + queries `project_notes` for `attachment_url IS NOT NULL AND attachment_type IN ('image','video')` and merges both lists with `source: 'media' | 'note'` on each row. **Do not** try to migrate note-attachments into `project_media` — the buckets have different access modes (`note-attachments` public, `project-media` signed URLs) and the metadata shapes don't align. Do not try to dual-write either — that duplicates storage and creates deletion coordination problems. The read-side merge is the correct design. [PhotoLightbox](src/components/PhotoLightbox.tsx) branches on `source === 'note'` to hide Delete / Caption / Comments (the note is the parent + conversation thread). `MediaCommentsList mediaId={\`note:${id}\`}` returns zero rows — the id prefix guarantees lookup failure, which is correct behavior.

37. **Device UA string: store raw, display parsed (Apr 21, 2026)** — `project_media.device_model` stores the full `navigator.userAgent` string. Every upload pipeline (dedicated capture pages AND `FieldQuickActionBar`) populates it. The lightbox + timeline render it through [`formatDeviceLabel`](src/utils/formatDeviceLabel.ts) which parses to `"iPhone · Safari"` / `"Android · Chrome"` / fallback. **Never render `device_model` directly in the UI** — the raw UA is a 4-line blob on desktop phones. Keep storing the raw value for forensics (`which device took this photo?`) but always format at display time. Same principle applies to any future UA-based metadata: store raw, parse at the edge.

38. **`PageHeader` hides `actions` entirely on mobile (Apr 23, 2026)** — [`PageHeader`](src/components/ui/page-header.tsx) renders different layouts based on `useIsMobile()`. On mobile with no `children` it renders ONLY the accent line — both `title` and `actions` are dropped (the title is assumed to come from AppLayout's mobile header). With `children` it renders those in a wrapped card but STILL drops `actions`. **Passing primary actions via the `actions` prop silently orphans them on mobile.** Canonical workarounds, in order of preference: (1) floating `+` FAB on list pages — the Expenses/Projects/Leads pattern, `{isMobile && <Button className="fixed bottom-6 right-6 ..." />}`; (2) mobile-only action strip below the header on detail pages — `{isMobile && <div className="mb-4 flex flex-wrap gap-2">{headerActions}</div>}`. Gate with `useIsMobile()` (768px), NOT Tailwind's `sm:` prefix (640px) — otherwise there's a dead zone at 641–767px where neither the mobile strip nor PageHeader's desktop branch shows actions. This bit the [BranchBidDetail.tsx](src/pages/BranchBidDetail.tsx) refactor mid-session: converting the detail page to use `PageHeader` silently hid the Convert to Project / Edit Details / Save buttons on mobile until a separate mobile strip was added. Repro: put a primary action in `PageHeader.actions`, shrink browser to mobile, confirm it's gone.

39. **Eager RPC on menu click = orphan drafts when user cancels (Apr 23, 2026)** — Any row-action or menu-item `onClick` that calls a `.rpc(...)` or `.insert(...)` synchronously persists a DB row before the user sees the form the action was supposed to open. When the user then clicks Cancel in that form, the form closes but the row stays — a ghost draft. [EstimateActionsMenu.tsx](src/components/EstimateActionsMenu.tsx) had this for "Duplicate Estimate" and "Create New Version" (both called `create_estimate_version` RPC immediately on menu click, then opened the editor). Fixed by switching to a route-based pattern: `navigate('/projects/:id/estimates/new?sourceEstimateId=...')` — `EstimateForm`'s auto-copy effect at [line 104](src/components/EstimateForm.tsx#L104) populates line items **in local React state** via `handleCopyFromChange`, and the DB write only happens when `handleSave(status)` fires from an explicit Save button. Cancel = navigate back, no persistence. **Rule for future work**: if a row action opens a form, it should never write to the DB itself — navigate with query params instead. Grep for `.rpc(` or `.insert(` inside click handlers in action menus as the smell signal. Audit hit: same anti-pattern existed for quote duplication — flagged for review in a separate session.

40. **Nested scroll containers in dialogs orphan content on mobile (Apr 23, 2026)** — `DialogContent` with `flex flex-col overflow-hidden max-h-[90vh]` + a `flex-1 overflow-auto` body already defines ONE scroll zone. Adding a second `max-h-[Xvh] overflow-auto` on an inner element (e.g., a long table) creates a competing scroll container. Symptoms: on mobile or with trackpads, users get stuck scrolling the inner zone and can't reach content below the inner zone (totals blocks, warnings, summary strips). The dialog footer stays pinned because it's outside the `flex-1`, but anything AFTER the capped inner element within the `flex-1` becomes reachable only by scrolling the outer AFTER the inner has bottomed out — which mobile users often don't discover. [ImportEstimateModal.tsx](src/components/estimates/ImportEstimateModal.tsx) had this: table wrapped in `max-h-[50vh] overflow-auto`, totals + labor-cushion alert rendered below, users with 40+ line items couldn't find the totals. Fix: delete the inner cap. Keep `overflow-hidden` only for rounded-corner clipping; keep `sticky top-0 z-10` on `<TableHeader>` so it sticks to the outer scroll parent. Rule: in a `DialogContent` that already has `flex-col + flex-1 overflow-auto`, do NOT add a second scroll container unless you have a specific reason AND the content below the inner element is trivial (< 100px tall).

41. **Mobile fixed-position bars must mount as siblings of `MobilePageWrapper`, not children (PR #37, May 2026)** — [`MobilePageWrapper`](src/components/ui/mobile-page-wrapper.tsx) is `min-h-screen w-full max-w-full overflow-x-hidden mx-auto px-0 sm:px-4 ... py-4 sm:py-6`. On iOS Safari, a `position: fixed bottom-0` element rendered as a CHILD of this wrapper anchors to the wrapper's bottom edge instead of the viewport bottom on tall pages — the bar appears mid-screen with content visible both ABOVE and BELOW it (smoking gun: media-grid items render in a 2-col grid that the bar interrupts horizontally). Caught live on `BranchBidDetail.tsx`; fixed by wrapping the return in `<>...</>` and moving `<BidQuickActionBar>` outside `<MobilePageWrapper>` as a sibling. Mirrors the [`ProjectDetailView`](src/components/ProjectDetailView.tsx) mobile pattern where `FieldQuickActionBar` is a direct child of the page-level `<div className="flex flex-col h-full bg-background">`, sitting alongside (not inside) the inner `overflow-auto` scroll container. Rule for future work: any new mobile bottom bar (Note/Camera/Attach style) on a page that uses `MobilePageWrapper` MUST be a sibling. Don't try to chase the precise CSS culprit — the structural fix is reliable, the CSS-level diagnostic ("which ancestor has transform/contain/will-change?") is not. Pair this with content padding (`pb-20`) on the wrapper so the last card isn't hidden behind the bar.

42. **`useBidMediaUpload` is silent — callers own success/error toasts (PR #37, May 2026)** — When the hook still owned its own `toast.success('Media uploaded successfully')` and `toast.error('Upload failed', ...)` at [`useBidMediaUpload.ts`](src/hooks/useBidMediaUpload.ts), every consumer that ALSO toasted on the same flow produced double toasts on a single upload. The hook fed `BidPhotoCapture`'s GPS+caption chain, `BidVideoCapture`, `BidQuickActionBar`'s Attach button, `BidMediaBulkUpload`, and `BidDocumentUpload` — all five had their own toasts too, so users routinely saw two stacked success notifications per upload (and the photo capture flow saw three plus a blocking sheet — see PR #37 description). The hook is now silent on success and error. The single info toast it still fires is `toast.info('Queued for upload')` when offline — that one is unique to the hook (no caller has visibility into the offline-queue path). Contract for future work: do NOT add `toast.success`/`toast.error` inside `useBidMediaUpload.upload`. The hook returns the created `BidMedia` row on success and `null` on failure, with the underlying `Error` exposed via the returned `error` state — that's the API. Same principle when extracting future upload hooks: pick one layer to own user-facing toasts (typically the page or the bar), and keep the hook silent.

43. **Vite dev port pinned to 5225 with `strictPort` (May 2026)** — `vite.config.ts` previously had `server.port: 8080` with no `strictPort`. When another local Vite project (e.g. `radcliff-builders-portal` at `E:\RCG External Website\`) was already on 8080, Vite silently slid through to 8081 / 8082 / etc. The `.claude/launch.json` configured for port 8080 then couldn't bridge, and the Claude Preview MCP's reverse proxy broke — the preview window opened to `chrome-error://chromewebdata/` with no clear failure mode. Fixed by pinning to `port: 5225` ("5K" + RCG project-number prefix `225` so the port is mnemonic and unique-to-this-project) plus `strictPort: true`. With `strictPort`, future port collisions fail loudly with `EADDRINUSE 5225` at startup instead of silently degrading. **Diagnostic if it ever recurs:** `netstat -ano | findstr :5225` (Windows) or `lsof -i :5225` (mac/linux) finds the squatter. If you change the port, also update `.claude/launch.json` (gitignored) and the dev URL line in this file's "Essential Commands" section. The dev URL is `http://localhost:5225/`.

44. **Field-worker route gating is an ALLOWLIST, not a denylist (PR #40, May 2026)** — Originally [AppLayout.tsx](src/components/AppLayout.tsx) blocked specific paths for field workers (`/dashboard`, `/projects/:id` overview, etc.). During QA on the design-critique branch (signed in as Tom Finn, a pure field worker), `/quotes` was reachable and rendered ~52 quotes' worth of financial data — the route hadn't been added to the denylist. Same shape for `/expenses`, `/leads`, `/profit-analysis`, `/reports`, `/clients`, `/payees`, `/estimates`, `/work-orders`, `/role-management`, `/sms`, `/kpi-guide`, `/time-entries`. RLS hid most ROW data but `/quotes` was permissive. **Fix:** switched AppLayout to an allowlist (`isFieldWorkerAllowed(path)`) of routes pure field workers ARE allowed on: `/time-tracker`, `/mentions`, `/training[/...]`, `/field-media[/...]`, `/projects` (list), `/projects/:id/schedule`, `/projects/:id/capture(-video)?`, `/settings`, `/change-password`, `/reset-password`. Anything else → bounces to `/time-tracker`. Future-proof: every new admin/manager route added later is auto-blocked without touching this file. **Critical caveat:** the AppLayout redirect is a UX boundary, NOT a security boundary. The data-layer fix is RLS — `/quotes` table policy needs tightening so field-worker auth users get 0 rows even with DevTools (queued as a separate hardening session). When adding new routes: if a route is for admins/managers, you don't need to add it to the allowlist — it's blocked by default. If a route is field-worker-safe (e.g. a future "My Receipts" page), add it to `isFieldWorkerAllowed`.

45. **Notes-count badge needs explicit cache invalidation (PR #40, May 2026)** — `useProjectNotes` mutations (add/update/delete) originally invalidated only `['project-notes', projectId]` (the timeline list query). The Notes-tab badge in [MobileScheduleView](src/components/schedule/MobileScheduleView.tsx) uses a separate `['project-notes-count', projectId]` query that powers the inline count chip. After posting a note, the badge stayed stale (e.g. "Notes 1" when DB had 2) until the user reloaded. Classic Gotcha #27 — direct cache-key fanout miss. Caught during QA. **Fix:** extracted `invalidateAll()` helper in `useProjectNotes` that invalidates both keys; wired into all three mutation `onSuccess` handlers. **General principle for the codebase:** when a mutation affects ANY query that derives from the same underlying table, every cache key reading that table needs invalidation. Grep for the table name in queryKeys before assuming a single invalidate is enough — `project_notes` had two keys; `expenses` had four (search list, dashboard stats, category rollup, recent — see Gotcha #27); other tables likely have similar fanout.

46. **PWA update check is a `/version.json` probe, not the SW byte-comparison (PRs #42 + #43, May 2026)** — User reported that the iPhone PWA "never gets new status" via `Settings → Check for Updates`, even days after deploys. Diagnosis: the previous handler called `registration.update()` and waited 3 seconds for an `updatefound` event — unreliable on iOS PWAs because the SW byte-comparison can match against a stale cached SW even when bytes differ at origin, and slow mobile networks blow past the 3s window during install. Worse, headers were verified correct against production (`Cache-Control: no-cache`, Cloudflare ETag revalidation working) — so the cause was platform-level, not header-level, which a header tweak couldn't fix.

    **Mechanism shipped:** A small Vite plugin in [vite.config.ts](vite.config.ts) emits `dist/version.json` (`{ version, buildTime }`) on every build. [Settings.tsx](src/pages/Settings.tsx) `handleCheckForUpdates` fetches `/version.json?t=<ts>` with `cache: 'no-store'` and string-compares the `version` field to `__APP_VERSION__` baked into the running JS. If they differ → toast shows `<old> → <new>` with an **Update Now** button that calls `forceUpdate()`: unregisters every SW (`getRegistrations` + `unregister`), deletes every Cache Storage cache (`caches.keys` + `caches.delete`), and hard-reloads. Bypasses the entire SW lifecycle.

    **Why this is the right shape, not a band-aid:** the SW byte-compare heuristic is genuinely unreliable on iOS standalone PWAs and we can't fix that at the platform level. A no-store JSON fetch + string-compare gives an unambiguous yes/no answer. The Force Update path gives the user a guaranteed escape hatch regardless of which way the SW is broken (stuck in waiting, throttled by iOS, cached at any layer). `_headers` was extended to mark `/version.json` as `max-age=0, must-revalidate` for belt-and-suspenders. The auto-update flow in [main.tsx](src/main.tsx) is **unchanged** — it's correct as-is, this just makes the manual override trustworthy.

    **Hard-won companion fix (PR #43):** the `/version.json` mechanism initially shipped with `getVersion()`'s git-fallback producing the static string `(build latest)`. Same-day deploys then collided on version string and the comparison reported "up to date" even after a fresh deploy. Lovable's build env doesn't expose git (verified live: `curl https://rcgwork.com/version.json` returned `(build latest)`), so the fallback IS the production path. Now `(build HHMMSS)` — see Gotcha #18.

    **Common pitfalls future sessions should avoid:**
    - Don't try to "fix" mobile slow-update by tweaking `_headers` — production headers are already correct (verified).
    - Don't flip `skipWaiting`/`clientsClaim` to `true` to "force faster updates" — the staying-in-waiting behavior protects in-progress form state from surprise mid-session reloads. The model since Dec 16 2026 (Gotcha #99): the SW waits, and `src/utils/appUpdate.ts` decides when it takes over — by itself at a quiet moment, otherwise when the person taps Update.
    - Don't add a long polling loop for `updatefound` post-`registration.update()` — that was the 3-second-timeout fix that didn't work; the byte-comparison itself is the unreliable layer, more time doesn't help. Use the version-probe instead.
    - **Dec 16 2026:** the probe itself is unchanged, but it no longer lives in `Settings.tsx` and there is no `forceUpdate()` or "Update Now" toast. The check, the prompt and the switch are all in `src/utils/appUpdate.ts` (Gotcha #99); the Settings card only shows that state.
    - When debugging a "user says PWA doesn't update" report: first check `curl https://rcgwork.com/version.json` from a non-PWA browser to confirm what's deployed. Compare to what the user sees in `Settings → App Updates`. If the deployed version is unique-per-build but their phone shows the old one, it's an iOS lifecycle issue (recoverable via close-and-reopen PWA, or worst-case Safari → Add to Home Screen reinstall). If both show the same string, suspect the version fallback is broken again.

47. **Data-loss-at-projection — fields stripped during `.map(...)` to a "partial" type are unrecoverable downstream (PR [#46](https://github.com/Cradcliff187/profitbuild-dash/pull/46), May 2026)** — `enhancedTransactionImporter.ts` was fetching the full `payees` table for fuzzy matching, then projecting each row through `partialPayees: PartialPayee[] = payees.map(p => ({ id, payee_name, full_name }))`. The `payee_type` field was silently dropped — even though the `PartialPayee` interface already had `payee_type?: PayeeType` declared as optional, so TypeScript didn't flag the omission. Downstream `categorizeExpense()` had no payee-type signal and fell through to `OTHER` for every row whose QB account wasn't in the static map and whose description had no trigger keyword. **Symptom**: 104 historical CSV-imported expenses on construction projects with known subcontractor / material_supplier payees were silently categorized `other`, polluting cost-bucket reports and "Other bucket" recategorize CTAs. Per-row financial impact small ($337K subcontractor + $41K materials, but spread across 104 rows). **Diagnostic for similar bugs**: when a categorization / decision function returns the default value for a row that "should obviously" have been routed elsewhere, trace upstream — does the input projection still carry the signals the decision function needs? Optional fields on partial types are particularly dangerous because `.map(p => ({ id, name }))` is structurally valid TypeScript even when the destination interface has more optional fields. **Rule for future "Partial<T>" projections**: if you're filtering full DB rows down to a partial shape for fuzzy matching or other client-side computation, audit the consuming functions and copy through every field they could conceivably want. Default to passing through more rather than less — the cost of carrying an extra field is trivial; the cost of silently losing a categorization signal is hours of "why is everything Other?" debugging plus a bulk SQL backfill. The fix here added one line (`payee_type: p.payee_type as PayeeType | undefined`) plus a fallback step in the categorization chain. Audit suggestion for next session: grep `\.map\(p => \({` and `\.map\((\w+) => \({` to find other partial projections in the codebase and verify each one carries every field the consumers need.

48. **cmdk popovers nested inside Radix Dialog/Sheet need wheel-event isolation, OR mouse-wheel scroll silently dies (PR [#49](https://github.com/Cradcliff187/profitbuild-dash/pull/49), May 2026)** — Radix Dialog/Sheet registers wheel listeners on `document` for body-scroll-lock. When a `<Popover>` opens inside a Sheet (e.g. the Edit Expense form's project dropdown), the popover content renders in a body-level Portal — but Radix's document-level wheel handler still fires during the bubble phase and calls `preventDefault()` on wheel events that target the popover, killing native mouse-wheel scrolling inside the popover. Drag-the-scrollbar still works, which is what makes this so confusing — the scroll content is clearly scrollable, but `deltaY` does nothing. **Symptom**: user opens a dropdown inside a dialog, sees a scrollbar thumb, mouse wheel doesn't move it. **Diagnostic**: in browser devtools console, `(() => { const list = document.querySelector('[cmdk-list]'); const w = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 300 }); return list.dispatchEvent(w); })()` returns `false` when this bug is active (an ancestor handler called `preventDefault()`); returns `true` when isolated correctly. **Fix lives in [src/components/ui/command.tsx](src/components/ui/command.tsx) `CommandList`** — `onWheel={(e) => { e.stopPropagation(); onWheel?.(e); }}`. Stops the wheel event at the cmdk-list level so the document-level Radix Dialog handler never sees it. Single fix benefits every cmdk popover in the codebase. **Required precondition**: items must be wrapped in `<CommandList>`, not in `<CommandGroup className="max-h-64 overflow-auto">` directly — the latter pattern is the documented anti-pattern shadcn started with that didn't anticipate Dialog nesting. The PR also swept 12 files / 18 instances of the `CommandGroup max-h-64 overflow-auto` anti-pattern to use the proper `<CommandList>` shell. **Common pitfall when adding new cmdk popovers**: don't put `overflow-auto` directly on `<CommandGroup>` — wrap in `<CommandList>` (which has `max-h-[300px] overflow-y-auto` baked in) and put your `<CommandEmpty>` + `<CommandGroup>` inside. Search invariant: `grep -r 'CommandGroup className=.*overflow-auto' src/` should always return 0 results. The wheel-stopPropagation behavior in `CommandList` is load-bearing — if you're tempted to "clean it up," check whether mouse-wheel still works in popovers nested inside Sheets/Dialogs first.

49. **The `.docx` XML you read via `JSZip` has NO whitespace between tags — pretty-printed dumps lie about run-shape (May 2026)** — When inspecting a Word `.docx` template you'll often dump `word/document.xml` through a script that inserts `\n` between tags so it's grep-able. **The actual file has zero newlines** — Word writes it as one long line. So a regex/string-match that targets `<w:r>\n<w:rPr>\n...\n</w:rPr>\n<w:t xml:space="preserve">\n</w:t>\n</w:r>` (matching what your pretty-printer emitted) will find nothing in the live file, where the same run is `<w:r><w:rPr>...</w:rPr><w:t xml:space="preserve"></w:t></w:r>` with empty text and no whitespace. **Diagnostic** when an `applyExact` against a docx XML throws "Anchor not found": run `node -e "const xml = await zip.file('word/document.xml').async('string'); console.log('newlines:', (xml.match(/\\n/g)||[]).length)"` — if newlines is 0 the file is single-line and your match strings need to match that. **Bigger picture**: Word also splits a single text run across multiple `<w:t>` elements at unpredictable boundaries (e.g. `{{INVOICE_DATE}}` may show up as `<w:t>{{INVOICE</w:t>...<w:t>_DATE}}</w:t>` after Word "remembers" your template was edited). The `normalizePlaceholderRuns()` helper in `generate-contract` and `generate-invoice` strips XML tags from inside any `{{...}}` to reunite split placeholders before substitution — keep that helper in any new template-driven edge function. The placeholder-extraction script ([scripts/extract-template-placeholders.js](scripts/extract-template-placeholders.js)) was also refactored in this round to (a) accept a CLI arg path and (b) use ESM imports — the package has `"type": "module"` so CJS `require()` fails. Keep both invariants when modifying that script.

50. **Parent components keep their own hardcoded copies of column lists for `localStorage` migration (May 2026)** — `RevenuesList` and `ExpensesList` define a `REVENUE_COLUMNS` / `EXPENSE_COLUMNS` array as the source of truth for the table. But the parent page `Expenses.tsx` ALSO maintains its own hardcoded lists in `useState<string[]>(() => {...})` initializers — typically a `defaultColumns` array (used as the visible-columns fallback) and an `allColumns` array (used as the column-order fallback) plus a third `expenseColumnDefinitions` / `revenueColumnDefinitions` array (used by `<ColumnSelector>` to render checkboxes). These exist so users with saved preferences in `localStorage` get any newly-added columns merged in on next mount. **The footgun**: when you add a new column to the child component's `*_COLUMNS` array, you must ALSO add it to all THREE of the parent's hardcoded arrays. Forgetting the parent's `allColumns` means the column order skips the new column. Forgetting the `*ColumnDefinitions` means the `ColumnSelector` count is wrong (`Columns (11/10)` was the symptom we hit for `invoice_doc`). Forgetting `defaultColumns` means the column hides from any user with prior saved state. **Fix pattern**: when adding a column, grep the parent page for the column key list (e.g. `'invoice_number', 'project'`) and add the new key in every place the existing keys are listed. Examples that hit this in PR (this one): adding `invoice_doc` to RevenuesList required edits to `Expenses.tsx` `revenueVisibleColumns` defaultColumns, `revenueColumnOrder` allColumns, AND `revenueColumnDefinitions`; adding required `approval_status` visibility to ExpensesList required adding it to the Expenses.tsx `defaultColumns` array. The fact that `required: true` is set on the child's column definition doesn't help — the parent's hardcoded list overrides it.

51. **Google Drive's docx preview caches by filename — same path means same render (May 2026)** — Found while polishing the invoice template layout. After re-uploading a corrected template + regenerating an invoice with the same `internal_reference` (and therefore the same Storage path + filename), Google Drive's preview rendered the OLD content. The actual `.docx` bytes in Supabase Storage were verified correct via direct download + JSZip inspection — no underscores, correct column widths. But Drive's preview converter caches aggressively keyed on URL/filename, NOT on Last-Modified or content hash. **Symptom**: user reports "looks different in Google Drive than in the system Documents tab." **Verification path**: download the file via direct Supabase Storage URL (`curl -fsSL ...`) and inspect with JSZip. If that's correct, the live file is fine and the user's view is cached upstream. **Workaround for stuck Drive previews**: re-upload under a different filename (we already version-suffix invoices `_01`, `_02` per regenerate, so this happens organically) or have user clear Drive's preview cache via "Preview in Drive Web" → reload. **Also relevant**: docx preview rendering differs significantly between Word (native), Google Drive (Drive's own conversion), Microsoft Office Online (different conversion), and PDF-via-`gview` (yet another converter). The "Print / Save as PDF" button in `InvoiceGenerationSuccess` and `RevenuesList` row menu uses `gview` which is Google's own converter — same caveat applies. **For source-of-truth render**: trust Word opening the docx directly from disk. Don't rely on browser previews when validating template fixes.

52. **Double-`navigate()` race against AppLayout's role allowlist — child + parent both calling navigate, child wins, AppLayout bounces (May 5, 2026)** — User-reported: Time Tracker mobile FAB silently broken for field workers. Tap FAB → pick project → land back on `/time-tracker` instead of the project schedule. Root cause: TWO `navigate()` calls were firing in sequence — `ProjectScheduleSelector.handleSelectProject` (child) called `navigate('/field-schedule/${projectId}')`, then immediately invoked the parent's `onSelectProject` callback which called `navigate('/projects/${projectId}/schedule')`. React Router commits the first navigate's location change synchronously; the second one becomes a no-op-on-same-render or fires on the next tick. AppLayout's `useEffect` watching `location.pathname` then runs `isFieldWorkerAllowed('/field-schedule/abc')` (Gotcha #44) → returns `false` → `navigate('/time-tracker', { replace: true })` fires before the canonical URL ever lands. Even fixing the parent (the obvious surface) does nothing because the child's navigate is committed first. **Diagnostic**: when a navigation appears to silently fail or bounce to an unexpected route, search for ALL `navigate(` and `<Navigate` calls in the click-handler chain — child component + parent callback + any HOC wrappers. If two paths fire, the first wins. **Fix shape**: pick ONE owner (typically the parent — the surface closest to where the user's intent originated). Drop the duplicate from the other. **Why this is a recurring class**: shared selector/picker components often add a navigate as a "convenience" so they work standalone, but parents that wrap them add their own navigate too. Fine when both go to the same URL; broken when they diverge. Now that Rule 18 has shifted `/field-schedule/:id` → `/projects/:id/schedule`, any selector/picker still pointing at the legacy URL will produce this exact symptom for field workers. Grep for `navigate('/field-schedule/` and `` navigate(`/field-schedule/ `` periodically. **Companion class — sandbox-toggle gating fanout**: the same session also found the SYS-TEST sandbox project leaking through `Expenses.fetchRevenues` (no filter) and `ProjectDetailView` (no redirect guard). The sandbox toggle was added in Apr 2026 but several read paths weren't audited. When adding a new surface that reads `projects` or any `*_id` referencing `projects`, ask: should `getShowSandboxProject() === false` users see this? If no, add `isProjectVisibleByCategory` filtering. The toggle is intentionally hide-only at the app layer — it does NOT delete or RLS-gate the data, so every read path needs explicit filtering.

53. **Realtime subscriptions on the post-login critical path silently trigger /token POSTs even with `autoRefreshToken: false` (May 8, 2026, PRs [#65](https://github.com/Cradcliff187/profitbuild-dash/pull/65)/[#66](https://github.com/Cradcliff187/profitbuild-dash/pull/66)/[#67](https://github.com/Cradcliff187/profitbuild-dash/pull/67))** — Three weeks of intermittent admin login-loop reports culminated in a P0 cascade: user logs in → spinner → bounced back to /auth. Auth log showed 14+ `token_revoked` (refresh_token grant) events in **1 second** immediately after a successful password login, blowing through Supabase's 30-per-5min refresh-token rate limit, and the resulting 429 → `_callRefreshToken` catch → `_removeSession()` → fires `SIGNED_OUT` event → AuthContext clears user → AppLayout `useEffect(() => { if (!user) navigate('/auth') })` → loop. **PR #66 alone wasn't enough.** Setting `autoRefreshToken: false` on the supabase client disables the BACKGROUND poll AND the `_recoverAndRefresh` init path (both gated on `this.autoRefreshToken`), but it does NOT disable refresh on the `__loadSession` path called from every `getSession()`, AND every realtime `channel.subscribe()` internally calls `supabase.auth.getSession()` via `SupabaseClient._getAccessToken` (`@supabase/supabase-js` source: `_performAuth → accessToken() → _getAccessToken → auth.getSession() → __loadSession → _callRefreshToken if expiring`). Many channels mounting in parallel on dashboard load = many concurrent `getSession()` calls that each can trigger a fresh /token POST when the token enters the expiry-margin window. **The fix shape is "structurally remove all realtime subscriptions from the post-login critical path"**, not "make refresh smarter." PR #65 disabled `usePendingCounts`, PR #67 disabled the remaining three: [`useUnreadMentions`](src/hooks/useUnreadMentions.ts) (NotificationBell, every authenticated page), [`Dashboard.tsx`](src/pages/Dashboard.tsx) `dashboard-time-entries`, and [`ActivityFeedList.tsx`](src/components/ActivityFeedList.tsx) `activity-feed-updates`. Trade-off: counts/feeds need manual refresh or route navigation to update — same compromise PR #65 made. **Diagnostic when this class of bug recurs**: pull `mcp__supabase__get_logs` for the `auth` service and grep for `token_revoked` events clustered tightly after a `login` event for the same user. If you see ≥5 `token_revoked` in 2 seconds, the cascade is active. **Rule for new code**: do NOT add a realtime subscription to a hook that mounts in `AppLayout`, `AppSidebar`, or `Dashboard` (or any route that's the immediate post-login landing page). Use TanStack Query polling, optimistic updates on local actions, or a manual refresh button instead. If realtime is genuinely necessary for a feature, mount it on a route the user has to navigate to (not the dashboard front door) so the subscribe happens after the login burst is over. **Lovable doesn't auto-publish** so the fix's existence on `main` does not equal the fix being live — production ran the broken code for 17+ hours after PR #66 merged because no one had clicked Publish. Always confirm `/version.json` `buildTime` is AFTER the fix commit before declaring victory.

54. **AuthContext.signIn calling `getUser()` after `signInWithPassword` causes a race that bounces successful logins to /auth (May 8, 2026, PR [#69](https://github.com/Cradcliff187/profitbuild-dash/pull/69))** — Diagnosed AFTER Gotcha #53's cascade fixes shipped to production. User reported the loop was STILL happening on rcgwork.com despite PRs #66/#67 being live. Auth log told a different story this time: chris@radcliffcg.com had 5 successful `login` events in 2 minutes (14:05–14:07Z) and **ZERO `token_revoked` events** — the cascade was dead, but the user was still being bounced. Backend was happy; client was clearing the session right after each successful login. **Root cause**: [AuthContext.signIn](src/contexts/AuthContext.tsx) was calling `await supabase.auth.getUser()` AFTER `signInWithPassword` succeeded, even though `signInWithPassword` already returns `data.user` in its response. That second round-trip races against the just-saved session being readable from storage — on a slow miss (mobile, network jitter, anything), `getUser()` hits the API with a stale or empty JWT, gets `AuthSessionMissingError`, and supabase-js's catch path at `node_modules/@supabase/auth-js/src/GoTrueClient.ts:1491` calls `_removeSession()` UNCONDITIONALLY. `_removeSession()` clears storage AND broadcasts `SIGNED_OUT` to all subscribers — including AuthContext's `onAuthStateChange`, which clears `user`, which makes AppLayout's `if (!user) navigate('/auth')` fire and bounce the user. Net effect indistinguishable from a 401: login succeeds at the API level, then UI bounces to login. **Fix shape**: drop the `getUser()` call entirely; use `data.user` from `signInWithPassword`'s response directly. We already have everything we need. **Also added belt-and-suspenders**: AppLayout now debounces the redirect to /auth by 1.5s — if `user` becomes null briefly but comes back during the window (transient SIGNED_OUT from any source — BroadcastChannel cross-tab sync, `_recoverAndRefresh` on visibility change, future regressions), the redirect is cancelled. Real signOut still feels instant. **Diagnostic that caught this**: when `auth.audit_log_entries` shows successful `login` events without paired `token_revoked` cascades but users still report bouncing, the issue is post-login client code, NOT the cascade. Look for any auth-API call AFTER `signInWithPassword` in your signIn flow — they're race candidates. The smell signal is `successful login + no `token_revoked` events + user reports loop`. **Rule for new code**: don't call `supabase.auth.getUser()` inside a sign-in flow when `signInWithPassword`/`signUp`/etc. already return the user. The second call has near-zero benefit and a non-zero rate-of-bouncing-the-user-out cost. The same anti-pattern probably exists in any future signin variant (magic-link callback, OAuth callback) — audit those when they get added. **Companion to Gotcha #53**: the May 8 incident had TWO causes — the cascade (PRs #66/#67) and this race (PR #69). After publish-and-test the cascade was visibly gone but the race remained, and the user thought the publish "appeared to work" until they tried real login. Lesson: when an incident has multiple contributing causes, fixing the loud one can make the quiet one look like a regression. Verify the FULL flow (login → land on dashboard → stay there for 30+ seconds with no bounce) before declaring resolved, not just "the cascade is gone."

55. **The post-login critical path is per-ROLE, not per-route — `/time-tracker` is field workers' /dashboard (May 12, 2026)** — Four days after Gotchas #53/#54 were declared closed, user reported the bounce-to-/auth was back. Code review found no regressions in any file PR #67/#69 touched; production `/version.json` confirmed the fix code was published. The actual cause: PR #67 disabled realtime in [`Dashboard.tsx`](src/pages/Dashboard.tsx), [`ActivityFeedList.tsx`](src/components/ActivityFeedList.tsx), and [`useUnreadMentions`](src/hooks/useUnreadMentions.ts) because those mount on `/` — the **admin** post-login landing. But AppLayout redirects pure field workers off `/` and onto **`/time-tracker`**, where [`MobileTimeTracker`](src/components/time-tracker/MobileTimeTracker.tsx) was still opening two `postgres_changes` channels on mount (`time-entries-changes` with `category=eq.labor_internal` + `category=eq.subcontractors` filters), AND calling `supabase.auth.getUser()` in `loadTodayEntries` on mount. The first lit the same `_getAccessToken → __loadSession → _callRefreshToken` cascade Gotcha #53 documented; the second lit Gotcha #54's `AuthSessionMissingError → _removeSession() → SIGNED_OUT` race. Field workers bounced silently — admins never saw it because they don't land on `/time-tracker`. Fix mirrors PR #67's shape: realtime sub deleted (mount + visibility-change reloads cover today's-entries refresh), `getUser()` replaced with `user` from `useAuth` + `isAdmin/isManager` from `useRoles` (both already in scope at lines 94/95 of MobileTimeTracker). **Rule extension to Gotcha #53**: "post-login landing page" is not a fixed route — `AppLayout`'s role-based redirects mean different routes are the landing page for different roles. When auditing for realtime subs on the critical path, walk the redirect graph for EACH role tier (admin → `/`, manager → `/`, field worker → `/time-tracker`, must-change-password → `/change-password`). Grep `.channel(` and `.subscribe(` against the components that mount on each landing, not just Dashboard. **Diagnostic for similar bugs**: if a bug is reported by one role tier and not another after a "fix," check whether the fix's surface covered the reporting role's actual landing page, not just the symptom you saw. **Audit lesson on incident closeout (extends Gotcha #54's "verify the full flow")**: "verify the full flow" means *log in as each role tier and watch* — not just "log in once as the admin who reported it." A field-worker test login during PR #67's verification would have caught this four days earlier.

56. **Refresh-token cascade has a SECOND, deeper cause — supabase-js `__loadSession` keeps deciding the just-refreshed token is "in expiry margin" (May 12, 2026)** — Confirmed live during diagnosis: even after PRs #65/#66/#67/#69 + Gotcha #55's MobileTimeTracker fix, an admin login on `/` still produces 30+ `/auth/v1/token?grant_type=refresh_token` POSTs at ~95–130 ms intervals (auth audit log + browser network trace). Auth audit log shows the refresh:login ratio jumped from 1–3× (May 4 and earlier) to **7–17×** on May 7 onward and has stayed there — today it's 15 logins → 259 refreshes. PR #66's `autoRefreshToken: false` correctly disables the background ticker and `_recoverAndRefresh` path, but does NOT disable the *in-margin* refresh inside `__loadSession` (auth-js v2.71.1, [GoTrueClient.js:1050](node_modules/@supabase/auth-js/dist/main/GoTrueClient.js) — `if (hasExpired)` where `hasExpired = expires_at*1000 - Date.now() < EXPIRY_MARGIN_MS (90s)`). Every Supabase data API call (`from()`, `functions.invoke`, realtime subscribes) routes through `SupabaseClient._getAccessToken → auth.getSession() → __loadSession`, so on the post-login burst, dozens of serial `_callRefreshToken` calls fire. Each succeeds, the server issues a NEW token, and the very next `__loadSession` *still* reads it back as "in margin" and refreshes again. Continues until Supabase's 30-per-5-min refresh-token rate limit 429s → supabase-js `_removeSession()` → broadcast `SIGNED_OUT` → AppLayout bounce.

    **Root cause confirmed live (May 12 PR #79 diagnosis): hypothesis (b) — CLIENT CLOCK SKEW.** First-pass diagnosis hit hypothesis (a) (short server TTL) because the stored session's `expires_at` was 54 s in the past, but a deeper JWT decode revealed: GoTrue's `JWT_EXP` is actually a normal `3600` s. The reason every fresh token reads as "in margin" is the *client's* `Date.now()` was **3587 seconds (≈59 min) ahead of true UTC** on the affected machine (verified by `w32tm /stripchart /computer:time.windows.com /samples:1 /dataonly` which measured a `-3586.85s` offset). Mechanism: server stamps `exp = server_now + 3600`, but client computes `hasExpired = expires_at * 1000 - Date.now() < 90000ms` using its too-fast `Date.now()` → sees `exp - client_now = ~13s` → fires refresh → server issues a fresh token (still with TRUE UTC iat/exp) → next `__loadSession` does the same math → cascade. After NTP-resync (clock skew went to `-0.002s`), a fresh login produced **1 password grant + 0 refresh POSTs** vs the pre-fix `1 + 32`. The 1.2× → 17× refresh:login jump on May 7 in the audit log lines up with when the affected admin's Windows machine first developed clock drift.

    **Three-layer fix:**
    1. **Affected machine (manual, ~30 s):** in Windows → **Settings → Time & language → Date & time** ensure "Set time automatically" is ON and click "Sync now". If clock drifts back after sync, a dead CMOS battery is the usual cause (replace the ~$3 motherboard battery). The same diagnostic applies on macOS (`sudo sntp -sS time.apple.com`) or Linux (`sudo chronyc makestep`). This is the *root-cause* fix for the affected user.
    2. **Code (PR [#79](https://github.com/Cradcliff187/profitbuild-dash/pull/79), shipped May 12):** client-side `_callRefreshToken` rate-limit in [src/integrations/supabase/client.ts](src/integrations/supabase/client.ts) — if the previous refresh succeeded < 30 s ago, the next call short-circuits to the cached result instead of contacting the server. Kills the cascade regardless of whether the user's clock is correct. This is the *defense-in-depth* fix that protects every other user from any future skew (kiosks, VMs with paused/restored clocks, machines with bad CMOS batteries, NTP-blocked corporate networks, etc.).
    3. **Do NOT change Supabase Dashboard → Sessions JWT settings.** First-pass diagnosis incorrectly recommended this; the server config is already correct (3600 s). Changing it would not help and could break other clients with normal clocks.

    **Diagnostic SQL** (paste into Supabase SQL editor; flags whether the cascade is firing for any user in the last 30 minutes — alert if any actor's refresh count > 5 in 2 s):
    ```sql
    SELECT EXTRACT(EPOCH FROM (created_at - prev)) AS gap_seconds, payload->>'actor_username' AS user_email, created_at
    FROM (
      SELECT created_at, payload, lag(created_at) OVER (PARTITION BY payload->>'actor_username' ORDER BY created_at) AS prev
      FROM auth.audit_log_entries
      WHERE payload->>'action' = 'token_refreshed' AND created_at > NOW() - INTERVAL '30 minutes'
    ) t
    WHERE prev IS NOT NULL AND EXTRACT(EPOCH FROM (created_at - prev)) < 1
    ORDER BY created_at DESC LIMIT 30;
    ```

    **Followups (cascade is dead, these are hardening tasks):** (1) when a future incident report comes in saying "I keep getting bounced to /auth", run the `w32tm /stripchart` (Windows) / `sntp -d` (mac) / `chronyc tracking` (linux) diagnostic on the reporter's machine FIRST — a clock-skew check beats a code dive. (2) The rate-limit code in `client.ts` is intentionally kept after the affected user's clock is fixed — it costs nothing and protects every other user from any future clock-skew incident. **Don't remove it** without first running the audit-log diagnostic SQL above across a 24-hour window with zero refreshes-within-2-seconds. (3) The audit-log SQL is also a good hourly cron alert candidate for catching future regressions in this same class — if any user shows ≥5 token_refreshed events in 2 seconds, alert the on-call (the user's clock is almost certainly skewed).

57. **`create_estimate_version` re-points quote FKs — assumptions changed (PR [#97](https://github.com/Cradcliff187/profitbuild-dash/pull/97), May 20, 2026)** — See Architectural Rule 27 for the full mechanism. If you're investigating "the quote I accepted is pointing to a different `estimate_line_item_id` than I expected", check the `parent_estimate_id` chain — the quote may have correctly followed a newer estimate version via the RPC's re-point step. Conversely, "this quote line still points to a superseded estimate version" used to be the silent-orphan bug class pre-May-20 — the four pre-existing orphans (225-012 ×3, 225-037 ×1) were repaired the same day; if you see a NEW one, suspect: (a) a path that creates new estimate versions WITHOUT calling `create_estimate_version()` (verify the call chain), or (b) the quote was created against a line that was later dropped from the next version (resolvable only manually). **Don't add a "one accepted quote per `estimate_line_item_id`" uniqueness constraint** — after re-point, two quotes accepted on different historical versions of the same line legitimately converge on one new line. The 225-037 Flooring case (A&B + Grey Street both accepted on v2 line, $19,672 quoted on $10,688 estimate) demonstrates this — it's a PM data-hygiene call, not a code class to enforce away. **Don't assume `sort_order` is unique within an estimate** — the pairing algorithm uses `(sort_order, id)` ordering and "first occurrence wins" deterministically, which is correct but only because the algorithm is iterative; a naive set-based JOIN-on-sort_order would pair randomly within a collision group.

58. **"Edit" edits an estimate in place for ALL statuses, including approved — it never versions (PR [#108](https://github.com/Cradcliff187/profitbuild-dash/pull/108), May 22, 2026)** — Product decision. Before this, `EstimateForm.handleSave` had a branch (`if (initialEstimate.status === 'approved')`) that ran `create_estimate_version` whenever you edited an approved estimate, so the project Estimates tab's **Edit** button (which targets `currentEstimate`, and `currentEstimate` prioritizes the approved estimate — [ProjectEstimatesView.tsx:40](src/components/ProjectEstimatesView.tsx:40)) silently created a new version on every save. Edit and the separate **New Version** button were therefore identical on any project with an approved estimate. The approved-version branch was removed; editing now always updates the same row in place (draft/sent already did). **Edit = change in place, New Version = explicitly create a copy.** New Version still routes through the create path (no `initialEstimate` → `create_estimate_version`, Rule 27), so versioning is unaffected. **Calc chain verified intact on in-place approved edits** (SYS-TEST sandbox): the in-place save body is unchanged code — it writes the estimate + diff-updates line items (firing the `compute_estimate_totals` / contingency / margin triggers, Rule 26 + Gotcha #26), calls `refresh_estimate_labor_cushion`, and on an Approve-save calls `approveEstimateSideEffects(projectId, totalAmount)` (the SAME call the old version path used) which writes `projects.contracted_amount`. Verified contingency %, project contingency $/remaining, contracted $, and labor cushion all recompute. **Accepted trade-offs** (user signed off): editing an approved estimate keeps no snapshot of the prior approved figure, and AIA SOVs are NOT auto-regenerated to match (Rule 8/26 — zero AIA projects affected at ship time). **Pitfall**: don't "restore" the version-on-approved guardrail thinking it's a missing safety net — it was deliberately removed; the guardrail's intent (don't silently mutate the contract baseline) is now the user's call, and `approveEstimateSideEffects` keeps `contracted_amount` correct regardless.

59. **`project_documents.document_type` is free-text, not an enum — the DB holds values the TS union didn't (PR [#113](https://github.com/Cradcliff187/profitbuild-dash/pull/113), May 24, 2026)** — Edge functions write `document_type` directly: `generate-invoice` writes `'invoice'` (62 rows live), the AIA PDF export writes `'aia-g702'`/`'aia-g703'`. None were in the `DocumentType` TS union or `DOCUMENT_TYPE_LABELS`, so they rendered with a fallback label and weren't selectable in the editor. Fixed by widening the union + label/icon maps (Rule 29). **Keep them in sync**: `DOCUMENT_TYPE_LABELS` (types/document.ts), `DOCUMENT_TYPE_ICONS`, and `DOCUMENT_TYPE_LUCIDE_ICONS`/`DOCUMENT_TYPE_ICON_COLORS` (documentFileType.ts) are all full `Record<DocumentType, …>` — adding a union member without adding it to every Record fails `type-check`, which is the intended guardrail. The editor's assignable set is the *curated* `ASSIGNABLE_DOCUMENT_TYPES` (excludes the system-generated AIA types), NOT all of `DOCUMENT_TYPE_LABELS` — when adding a new doc type, decide whether it's hand-assignable. **Don't move the document editor back behind only the type-filtered sub-tabs** (Drawings/Permits/Licenses) — `'other'`/invoice docs live only in the `All` timeline (Rule 29).

60. **`PayeeSelector`'s popover was locked to the trigger width — unreadable in narrow cells (PR [#113](https://github.com/Cradcliff187/profitbuild-dash/pull/113), May 24, 2026)** — The `PopoverContent` had `style={{ width: 'var(--radix-popover-trigger-width)' }}`. In the Change Order line-item table the Payee trigger is a ~110px column, so the dropdown clipped payee names + type badges down to "Mate"/"Subc"/"Othe". Fixed by `w-[var(--radix-popover-trigger-width)] min-w-[260px] max-w-[calc(100vw-1.5rem)]` (CSS `min-width` wins over `width`, so it matches the trigger in wide forms but expands to a readable 260px in tight cells; max-w prevents mobile overflow). Single shared fix — benefits every `PayeeSelector` caller. If you add a cmdk/Popover picker in a tight cell, don't pin its content to trigger width.

61. **Change-order approval auto-quote requires a payee — approval without one used to half-fail (PR [#113](https://github.com/Cradcliff187/profitbuild-dash/pull/113), May 24, 2026)** — `ChangeOrdersList.handleApprove` flips the CO to `approved` (Step 1, commits), then inserts an "auto-quote" recording the committed cost. `quotes.payee_id` is **NOT NULL**, but the insert used `lineItems[0]?.payee_id || null` — so a CO whose lines had no payee threw a constraint error AFTER the status was already committed (CO approved, but error toast + no quote). Fixed: the auto-quote (and its `quote_line_items`) is created only when a line item carries a payee (`lineItems.find(li => li.payee_id)`); otherwise approval succeeds cleanly and the quote is generated later on edit once a payee is set. **No cost is lost** — the CO's cost still reaches cost tracking via the EFC `plan` tier (Rule 28) and billing via the SOV trigger (Rule 8), both independent of the quote. Same guard applied to `ChangeOrderForm.regenerateApprovedCOReferences` (the approved-CO edit path). Don't "fix" this by making `quotes.payee_id` nullable — many consumers assume a quote has a payee.

62. **`change_order_line_items.labor_cushion_amount` is a `GENERATED ALWAYS` column — set the inputs, never the cushion (PR [#114](https://github.com/Cradcliff187/profitbuild-dash/pull/114), May 24, 2026)** — Both `estimate_line_items` and `change_order_line_items` carry `labor_cushion_amount` as a generated column: `CASE WHEN category='labor_internal' AND labor_hours IS NOT NULL THEN labor_hours*COALESCE(billing_rate_per_hour,0) − labor_hours*COALESCE(actual_cost_rate_per_hour,0) ELSE 0 END`. This is why applying the labor cushion to change orders (Rule 30) needed **zero DB changes** — the column already existed and auto-computes the moment the three input columns (`labor_hours`/`billing_rate_per_hour`/`actual_cost_rate_per_hour`) are written. Never write `labor_cushion_amount` from app code (it's read-only / would error); write the inputs. When debugging "why is a CO's cushion 0", check whether the three input columns are populated — on a CO they're only set when the line is `labor_internal` and the form captured them (Rule 30). **PO# note (same PR)**: `customer_po_number` now shows on the project Overview (`ProjectOperationalDashboard`, desktop cells + mobile, only when set). Work orders route to `/projects/:id` and render this same Overview, so it covers "work order details" too — and PO is already editable for both via `ProjectEditForm` (which `WorkOrderEditSheet` wraps).

63. **`supabase.auth.getUser()` on a component-mount / modal-open path serializes every concurrent data query behind it (PR [#125](https://github.com/Cradcliff187/profitbuild-dash/pull/125), May 29, 2026)** — The Add Receipt modal's "last-used project" predictive default called `supabase.auth.getUser()` on every open, purely to read `user.id` for a `localStorage` key. Two costs: (1) `getUser()` is a **network round-trip** — it validates the JWT against the auth server, unlike `getSession()` which reads local storage — measured at ~550 ms in the field; (2) it holds the **supabase-js auth lock** for that whole round-trip, and EVERY PostgREST request acquires an access token through that same lock (`_getAccessToken` → `getSession`). So the modal's payee + project queries did NOT run in parallel — they **queued behind the ~550 ms auth call**, on top of the 208-row dropdown render (Gotcha #64). Net effect on mobile: the vendor dropdown felt "ungodly slow". **Fix**: read the user from the in-memory `useAuth()` context (or `getSession()`), never `getUser()`, on any open/mount/critical path. Verified in the mobile preview — `auth/v1/user` calls on modal open went 1 → 0 and the `payees` query moved from "starts after the auth call" to t=0 (parallel). Same anti-pattern family as Gotchas #53/#54 (auth calls on the post-login path). **Rule**: `getUser()` is only for when you genuinely need to re-validate the token server-side; for "what's my user id / am I signed in", use `useAuth()`/`getSession()`. Grep `auth.getUser(` in any flow that fires on render/open and treat each as a serialization suspect. **Time-entry family cleared (Jul 17 2026)**: `CreateTimeEntryDialog`, `EditTimeEntryDialog` (save + the mount-time `loadUser` effect feeding `isOwner`), `AdminCreateTimeEntrySheet`, `AdminEditTimeEntrySheet`, `WorkerPicker`'s `restrictToCurrentUser` auto-select, and `MobileTimeTracker`'s clock-in/clock-out (the ownership guard keeps identical semantics — same ids, sourced from the component's existing `useAuth()` user) all read context now. Known remaining `getUser()` call sites on interactive paths (next cleanup candidates, receipt family first): `EditReceiptDialog` (mount + save), `EditReceiptModal`, `useReceiptActions`, `useReceiptBulkActions`, `ActiveTimersTable` (admin force-close), `ExpensesList` bulk approve, `ExpenseBulkActions`, `ExpenseImportModal`, plus the bids/notes/media/docs/training/reports utils family.

64. **Big pick-lists and galleries must cap/window their RENDERED rows — the render, not the query, is the mobile bottleneck (PR [#125](https://github.com/Cradcliff187/profitbuild-dash/pull/125), May 29, 2026)** — Two offenders on the receipt-entry flow, both fixed by bounding what's *mounted* (not what's fetched — the queries were ~10 ms): (1) **`PayeeSelector`** rendered all 208 vendor rows into the cmdk popover at once (1,466 DOM nodes, 208 badges, **434 ms** to first paint on desktop) and cmdk re-scored every row on each keystroke. Fix: `shouldFilter={false}` + a cheap token-substring filter + cap rendered rows to `RENDER_CAP = 50` (top-by-usage when not searching) with a "Showing 50 of N" hint. 208→50 rows, 1466→361 nodes, 434→**92 ms**; typing still reaches every vendor (the `CommandItem` `value` is the payee **id**, not the search string, since cmdk's own filter is off). (2) **`ReceiptsList`** (mobile Time Tracker → Receipts) mapped all 340 receipt rows (each a thumbnail) at once. Fix: render a growing window (`PAGE_SIZE = 24`) and append via an `IntersectionObserver` sentinel; search/filter/sort + bulk "select all" still run over the full in-memory set — only the rendered slice is bounded. 340→24 initial rows, grows 24/scroll. **Rule**: when a combobox/list/gallery can hold 100+ rows, cap or window the render — don't trust `loading="lazy"` images or cmdk to save you; the DOM-node count and per-keystroke re-score are the real cost. The admin Receipts page already does this via `useReceiptsData`'s 90-day window — mirror that pattern. **Don't** reach for virtualization on a list with expand-in-place rows (ReceiptsList rows expand inline → dynamic heights); the windowed-append approach sidesteps that complexity.

65. **Estimate versioning silently orphaned EXPENSE correlations too — the expense analog of Gotcha #57 / Rule 27 (Jun 1, 2026)** — `create_estimate_version()` re-pointed `quote_line_items` to the new version's lines but NOT `expense_line_item_correlations`, so an expense already allocated to a line got stranded on the dead (superseded) line whenever someone clicked "Create New Version". Effect: the expense's **per-line** attribution vanished from Cost Analysis (line `spent`/`remaining` under-counted, "over budget" flags wrong) AND it got stuck — it has a correlation row so the allocate sheets exclude it, but the row points at a line Cost Analysis never reads. Project/category **totals were NOT wrong** (category spend in `fetchCategorySpend` is correlation-independent; EFC's `max(categorySpend, Σ lineEFC)` recovers it) — only per-line. **Live impact**: 106 orphaned correlations / **$121,329** across 5 projects (225-073 $98.5K, 225-039 $18.6K, 225-078 $2.1K, 225-005 $2.0K, 225-037 $87.50). **Fix**: added the parallel `UPDATE expense_line_item_correlations SET estimate_line_item_id = new_li_id WHERE estimate_line_item_id = src_li.id;` inside the RPC's copy loop (safe — new line ids are created in the same txn, so the partial unique index on `(expense_id, estimate_line_item_id)` cannot collide). Same migration also carries forward the labor columns the copy had dropped (versioning was zeroing the labor cushion on 37 versioned labor lines). Verified on SYS-TEST sandbox before applying. **Backfill**: re-pointed the 70 cleanly-pairable orphans ($102,622.57 on 225-073/005/078) by **EXACT `(category, description)` match** to the live approved estimate's line, with a collision guard; orphan count dropped 106 → 36. **Critical lesson — do NOT pair by `(category, sort_order)`**: the preview caught 225-039's `Plumbing`/`Cushion` dead lines coincidentally mapping to a live `Paint` line by sort position. Sort order is not stable across substantially-rewritten versions; description is. **Left unrepaired by PM decision**: 36 correlations / $18,706 on 225-039 (estimate scope was rewritten — no description match) + 225-037 (same line Rule 27 couldn't repair) — stay orphaned until manually mapped. **Don't** add a "one correlation per (expense, line)" uniqueness guard assuming it holds across versions (same caveat as Gotcha #57).

66. **A vendor quote exceeding the client's sell price must SAVE (warning), not hard-block — a stricter sibling validator kept an old block alive after a "fix" (Jun 2, 2026)** — `validateQuoteAmount` in [QuoteForm.tsx](src/components/QuoteForm.tsx) treated "vendor quote cost ≥ client price" as `severity: 'critical'`, so `handleSave` bailed with *"Please fix the critical validation errors before saving."* That directly contradicted the **documented design intent** from PR `6e996c4a` (the "Variance vs. Estimate" row), whose tooltip literally says *"the quote will still save — review pricing before accepting"* and whose commit message states *"Quotes have never been blocked from exceeding their estimate."* A vendor coming in OVER what you bill the client is a real, recordable loss (the PM needs it on the books to renegotiate / raise a CO / eat it), not necessarily price/cost confusion. The `6e996c4a` fix only addressed the variance-vs-*estimate* **display**; it never reconciled the older `validateQuoteAmount` critical block, which compares against client **PRICE** (a stricter threshold), so the block survived and kept firing. **Fix**: demoted that check `'critical'` → `'warning'` (it now flows through the existing `window.confirm` "proceed anyway?" path instead of blocking); the `hasErrors`/critical branch in `handleSave` is now effectively dead (nothing returns `'critical'`) — left as defensive structure. **Also fixed a contradictory double-toast**: `handleSave` fired `toast.info("Saving Quote")` BEFORE its validation early-returns, so a blocked save showed "Saving Quote…" AND "fix the critical validation errors" at once. Moved the "Saving" toast to just before `onSave` (after all validation + the warnings confirm). **Lesson**: when a UI element *promises* a behavior ("will still save"), grep every code path that could contradict it — a sibling validator with a stricter threshold (price vs estimate) is exactly what silently keeps an old block alive.

67. **`localStorage['activeTimer']` survives signOut and a shared-device sign-in restores the previous user's name (Jun 3, 2026)** — Field worker Danny reported the manual Time Tracker name field *"greys out and defaults to chris.l.radcliff"* (an admin + field worker). Diagnosis: data was clean (Danny↔his payee, Chris↔his payee on both `user_id` and `email`) and the manual-entry `WorkerPicker` matches strictly by `payee.user_id === user.id` — that surface literally cannot show Chris to Danny. The grey-out + Chris's name came from a different surface entirely: the Timer screen's Team Member tile is `disabled={activeTimer !== null}`, and `MobileTimeTracker`'s mount-time `localStorage.getItem('activeTimer')` restore (a) did **not** validate the cached timer's owner against the current user, AND (b) `AuthContext.signOut` did **not** clear the `activeTimer` key. So a shared device that previously had Chris signed in with a running timer carried Chris's cached timer JSON into Danny's next sign-in → `setSelectedTeamMember(Chris)` → Team Member field locked + greyed out showing Chris's name. The completeClockOut **"This timer belongs to another user"** guard (MobileTimeTracker.tsx ~line 832) was already there for the same scenario — proving the cross-user case was anticipated for the clock-out path but not for the cached-restore path. **Two-layer fix**: (1) `AuthContext` added a `SESSION_TIED_LOCAL_STORAGE_KEYS` registry + `clearSessionTiedLocalStorage()` helper, called from the `onAuthStateChange` SIGNED_OUT branch (catches explicit signOut, cross-tab BroadcastChannel signOut, and supabase-js's internal `_removeSession()` in one chokepoint) plus the three explicit-signOut early-return paths where SIGNED_OUT may not fire; (2) `MobileTimeTracker`'s restore effect gates on `user` and drops the cached timer when `parsed.teamMember?.user_id !== user.id`, calling `removeItem` on the stale key. **Rule for new localStorage keys**: if the value contains a `user_id`, `payee_id`, in-progress form draft, or anything else session-tied, add it to `SESSION_TIED_LOCAL_STORAGE_KEYS` so the SIGNED_OUT chokepoint clears it. UI prefs (`*-visible-columns`, `*-column-order`, `projectSidebarCollapsed`, `budgetAlertThreshold`, `media-report-tip-dismissed`) are intentionally NOT in the registry — they're per-device preferences and safe to carry across users on a shared device. **Diagnostic pattern**: "name greys out + shows wrong person" on a multi-user device almost always means a stale cached identity in localStorage, not a data mislink or matching-logic bug. Check the localStorage key first, then walk back to which event handler should have cleared it.

68. **The Reports AI must define a time entry as `is_time_entry = true`, NOT `category = 'labor_internal'` — the old filter silently hid a labor-providing subcontractor's hours (Jul 1, 2026)** — User reported the Reports AI (`ai-report-assistant`) insisted there were "no time entries for Chris Radcliff over the past 10 weeks" and offered spelling/date-range excuses. The 52 entries (183.4 paid hours) existed and were trivially findable — the bug was entirely in the AI's *instructions*. Three compounding causes, all specific to Chris: (1) **Wrong time-entry definition.** The edge function taught the model *time entries = `expenses WHERE category = 'labor_internal'`*. Chris is a **labor-providing subcontractor** (`payee_type = 'subcontractor'`, `is_internal = false`, `provides_labor = true`), so his logged time lands under `category = 'subcontractors'`. Company-wide, 855 time entries are `labor_internal` and 52 are `subcontractors` — **all 52 are Chris**, the only person who exposes this. The canonical definition is the DB's own generated column `is_time_entry = (category = 'labor_internal' OR start_time IS NOT NULL)`, which is `true` for all 52. This is the exact drift commit `15050be4` ("unify time-approval definition (is_time_entry)") fixed everywhere *except* the AI edge function. (2) **`is_internal = true` employee filter.** ENTITY LOOKUPS + the "how many hours did John work" few-shot gated on `p.is_internal = true`; Chris's time-logging payee (`Christopher L Radcliff`, the user-linked one) is `is_internal = false`, so even a category fix would still return 0. (3) **Literal name matching.** Two payee rows exist for him — `Chris Radcliff` (8 bills, no time) and `Christopher L Radcliff` (52 time entries); `ILIKE '%chris radcliff%'` matches neither. **Why it was hard to spot**: nothing errors — valid SQL returns 0 rows and the model confidently rationalizes; a 0-row result is indistinguishable from "no data." **Fix (AI context only — no schema/data/payee change)**: replaced every time-entry definition + few-shot with `is_time_entry = true`, removed `is_internal = true` from hours-by-person queries, and added a "re-query without is_internal on 0 rows" instruction + Chris/Christopher name-matching guidance. Touched: `supabase/functions/ai-report-assistant/index.ts` (hardcoded prompt), `src/lib/kpi-definitions/{business-rules,few-shot-examples,ai-context-generator,time-entry-kpis}.ts`, and `scripts/sync-edge-kpi-context.ts` (had its OWN hardcoded `preferredSources` copy — a second source of the same string). Then `npm run sync:edge-kpis` → deploy. **Rule for future work**: any query/instruction that means "a time entry" MUST use `is_time_entry = true`. Never reintroduce `category = 'labor_internal'` as a time-entry filter, and never gate hours-by-person queries on `is_internal` — labor-providing subcontractors log time too. When editing the AI's time-entry guidance, remember the definition is hardcoded in **four** places that must stay in lockstep: `index.ts`, `ai-context-generator.ts`, `business-rules.ts`/`few-shot-examples.ts` (source of the generated file), and the `preferredSources` block **duplicated** in both `ai-context-generator.ts` and `scripts/sync-edge-kpi-context.ts`.

69. **Delete-after-repoint: never bulk-DELETE lines `create_estimate_version` just created (fixed Jul 14, 2026, PR 2b of the field-worker redesign)** — Since Sep 2025, `EstimateForm`'s create-with-existing-estimates branch called `create_estimate_version(rootEstimate.id)` then DELETEd the new version's copied lines and re-inserted from form state. Harmless originally — but PR #97 (May 20, 2026) made the RPC re-point `quote_line_items` FKs onto those copies, and the Jun 1 migration added `expense_line_item_correlations`: from then on, the form's DELETE `SET NULL`'d the just-re-pointed links on every first-time versioning, and because the source was always ROOT, links sitting on v2+ lines were never re-pointed at all. Confirmed by static analysis + git archaeology (verification session, task chip `task_4411eef5`) and by live SQL repro/validation on SYS-TEST. **Fix**: the RPC gained a `p_line_items jsonb` form path (inserts the caller's lines directly and re-points by each element's `source_line_item_id`, with an ownership guard); `EstimateForm` seeds `sourceLineItemId` in `handleCopyFromChange` (which also now carries the labor columns it used to drop — the form-path sibling of Gotcha #65's fix) and passes the ACTUAL copy source, not root; `EstimatesCardView`'s eager on-click RPC was replaced with route-based navigation (Gotcha #39). **Audit at fix time**: 3 NULL-linked quote lines on multi-version projects (2 on accepted quotes) + 141 correlations with BOTH line FKs NULL (102 of them carry `quote_id` and may still resolve through quote-based reads — investigate before any cleanup; do NOT bulk-delete them assuming they're junk). **Rule**: any new FK onto `estimate_line_items` must be added to BOTH re-point paths of the RPC, and nothing may DELETE lines the RPC just created.

70. **Supabase will NOT serve renderable HTML on `*.supabase.co` — Storage AND Edge Functions both force `text/plain` (Jul 16, 2026)** — While publishing a self-contained interactive training guide (a single 3.45 MB `.html` with base64 audio/images), both hosting paths were proven dead: (1) **Storage** — uploading with `content-type: text/html; charset=utf-8` stores that mimetype correctly in `storage.objects.metadata`, but the public object endpoint serves it as `Content-Type: text/plain` + `X-Content-Type-Options: nosniff`. This is documented ("For security, HTML files are returned as plain text") and is **not configurable**. (2) **Edge Functions** — a function returning `new Response(html, {headers:{'Content-Type':'text/html; charset=utf-8'}})` is **also** downgraded to `text/plain` by the platform gateway. Proven with a minimal probe returning `<!DOCTYPE html><h1>probe</h1>`: `curl -w '%{content_type}'` → `text/plain`, while a custom `X-Content-Type-Options` header set by the same function survived — i.e. the platform rewrites `text/html` specifically. **Diagnostic gotcha**: a `HEAD` request returns the function's declared `text/html` (no body to sniff), so `curl -I` **lies** — always verify with a real `GET` + `-w '%{content_type}'`. This is a deliberate anti-phishing/XSS control on the shared `supabase.co` domain (arbitrary user HTML there would be a credential-harvesting vector) — **do not try to defeat it**. **Consequences**: any "host an HTML page" task must use a different origin. Options: commit to `public/` and serve from `rcgwork.com` (Lovable static hosting serves `.html` normally — but note that's a repo commit + a **manual** Lovable Publish, and a multi-MB asset bloats git forever), or an external static host. MP4/PDF/images are unaffected — only HTML is rewritten, so `video/mp4` from Storage plays inline fine and is safe for `video_embed` training content. **Live state at time of writing**: a public `training` bucket exists with `home-screen/add-to-home-screen-v1.mp4` (works, public URL plays inline) + `home-screen/add-to-home-screen-storyboard-v1.html` (hosted but renders as source — needs one of the options above). No `training_content` rows were created for either yet.

71. **`ManualTimeEntrySheet` owns sheet close — wrapper `onSave`/`onDelete` must return `Promise<boolean>` with an explicit `true`/`false` on every path (Jul 17, 2026)** — Two P1s shared one root: [ManualTimeEntrySheet](src/components/time-entry-form/ManualTimeEntrySheet.tsx) used to call `onOpenChange(false)` unconditionally after `await onSave(data)`, while all four wrappers (`CreateTimeEntryDialog`, `EditTimeEntryDialog`, `AdminCreateTimeEntrySheet`, `AdminEditTimeEntrySheet`) returned normally on failure — so any failed save (validation early-return, overlap-confirm cancel, caught insert/update error) closed the sheet, unmounted the form, and destroyed everything the user typed, including dictated notes. Separately the footer buttons were never disabled during the multi-round-trip save chain, so double-taps created duplicate entries (surfacing as success-toast + 23505-error-toast pairs against the Apr-19 unique-index backstops). The contract now: the sheet closes ONLY when the wrapper's `onSave`/`onDelete` resolves `true`; a `busy` state (re-entry guarded by a **ref**, not state — two taps in one tick both read stale state) disables all three footer buttons and renders a `Loader2` spinner; the active element is blurred before the save chain so the iOS keyboard/dictation session tears down. **Rules for wrappers**: (1) never call `onOpenChange(false)` from a save/delete handler — close is the sheet's job; (2) always keep the `onSaved()`/`onSuccess()` call on the success line — parents' query-refresh flow depends on it (Gotcha #27); (3) annotate every handler explicitly `: Promise<boolean>` and return `false` on EVERY early-return and catch — this repo has `strictNullChecks: false`, so a bare `return;` inside a `Promise<boolean>` function compiles silently (`undefined` collapses into `boolean`); tsc surfaces call-site type mismatches but NOT path completeness. A missed `return false` fails safe (sheet stays open); a missed `return true` fails visible (sheet won't close after a good save) — verify all four success flows close + refresh when touching any of these handlers.

72. **Never center a bottom sheet with `left-1/2 -translate-x-1/2` — the slide keyframes own `transform` (Jul 17, 2026)** — tailwindcss-animate's `slide-in-from-bottom` / `slide-out-to-bottom` animations replace the element's `transform` during enter/exit (their keyframes carry X=0), so a width-capped bottom `SheetContent` with a static `-translate-x-1/2` visibly enters from bottom-RIGHT and darts right on close — the static centering only applies at rest, after the animation has already played wrong. Center with **`inset-x-0 mx-auto`** instead (auto margins resolve against the two insets; no transform involved) and keep the width cap (`w-[92%] sm:max-w-xl` etc.). Fixed in `ManualTimeEntrySheet`, `AddReceiptModal`, `CopyDayEntriesSheet`, and `TimeEntryDialog` (the shared shell under `EditReceiptDialog`/`EditReceiptModal`). The base `bottom` variant in [sheet.tsx](src/components/ui/sheet.tsx) already sets `inset-x-0`; repeating it in the caller is harmless and self-documenting. Transform centering remains fine for fixed elements that don't run enter/exit slide animations (e.g. `BulkActionsBar`) — the conflict is specifically with the animate-in/out keyframes. When adding a new width-capped bottom sheet, use the margin pattern from the start.
    **Part 2 — caller width caps on sheets were ALSO silently dead (fixed Jul 17, 2026, follow-up PR):** `SheetContent` used to stamp the custom `.no-horizontal-scroll` class (`@apply w-full max-w-full overflow-x-hidden`, [index.css](src/index.css)). Because it's ONE custom class, twMerge can't see the width utilities inside it, and in the cascade it beat every caller's non-variant width utility — so `w-[92%]`, `w-[600px]`, `w-[--sidebar-width]` etc. never applied; sheets rendered full-bleed and only responsive variants (`sm:max-w-*`) survived (media-query utilities sort later). `SheetContent` now applies plain `overflow-x-hidden` instead — the overflow guard the class actually existed for — and caller width caps work. Surfaces whose *intended* widths came live with the fix: the four time-tracking bottom sheets (now true 92%/94% centered cards), `LineItemAllocationSheet` (600/700px right sheet, was full-bleed), and the mobile sidebar drawer (`--sidebar-width` = 18rem, was full-screen). **`DialogContent` still carries `no-horizontal-scroll`** — untouched deliberately; audit it the same way before removing (its base `w-full max-w-lg` + caller `sm:max-w-*` caps make the practical impact smaller, but the same dead-width trap exists). General rule: never put width utilities inside a custom `@apply` class that components will compose with per-caller width utilities — twMerge is blind to them and the cascade winner is accidental.

73. **`window.confirm` is banned on time-entry flows — use the shared `useConfirmDialog` (Jul 17, 2026)** — native confirm dialogs on a PWA are unstyled, blocking, and steal keyboard/dictation focus mid-save. [src/components/ui/confirm-dialog.tsx](src/components/ui/confirm-dialog.tsx) provides `useConfirmDialog()` → `{ confirm, dialog }`: `confirm(opts): Promise<boolean>` resolves `true` on confirm and `false` on cancel or ANY dismissal (Escape, overlay tap); render `{dialog}` once in the component tree (a fragment sibling of the Sheet works). **Z-index is load-bearing**: this app's `SheetContent` is `z-[60]` (overlay `z-[55]`) — higher than the shadcn `AlertDialogContent` default of `z-50` — so the confirm content carries `z-[75]` (same reason `dropdown-menu.tsx` carries `z-[70]`); without it the dialog paints invisibly BEHIND an open sheet and the save appears to hang on "Saving…" (caught live during the Jul 17 verification). If you compose another above-sheet layer, raise its z past 60 explicitly. Overlap warnings route through [`overlapConfirmOptions(result, question)`](src/components/time-entry-form/overlapConfirm.tsx) so every surface renders the same structured entry list (times · project · description); `checkTimeOverlap` now returns **`checkFailed: true`** on its fail-closed path (query error → `hasOverlap` forced true with no entries) and the helper switches to honest "Couldn't verify overlaps" copy instead of presenting a phantom overlap as real. **Contract notes**: (a) inside the four `ManualTimeEntrySheet` wrappers, dialog-cancel ⇒ `return false` — the awaited confirm composes with Gotcha #71's boolean save contract, and the sheet's busy state keeps the footer disabled while the dialog is open; (b) `MobileTimeTracker.completeClockOut` is NOT a boolean wrapper — it returns `expenseId | null`, and cancel stays `setLoading(false); return null;` — do not "fix" it to return false. Converted Jul 17 2026: 5 overlap confirms (`CreateTimeEntryDialog`, `EditTimeEntryDialog`, `AdminCreateTimeEntrySheet`, `AdminEditTimeEntrySheet`, `MobileTimeTracker.completeClockOut`) + 2 delete confirms (both Edit wrappers). **Follow-up sweep (same day, follow-up PR) migrated the rest of the class**: `BulkActionsBar`, `ReceiptsList` ×2, `EditReceiptDialog`, `ActiveTimersTable` (>24h hard-cap ack — its parent force-clock-out `Dialog` is z-50, so the z-[75] confirm stacks above it and cancel leaves the parent open to adjust the end time), `TimesheetGridView` (bulk-create ack), `useReceiptActions` (now `.tsx`; the hook composes `useConfirmDialog` and returns `confirmDialog` — **consumers MUST render it or the delete confirm never resolves**; sole consumer `ReceiptsManagement` mounts it), `ProjectNotesTimeline`, and `ScheduledSMSManager`. **The only remaining native confirms are intentional — do not migrate them**: [Settings.tsx](src/pages/Settings.tsx) "Clear saved files and reload" guard (was Force Update; deliberately blocking so it can't be fat-fingered) and [QuoteForm.tsx](src/components/QuoteForm.tsx) warnings-proceed (Gotcha #66's "will still save" contract flows through it; converting it means re-verifying that whole contract). Never add a new `window.confirm` call.

74. **16px font floor on form controls for touch devices — the `:root` prefix and the `1em` are both load-bearing (Jul 17, 2026)** — iOS Safari auto-zooms the viewport when a focused `input`/`textarea`/`select` has font-size < 16px, and never zooms back out ("the app blows up and doesn't go back" — the zoom set by one small field pollutes every screen after it). Base `Input` is `text-xs` (12px) and base `Textarea` is `text-sm` (14px), so the floor lives as ONE app-wide rule in [src/index.css](src/index.css)'s second `@layer base` block: `@media (pointer: coarse) { :root input:not(checkbox/radio/range), :root select, :root textarea { font-size: max(16px, 1em); } }`. Four things future sessions must not "clean up": (1) **`pointer: coarse`, not `md:`/`useIsMobile()`** — iPads are touch-primary but land ≥768px, so any viewport-based gate (the old per-field `text-base md:text-sm` patches) regresses to 14px exactly on iPads, a first-class target per Rule 35. `pointer: coarse` matches the PRIMARY pointer only, so touchscreen laptops driven by trackpad/mouse stay on compact desktop density. (2) **The `:root` prefix is not decorative** — Tailwind v3's `@layer` is source-order hoisting, NOT native cascade layers, so a bare `textarea` selector (0,0,1) LOSES to `.text-sm` (0,1,0) and the floor silently never applies to textareas (the exact field that started this workstream). `:root` lifts every selector to ≥(0,1,1), beating any single font-size utility. (3) **`max(16px, 1em)` resolves `1em` against the PARENT's font-size, not the element's own utility class** — so when the floor wins the cascade, an intentionally-large control (`text-lg`+) would be SHRUNK to ~16px on touch. Audited at ship time: zero `Input`/`Textarea`/`select` sites carry `text-lg` or larger, so nothing shrinks today — if you add a deliberately large form control later, it will cap at ~16px on touch unless you out-specify the floor (two-class selector or inline style). (4) **Never "fix" iOS zoom with `maximum-scale=1` in the viewport meta** — Android Chrome honors it and it kills pinch-zoom accessibility; `index.html` is also Lovable-managed territory (Gotcha #31). The existing per-field `text-base md:text-sm` patches were deliberately left in place (redundant on touch, still correct on desktop) — don't sweep them into a "cleanup" that removes the floor thinking the patches cover it; they don't cover iPads.

75. **`generate-media-report` 546 WORKER_LIMIT + the Field Media overhaul (Jul 23 2026, field-media audit)** — HTTP **546** from an edge function is the platform's WORKER_LIMIT (isolate blew its CPU/memory caps) — your code never ran to completion, so there's nothing in the function's own logs; the request log line is the only trace. The media report function died this way on any real selection: it base64-embedded every image with a **byte-by-byte `uint8Array.reduce(String.fromCharCode)` loop** against 3–8MB phone photos (132 media in DB, avg 2.9MB). Fixed in v122/123: `encodeBase64` from deno std (linear), **Storage image transforms probed at runtime** (`/render/image/public/...?width=1200&quality=75` — one GET probe, silent fallback to originals if the feature is off), a **hard embed budget** (12MB/file, 48MB total — items past budget keep remote URLs, which still render because `project-media` is a **public bucket** with CORS), and videos without thumbnails render a styled placeholder instead of a broken `<img src={video-file}>`. When a "generate report/PDF/export" edge function fails fast with 546, check for unbounded image embedding FIRST. Companion client fixes from the same audit, each a standing rule for media code: (a) **`projectMediaQueryKey(projectId, options?)`** in [useProjectMedia.ts](src/hooks/useProjectMedia.ts) is the ONLY way to reference the media list cache — the bare key is `['project-media', id]`, NOT `['project-media', id, undefined]`; `setQueryData` against the wrong shape is a silent no-op (the broken-image Retry and batch-delete optimistic updates were both dead for this reason). (b) **Note-sourced media (`source==='note'` / id `note:<uuid>`) must be excluded** from selection, batch delete, report mediaIds, and any `.in('media_id', ...)` filter — `media_comments.media_id` is uuid-typed and ONE malformed id 400s the whole query (comment badges vanished on any project with note media). (c) **`deleteProjectMedia` deletes the DB row FIRST (with `.select('id')` row-count verification — RLS silently deletes 0 rows), storage second best-effort** — the old storage-first order left DB rows pointing at deleted objects = permanently broken gallery tiles (2 found live). (d) The media area now has ZERO realtime; freshness is mutation-side invalidation (`project-media` + `project-media-count` prefixes) + focus refetch — don't add channels back (Gotchas #53/#55). (e) `generate-video-thumbnail` is **dead-on-arrival in hosted edge runtime** (spawns `ffmpeg` via `Deno.Command` — no binary, no subprocess permission; `project-media-thumbnails` bucket has 0 objects ever). **Round 2 (same day, v124)**: video thumbnails are now generated CLIENT-SIDE — `captureVideoThumbnail` ([videoUtils.ts](src/utils/videoUtils.ts), canvas frame-grab) runs fire-and-forget inside `uploadProjectMedia`, uploads to `project-media-thumbnails` at `thumbnails/{id}.jpg`, and stores the **PATH** in `project_media.thumbnail_url` (readers sign it by convention — `getProjectMediaList`, `refreshMediaSignedUrl`, and the report edge fn all handle path-vs-URL; the dead ffmpeg invoke is gone but the orphaned `generate-video-thumbnail` function is still deployed, delete via CLI when auth is available). The report gained a **`layout` option**: `'photo-grid'` (DEFAULT — CompanyCam-style photo-first tiles; `imageSize` maps to 3/2/1 tiles per row; no "No caption" filler; GPS pill only when `location_name` is absent) vs `'detailed'` (the old side-by-side cards). And the **client PDF wonkiness root cause**: html2pdf renders the WHOLE report into ONE canvas — Chrome caps a dimension at 32,767px, **Safari caps AREA at ~16.7M px²** (≈5 pages at scale 2), and an oversized canvas fails SILENTLY (blank/truncated PDF, no error). `generatePdfBlob` now measures the preview iframe height and scales down to fit both caps; `pagebreak.mode` dropped `'avoid-all'` and `.date-group` lost its `page-break-inside: avoid` (a 30-photo day must be allowed to span pages). Don't re-add either, and don't raise the scale back to a fixed 2. **Round 3 (same day, v125/v126 — review pass + multi-recipient email)**: the report email now accepts **multiple recipients** — `recipientEmails: string[]` in the request (legacy `recipientEmail` still honored), validated/trimmed/deduped case-insensitively and capped at `MAX_EMAIL_RECIPIENTS = 20` via `resolveRecipients()`; Resend's `to:` takes the array in one send, and `email_messages` logs **one row per recipient**. The modal parses comma/semicolon/newline-separated input (`parseRecipientEmails`) with live valid/invalid feedback and blocks send on any invalid address; both email inputs are `type="text" inputMode="email"` (a `type="email"` input silently strips commas on some browsers). Adversarial-review fixes in v126: video **thumbnails are base64-embedded** in reports like images (the `embeddable` list includes videos with a `thumbnail_url`); comment-avatar initials are `escapeHtml`ed; tile/card images use the **`padding-bottom: 75%` + absolute-position technique** because html2canvas 1.4.1 does not implement CSS `aspect-ratio` (a naive `aspect-ratio` rule renders zero-height in the PDF while looking fine in the preview — don't "modernize" it). `captureVideoThumbnail` gained iOS hardening: a pixel-sampling **black-frame detector** (all-dark capture ⇒ resolve null ⇒ honest placeholder, never a black thumbnail) and a 3s `loadeddata` fallback capture for platforms that never fire `seeked`. The preview iframe applies **fit-to-width zoom** on narrow screens (`body.style.zoom = frameWidth/816`) while `naturalHeightRef` preserves the unzoomed height for the PDF scale math — don't measure the zoomed body for canvas sizing. **Round 4 (Jul 31 2026, v128 — field-reported timestamp + cropping bugs)**: (1) **The edge isolate runs in UTC** — every `toLocale*` call in the function MUST pass `timeZone: opts.timeZone` or photo times render +4h (EDT) and evening photos file under the NEXT day's date header. `ReportOptions.timeZone` (IANA, validated by `resolveTimeZone` — an invalid name makes `toLocale*` THROW — default `America/New_York`) is sent by the modal from `Intl.DateTimeFormat().resolvedOptions().timeZone` and threaded to all six format sites (Report Generated, uniqueDates, email dayCount, date-group keys, tile time, card time). Never add a new date/time format call in this function without `timeZone: opts.timeZone`. (2) **Report tiles use `object-fit: contain`, never `cover`** — cover center-cropped ~44% off every portrait phone photo, which the field read as "someone manipulated my photo" (the Rule 21 cover→contain lesson, relearned in the report). The 4:3 `padding-bottom` box stays (html2canvas needs it); the box background letterboxes. (3) **`taken_at` = EXIF capture time when available** — `uploadProjectMedia` now parses `DateTimeOriginal` via `exifr` (new dep) with a sanity window (2000..now+1d), falling back to the caller's upload-time stamp. Gallery uploads previously stamped upload time — a camera-roll photo taken days earlier grouped under the upload date. Historical rows keep upload-time `taken_at` (no backfill possible — originals in storage do retain EXIF but no batch job exists yet). Known deferred: `_shared/brandedTemplate.ts`'s footer date still formats in UTC (only drifts within ~4h of midnight; fixing it means redeploying all four branded-template functions together), and EXIF **orientation** baking at upload (agent-audit fix #4) is queued — transforms are ON for this project so embedded report images auto-rotate, but the raw-original fallback path (transforms down / >12MB files) would still produce sideways photos in PDFs.

76. **A guard clause in the handler is not a UI state — if `canEdit` can be false, the Save button must not render (PR [#185](https://github.com/Cradcliff187/profitbuild-dash/pull/185), Jul 26 2026)** — `ManualTimeEntrySheet`'s Save was gated on `busy || disabled` but NOT on `canEdit`, while `EditTimeEntryDialog.handleSave` opened with `if (!entry || !canEdit) return false;` — no toast, and the sheet correctly stays open on `false` (Gotcha #71). Net effect on a read-only entry: greyed fields, a fully enabled Save, and **tapping it did nothing at all** — no error, no close, no feedback. Not an edge case: 369 of the last 375 time entries are `approved` (median approval lag 21.9h), and owners can't edit approved rows, so this was the normal outcome for anything in the Recent-entries list. Fixed by REMOVING Save when `!canEdit` (not disabling it) and switching Cancel → "Close". **Two general rules**: (1) when a handler's first line is a permission guard that returns silently, the control that calls it must be conditionally rendered on the same predicate — a disabled-looking-but-tappable control is worse than no control, and a silent `return false` is invisible; (2) **explain the read-only state**. `ManualTimeEntryForm` had declared `approvalStatus` / `isLocked` / `rejectionReason` as props since its creation and **never destructured them** — half-finished wiring that TypeScript can't flag (unused props are legal). Grep new "why is this greyed out?" reports for declared-but-unread props before assuming the feature was never built. RLS (`"Employees can edit their own time entries"`: not locked, `approval_status` null/pending/**rejected**) is the real boundary — note rejected entries ARE editable, which is why they get the office's reason inline rather than a lock notice.

71. **Never open a native picker synchronously from inside a Radix menu/popover — iOS strands the exit animation (PR [#181](https://github.com/Cradcliff187/profitbuild-dash/pull/181), Jul 17 2026)** — User-reported: the NoteComposer attach menu "populates twice" on mobile. Mechanism: tapping a `DropdownMenuItem` opened the native camera/photo/file sheet **synchronously**; iOS Safari suspends the page the instant a native sheet appears, and Radix only unmounts a closing menu after its 150ms `animate-out` exit finishes — so the exit froze mid-flight (`data-state=closed` but element visible, animation stuck at `currentTime: 0`, reproduced live) and the menu was still on screen when the user returned from the picker. The picker fires once (instrumented) — it's the stranded menu, not a double trigger. **Fix**: `runAfterMenuClose` in [NoteComposer.tsx](src/components/notes/NoteComposer.tsx) defers the picker `setTimeout(action, 200)` — past the 150ms exit — so the menu unmounts before the page can be suspended (transient user activation survives 200ms, the deferred `input.click()` still opens the picker). **Rule for new code**: any action inside a Radix `DropdownMenu`/`Popover`/`Sheet` item that opens a native sheet (file input `.click()`, `capturePhoto()`, share sheet, print dialog) must be deferred past the container's exit animation. Direct buttons (FieldQuickActionBar's Camera/Attach) are unaffected — no closing animation is racing. **Diagnostic**: element with `data-state=closed` but visible + its exit animation `playState: 'running'` at `currentTime: 0` = this class. Caveat: the Claude preview pane's animation timeline is frozen (`document.timeline.currentTime` stays 0), so closed Radix layers linger there ALWAYS — verify this class by asserting event ORDER (picker click must happen after `data-state=closed` + the exit duration), not by visibility.

77. **Popovers/dropdowns must cap height to Radix's measured available space, and must not autofocus a search input on touch — or the iOS keyboard pushes the panel top offscreen (Aug 2 2026)** — User-reported on the Add Receipt vendor dropdown: "on mobile it always defaults to a view that shows the middle of the dropdown and I have to hold and scroll up to get first results." The list was never internally scrolled — the TOP of the panel (search box + first usage-ranked vendors) was rendered off the top of the visible screen. Chain: opening the popover auto-focused the `CommandInput` (Radix focuses the first focusable) → focus summoned the iOS keyboard → the panel is fixed-size (~54px input + hard `max-h-[300px]` `CommandList`) and the space above the trigger with the keyboard up is less than that → Radix flips to `side=top` but nothing shrinks the panel (the app never consumed `--radix-popover-content-available-height`), and Radix's collision math can't reliably see the keyboard anyway (it shrinks only the *visual* viewport; fixed-position popovers lay out against the layout viewport, quirkier still in the standalone PWA) → panel top lands offscreen/under the notch. **Three shared fixes**: (1) [popover.tsx](src/components/ui/popover.tsx) `PopoverContent` now prevents `onOpenAutoFocus` when `matchMedia('(pointer: coarse)')` matches (keyboard appears only when the user taps the search box; desktop type-ahead autofocus unchanged; `pointer: coarse` not a breakpoint per Gotcha #74) and defaults `collisionPadding` to 8. (2) [command.tsx](src/components/ui/command.tsx) `CommandList` max-height is now `min(300px, calc(var(--radix-popover-content-available-height, 356px) - 3.5rem))` — clamped to the popover's measured space minus the input header; the 356px fallback resolves to the original 300px outside popovers (`CommandDialog`). (3) [select.tsx](src/components/ui/select.tsx) `SelectContent` `max-h-96` → same `min(24rem, var(--radix-select-content-available-height, 24rem))` pattern. Companion fix in [PayeeSelector.tsx](src/components/PayeeSelector.tsx): when `sortByUsage` is on, the list stays in its loading state until the usage-ranking RPC resolves — it used to paint alphabetically and re-shuffle under the user's finger a beat later (falls back to alphabetical on RPC error). **Rules for new code**: a caller that overrides `CommandList`'s `max-h-*` MUST keep the `min(cap, calc(var(--radix-popover-content-available-height, cap+3.5rem) - 3.5rem))` shape (tailwind-merge drops the base class — this bit `EstimateSelector`'s `max-h-[500px]`); don't re-add autofocus into popovers on touch; and remember the highlighted row cmdk shows mid-list on touch is just `pointermove` tracking the finger during scroll — it has no selection meaning, don't chase it as a bug.

78. **A bare `grid` with only breakpoint `grid-cols-*` (`md:`/`sm:`) leaves the mobile track CONTENT-SIZED — cards blow past the right screen edge and the overflow is clipped, not scrollable (Aug 2 2026)** — User-reported on `/my-projects`: every project card ran off the right edge (no chevron, address clipped mid-glyph, no ellipsis) with an extra-wide left inset. Measured repro at 375px: cards rendered **618px wide** in a 319px container. Mechanism: `className="grid gap-2 md:grid-cols-2"` has NO track definition below `md`, so auto-placement uses one *implicit* `auto` column — and an `auto` track's base size is the largest item's intrinsic min-content contribution, which for a flex-row card (`flex items-center` + `flex-1 min-w-0` + `truncate` children) resolves to its **max-content** width (flex containers report max-content as their intrinsic min-content in the row axis — the inner `min-w-0`/`truncate` do NOT help the *track* calculation). Net: the track sizes to the longest address/title in the data, every `w-full` card becomes track-width, and the ancestors' `overflow-x-hidden` chain (MobilePageWrapper, AppLayout flex root) silently clips the excess — no scrollbar, no error, looks like a mis-shifted layout. Tailwind's `grid-cols-*` classes emit `repeat(n, minmax(0,1fr))` precisely to prevent this; the bug only exists at widths below the first breakpoint-gated `grid-cols-*`. **Rule: every `grid` that gets `grid-cols-*` at some breakpoint must also declare its mobile track — `grid grid-cols-1 gap-2 md:grid-cols-2`, never `grid gap-2 md:grid-cols-2`.** Fixed sites: MyProjects ×2 (list + skeleton), FieldNotes ×2, BranchBidDetail lead form, QuoteComparisonPeer summary strip; QuoteViewHero (Aug 6 — missed by the #193 sweep; not visibly broken because its widest cell carries `min-w-0` on the grid item itself, which zeroes the track base, but brought into conformance so the sweep invariant holds). Sweep check: `grep -rn '"grid gap-' src/ | grep -v grid-cols-1` should stay empty for containers whose only `grid-cols-*` is breakpoint-prefixed. Diagnostic signature for this class: uniform cards all equally too wide + truncate never ellipsizing + interactive right-edge elements (chevrons/buttons) unreachable + no horizontal scroll. **If this is reported again after Aug 2 2026, check DEPLOYMENT before code**: the fix merged in PR #193 but Lovable publishes are manual, and the iOS PWA can keep serving a stale cached build after publish (Gotcha #46) — a phone on any Jul 13–Aug 2 build shows the pre-fix rendering (re-verified Aug 6: harness with the compiled CSS renders pre-fix markup at 636px-wide cards on a 375px viewport, post-fix at 343px). Confirm Settings → App Updates shows no "Publish pending", then Check for Updates → Update Now on the device.

79. **"Active timer" = `start_time IS NOT NULL AND end_time IS NULL` — never a category; and the tracker has NO client-side auto-close (Sep 9 2026)** — Chris's timer on 225-080 ran to **145 hours**: Role Management → Active Timers said "No active timers" and the Time Tracker spammed "Timer Auto-Closed" on every visit while the row stayed open. Two bugs, one root each. (1) [ActiveTimersTable](src/components/role-management/ActiveTimersTable.tsx) filtered `category = 'labor_internal'`, but a labor-providing subcontractor's timer is filed under `subcontractors` at $0 by the `enforce_time_entry_category_from_payee` trigger (Gotcha #68 — 133 such timers since May 2026, all Chris). The category filter is gone; the row shows a **Sub** badge and force-clock-out writes $0 for subs (the trigger re-zeroes `amount` on `UPDATE OF amount` anyway — the UI now agrees with it). (2) [MobileTimeTracker](src/components/time-tracker/MobileTimeTracker.tsx)'s 24h "auto-close" never worked: it `setActiveTimer(...)` then `await completeClockOut()` in the same tick, so `completeClockOut` read the stale `null` closure and returned — and even with fresh state `validateTimeEntryHours` rejects >24h. The "Timer Auto-Closed" toast fired unconditionally after that no-op, on mount AND every return-to-foreground (`visibilitychange` → `loadActiveTimers`). The branch is deleted: the timer is always restored to the UI, stale/over-cap toasts fire **once per timer id per session** (`staleToastShownRef`), the banner past 24h says the truth (close it from Role Management) and hides the Clock Out button that can only error (Gotcha #76); admins get an "Open Active Timers" button instead. **Rules**: never re-add a category filter to an active-timer query; never add a client-side auto-close that fabricates an end time — over-cap timers are closed by an admin with a corrected end time (the force-clock-out dialog's 8h default exists for exactly this); and any toast inside a function that runs on `visibilitychange` must be deduped or it becomes spam. **Same day, the live timer was retired app-wide** (Rule 35): the Timer tab, clock-in/out handlers, lunch/receipt prompts, stale-timer banner, `localStorage` restore, and the `/time-tracker/timer` route are all deleted — `MobileTimeTracker` went 1,846 → ~650 lines and is Entries + Receipts. The `expenses` rows a timer wrote (`start_time` set, `end_time` null) can no longer be created by the app; the Active Timers card remains only to close the ones that already exist.


80. **Pages scroll inside their own containers, so a route change does NOT start at the top by itself (Oct 27 2026; Back restore added Dec 15 2026 — see #85)** — Chris reported Time Tracker / Receipts pages opening scrolled down wherever the previous page had been. `AppLayout`'s `<main>` is `overflow-auto` and `ProjectDetailView` has its own inner scroller; React Router v6 resets neither. **On a phone it is the WINDOW that scrolls** (the layout chain is `min-h-screen`, so `<main>` never overflows there); on desktop `<main>` or a table's own box scrolls. [`useScrollToTopOnNavigate(ref)`](src/hooks/useScrollToTopOnNavigate.ts) is mounted in both (`mainScrollRef` in AppLayout, which also owns the window; `innerScrollRef` in PDV with `{ id: 'project', includeWindow: false }`). It resets to the top on PUSH/REPLACE keyed on `pathname + search` (so `?tab=` sub-pages reset too) — except a REPLACE that keeps the pathname, which is a state of the page (picking a day on the Time tab writes `?date=`) and must not move it. If you add another nested scroll container that hosts routes, mount the hook there as well — AppLayout's reset can't reach a child scroller.

81. **The base `Button` carries `whitespace-nowrap` and `[&_svg]:size-4` — a long label or a big icon inside a Button needs an explicit override (Nov 2 2026)** — Chris reported the Add Receipt photo button "jumbled and over the edges" on his phone. Two root causes, both in [button.tsx](src/components/ui/button.tsx)'s base class string and neither visible in the call site: (1) `whitespace-nowrap` kept the 45-character label "Upload photo (camera, photo library, or files)" from wrapping, so at 375px it measured 328px inside a 297px button and spilled past both dashed edges; (2) `[&_svg]:size-4` is an arbitrary-variant rule with higher specificity than the icon's own `w-12 h-12`, so the camera rendered at 16px and the 192px box was mostly empty. Fix in [AddReceiptModal](src/components/time-tracker/AddReceiptModal.tsx): `whitespace-normal` + `[&_svg]:size-10` on the Button, a short headline plus muted subline instead of one long label. **Rules**: any Button whose label can exceed ~25 characters at phone width (or that holds multi-line content) must set `whitespace-normal`; any icon larger than 16px inside a Button must be sized via `[&_svg]:size-N` on the Button, not `w-N h-N` on the icon. Same session (PR `fix/receipt-mobile-cleanup-2026-11-02`): receipt previews in `AddReceiptModal` / `EditReceiptModal` / `EditReceiptDialog` / `ReceiptsList` switched `object-cover` → `object-contain` with a max-height (receipts are portrait — Rule 21 cover→contain, relearned); `ReceiptsList`'s 28–32px buttons went to 36–40px and its three-up filter row wraps (search full-width, filters below); `EditReceiptModal` lost its mount-path `auth.getUser()` (Gotcha #63) and its forced-camera `capture` attribute so it matches the Add flow. Repro technique when the preview isn't signed in: drop a static HTML page under an untracked `public/__harness/` with `<link href="/src/index.css?direct">` and the exact class strings — Vite serves it unauthenticated with the real compiled Tailwind, and `getBoundingClientRect` gives numbers, not opinions. Delete the folder before committing.

82. **A project create / status change must call `refreshProjectDependentData()`; project pickers must be TanStack queries (Nov 11 2026)** — Chris reported approving a project and not finding it in a project list until he closed and reopened the app. Three causes, none of them realtime: (1) no project-status write invalidated anything outside its own page — pickers cached under their own keys (`receipt-modal-projects` held data for **10 minutes**) kept serving the pre-approval list (Gotcha #27, project edition); (2) the time-entry [`ProjectPicker`](src/components/time-entry-form/fields/ProjectPicker.tsx) was a fetch-once-on-mount `useEffect`, invisible to both invalidation and focus refetch; (3) a phone PWA is resumed, not reopened, so anything that only fetches on mount stays stale until the app is killed. Fix: the QueryClient moved to [src/lib/queryClient.ts](src/lib/queryClient.ts), which exports `refreshProjectDependentData()` (invalidates ALL queries — project status changes are rare admin actions, and a key list would rot the first time someone adds a picker) and registers a resume listener that invalidates everything when the app returns after 2+ minutes in the background. The helper is called from every project create/status write: `ProjectStatusSelector`, `EstimateStatusSelector`, `approveEstimateSideEffects`, `ProjectEditForm`, `ProjectFormSimple`, `QuickWorkOrderForm`, bulk status + delete on `Projects.tsx`, bulk status on `WorkOrders.tsx`, and both work-order Mark Complete handlers. `ProjectPicker` is now `useQuery(['time-entry-projects', …])`; `receipt-modal-projects` staleTime is 60s. **Rules**: a new write to `projects.status` (or a project insert/delete) calls the helper; a new project picker is a `useQuery`, never a mount-time `useEffect`. **Still open**: ~80 files fetch in `useEffect` (e.g. `Projects.tsx`, `WorkOrders.tsx`, `MobileTimeTracker`'s lists) and get neither invalidation nor resume refresh until migrated; the tracker sync (`rcg-project-sync`) writes from outside the app, so those changes land on focus/resume, not instantly; and the service worker's `NetworkFirst` rule serves a cached Supabase response (up to 24h old) when a request takes over 10s — on a weak job-site signal that reads as stale data. Realtime stays off the table for this (Gotchas #53/#55).

83. **Touch has no hover: `hoverOnlyWhenSupported` is ON, the tap flash is off, and the focus rule no longer squares corners (Nov 11 2026)** — Three app-wide causes of "weird highlights" on phones, all global, none in any one screen. (1) **Sticky hover.** Tailwind emitted `hover:` rules unconditionally, so on a touch screen a tapped row or button kept its hover colour until something else was tapped. `future.hoverOnlyWhenSupported` in [tailwind.config.ts](tailwind.config.ts) now wraps every `hover:` / `group-hover:` rule in `@media (hover: hover) and (pointer: fine)`. **Consequence you must design for: anything revealed only on hover is invisible on touch.** Use `[@media(hover:hover)]:opacity-0 group-hover:opacity-100` (visible by default, hidden only where hover exists), never bare `opacity-0 group-hover:opacity-100` on a control. Fixed at ship time: `NoteCard` menu button, `ReportActionsMenu` (its `sm:opacity-0` hid it on touch tablets), and `BidMediaGallery`'s download/delete overlay (on touch the two buttons sit top-right, always visible, tile still opens the photo). Decorative reveals (`ProjectMediaGallery` metadata gradient, `ProjectAddressLocator` external-link icon, `ExpenseAllocationSheet` check, `TimesheetGridCell` tooltip) were left hover-only on purpose. (2) **Tap flash.** `html { -webkit-tap-highlight-color: transparent }` in [index.css](src/index.css) removes the browser's grey/blue flash; the replacement is one consistent press state, `opacity: 0.8` on `button` / `a[href]` / `[role=button]` while pressed, inside `@media (hover: none)`. Components may still add their own `active:` colour on top. (3) **Focus squared the corners.** The global `button:focus-visible, a:focus-visible` rule carried `border-radius: 4px`, and being unlayered it beat `.rounded-full` / `.rounded-xl` — a focused pill or card snapped to 4px corners. The radius line is removed; the outline follows the element. Also: the two field bottom bars (`FieldTabBar`, `FieldQuickActionBar`) used `shadow-lg`, which casts DOWN and off-screen on a bottom-pinned bar; they now use a light upward shadow. **Not verified on a real phone** — these were checked in the built CSS, not by hand on iOS/Android.

84. **Pull-to-refresh: "at the top" means every scroller up to the window; never lock the page wrapper; a reload never flips the loading flag back on (Dec 15 2026)** — Three bugs made phone lists feel broken (plan + evidence: [docs/MOBILE_USABILITY_PLAN.md](docs/MOBILE_USABILITY_PLAN.md)). (1) `usePullToRefresh` tested `container.scrollTop <= 0 || window.scrollY <= 0` against `.no-horizontal-scroll`, which never scrolls (on a phone the WINDOW scrolls), so it was always true and a refresh fired mid-list. The rule now lives in [`isScrolledToTop`](src/utils/pullToRefresh.ts): walk from the touch target to the window, any `scrollTop > 0` means "not at the top". (2) `MobilePageWrapper` set `overscroll-behavior: none` on itself at touch start; `overflow-x-hidden` makes that div a scroll container that never scrolls, so the lock cut the scroll chain to the window and the list would not move under a finger. The hook locks the ROOT, only while a pull is under way. (3) `loadProjects` / `loadEstimates` began with `setIsLoading(true)`, so every reload (pull, save, delete, bulk status) swapped the page for the loader, unmounted the list and reset its sort. **Rules**: a load function that can run after first paint must not set its loading flag back to `true` — render the loader only when there is no data yet; never put `overscroll-behavior`, `touch-action` or a scroll lock on a page wrapper; only real overlays (`role="dialog"`, `alertdialog`, Radix popper content, drawers) may block a pull — not `[data-state="open"]`, which Radix also puts on expanded cards and filter panels. Pinned by `src/utils/__tests__/pullToRefresh.test.ts`; behaviour checks live in [scripts/mobile-harness/](scripts/mobile-harness/README.md) (touch-emulated Chromium, all Supabase requests faked). Not checked on a real iPhone at ship time.

85. **Back keeps your place: list state lives in `useHistoryState`, scroll is put back by the scroll hook (Dec 15 2026)** — From 4,000px down Projects, opening a job and going Back landed at ~450px with search, filters and the phone sort reset; same on Leads, Quotes, Expenses (plan + evidence: [docs/MOBILE_USABILITY_PLAN.md](docs/MOBILE_USABILITY_PLAN.md) finding 4). Two causes: list state was plain `useState` in a component that unmounts when a row opens, and the browser tried to restore the scroll while the page was still a loader (too short). The model now: (1) [`useHistoryState(name, initial)`](src/hooks/useHistoryState.ts) is `useState` remembered per history entry (`location.key`), restored only on POP — a fresh visit from the menu starts clean. Memory only, values kept as-is (Dates, Sets). `usePagination({ historyKey })` opts a list's page number in. (2) `useScrollToTopOnNavigate` records each entry's scroll, switches the browser's own restoration off, and on POP re-applies the position as soon as the page is tall enough (retry up to 4s, cancelled by the first touch / wheel / key). (3) A list in its own scroll box (desktop tables) opts in with `data-scroll-restore="name"`. (4) A page that swaps list ↔ detail WITHOUT a route change (Estimates) calls `useKeepListScroll(showingList)`. (5) For Back to feel instant the list's data must be cached — Projects moved to `useQuery(['projects-page', user?.id, …])`; a `useEffect` fetch still works but shows the loader first. **Rules**: search / filter / sort / page-size state on a list page that opens rows is `useHistoryState`, not `useState`; a "set a default from the URL on mount" effect must skip when the third return value (`restored`) is true; never navigate with `window.location` (a full reload wipes all of it). Pinned by `src/hooks/__tests__/historyState.test.ts`; behaviour check `scripts/mobile-harness/back-keeps-place.mjs`. Not checked on a real iPhone at ship time; the iOS edge-swipe Back gesture is the thing to watch.

86. **In-app links never use `window.location`; branding is cached (Dec 15 2026)** — Ten links (Edit on a project card, the desktop project row, Expenses → View Project, Create quote, …) set `window.location.href`, which reloads the whole app: bundle re-parsed, every query refetched, and everything Gotcha #85 remembers thrown away. All use `useNavigate()` now. The rule is enforced: [eslint-rules/in-app-navigation.js](eslint-rules/in-app-navigation.js) blocks assigning `window.location` / `.href` and calling `.assign()` / `.replace()`; it runs alone as `npm run lint:navigation`, which `npm run pre-deploy` (and so the PR check) calls — the full `npm run lint` still has long-standing errors and gates nothing. `window.location.reload()` (deliberate reloads: the app update module `src/utils/appUpdate.ts` — Gotcha #99 — and the schedule error boundary) and `window.open(...)` are allowed. Watch for the Gotcha #52 trap when converting: two `location.href =` assignments in one tap were "last one wins", but two `navigate()` calls BOTH run — a button inside a clickable card needs `e.stopPropagation()`. Same PR: [`getCompanyBranding()`](src/utils/companyBranding.ts) is cached for 10 minutes and shared between simultaneous callers (it was 8 requests per page load, one more per `BrandedLoader`); a "no row" answer is never cached, so the signed-out sign-in page cannot poison the signed-in app. Call `clearCompanyBrandingCache()` after any write to `company_branding_settings`.

87. **`user` from `useAuth()` is a NEW object on every app resume — key effects on `user?.id`; forms seed once per record id (Dec 15 2026)** — auth-js re-announces the session (`SIGNED_IN`) on every `visibilitychange` to visible, and `AuthContext` does `setUser(session?.user)` each time, so the object identity changes on every phone unlock, app switch and return from the camera. Any `useEffect(..., [user])` re-runs then. Two of them destroyed work in progress: the tabbed Time Tracker reloaded AND flipped its loading flag back on, unmounting an open time-entry or receipt sheet (a half-typed entry was gone); Settings re-seeded the profile fields over whatever was being typed. Both reproduced in the harness with a simulated resume (`visibilitychange` with `bubbles: true` — the library listens on `window`) and fixed by keying on `user?.id`. Same family, same PR: `QuoteForm` re-seeded every field whenever `initialQuote` got a new identity (the parent query refetches on focus and returns fresh-but-identical objects, because it builds `Date`s and TanStack cannot structurally share those) — it now seeds once per quote id. And twelve more loaders that set their flag back to `true` on reload (Quotes, Work Orders, Dashboard, Role Management, Change Orders, Contracts, the Gantt, Cost Tracking's `useLineItemControl`, the desktop time-entries table, the activity feed) follow Gotcha #84's rule now. **Rules**: never put the `user` object in a dependency array — use `user?.id`; an edit form copies its record into state once per record id (a ref of the seeded id), never on every identity change; a search-as-you-type query uses `placeholderData: keepPreviousData` so the list does not flash empty between keystrokes; an error state replaces a list only when the list is empty. `AuthContext` was not touched; `RoleContext` was fixed later (Gotcha #93). Behaviour check: `scripts/mobile-harness/no-blank-reloads.mjs`.

88. **Touch rules that each broke something on a phone (Dec 15 2026)** — (a) **A tap is not a swipe.** [`useSwipeGesture`](src/hooks/useSwipeGesture.ts) only recorded the end point on `touchmove`, so a tap (no move) was compared against x=0 or the last drag: tapping Delete, Edit or a comment box in any photo / video viewer flipped to the next photo first (harness: "1 of 4" → "2 of 4" on a plain tap). The end point now starts equal to the start point; vertical drags, two fingers, a pinch-zoomed page and touches that begin on a control are ignored. Rules are pure and unit-tested in [swipeGesture.ts](src/utils/swipeGesture.ts) — put any new gesture rule there, not inline. (b) **`max-h-*` on a `ScrollArea` root does not scroll.** The root is `overflow-hidden` and its viewport is `h-full` of an auto height, so the list is clipped and the rest is unreachable (media comments, the phone @mention picker). Use a plain `div` with `max-h-* overflow-y-auto overscroll-contain`; a `ScrollArea` needs a real height (`h-*` or `flex-1` in a sized flex column). (c) **A bottom sheet that is its own scroller needs `touch-pan-y`.** Every bottom `SheetContent` is `touch-none`; putting `overflow-y-auto` on the sheet itself gives a scroller that cannot be dragged (Create New Project in the estimate form, lead Log touch, the stops sheet). Either scroll an inner `div` or add `touch-pan-y` — and a scroll list inside a sheet needs it too. (d) **A floating `fixed bottom-6 right-6` button needs room under the list** (an in-flow `h-20` spacer where it renders) or it covers the last row; inside a project page it must sit above the bottom bar (`bottom-[calc(5.5rem+env(safe-area-inset-bottom))]`, `z-40`), not on top of Attach. (e) Full-screen dialogs use `100dvh`, not `h-screen`. (f) On a phone a fixed-height scroll box inside the scrolling page is two scrolls fighting — let the content flow in the page (`TimelineStoryView`). Behaviour check: `scripts/mobile-harness/touch-scroll.mjs`.

89. **One tap, one action; nothing typed is cleared until the save is known to have worked (Dec 15 2026)** — Three shapes of the same failure, all found on a phone-size run (plan: [docs/MOBILE_USABILITY_PLAN.md](docs/MOBILE_USABILITY_PLAN.md), sweep rows T1–T15, B1, B11). (a) **Double taps.** A `useState` busy flag does not stop the second tap of a bounce — both taps read the stale `false` before React re-renders — and a flag set after an `await` (the capture pages read the file first; the upload hook flipped its flag later) is worse. Use [`useBusyAction` / `useBusyKeys`](src/hooks/useBusyAction.ts): the guard is a synchronous Set, the state exists only to re-render the button (`const [save, saving] = useBusyAction(handleSave)`; per-row: `rowBusy.run(id, () => approve(id))`). Before this, a double tap on a time-entry Approve sent two requests, on a change-order Approve could create two accepted auto-quotes, and on Upload could store the same video twice. A parent that owns the buttons for a child form must get the busy state as STATE — reading a ref in `disabled=` never re-renders (`PayeesList`). (b) **Clear and close only after success.** `NoteComposer` called the fire-and-forget `addNote` and then cleared the text and closed the sheet; a failed save on a weak signal lost the typed or dictated note. It awaits `addNoteAsync` now and returns on failure. Same for the reject-reason dialog: `RejectTimeEntryDialog.onConfirm` may return `false`, and the four reject handlers return `true`/`false` instead of swallowing the result. A handler that catches its own error must report the outcome to whoever owns the typed text. (c) **`closest('[data-state]')` walks past the component.** [`MobileListCard`](src/components/ui/mobile-list-card.tsx) ignored a tap when ANY ancestor had `data-state`; Radix tab panels have one, so tapping a card body did nothing on Estimates, a project's estimates tab and the Documents hub. Test `card.contains(radix) && radix !== card`. Small controls get a bigger tap area with an invisible `after:absolute after:-inset-N after:content-['']` on a `relative` button — never by changing how the control looks. Behaviour check: `scripts/mobile-harness/taps.mjs`; unit tests `src/hooks/__tests__/busyGuard.test.ts`. Not checked on a real phone at ship time.

90. **Before a screen loads something, check that the screen shows it (Dec 15 2026)** — A sweep found nine downloads that nothing on screen used (plan: [docs/MOBILE_USABILITY_PLAN.md](docs/MOBILE_USABILITY_PLAN.md), W-rows): the Expenses page held a full-screen loader on every estimate with all its lines for a prop the import dialog never read; the field job hub ran three cost requests whose result no field screen displayed; the closed note box downloaded every note on the project; a desktop-only project switcher loaded every project on phones; the time-entries hook downloaded every matching entry for "statistics" nobody rendered; the Dashboard loaded all projects for a number it never showed. **Rules**: (a) a hook used by a component that is mounted but closed (a sheet, a composer) must not fetch — give it an option (`useProjectNotes(id, { loadNotes: false })`) or `enabled`; (b) a number is a count request (`select('id', { count: 'exact', head: true })`), never `data.length` of an id list — that is also cut off at 1,000 (Gotcha #23); (c) no `select('*')` on a table with a JSON blob column (`receipts.ocr_data`) for a list; (d) a lookup several queries on one screen all need first (`fetchMyPayeeIds`) is cached briefly and shared between simultaneous callers, and never caches a failure; (e) a `queryKey` array built in the render body is a new object every render — memoise it before putting it in an effect's dependencies, or the effect (in `useBidMedia`, a realtime channel) is torn down and rebuilt on every render; (f) a timer that copies a child's data into parent state must skip the set when nothing changed, or parent and child re-render each other forever (`keepIfSame` in `TimeEntries.tsx`); (g) a listener on both `visibilitychange` and `focus` runs twice on every app resume. When removing a prop or a return value that fed nothing, delete the fetch behind it too. Check: `scripts/mobile-harness/less-loading.mjs` prints requests per screen.

91. **A quote is written in one place: `utils/quoteSave.ts` (Dec 16 2026)** — The Quotes page and the project pages each had their own copy of the quote save, and they drifted. The project copy could only insert, so **"Update Quote" from inside a project said "Saving", went back to the list and wrote nothing**; and a NEW quote made inside a project was saved without its discount (Rule 26) and without its change-order line links. Both surfaces now call `updateQuote()` / `createQuote()`. **Rules**: never save a quote's fields or line items from a page or hook again — extend `quoteSave.ts`; a route's `onSave` must use the record the form hands it (an `onSave={() => { reload(); navigate(); }}` that ignores its argument is the smell); on a failed save stay on the form (Gotcha #89). Same PR: ticking another line item on a new quote rebuilt every line from the estimate and wiped costs already typed — `keepTypedQuoteLines()` in [quoteLineSelection.ts](src/utils/quoteLineSelection.ts) keeps lines that stay ticked (unit-tested). On a phone, a NEW quote lists every line with its box (`pickingLines` in `QuoteForm`); edit and view list only the quote's own lines — don't filter the new-quote list to ticked lines again, there are none to start with. Check: `scripts/mobile-harness/quote-saves.mjs`. Not saved against the real database at ship time (no sign-in from the build session); the update is the same statement the Quotes page already used.

92. **A delete asks first; a function that returns `null` for two different outcomes will be misread (Dec 16 2026)** — (a) Three deletes ran on one tap: an expense (row menu), a user's role (the × on the badge), a quote's attached document. Each now goes through `useConfirmDialog` (Gotcha #73) and names what is being deleted. A new destructive control gets the same; opening the dialog from a `DropdownMenuItem` works (checked: the page stays usable after Cancel and after confirm). (b) `useBidMediaUpload().upload()` returns `null` both when a file failed and when it was queued while offline. The lead capture pages read `null` as success ("Photo uploaded", capture thrown away on a failure); other callers read it as failure (a queued file reported as failed). `uploadWithOutcome()` returns `uploaded` / `queued` / `failed` — use it wherever the user is told what happened, and never clear a capture on `failed`. The offline queue code itself was not changed. Check: `scripts/mobile-harness/confirm-deletes.mjs`.

93. **Roles: keyed on the user id, never emptied by a failed re-check, and `loading` is derived (Dec 16 2026)** — [RoleContext](src/contexts/RoleContext.tsx) used to reload on every new `user` object (three times per page load, once per resume — Gotcha #87) and on any failed request set the roles to `[]`: one failed request after a phone woke up dropped a field worker onto the office screens until a full reload. It also had a gap on every load where the user was known, `loading` was already `false` and the roles were still empty, so the app painted a no-role version of itself and a field worker's phone started office data requests. Now: state is `{ userId, roles }`; `loading = authLoading || (user && loaded.userId !== user.id)`; the first lookup is tried three times; `refreshRoles()` keeps what it has on failure; roles are re-checked on return to the app (at most once a minute) and on `online`. The forced-password-change check in `AppLayout` is keyed on the id and a clear answer is remembered for a minute per user ([recentCheck.ts](src/utils/recentCheck.ts)) — a "must change" answer or a failed request never is. **Rules**: never set roles to `[]` in a catch; never add a `useState(loading)` to the role context that an effect has to remember to flip; don't put a per-navigation read of `profiles` back in the layout. `AuthContext` was deliberately not changed. Check: `scripts/mobile-harness/roles.mjs` (signs in through the form as each role).

94. **A shared loader fetches only what the viewer's role is shown; a list page has no live listener (Dec 16 2026)** — (a) [`useProjectData`](src/hooks/useProjectData.tsx) is the one loader behind every `/projects/:id/*` screen and it fetched the office side for everyone: every estimate with its lines, quotes, expenses, splits, change orders, two pending counts, media, documents and a company-wide profit report — 12 requests on the screen field crews open most, for data no field screen shows. It takes `{ officeData }` now; [`ProjectDetailView`](src/components/ProjectDetailView.tsx) passes `!isFieldWorkerOnly` (Rule 24: an admin who also holds the field role still gets everything), and a field-only user gets the project row with empty lists. The mode is part of the query key (`["project-data", id, "office" | "field"]`), so invalidating `["project-data", id]` still reaches both. **If a field-only screen ever needs something from this loader, add it to the field branch — do not flip `officeData` on for field users.** It is a load saving, not a security boundary (RLS is; Gotcha #44). (b) The Estimates page held a realtime channel on the whole `estimates` table and reloaded every estimate, every line and every quote whenever anyone touched any estimate. It is removed (Gotchas #53/#55). The replacement for any list page is: reload on pull-to-refresh, after your own save or delete, and on `visibilitychange` when at least a minute has passed — quietly (`loadEstimates({ quiet: true })`: no loader, no error toast, the rows on screen stay if it fails). One listener, on `visibilitychange` only (Gotcha #90g). The same was done on Quotes, Time Entries (both tab badges) and the Receipts tab (Dec 16 2026): use [`useRefreshOnReturn(quietReload)`](src/hooks/useRefreshOnReturn.ts) for a `useEffect`-loaded list (it listens for the tab coming back AND the desktop window getting focus, spaced a minute apart, and takes `enabled` so an open form is never reloaded underneath the user); a badge count is a `useQuery` whose key sits under a prefix the page's actions already invalidate (`field-time-…`, `['receipts', …]`), with a `refetchInterval` if it should move while the page sits open. Before removing a listener, check that every action on the screen reloads by itself: the listener may have been the only thing doing it (the Time Entries badge was). Check: `scripts/mobile-harness/field-office-data.mjs`, `no-live-listeners.mjs`; the harness records every realtime socket a screen opens (`kind: 'realtime'`), so "opens no live connection" is a one-line assertion for any screen.

95. **A tab you have opened stays mounted; a list that opens a record does it by address (Dec 16 2026)** — (a) Radix `TabsContent` throws a tab's content away when another tab is selected, and `{view === 'x' && <X />}` does the same, so a glance at a neighbouring tab reset the search, filters and loaded rows (Expenses, Time Entries, the tabbed Time Tracker). Use [`useKeepVisitedTabs(active)`](src/hooks/useKeepVisitedTabs.ts) — `<TabsContent value="list" {...keepTab("list", "your classes")}>` — or [`KeepMounted`](src/components/KeepMounted.tsx) for a hand-rolled switch. A tab is built the first time it is opened (nothing loads for tabs never visited) and is then kept, hidden. `forceMount` alone leaves an inactive tab VISIBLE; the helper adds `data-[state=inactive]:hidden`. Anything `fixed` inside a tab (a floating + button, a bulk bar) is hidden with it because it is a child — do not portal it out. A listener inside a kept tab keeps running while hidden (the Receipts tab's realtime listener is plan decision D16). (b) The Estimates page swapped list ↔ form in state, so the phone's Back gesture left Estimates. It is on four routes now (`/estimates`, `/estimates/new`, `/estimates/:estimateId`, `/estimates/:estimateId/edit`, one component, like Quotes — Rule 17) and derives the view from the address. Three things that pattern needs: the open record is a **snapshot per id** (a ref), not `list.find(...)` on every render — the list reloads in the background and a fresh object must not re-seed a form (Gotcha #87); the form gets `key={id}` so a history jump between two records cannot carry one's fields into the other; and "back to the list" is `navigate(-1)` only when the form was opened from the list (`location.state.fromList`), otherwise `navigate(listPath, { replace: true })`. `useKeepListScroll` (Gotcha #85) is now only for a page that still swaps in state; nothing uses it today. Checks: `scripts/mobile-harness/tab-filters.mjs`, `estimates-urls.mjs`.

96. **Load a list when its picker opens; do not ask a question whose answer you will ignore (Dec 16 2026)** — small repeats found on the phone run, each a pattern worth not re-adding. (a) A list that only a sheet or picker shows (the "Open a job" projects in the tabbed Time Tracker) is a `useQuery` with `enabled` set the first time the picker opens, not a fetch before first paint — and the screen's loader waits on what the screen itself shows. (b) `useDbFeatureFlag(name, { ask: false })` skips the lookup: the sidebar passes `ask: isAdmin || isManager` for `crew_dispatch_board`, so a field worker's phone does not ask about an entry it can never show. A flag still costs two requests; do not fold them into one without trying the request against the real database — a wrong shape turns every flag off. (c) A shared read (`useUnreadMentions`, the time-entry worker list) needs a stale time, or every component that mounts asks again. (d) A list page fetches its children embedded in the parent request (`estimates` with `estimate_line_items (*)`), not with a second request that lists every parent id: that second request is cut off at 1,000 rows in total, while an embed is limited per parent (Gotcha #23). (e) A `setInterval` that only feeds a clock showing minutes ticks every 15 seconds or so, not every second: each tick re-renders the whole screen. Check: `scripts/mobile-harness/small-cleanups.mjs`.

97. **A camera photo is shrunk before it is stored; read its capture time first (Dec 16 2026)** — receipts and photos from a job's bottom bar were stored as the phone took them (3–15 MB) and every list downloaded that file for a 40px thumbnail. [`shrinkPhotoFile` / `shrinkPhotoBlob`](src/utils/shrinkPhoto.ts) resize to 1920px JPEG; the job and lead camera pages already did this themselves. Rules: (a) only camera formats (JPEG, HEIC/HEIF, WebP) — a PNG is usually a screenshot with small text and is stored as it is; (b) it never fails a save: not smaller, cannot be opened, or takes over 15 seconds ⇒ the original is stored; (c) re-encoding drops the photo's metadata, so read the capture time BEFORE shrinking — `uploadProjectMedia({ shrinkImage: true })` does it in that order, and a caller that shrinks first (the capture hook) loses the time; (d) the original is not kept, by decision. A new upload path for phone photos uses the helper; do not add a second resize routine. Do not turn `shrinkImage` on for the offline photo queue (`backgroundSync.ts`) without testing that path. Existing photos are untouched (plan decision D7, options 2 and 3). Check: `scripts/mobile-harness/shrink-photos.mjs`; unit tests `src/utils/__tests__/shrinkPhoto.test.ts`.

98. **Phones cannot show a PDF inside a page; the next-stop bar is `fixed` on phones; `viewport-fit` was left alone (Dec 16 2026)** — three decisions from the phone work (plan D11, D12, D13). (a) **PDFs.** An iPhone or iPad draws only page 1 of a PDF in an `iframe`, with no scroll or zoom, and Android Chrome draws nothing. [`PdfPreviewModal`](src/components/PdfPreviewModal.tsx) therefore shows no frame on a touch device: one large **Open PDF** link (`<a target="_blank">`, a real link, not `window.open`) plus Download. Which devices: [`prefersNativePdfViewer()`](src/utils/nativePdfViewer.ts) — coarse pointer, or a phone / tablet user agent, or an iPad calling itself a Mac. A new PDF preview uses this component; never put a PDF `iframe` in front of a phone user. A PDF held only in memory (`pdfBlob`, no link) keeps the frame, because another app cannot open it; no caller passes one today. (b) **Next-stop bar.** On a phone the window scrolls, not `<main>`, so `sticky` inside `<main>` never engages (Gotcha #80). [`NextStopChip`](src/components/field/NextStopChip.tsx) is `fixed top-[67px]` below `md` (AppLayout's phone header height) with a 61px placeholder in the page, and only while there is a stop to show; every state of the bar is built to that height. If the header height or the bar's padding changes, change both numbers. Tablets and up are unchanged. A `sticky` bar anywhere else in a page will scroll away on a phone for the same reason: pin it this way or accept it. (c) **`viewport-fit=cover` is NOT set, on purpose.** It would move every safe-area padding at once and, under the `black-translucent` status bar, the header too; it cannot be checked without a real iPhone. Do not add it without looking at every main screen's top and bottom on one. Check: `scripts/mobile-harness/pinned-chip-pdf.mjs`; unit tests `src/utils/__tests__/nativePdfViewer.test.ts`.

99. **App updates have ONE owner: `src/utils/appUpdate.ts` (Dec 16 2026)** — Chris: "it just seems like a mess and it doesn't really click." Two pieces of code did not know about each other: `main.tsx` registered the service worker and showed its own "Update Available / Reload Now" toast, and Settings showed a second "Update Available / Update Now" toast a second earlier. On a phone the two stacked and the first button could not be tapped; the Settings card never said an update was ready; the buttons were 24px tall; and both actions waited on the browser with no time limit (a new service worker is held in "waiting" while requests are in flight, so a tap could do nothing at all). Now: (a) **one module** holds the state ([`useAppUpdate()`](src/hooks/useAppUpdate.ts)), the check (`/version.json` different from the running version — Gotcha #46 — or a downloaded service worker; at start, on return to the app, on opening Settings, on a tap) and the one switch path, `applyUpdate()`: every step has a time limit and the tap always ends in a reload. A record of the attempt lets the next load say "RCG Work is up to date" or "The update did not finish" with Try again (which clears the saved files first). (b) **One prompt**, [`AppUpdatePrompt`](src/components/AppUpdatePrompt.tsx), mounted once inside the router: hidden while the Settings card's own row is on screen, and while a dialog or sheet is open or something on the page has been edited (it must never sit on a Save button); closing it keeps it away for an hour. (c) The app switches **by itself only at a quiet moment** (`isQuietMoment`, unit-tested): just opened, reopened after two or more minutes away, or on the sign-in page; before the first touch; nothing edited, no dialog open, no cursor in a field that holds text, no filled text box on the page (a dictated note is never typed), no camera or file picker opened in the last 30 minutes, online, open in one window only, nothing in the offline queue (asked through `startAppUpdates({ hasWorkInProgress })`; the queue code is not touched). Otherwise the person gets the prompt. An automatic switch uses only the instant hand-over; if that has not happened in 3 seconds it goes back to the prompt and never clears files or reloads uninvited. **Rules**: never add another update toast, another `serviceWorker.register`, or another reload-for-a-new-version path — extend the module; never reload an open page for an update outside `isQuietMoment`; a new kind of work a reload would lose (a draft store, an upload queue) is added to the quiet test, not given its own prompt; `skipWaiting` / `clientsClaim` stay `false` in `vite.config.ts`; a toast that can be shown and hidden in quick succession needs a fresh id per showing and the hide repeated (sonner adds a toast on a timer, so an early dismiss is lost). **A `document` listener that runs before React must not update a store React reads in the same tick**: the module's capture-phase `input` listener did, React redrew the Settings fields before it had read the keystroke, and the first character typed was lost (caught by `no-blank-reloads.mjs`; the notice is now sent from a `setTimeout`). The deploy box (Publish pending / In sync) is admin-only. **Testing**: [`scripts/mobile-harness/app-update.mjs`](scripts/mobile-harness/app-update.mjs) — part 1 on the dev server with a faked `/version.json` and a fake clock; part 2 builds the app twice and runs real service workers. After a service worker changes hands, Playwright stalls on any navigation while requests are intercepted (old code and new alike), so part 2 uses one browser per case and never navigates after an update. Unit tests: `src/utils/__tests__/appUpdate.test.ts`. Not checked on a real phone or the installed home-screen app at ship time. **A screen's code file that fails to load is part of this (added Dec 17 2026, from a real report).** Once a newer build is published the old build's files are gone from the server (it answers 404), so a page still running the old build fails the first time it opens a screen it had not loaded yet: an iPhone shows "Importing a module script failed." The shared error boundary's Try Again only resets React state, and a failed `lazy()` import stays failed, so that button could never fix it. Now [`recoverFromMissingFile()`](src/utils/appUpdate.ts) is the one place that deals with it: by itself it loads the page again once (not over typed text, not with no signal, not twice within 30 seconds, and it never clears saved files); the error boundary shows [`MissingFileScreen`](src/components/MissingFileScreen.tsx) for these errors (`isMissingCodeFileError`), whose Reload button takes the same path as Update. Rules: do not gate the recovery on "a new version is known" (the first build of this did, and the failure arrives before the version check more often than not); do not put a Try Again that only resets state in front of a failed code file; a new error boundary gets this for free only if it is the shared `ErrorBoundary`. A phone still running a build from before this change shows the old dead screen once more after a publish: closing the app fully and reopening it is the way out.

100. **The page has a start guard: a main file that does not arrive must never leave a blank white screen (Dec 28 2026)** — Chris: after a publish, the iPhone app "just turns white screen, like it's not resetting it". Until the app's main file has run, none of the app's code exists: no error boundary, no update check, no Reload button (everything in Gotcha #99 lives inside that file). `index.html` was an empty `<div id="root">` and one script tag, so a main file that failed to load was a white page that only closing the app could clear. Reproduced with two real builds and real service workers: the phone's saved page is the old one, its main file is gone from the phone and from the server (the server answers 404 for an old build's files the moment a new one is published) → blank, and blank again on the next open. **Not reproduced: how an iPhone gets into that state.** Chromium keeps the old files in its ordinary cache and orders the hand-over so that it does not; no iPhone was available. The likely route is the new service worker taking over (it deletes the old build's saved files as it does) between the old page being handed out and that page asking for its files. **The guard** is a small inline script in the BODY of `index.html` (Lovable's Publish dialog rewrites the head only, Gotcha #31), plus a `#boot` element beside `#root`. It needs no file of its own. It stands down the moment `#root` gets its first child. Before that: "Opening" fades in after 1.5 seconds; when the main script (or a file it cannot start without) fails to load it first asks the server for `/version.json`; if the server answers, it drops the saved copy of the page, unregisters the service worker and loads the page again, **once** (`sessionStorage['rcg-start-guard-reloaded']`, 60 seconds); if not, or the second time, or when nothing is drawn after 12 seconds, it shows a plain screen with a 48px **Reload** button (that tap clears all saved files, like the from-scratch path in `appUpdate.ts`, again only if the server answers; with no answer it is a plain reload). **Nothing saved on the phone is removed unless the server answers at that moment**: with no signal the saved copy is the only way the app opens at all. What it did is written to `localStorage['rcg-app-start-problem']`; `appUpdate.ts` reads it (`parseStartProblem`, state `startProblem`) and Settings → App Updates shows it for two weeks ("Last trouble opening the app: …"). **Rules**: keep the guard inline and in the body, above the app's script tag; never make it import or fetch anything; never put anything into `#root` from `index.html` (the guard and the tests read "has the app drawn" from `#root` having a child); it acts only before the first draw, everything after that belongs to `appUpdate.ts` (Gotcha #99's "one owner" rule stands, this is the one piece that cannot live in a file that may not arrive); it never reloads by itself twice in a row, and never removes a saved file without an answer from the server; the two storage key names are shared with `appUpdate.ts` and must match; its screen stays below z-index 99999 so the dev server's own error overlay is on top. **What it cannot fix**: a load where the page itself never arrives (pure white, no "Opening" after two seconds). That is now a different, recognisable picture; if it is ever reported, the next lever is in the hand-over (reload only once the new worker reports `activated`). **When someone reports a white screen**: ask whether "Opening" or a Reload screen appeared, and read the line on Settings → App Updates. Check: `scripts/mobile-harness/start-guard.mjs` (part 1 dev server, part 2 `UPDATE_BUILDS=a,b` with real service workers; against builds made before this change part 2 shows the blank screen); unit tests in `src/utils/__tests__/appUpdate.test.ts`. Not checked on a real iPhone.

101. **The loading symbol asks for nothing: the RCG cube is drawn in the page (Jan 2 2027)** — Chris, after the update work: reopening the app while signed in "just shows the circle, but I don't see the logo in the middle." [`BrandedLoader`](src/components/ui/branded-loader.tsx) drew its ring at once but its logo only after two things had finished: the branding row read from Supabase (queued behind sign-in start-up) and a 149 KB picture downloaded from storage. On reopening the app both finish about when the loading is over, so the ring turned with nothing in it. Since Gotcha #93 the start-up loader stays up until the roles are known, which is why it was noticed now. Its fallback picture was also a different logo (a 2 MB horizontal one). **Now**: the cube is [`RcgCubeMark`](src/components/ui/rcg-cube-mark.tsx), an inline SVG with no file and no request, so the symbol is complete on its first frame. The art is the approved vector kit's own path data (RCG Operations › Brand › Sponsor Kit, approved Sept 28 2026: `rcg-cube-fullcolor` for light backgrounds, `rcg-cube-fullcolor-reverse` for dark). Brand Mark Standards, as they apply here: navy `#1B2B43` on the R and G faces on light, white on dark; orange `#EF8207` on the C face only; never stretched, recoloured, rotated, outlined or shadowed (the ring turns, the cube never does); never under 24px tall; a quarter of its height clear on every side. The three sizes live in [`loader-sizes.ts`](src/components/ui/loader-sizes.ts) as plain numbers (ring box / ring line / cube height: sm 40 / 2 / 24, md 56 / 3 / 32, lg 80 / 4 / 44) so those two rules are unit-tested. `surface="dark"` gives the white cube with an orange ring for a navy or black surface; no screen uses it yet (the app is light-only: nothing turns the `.dark` class on). **One loader**: `BrandedLoader` is for anything that stands in for content while it loads (a page, a tab, a card, a list, a table body, the body of a dialog or sheet). 34 files that used a bare spinner or the plain word "Loading..." for that were moved to it, and the unused `loading-spinner.tsx` is deleted. **Left alone on purpose**: a `Loader2` inside a button or an input while it works, pull-to-refresh and refresh-icon spins, overlays on a photo tile, 16px progress marks inside a line of text, and one-word placeholders inside a small control or sub-list (selector boxes, the contacts card, media comments). A cube cannot be shown under 24px, so those stay as they are. **The start screen is the same symbol**: the `#boot` block in `index.html` (Gotcha #100) carries the "lg" loader written out by hand (80px ring, 44px cube, same colours), because no app code exists yet at that point. The ring turns on "Opening" and "Still opening" and is hidden on the "did not open" and error screens, where nothing is loading; the cube stays. `AppLayout`'s first loader is centred on the screen (`min-h-[100dvh]`) so the start screen and the first loader sit on the same spot (measured: 0.00px across, 0.09px down, phone and desktop). **Rules**: never put a request, an effect or an `<img>` back into the loader or the mark; never swap the mark for a picture file, and never use the files in `src/assets/branding/` (they predate the kit and nothing references them); change the start screen and `LOADER_SIZES.lg` together or not at all ([`loadingSymbol.test.ts`](src/utils/__tests__/loadingSymbol.test.ts) compares the paths, colours and sizes in `index.html` with the component and fails when they drift); the start-screen mark stays inline, with no file of its own (Gotcha #100); a new loading state uses `BrandedLoader`, not a new spinner. **Not changed**: the header and sidebar icon still come from `company_branding_settings.logo_icon_url`, a picture uploaded in Feb 2026, before the kit; it is the same cube but an older file, and it can be replaced in Settings → Company Branding. **Checks**: `loadingSymbol.test.ts` (11 tests); `scripts/mobile-harness/start-guard.mjs` (part 1 now also checks the cube and the ring on each start screen; part 2 with two real builds); a sweep of 15 screens with their data held back showed the cube loader on every one. Not checked on a real iPhone.

---

## Outstanding Audit Items (Apr 2026)

Issues identified during codebase audit, validated, and prioritized for future work.

### Resolved (Apr 2026 Cleanup)

| Issue | Resolution |
|-------|-----------|
| **Receipt pre-fill from the photo — amount / vendor / date (PRs [#214](https://github.com/Cradcliff187/profitbuild-dash/pull/214) / [#215](https://github.com/Cradcliff187/profitbuild-dash/pull/215) / [#216](https://github.com/Cradcliff187/profitbuild-dash/pull/216), Oct 27 2026)** | Shipped behind `receipt_scan` (ON for Tom Finn) — Rule 41, closeout in [docs/RECEIPT_SCAN_PLAN.md](docs/RECEIPT_SCAN_PLAN.md). `scan-receipt` v4 live (OpenAI `gpt-4o`, or Claude when `ANTHROPIC_API_KEY` is set). Live validation same day: first scans failed only on an **exhausted OpenAI balance** (429 `insufficient_quota` — now surfaced as `credits_exhausted` with honest chip copy); after credits were restored the Northern Tool receipt read vendor + $124.29 correctly but gpt-4o returned **2023** for a printed 2026 — fixed in v4 by anchoring the prompt to today's date plus a server-side year repair. Same session also shipped scroll-to-top on every route (Gotcha #80) and converted the last real-SQL migration file to a placeholder (it had been breaking every Supabase preview branch). **Open, not code**: Publish #215's frontend in Lovable; one rescan to confirm the date; weekly accuracy SQL before flipping the flag globally. |
| **Header-level discount on estimates / quotes / change orders — internal margin concession with customer PDFs unchanged (PR [#97](https://github.com/Cradcliff187/profitbuild-dash/pull/97), May 20, 2026)** | Shipped — see Architectural Rule 26. Six additive migrations applied to production: `discount_type` (`'percent'` \| `'fixed'`) / `discount_value` / `discount_amount` columns on all three tables; two SECURITY DEFINER recompute functions (`compute_estimate_totals_for_id`, `compute_quote_totals_for_id`); AFTER triggers on both `*_line_items` and the parent table so the math stays in Postgres per Rule 1; `sync_change_order_totals` extended to flow discount to `client_amount`/`margin_impact` while leaving cost untouched. Shared [`DiscountInput`](src/components/forms/DiscountInput.tsx) component wired into `EstimateForm`, `QuoteForm`, `ChangeOrderForm`. Read surfaces (`EstimateSummaryCard`, `QuoteViewHero`, `ProjectEstimatesView`) recompute internal margin/profit/contingency from the discounted subtotal. Customer-facing PDF templates unchanged — line items render full price, the Total already reflects discount via the trigger. 20 sandbox scenarios + production smoke test on SYS-TEST passed. **Deferred**: AIA SOV generation (`generate_sov_from_estimate`, `add_change_order_to_sov`) still uses pre-discount line totals; zero affected projects today but flagged in `docs/DISCOUNT_FEATURE_PLAN.md` for a future UX decision (scale lines / inject discount line / block the combo). |
| **Accepted-quote FKs silently orphaned by estimate versioning (PR [#97](https://github.com/Cradcliff187/profitbuild-dash/pull/97), May 20, 2026)** | Fixed at the root + repaired existing data. See Architectural Rule 27 + Gotcha #57. **Root cause**: `create_estimate_version()` RPC copied line items to the new version but did NOT update `quote_line_items.estimate_line_item_id` references, so accepted quotes stayed pointing at the now-superseded source-version line. Cost-tracking and `actual_cost` rollups lost the quoted commitment with no error. **Fix**: RPC now does an iterative `FOR` loop over source lines ordered by `(sort_order, id)`, INSERT + capture new id + UPDATE quote_line_items referencing the old id in lockstep. Discount carry-forward (`discount_type`, `discount_value`) added to the new-version INSERT in the same migration. **Data repair**: one-shot migration repaired 4 of 5 existing orphans (225-012 ×3: Lights / Paint / Casework; 225-037 ×1: A&B Flooring). The 5th (225-037 / PPD Painting / Paint) is unrepairable code-side because Paint was dropped from v2 — flagged for manual UI resolution. End-to-end test on SYS-TEST sandbox confirmed the new flow. **Companion data hygiene** flagged for PM: 225-037 now has both A&B Flooring AND Grey Street Company accepted on v2's Flooring line ($19,672 quoted on a $10,688 estimate) — needs manual reject of one quote. The double-accept is a side effect of the repair, not a code bug; per Gotcha #57 we deliberately do NOT enforce one-accepted-quote-per-line at the DB layer because legitimate cross-version convergence breaks that invariant. |
| **No way to fix the file name, type, or description of a `project_documents` row — bulk-imported Drive docs were stuck with names like `Migrated from Drive: 1za1Ck…` and a catch-all `Other` type (PR [#92](https://github.com/Cradcliff187/profitbuild-dash/pull/92), May 19 2026)** | Fixed — new [`DocumentDetailsSheet`](src/components/documents/DocumentDetailsSheet.tsx) right-side slide-out (Sheet pattern from `ExpenseAllocationSheet`: header / scroll body / sticky footer). Shows read-only metadata (size, uploaded date, version, mime) plus three editable fields: file name (`<Input>`), document type (`<Select>` over `DOCUMENT_TYPE_LABELS`), description (`<Textarea>`). Save fires a direct `supabase.from('project_documents').update(...).eq('id', ...)` then invalidates three query keys to cover all surfaces without a reload: `["project-documents", projectId]` (prefix-matches the per-tab keys in `ProjectDocumentsTable`), `["field-documents", projectId]`, and `["project-docs-count", projectId]` (Rule 19 fanout). Surfaces: a new **"Edit details"** entry in the row action menu of [`ProjectDocumentsTable`](src/components/ProjectDocumentsTable.tsx) (covers the All / Drawings / Permits / Licenses tabs) and a pencil button on each card in [`FieldDocumentsList`](src/components/schedule/FieldDocumentsList.tsx). Both gated to `isAdmin \|\| isManager` via `useRoles()` — field workers see no edit affordance anywhere. **Backend**: zero DB changes; editing is a pure metadata `UPDATE` (`file_name` / `document_type` / `description` / `updated_at`), Storage and `file_url` untouched. The existing "Authenticated users can manage documents" RLS policy already permits `UPDATE` (same policy the working Delete action depends on); the admin/manager restriction is a client-side UX gate, consistent with how the rest of the app gates non-destructive admin actions. **Out of scope**: `QuoteDocumentsCard` lists vendor quote PDFs (`quotes.attachment_url`) and generated contracts (`contracts` table) — those are different tables, not `project_documents`, so the sheet does not apply. **Side cleanup**: `FieldDocumentsList`'s local `FieldDocument` interface was redundant (the underlying `select('*')` returns the full row) — deleted and the file now uses `ProjectDocument` directly, which also makes the new sheet's typed prop a clean handoff. |
| **Saving a new estimate failed with `column "rate" of relation "estimate_line_items" does not exist` (PR [#89](https://github.com/Cradcliff187/profitbuild-dash/pull/89), May 19 2026)** | Fixed — the `create_estimate_version` RPC's line-item copy block still referenced a `rate` column that had been renamed to `price_per_unit` in an earlier migration. `EstimateForm.tsx` calls this RPC whenever you save a new estimate for a project that **already has at least one estimate** (line ~882) — projects with no prior estimate go through a direct `.insert()` that already used `price_per_unit`, which is why first estimates saved fine and second+ estimates failed. Fix: swapped `rate` → `price_per_unit` in both the column list and SELECT of the RPC's `INSERT INTO estimate_line_items ... SELECT ... FROM estimate_line_items` block. Applied directly to production via migration `20260519184204_fix_create_estimate_version_rate_column`; placeholder file committed. **No frontend change** — the fix was live the moment the migration applied. **Lesson**: when a column is renamed, grep `SECURITY DEFINER` function bodies (`SELECT pg_get_functiondef(...)`) for the old name — table/trigger column references get caught by migrations, but hand-written RPC bodies silently rot. |
| **P0 login loop reactivated for ALL users (admin + field worker) after recent updates shipped (PR [#79](https://github.com/Cradcliff187/profitbuild-dash/pull/79), May 12 2026)** | Fixed — see new Gotchas #55 (per-role landing-page gap) and #56 (client clock skew vs supabase-js's 90 s expiry margin). Two compounding causes: (1) `MobileTimeTracker` on the field-worker post-login landing `/time-tracker` still had two `postgres_changes` realtime channels + a mount-time `supabase.auth.getUser()` — PR #67 missed it because it only covered the admin landing `/`; (2) **Root cause was the affected user's Windows clock running 3587 seconds (~59 min) fast.** GoTrue's JWT_EXP is correctly 3600 s, but supabase-js computes `hasExpired = (expires_at * 1000 - Date.now()) < 90000ms` using the client's `Date.now()` — when the client clock is ~1h fast, every fresh token reads as "13 s from expiry", triggering an infinite refresh loop. Diagnostic: `w32tm /stripchart /computer:time.windows.com /samples:1 /dataonly` returned `-3586.85s` offset on the affected machine. **Fix shape**: (a) affected user runs Windows → Settings → Date & time → Sync now (root cause); (b) client-side `_callRefreshToken` rate-limit in `client.ts` ships regardless as defense-in-depth for any future clock-skew on any machine; (c) MobileTimeTracker realtime/getUser removed mirrors PR #67. Verified end-to-end: pre-fix 1 password + 32 refreshes per login; post-PR-#79 (clock still fast) 1 password + 1 refresh; post-PR-#79 + clock synced 1 password + 0 refreshes (the cleanest possible state). Audit log: 15 logins → 259 refreshes (17×) collapsed to clean. **Important diagnostic precedent**: when login-loop reports come in, run a clock-skew check on the user's machine BEFORE diving into code — it's the single most common root cause and the cheapest to verify. |
| **P0 login loop ALSO had a second cause: AuthContext.signIn race triggering spurious SIGNED_OUT (PR [#69](https://github.com/Cradcliff187/profitbuild-dash/pull/69), May 8 2026)** | Fixed — see new Gotcha #54 for the full diagnosis. After PRs #66/#67 were published the refresh-token cascade went silent, but Chris reported the loop was still happening on rcgwork.com. Auth log showed 5 successful `login` events for chris@radcliffcg.com in 2 minutes with ZERO `token_revoked` events — the backend was accepting the credentials, the client was bouncing him. Root cause: `AuthContext.signIn` called `supabase.auth.getUser()` after `signInWithPassword` to look up `must_change_password`. That second round-trip races the just-saved session and on a slow miss surfaces as `AuthSessionMissingError`, which makes supabase-js call `_removeSession()` (broadcasts `SIGNED_OUT`) → AuthContext clears user → AppLayout redirects to /auth. **Fix**: use `data.user` from `signInWithPassword`'s response directly. Also added a 1.5s debounce on AppLayout's redirect-to-/auth as belt-and-suspenders for any other spurious SIGNED_OUT trigger. Verified locally: clean login, 0 `/auth/v1/user` GETs, 0 `/token?grant_type=refresh_token` POSTs, stable on `/` for 30+ seconds. **Lesson on incident wrap-up**: when an incident has multiple contributing causes, fixing the loud one can make the quiet one look like a regression — verify the FULL flow end-to-end before declaring resolved. Companion to the previous Resolved entry. |
| **P0 admin login loop persisting after PRs #64/#65/#66 — refresh-token cascade still hammered /token immediately on login (PR [#67](https://github.com/Cradcliff187/profitbuild-dash/pull/67), May 8 2026)** | Fixed — see new Gotcha #53 for the full diagnosis. PR #66 disabled `autoRefreshToken` (background timer + `_recoverAndRefresh`), but every realtime `channel.subscribe()` on the post-login path internally called `supabase.auth.getSession()` → `__loadSession` → `_callRefreshToken` if the token was inside the 30-second expiry-margin OR if many channels subscribed in parallel. Disabled the three remaining post-login realtime subscriptions: `useUnreadMentions` (NotificationBell), `Dashboard.tsx` `dashboard-time-entries`, `ActivityFeedList.tsx` `activity-feed-updates`. Combined with PR #65 (usePendingCounts) and PR #66 (autoRefreshToken=false), the post-login critical path now has ZERO realtime subscriptions. Verified locally: 1 `grant_type=password` POST on login, 0 `grant_type=refresh_token` POSTs, no bounce in 24-second monitor window. **Important coda**: production was running the broken `autoRefreshToken: true` build (`2026.05.07 build 184439`, buildTime 2026-05-07T18:44:57Z) for ~17 hours after PR #66 merged, because Lovable does not auto-publish (per docs/WORKFLOW.md). The lesson: merging is not deploying; always confirm `/version.json` `buildTime` is after the fix commit before declaring an incident closed. |
| **Mouse-wheel scrolling broken in cmdk popovers nested inside Radix Sheet/Dialog (PR [#49](https://github.com/Cradcliff187/profitbuild-dash/pull/49), May 2026)** | Fixed — see Gotcha #48 for the diagnosis. Two-part fix: (1) [`src/components/ui/command.tsx`](src/components/ui/command.tsx) `CommandList` now stops wheel-event propagation so Radix Dialog/Sheet's document-level body-scroll-lock handler can't call `preventDefault()` on it; (2) swept 12 files / 18 instances that put `overflow-auto` directly on `<CommandGroup>` (the documented shadcn anti-pattern) to use the proper `<CommandList>` wrapper instead — `BidFilters`, `ExpenseBulkActions`, `EstimateSearchFilters` (×2), `ExpensesList` (×2), `WorkOrderFilters`, `ProjectSelector`, `ProjectSelectorNew`, `QuoteFilters` (×2), `ProjectFilters`, `ReceiptSearchFilters` (×2), `RevenuesList` (×2), `TimeEntrySearchFilters` (×2). Live-verified in Edit Expense dropdown: `dispatchEvent(WheelEvent)` returns `true` (default-allowed) where it returned `false` before. |
| **ExpenseForm project dropdown lacked search and was sorted by `created_at` (PR [#48](https://github.com/Cradcliff187/profitbuild-dash/pull/48), May 2026)** | Fixed — replaced the plain `<Select>` in [ExpenseForm.tsx](src/components/ExpenseForm.tsx:276) with [`ProjectSelectorNew`](src/components/ProjectSelectorNew.tsx), the cmdk-based searchable picker already used by `ReassignExpenseProjectDialog`, `TimesheetGridView`, `RevenueBulkActions`, and `FieldMedia`. Native `<Select>` had no search and was ordered by `created_at desc` — overhead projects (00X-XXX) were scattered through 225-XXX construction rows. New picker matches both `project_number` and `project_name` in search and sorts descending numeric via `localeCompare(..., {numeric:true})`. Also tightened the row layout across all 5 callers of `ProjectSelectorNew`: was two-line `{project_name}` (bold) + `{client_name}` (muted), now single-line `{project_number} - {project_name}` — denser, and `project_number` is the canonical identifier app-wide (especially for overhead like `002-GA`/`005-MEAL` where `client_name` was empty anyway). Added optional `disabled` prop so the existing `is_split` lock + tooltip in `ExpenseForm` carries over unchanged (Rule 6a category lock also preserved — `field.onChange(project.id)` still drives `watchedProjectId`). |
| **CSV-imported expenses categorized as "other" despite known payee type (PR [#46](https://github.com/Cradcliff187/profitbuild-dash/pull/46), May 2026)** | Fixed — `enhancedTransactionImporter.ts`'s `partialPayees` projection was dropping `payee_type` at projection time, so the importer's matched payee carried no type signal downstream. When the QB account string wasn't in `ACCOUNT_CATEGORY_MAP` and the description had no trigger keyword (typical for QB exports with generic accounts like "Job Expenses"), every row fell to `OTHER` even when the matched payee was a known subcontractor or material supplier. Added `payee_type` to the projection + a `PAYEE_TYPE_TO_CATEGORY` fallback step that runs after Rule 6a's project-default override (precedence: QB account > project default > payee-type fallback > OTHER). New CLAUDE.md Architectural Rule 6b documents the precedence chain and why this lives only in the importer (not `ExpenseForm` or as a DB trigger — would silently override user intent on manual entry). DB backfill applied via MCP: 104 historical rows recategorized (54 → `subcontractors`, 50 → `materials`); re-audit returns 0 remaining miscategorized rows. See also Gotcha #47 for the data-loss-at-projection class. |
| **Mobile Media tab had three competing affordances + the filter row clipped "Videos (N)" past 1-digit counts (PR #38, May 2026)** | Fixed — gated `<BidMediaBulkUpload>` behind `!isMobile` in [BranchBidDetail.tsx](src/pages/BranchBidDetail.tsx) so the visible "Upload Files" card stays as the desktop affordance only (mobile users get bulk via the bottom bar's Attach, which already accepts `multiple`). Gated the grid/list view toggle in [BidMediaGallery](src/components/BidMediaGallery.tsx) behind `!isMobile` and locked mobile to grid view (Google Photos / Apple Photos pattern). Removing the toggle frees ~80px of horizontal space on the filter row so the pills no longer clip. Net effect: mobile Media tab = single section header + filter pills + grid; one visible action surface (the bottom bar). See Rule 22 "Mobile Media tab is single-affordance." |
| **Lead Details mobile bottom bar floated mid-screen instead of pinning to viewport (PR #37, May 2026)** | Fixed — `BidQuickActionBar` was rendered inside `MobilePageWrapper`; iOS Safari then anchored its `position: fixed bottom-0` to the wrapper, not the viewport. Wrapped the page return in `<>...</>` and moved the bar outside the wrapper as a sibling, mirroring `ProjectDetailView`'s mounting pattern. See Gotcha #41. |
| **Lead Details media filter pills + file metadata overflowed on narrow viewports (PR #37)** | Fixed in `BidMediaGallery.tsx` + `BidDocumentUpload.tsx` + `BranchBidDetail.tsx` — All/Photos/Videos pills now stack above the grid/list toggle on mobile (`flex-col gap-2 sm:flex-row sm:justify-between`); list-row metadata uses `flex-wrap + gap-x-3 + gap-y-1 + whitespace-nowrap + shrink-0` so dates no longer split into 3 lines; mobile tab strip hardened with `whitespace-nowrap + min-w-0 + shrink-0` so larger badge counts don't clip the labels. |
| **Excessive notifications during photo/video capture on `/leads/:id/capture` (PR #37)** | Fixed across `BidPhotoCapture.tsx`, `BidVideoCapture.tsx`, `useCaptionFlow.ts`, `useBidMediaUpload.ts`, `BidQuickActionBar.tsx` — removed: GPS-success toast (info already on screen as a green pin), the 3-second auto-prompt sheet (redundant with preview-screen Caption buttons + blocked the next action for 5s), and duplicate hook-level success/error toasts. A single Camera capture now fires a single info→success pair with no blocking modal — same shape as `FieldQuickActionBar`. See Gotcha #42 for the new toast-ownership contract. |
| 21 dead components (zero imports) | Deleted — 5,044 lines removed. KPI `whereUsed` strings cleaned up. |
| 76 console errors on page load | Fixed — auth guards added to branding/QB flag fetches; RoleContext double-log removed. Now 0 errors. |
| 13 stale docs (Nov 2024 – Jan 2026) | Archived to `docs/_archived/` |
| Stale CURSOR_TASK_email_tracking.md | Deleted (feature was already implemented) |
| Doc count discrepancies across CLAUDE.md, README.md | All counts corrected to match actual codebase |
| Broken PRODUCT_OVERVIEW.md link in README | Fixed path (was `docs/PRODUCT_OVERVIEW.md`, now `PRODUCT_OVERVIEW.md`) |
| DEV_CLEAN_RELOAD.md wrong port | Fixed (5173 → 8080) |
| Phantom feature flags in FEATURE_FLAGS_STATUS.md | Removed `scheduleWarnings`/`scheduleDependencies`; added `aiaBilling` |
| `.serena/` not gitignored | Added to `.gitignore` |
| Untracked migration placeholder | Committed to keep file count in sync with DB |
| Deprecated margin field fallbacks | Backfilled 2 rows, removed all `?? current_margin` (7 locations) and `?? projected_margin` (20 locations) fallbacks. Deleted `margin.ts` (zero imports). Code now uses only `actual_margin` and `adjusted_est_margin`. |
| Non-null assertion in `useScheduleOfValues.ts` | Replaced `sovQuery.data!.id` with `sovQuery.data?.id ?? ""` |
| `.cursorrules` consolidation | Replaced 274-line duplicate with slim pointer to `CLAUDE.md` + Cursor-specific MCP tool names |
| 23 `as any` type casts removed | Extended `EnrichedLineItem`/`QuoteLineItem` interfaces, added return types, narrowed props. Count: 109 → 86. |
| App version showing `v0.0.0` | Fixed — Changed from `VITE_APP_VERSION` to `__APP_VERSION__` define in `vite.config.ts`. Lovable's build env was overriding `VITE_*` vars. |
| Hours terminology inconsistent ("Net Hours", "Total Hours", "Worked Hours") | Standardized to "Paid Hours" and "Gross Hours" everywhere — 24 files across UI, KPI definitions, AI context, few-shot examples, report builder, and DB view. Renamed `weekly_labor_hours.total_hours` → `paid_hours` via migration. Few-shot SQL examples updated to use pre-computed columns. |
| `ProjectNotesTimeline` monolith (1,169 lines, 4 duplicated rendering modes) | Decomposed into `useProjectNotes` hook + `NoteCard` + `NoteInput` + `NoteLightbox` + `VoiceNoteButton`. Shell reduced to ~250 lines. |
| Field workers had no access to project media or documents | Added `FieldMediaGallery` and `FieldDocumentsList` in tab-based field schedule layout. |
| No voice note input for project notes | Ported `useAudioRecording` + `useAudioTranscription` from bid notes into `VoiceNoteButton` component. Available in both NoteInput and FieldQuickActionBar. |
| Time entry form had no notes field | Added `NotesField` to `ManualTimeEntryForm`, stored in `expenses.description`. Notes column added to admin table + mobile card view. |
| Task cards had accidental-completion risk (small checkbox) | Replaced checkbox with expandable card interaction: tap to expand → "Mark Complete" button + "What happened?" note input + photo capture. |
| No way to tag/mention team members in project notes | Built `MentionTextarea` with @autocomplete, `note_mentions` + `user_notifications` tables, `NotificationBell` in header, `Mentions` page, sidebar badge. |
| No in-app notification system | Created generic `user_notifications` table with realtime, `useUnreadMentions` hook with TanStack Query shared key + optimistic updates. |
| KPI guide drift: `budget_utilization_percent` formula wrong | Corrected in `project-kpis.ts` — view uses `/adjusted_est_costs`, not `/contracted_amount`. Regen via `sync:edge-kpis`. |
| KPI guide drift: `actual_margin_percent` marked `source: 'frontend'` | Fixed — it's a view column. Updated to `source: 'view'` + correct field path. |
| KPI guide drift: quick-reference filter included deprecated `current_margin` | Swapped for `adjusted_est_margin` in `ai-context-generator.ts:286`. |
| `marginValidation.ts` type/logic mismatch (param said `projected_margin`, code read `adjusted_est_margin`) | Renamed param type field + updated warning message. |
| All Expenses search dropped rows past 1,000 | Fixed (Apr 16, 2026) — new `public.expenses_search` view + `useExpensesQuery` hook with `useInfiniteQuery` + `count: 'exact'` pagination. Primary bug: project 225-078 search `078` was showing 5 rows/$870 instead of 8 rows/$3,604. |
| Cost Tracking tab per-project (via `useLineItemControl`) would hit the same 1,000-row cap | Fixed (Apr 16, 2026) — added `.eq('project_id', projectId)` server-side filter. Previously fetched all and filtered client-side. |
| Dead code: `Projects.tsx` fetched all expenses into state but never read it | Deleted (Apr 16, 2026) — 18 lines removed, unused `Expense` + `parseDateOnly` imports cleaned up. |
| No indicator on `/expenses` for expenses awaiting approval | Added (Apr 16, 2026) — orange count badge on "All Expenses" tab (`useUnapprovedExpensesCount` hook, same `bg-orange-500` pattern as "Time Approvals 20" sidebar badge). |
| Dense 12-column Cost Tracking table was the default front door; PMs had to mentally aggregate categories | Added (Apr 16, 2026) — Buckets tab as new default view with category rollups, collapsible line items, cushion-aware labor header. See Architectural Rule 13. |
| Mobile capture affordances fragmented across per-page Camera/Video FABs + per-card inline inputs | Replaced (Apr 16, 2026) — single global `FieldQuickActionBar` (Note / Camera / Attach) rendered once in `ProjectDetailView` on mobile. Voice-in-composer pattern. See Architectural Rule 14. |
| `FieldQuickActionBar` had 3 buttons (Note/Photo/Voice) diverging from industry convention | Refactored (Apr 16, 2026) — now Note/Camera/Attach matching Slack/WhatsApp/Linear. Voice transcription folded into the Note composer (mic inside textarea). |
| AI Report Assistant redeploy pending (KPI-guide corrections in source but Lovable doesn't auto-deploy) | Deployed (Apr 16, 2026) — `ai-report-assistant` v70 → v71 via `npx supabase functions deploy`. Live KPI guide now resolves `budget_utilization_percent` + `actual_margin_percent` correctly. |
| Overview "Budget Status" card duplicated Buckets TOTAL row | Fixed (Apr 16, 2026) — stripped metric block from `ProjectOperationalDashboard.tsx`, renamed card to "Contingency" (now gated on `contingency_amount > 0`), added "View Cost Tracking" CTA to `/control`. Deleted dead `calculateBudgetStatus` function + `BudgetStatus` type from `projectDashboard.ts`. |
| `reporting.internal_labor_hours_by_project` view excluded split labor | Fixed (Apr 16, 2026) — added `split_labor_totals` CTE that prorates parent-expense hours by `split_percentage` (with `split_amount / parent.amount` fallback for NULL percentage), updated `has_labor` CTE to surface split-only projects, final SELECT sums direct + split. Validated: 225-022 now 14.21 hrs / $480 (was 8.5 / $280), 225-021 now surfaces at 2.79 hrs / $97.50 (was invisible), 225-078 unchanged (29 hrs / $940). Global labor reconciliation diff = $0.00. |
| `projects.contingency_amount` never synced from estimates (all 103 construction projects NULL despite 7 approved estimates having contingency) | Fixed (Apr 16, 2026) — extended `update_contingency_remaining()` to sync `contingency_amount` when the triggering row is `approved + is_current_version` (guard prevents draft/superseded edits from overwriting), added parallel trigger on `change_orders` so CO approval refreshes `contingency_remaining`, backfilled 7 existing projects. Architecturally aligned with Rule 1 (DB-first financials). Validated: Contingency card now renders on real projects — 225-005 shows $89,161.95 of $89,161.95 (intact), 225-007 shows $0.00 of $3,250.00 (fully consumed by CO billing). |
| `BulkExpenseAllocationSheet` unbounded `from('expenses')` fetch (Gotcha #23: silently dropped candidates past row 1,000) | Fixed (Apr 16, 2026) — added server-side filters to the admin bulk-allocation modal's candidate query: `.eq('is_split', false)` (split parents are never correlatable per `canCorrelateExpense`), `.order('expense_date', { ascending: false })` (predictable ordering if the cap is ever hit), and `.range(0, 9999)` (raises PostgREST's default 1,000 cap to 10,000, matching the `ExpenseDashboard` reference pattern). Correlations dedup kept client-side — pushing `.not('id', 'in', ...)` server-side risks URL-length limits at 500+ correlated UUIDs. Type-check clean; HMR hot-reload clean with zero console errors. [src/components/BulkExpenseAllocationSheet.tsx:60](src/components/BulkExpenseAllocationSheet.tsx:60). |
| Projects table status dropdown didn't open — user clicks navigated to project detail page instead | Fixed (Apr 16, 2026) — the `TableRow` has `onClick={() => handleViewDetails(project)}` ([src/components/ProjectsTableView.tsx:1387](src/components/ProjectsTableView.tsx:1387)). Cells for `checkbox` and `actions` already used `stopPropagation`, but the `status` cell didn't — so clicks on the Radix dropdown trigger bubbled to the row and navigated away before the menu could open. Extended the cell-level guard at [line 1414](src/components/ProjectsTableView.tsx:1414) to include `'status'`. Radix's open/close uses pointer events that don't block DOM bubbling — any cell containing an interactive child MUST stop propagation if the row has a click handler. User-reported symptom: "status isn't changing from the table." Live-verified: dropdown now opens cleanly, all 7 menu items render (including the disabled "Approved" + "Approve estimate first" link). |
| `MobileTimeTracker` project dropdown silently dropped projects past position 20 (active project count reached 24 on Apr 16 when 225-110 was created) | Fixed (Apr 16, 2026) — [src/components/time-tracker/MobileTimeTracker.tsx:362](src/components/time-tracker/MobileTimeTracker.tsx:362) had a hard-coded `.limit(20)` on the `status IN ('approved','in_progress') AND category = 'construction'` query. Bumped to `.range(0, 499)`. Four projects (225-096, 225-099, 225-100, 225-110 — all at positions 21-24 alphabetically) were invisible to field workers at time tracker. Same silent-data-loss class as Gotcha #23 but hard-coded rather than PostgREST-default. Live-verified: all 24 matching projects now render. |
| All Expenses bulk/row mutations didn't refresh the visible table until F5 | Fixed (Apr 18, 2026) — `ExpensesList` has a `refreshAll()` helper wired into all 6 mutation sites (bulk category/type/project, row delete, approve/reject, allocation, reassign, split). Helper calls both `onRefresh()` (parent state) and `expensesQuery.refetch()` (the `['expenses-search', filters]` TanStack cache used in global mode). Root cause documented as Gotcha #27. [src/components/ExpensesList.tsx:193](src/components/ExpensesList.tsx:193). |
| `useProjectData` not reactive to child-component mutations — users had to F5 after estimate approval, expense save, CO edit | Fixed (Apr 18, 2026) — migrated from raw `useState`/`useEffect` to `useQuery` keyed on `['project-data', projectId]` with `staleTime: 30s` and `refetchOnWindowFocus: true`. `loadProjectData()` is now a thin wrapper around `queryClient.invalidateQueries`. Return shape preserved byte-for-byte so all 13 consumers continue working unchanged. `handleSaveQuote` awaits invalidation before `navigate()`. TanStack's native query cancellation on queryKey change replaces the previous `currentProjectIdRef` race guard. Error/retry toast UX preserved via `useEffect`-gated firing. Root cause documented as Gotcha #27. [src/hooks/useProjectData.tsx](src/hooks/useProjectData.tsx). |
| Project-route audit: 7 route files checked for direct Supabase writes that skip `loadProjectData()` | Completed (Apr 18, 2026) — audit companion to the `useProjectData` TanStack migration. **6 of 7 clean**: `EstimateEditRoute`, `EstimateNewRoute`, `ProjectEditRoute`, `ProjectEstimatesRoute`, `ProjectExpensesRoute`, `QuoteEditRoute` all correctly wire their save/refresh callbacks through `loadProjectData()`. **1 gap fixed**: `QuoteViewRoute.handleDeleteContract` was refreshing only its local contract list after calling `contracts.delete()`. The DB trigger `contracts_delete_cascade` → `delete_related_project_documents()` removes a `project_documents` row, so `documentCount` in the hook was silently going stale. Added `loadProjectData?.()` after the local refresh. The other two mutation sites in that file (`QuoteStatusSelector.onStatusChange`, `ContractGenerationModal.onSuccess`) were already correct. [src/components/project-routes/QuoteViewRoute.tsx](src/components/project-routes/QuoteViewRoute.tsx). |
| `refreshAll()` was invalidating the expenses table cache but not the tab-badge count cache — row approve wrote to DB correctly but "All Expenses 330" badge stayed stale | Fixed (Apr 18, 2026 PM) — commit `87573a1`. Caught live during post-deploy UI verification. `refreshAll()` in `ExpensesList` was covering `onRefresh()` (parent) + `expensesQuery.refetch()` (`['expenses-search']` table) but missed `['expenses-unapproved-count']` — the key behind `useUnapprovedExpensesCount` that feeds the All Expenses tab badge with its own 30s staleTime. Added `queryClient.invalidateQueries({ queryKey: ['expenses-unapproved-count'] })` to `refreshAll` via new `useQueryClient` import. Verified end-to-end via UI (badge 330→329 without F5) and MCP (DB unapproved count matched UI). This is a recursive instance of Gotcha #27: the fix for Gotcha #27 had a Gotcha #27 inside it. Rule reinforced: grep ALL queryKey matches against a table before shipping direct-write code, not just the obvious one. [src/components/ExpensesList.tsx:193](src/components/ExpensesList.tsx:193). |
| No safe shadow project for verifying reactive UI flows without mutating real construction project data | Resolved (Apr 18, 2026 PM) — commit `da5a029`. Created `SYS-TEST` / "Sandbox (Test Project)" / category=`system` / ID `c63b4dea-4a69-448b-b27b-da7b41179a05`. Hidden from `/projects` list by default (category=system already excluded); Settings > Developer card has a Switch ("Show sandbox test project") that widens the list query to include it. Toggle backed by `src/utils/sandboxPreferences.ts` (localStorage, per-device). Preferred over Supabase preview branches for routine UI verification — avoids the `MIGRATIONS_FAILED` setup cost and auth-user seeding required by Gotcha #21. Project uses `sequence_number = 0` to bypass the `set_project_sequence_number` trigger's `split_part(..., '-', 2)::integer` cast that rejects non-numeric suffixes. Future sessions can seed it with estimates/quotes/contracts via MCP `execute_sql` if needed, or leave it empty. |
| Estimate/Quote edit form at `/projects/:id/estimates/:id/edit` was ~156 px narrower than at the top-level `/estimates/:id/edit` counterpart — nested route rendered inside `ProjectDetailView`'s 208 px secondary sidebar | Fixed (Apr 18, 2026 PM) — commit `61b1757`. Derived `effectiveCollapsed = forceCollapsed \|\| panelCollapsed` in `ProjectDetailView.tsx`, with `forceCollapsed` set by `useMatch` against the 4 edit/new routes (estimates edit + new, quotes edit + new). Sidebar auto-collapses to 56 px while on these routes, restores to user preference on exit — user's `localStorage.projectSidebarCollapsed` stays untouched so "restoration" is automatic, no save/restore plumbing. Cmd/Ctrl+B shortcut no-ops during force-collapse; hover/bottom toggle buttons hide. Verified live across all 4 routes + sandbox. |
| Redundant "Update Status" control on estimate edit view; view surface had static Badge (forcing users into edit mode just to flip status) | Fixed (Apr 18, 2026 PM) — commit `8f2ea0e`. Removed `EstimateStatusActions` secondary dropdown from `EstimateForm.tsx` (both mobile + desktop action bar sites) and deleted the now-orphan component file. Cleaned up the no-longer-referenced `status`/`setStatus` state in `EstimateForm`. Swapped the static `<Badge>` in `ProjectEstimatesView.tsx` for the existing `EstimateStatusSelector` pill-dropdown, mirroring `QuoteViewRoute`'s pattern with `QuoteStatusSelector`. Approval side-effects (`projects.contracted_amount` sync, project status revert on un-approve) inherited from the selector — no reimplementation. Status control now lives where status matters. Verified live on project 225-081 (read-only) — pill renders as clickable dropdown with chevron; edit page confirms no "Update Status" / Mark Rejected / Reopen copy remains. |
| Three parallel note-composer implementations drifting independently (`NoteInput` on Notes tab + `FieldQuickActionBar` inline sheet + `FieldTaskCard.TaskActions` per-task) — cramped layout, missing voice support on tasks, Photo/Video/File as 3 buttons, duplicate markup everywhere | Fixed (Apr 18, 2026 PM) — commits `0f3b865`, `8afef6e`, `396375a`, `ed0a836`. Built shared [`NoteComposer`](src/components/notes/NoteComposer.tsx) encapsulating textarea + mentions + voice + attach + submit with `'inline' \| 'sheet'` presentation and optional `taskName` context. Migrated `FieldQuickActionBar` Note button + `FieldTaskCard.TaskActions` (which auto-propagates to `PhaseTaskCard` via shared subcomponent). Added `hideComposer` prop to `ProjectNotesTimeline` so `FieldSchedule` Notes tab renders timeline-only — bottom bar is the sole note-entry affordance on mobile. Attach collapsed to single paperclip → labeled menu (Take Photo / Record Video / Upload File) with each option using its dedicated hook (combined `accept` filters were flaky on iOS Safari video capture). Net +417/−185 across 6 files. See CLAUDE.md Rule 15. Verified live: sheet opens from bar on 4 routes (overview/control/expenses/field-schedule), task-prefix format `**{taskName}:** {text}` preserved exactly in `project_notes` DB row. |
| Dead code: `unapproveEstimateSideEffects` in `src/utils/estimateApproval.ts` | Deleted (Apr 18, 2026 PM). Had zero callers after `EstimateStatusActions` deletion; its comment explicitly stated "kept here so EstimateStatusActions can share the logic." The same revert-approval logic lives inside `EstimateStatusSelector` (used by `QuoteViewRoute` pattern now extended to `ProjectEstimatesView`). If a shared util is wanted later, extract from the Selector — don't resurrect this. |
| `docs/API_REFERENCE.md` stale after EstimateStatusActions delete + NoteComposer add | Regenerated (Apr 18, 2026 PM) via `npx tsx scripts/generate-api-docs.ts`. The 227-component index now reflects current state. |
| Dead code: `NotesSheetTrigger.tsx` (zero callers after NoteComposer unification) | Deleted (Apr 18, 2026 late PM) — commit `05cd8ea`. 66 lines removed. Type-check clean. |
| Legacy `NoteInput` still live on desktop `ProjectNotesTimeline` (Rule 15 unification was mobile-only) | Fixed (Apr 18, 2026 late PM) — commit `ddde07a`. Migrated both render sites (inSheet branch + desktop `ResizablePanel`) to `<NoteComposer projectId={projectId} placeholder="Type note... @ to tag" />`. Deleted `NoteInput.tsx` entirely (218 lines). Stripped 12 state variables + 4 handler functions from `ProjectNotesTimeline` — parent went from 316→180 lines. Browser-verified at 1280×800: textarea + mic + paperclip menu + Send button render in the right-hand ResizablePanel, "Recent Notes" heading preserved. |
| **ExpenseDashboard + ExpenseExportModal eager fetch of up-to-10K rows (#3)** | Fixed (Apr 18, 2026 PM) — commits `60a7946`, `22f633c`, `8a419ef`. Two new `SECURITY INVOKER` RPCs applied via MCP: `get_expense_category_rollup(date, date, project_category)` returns 13 aggregate rows (category, total, count, project_count, allocated_count); `get_expense_dashboard_stats(project_category)` returns one row with total/this-month/unassigned/unallocated/split totals. New hook `useExpenseDashboardData` fires both RPCs + a `LIMIT 5` query against `expenses_search` for Recent Expenses. `ExpenseDashboard` drops the `expenses: Expense[]` prop and consumes the hook. `Expenses.tsx` drops the eager 1,288-row fetch; `fetchData` now only loads estimates. `ExpenseExportModal` self-fetches paginated chunks of 1,000 on open — fixes silent truncation (previously 1000/1288, now 1288/1288 verified live). `ExpensesList.refreshAll` extended to invalidate the 3 new dashboard query keys (Gotcha #27 fanout). Validated against raw aggregates: 0-diff rows, totals match exactly ($1,012,681.75 / 1,288 / $86,704.80 this month / $475,958.98 unallocated). Also corrected Gotcha #23's claim about `.range(0, 9999)` — see corrected entry. |
| **"Recategorize from Other bucket" quick action (#9)** | Fixed (Apr 18, 2026 PM) — commit `b91e30e`. New [RecategorizeOtherBucketSheet](src/components/cost-tracking/RecategorizeOtherBucketSheet.tsx): right-side sheet listing the N expenses sitting in a given bucket (scoped to `project_id` + source category + non-split), per-row checkboxes (all selected by default), target-category dropdown (13 options minus source), single `.update().in('id', selected)` on submit with invalidation fanout to `['other-bucket-expenses']` + all 3 `expense-dashboard-*` keys + `['expenses-search']`. `BucketEmptyState` gains optional `onRecategorize` prop; when `unmatchedSpend > 0` AND callback provided, renders "Recategorize these expenses" CTA below the amber warning. `CostBucketView` gates the callback to `project.category === 'construction'` — overhead projects stay copy-only because Rule 6a's trigger would silently rewrite their changes. Browser-verified on project 225-078 (real construction project): amber bucket shows "$2,664.00 sits here uncategorized...", CTA opens sheet with 2 rows ($798 + $1,866), "Move 2" button. Close/cancel works cleanly. |
| **`BulkExpenseAllocationSheet` silent truncation past 1,000 rows (proper paginated fix)** | Fixed (Apr 19, 2026) — commit `f2442c3`. The Apr 16 entry above (line 748) attempted `.range(0, 9999)` based on the false belief that client-side range overrides PostgREST's row cap; this project enforces `db-max-rows = 1000` server-side, so the modal was still silently capped. MCP-confirmed scale: 1,288 non-split expenses live, 796 un-correlated → ~178 allocatable candidates were invisible to admins. Replaced the single `.range()` with a paginated for-loop (`PAGE_SIZE = 1000`, breaks on short page), mirroring the canonical pattern in `ExpenseExportModal.tsx` (commit `8a419ef`). To preserve concurrency, the 4 bounded supporting queries (estimates / quotes / change_orders / correlations) fire as `Promise.all` *before* the pagination loop and are awaited after — supporting round-trips overlap with the candidates fetch, total wall-clock stays close to the original. Correlations dedup stays client-side per Rule 12. Type-check clean. **Long-term follow-up flagged**: replace eager-fetch-all-then-dedup-client with a `get_allocatable_expense_candidates(...)` RPC that does the un-correlated filter server-side, eliminating the truncation class entirely (out of scope for this PR's "no RPC / no schema changes" guardrail). [src/components/BulkExpenseAllocationSheet.tsx:60](src/components/BulkExpenseAllocationSheet.tsx:60). |
| **Gotcha #23 fanout sweep — 5 more unbounded fetches paginated** | Fixed (Apr 19, 2026) — commit `47267da`. Audit found 5 remaining sites that would silently truncate at PostgREST's `db-max-rows = 1000` cap, with concrete data-corruption modes (NOT just "missing rows in a list"): (1) `BulkExpenseAllocationSheet` correlations dedup at 49% of cap (492/1000) — silent leak past the cap would re-surface already-correlated expenses; with NO unique constraint on `(expense_id, line_item_id)`, clicking "Allocate" creates a duplicate correlation and double-counts the expense in cost-bucket actuals. (2-5) Four CSV importer paths (`enhancedTransactionImporter`, `csvParser`, `enhancedCsvParser`, `ExpenseImportModal`) eagerly fetch the full `payees` / `projects` / `clients` universe for fuzzy-matching against incoming CSV rows. When `payees` (335 today) crosses 1000, an existing vendor past the cap surfaces in "Resolve Entities" with the default action set to `create_new` ([ExpenseImportModal.tsx:1175](src/components/ExpenseImportModal.tsx:1175)) — admin clicks through, **duplicate payee row inserted (no UNIQUE constraint on `payees.payee_name`)**. Same shape for `clients`. For `projects`, the truncation could route an unmatched expense to whatever happens to be `projects[0]` in the truncated set ([csvParser.ts:599](src/utils/csvParser.ts:599)). All 5 sites switched to `paginatedAll<T>(builder)` local-helper-or-inline-loop pattern, `PAGE_SIZE = 1000`, `.order('id')` for stable boundaries, break on short page. Loops fire concurrently in `Promise.all` of async IIFEs. Helper THROWS on error rather than silent `[] || .data` — strict improvement; will surface latent RLS issues that were previously hidden. Type-check clean, HMR clean. **Long-term follow-ups remaining (separate sessions)**: (a) `get_allocatable_expense_candidates(...)` RPC to eliminate scan-all-then-dedup architecturally; (b) UNIQUE indexes on `payees.payee_name` (case-insensitive) and `expense_line_item_correlations(expense_id, line_item_id)` — both require dedup pass on existing data first. |
| **CSV import duplicate detection silently re-imported rows past 1,000 — `fetchExistingExpenses` not paginated** | Fixed (Apr 19, 2026) — commit `bf08cbe`. **User-caught live in browser the same session as `47267da`**, immediately after that fix landed: "5 of 301 CSV rows keep showing as 'New' even though those expenses already exist in the database." MCP-confirmed all 5 existed in the DB on 2026-01-01 / 2026-01-11 with payee "TCB Home Services" — each one already had a paired duplicate row from a PRIOR import that also hit this bug. With 1,289 expenses in the DB and a typical CSV import date range covering most history, the unfiltered `.gte().lte()` query on `expenses` silently truncated the duplicate-detection Map to 1,000 rows; CSV rows whose existing matches sat past row 1,000 got flagged "New" → admin clicked through with default selections → duplicate `expenses` rows inserted (no UNIQUE constraint on the row content). **The bug had been quietly producing DB-side duplicate expenses for months** before being caught — visible in the data as paired rows with identical date+amount+payee but different descriptions ("manual" vs "bill - <vendor>"). Three sites fixed with the canonical paginated-loop pattern: `enhancedTransactionImporter.ts:1230` (the one ExpenseImportModal calls — direct cause), `csvParser.ts:349` (sibling in older importer path, same bug), `ImportBatchDetail.tsx:75` (post-import drill-in — would have shown < 1000 rows for a >1000-row batch and left orphan rows on rollback). This is the third Gotcha #23 victim caught after `f2442c3` + `47267da`; class is now exhausted on the importer side AFAICT. Reinforces the value of the queued long-term backstop in Deferred (UNIQUE indexes would prevent this entire class regardless of app-layer regressions). [src/utils/enhancedTransactionImporter.ts:1230](src/utils/enhancedTransactionImporter.ts:1230). |
| **CSV import Review-step dup-detection still missing rows past 1,000 — `ExpenseImportModal.tsx` had its OWN unbounded fetch** | Fixed (Apr 19, 2026) — commit `780dc74`. **User-caught LIVE in browser immediately after `bf08cbe`** ("why are these 6 still importing?"). Symptom: even after fixing `fetchExistingExpenses` in the importer module, the CSV Import modal's Review step (step 2 of 4) STILL showed 6 of 301 rows as "New". Root cause: `ExpenseImportModal.tsx:728` has its OWN duplicate-detection fetch — completely independent from the importer module's `fetchExistingExpenses`. Same `.gte().lte()`-with-no-pagination bug. The Review step runs this BEFORE handing off to the importer module, so the user sees the truncation here even after the importer-module fix landed. **My audit-discipline failure**: the original grep for unbounded `.from('expenses').select(...)` calls DID surface this site, but I miscategorized its functional role (assumed display query, not dup-check). Live-verified via `preview_eval`: 1287 total expenses in CSV's date range, unfixed fetch returned 1000 — same silent truncation, same place. Fixed with the canonical paginated for-loop pattern. This is the **fourth** Gotcha #23 victim after `f2442c3` + `47267da` + `bf08cbe`. The class is now hopefully *actually* exhausted on the importer side. Reinforces the discipline: when grepping for an anti-pattern, READ EVERY HIT'S CONTEXT — don't trust filename + line number to imply functional role. [src/components/ExpenseImportModal.tsx:728](src/components/ExpenseImportModal.tsx:728). |
| **Data cleanup + UNIQUE-index dedup backstops (closes the duplicate-data class permanently)** | Fixed (Apr 19, 2026) — commits `196c195` (placeholder migration) + DB migration `20260419140208_add_unique_indexes_dedup_backstops` applied via MCP. Comprehensive audit and cleanup pass after the importer-fix commits. **Audit corrections worth noting**: an initial pass with key `(date, amount, payee_id)` flagged 34 "duplicate groups" and $21K of "overcounted" spend — but most were legitimate split labor days (worker logs morning shift on Job A + afternoon shift on Job B at same hours, which is correct). Re-audit with the correct key `(payee_id, date, project_id, start_time, end_time)` for time entries showed the actual scope: **0 time-entry duplicates** (the time tracker is working correctly), and only **2 non-labor expense duplicates**: CSC Service Works $3 (manual save-twice) + Archibald Electric $6,820 (CSV importer typo, fixed by `bf08cbe`'s pagination but the typo'd row needed manual cleanup). Also cleaned 6 payee duplicate groups (7 rows deleted, 13 FK refs reassigned across `expenses`/`quotes`/`receipts` for Sparks Hardware) and 1 orphan client. Final state: `expenses 1289→1287, payees 335→328, clients 58→57, correlations 492→491`. Then applied **7 UNIQUE indexes** as DB-layer backstops: `idx_payees_name_unique` (case-insensitive, excl. internal per Rule 11), `idx_clients_name_unique`, three partial uniques on `expense_line_item_correlations(expense_id, line_item_id)`, and two partial uniques on `expenses` (one for time entries keyed on `start_time/end_time` to allow back-to-back shifts; one for non-labor keyed on `amount/description`). Pre-flight verified zero duplicates remain across all 7 keys. The expenses indexes specifically allow legitimate split-labor days (different `project_id`) and back-to-back shifts (different `start_time/end_time`) while blocking save-twice. Local migration count synced to 350. **The duplicate-data class is now closed at the DB layer** — even if app-layer dedup regresses, the DB will throw `23505` instead of silently corrupting financial reports. |
| **CSV import Review still flagged 6 duplicates as "New" — `findIndex` collision in `allCategorized` useMemo** | Fixed (Apr 19, 2026) — commit `4654c7d`. **Browser-verified live in dev preview: 6 New → 1 New** (the Archibald typo is a separate fuzzy-match gap, not this bug). User-caught live AFTER `780dc74` shipped. Diagnosis: pagination was actually working (verified via `preview_eval` — only 543 rows in CSV's date range, well under cap). The actual bug was downstream in the React `useMemo` that builds `allCategorized` from `validationResults.databaseDuplicates`. It used `csvData.findIndex(row => row.Date === d.transaction.Date && row.Amount === d.transaction.Amount && row.Name === d.transaction.Name)` to map duplicates back to CSV row indices — but when multiple CSV rows share `(Date, Amount, Name)` (common in vendor billing — same vendor bills same amount on same day for different projects), `findIndex` always returns the FIRST match. The 2nd+ row never gets `status='duplicate'`. User's CSV had 5 such `(Date, Amount, Name)` collisions: TCB Home Services on 1/1/2026 had multiple rows at $50/$200/$300/$400 across different projects, plus 2 rows at $200 on 1/11/2026. Fix: track `originalIndex` in `databaseDuplicates`/`revenueDatabaseDuplicates` at find-time (where the index is known via `forEach`), then consume it directly in `allCategorized` instead of the lossy findIndex. Also paginated `project_revenues` fetch in `validateMatches` (5th Gotcha #23 victim — same shape). Backwards compatible: falls back to findIndex when `originalIndex` is missing. **Process lesson**: when a fix doesn't move the user-visible number as much as expected, don't assume the fix didn't work — trace the data flow downstream from the fix to find OTHER places that consume the same data and may have their own bugs. The pagination fix was correct; it just exposed a second-layer bug. [src/components/ExpenseImportModal.tsx:309](src/components/ExpenseImportModal.tsx:309). |
| **No breadcrumbs on project drill-in routes** | Fixed (Apr 21, 2026) — Rule 17. [AppBreadcrumbs](src/components/layout/AppBreadcrumbs.tsx) + [useProjectBreadcrumbs](src/components/layout/useProjectBreadcrumbs.ts) mounted in ProjectDetailView both viewports. Mobile gated to depth ≥4 to avoid duplicating the section selector pill. Four pre-existing ad-hoc breadcrumb renders migrated to the unified component. |
| **In-page `useState` view machines on `/quotes`, `/expenses`, `/projects`** | Fixed (Apr 21, 2026) — Rule 17. `/quotes/*` split into 5 URL routes (list / new / :id / :id/edit / :id/compare). `/projects/new` as standalone route. `/expenses?tab=` + `/projects/:id/control?view=` query params. F5, deep-links, shareable URLs all work. |
| **Mobile section selector reading `segments[-1]`** | Fixed (Apr 21, 2026) — Rule 17. Now reads `segments[2]` so deep routes like `/estimates/new` show the correct section label ("Estimates & Quotes" not "Overview"). |
| **Two URLs for the same project schedule concept** | Fixed (Apr 21, 2026) — Rule 18. `/projects/:id/schedule` is canonical. Mobile renders Tasks/Notes/Media/Docs tabs (lifted from old FieldSchedule.tsx); desktop renders Gantt. `/field-schedule/:projectId` redirects preserving `?tab=`. Field-worker role block widened to exempt this one path. [FieldSchedule.tsx](src/pages/FieldSchedule.tsx) deleted. |
| **Field-worker sideways-navigation gap on schedule** | Fixed (Apr 21, 2026) — Rule 18. After merge, field workers land inside ProjectDetailView's Outlet and get the mobile section-selector sheet automatically. Sheet items filtered by role via `fieldWorkerSafe` flag so they never tap into a path that bounces them. |
| **Mobile Camera/Attach buttons silently wrote to Notes instead of Media/Docs** | Fixed (Apr 21, 2026) — Rule 19. [FieldQuickActionBar](src/components/schedule/FieldQuickActionBar.tsx) now routes by button and MIME: Camera → `project_media` with GPS; Attach image/video → `project_media`; Attach PDF/doc → new `project_documents` path via [uploadProjectDocument](src/utils/projectDocumentUpload.ts). FieldDocumentsList widened to include `'other'` as "Field Attachments" so field-attached PDFs are visible. |
| **Note-attached images invisible on Media tab** | Fixed (Apr 21, 2026) — Rule 20. [getProjectMediaList](src/utils/projectMedia.ts) UNIONs image/video rows from `project_notes` at read time with `source: 'note'` marker. PhotoLightbox guards hide Delete / Caption / Comments for note-sourced items (the note is the owner + thread). `MobileScheduleView` media count updated to match. |
| **Raw User-Agent blob in PhotoLightbox** | Fixed (Apr 21, 2026) — Rule 21 + Gotcha #37. New [formatDeviceLabel](src/utils/formatDeviceLabel.ts) parses to "iPhone · Safari" / "Android · Chrome". Raw UA still stored in `device_model` for forensics. FieldQuickActionBar uploads also capture UA now. |
| **TimelineStoryView broken aspect ratios + raw GPS coords** | Fixed (Apr 21, 2026) — Rule 21. Rebuilt with `max-h-[360px] object-contain` (preserves aspect for portrait/landscape), sticky date headers with semantic labels (Today/Yesterday/etc.), vertical spine + dot markers, device+source chips, human-readable location, video play overlay. |
| **CSV import: fuzzy dedup match + variance row-level breakdown** | Fixed (Apr 19, 2026) — commit `ff64e7d`. **Browser-verified live: 1 New → 0 New (all 301 detected as duplicate); variance now shows the 5 specific bills causing it.** Two improvements after `4654c7d`: (1) **Fuzzy dedup**: added Strategy 3 to ExpenseImportModal dedup lookup — when exact-name key misses, fuzzy-match CSV name against known payees (`fuzzyMatchPayee`), then try the canonical name's key. Threshold 65 (not 75 like the payee-resolution AUTO_MATCH_THRESHOLD) — deliberate asymmetry: wrong dedup match shows in UI for user override, missed dedup silently creates duplicate row. Uses `matches[0]` since `bestMatch` only populates at ≥75. Live-tested catches "Archiable Electric" → "Archibald Electric" (Jaro-Winkler 72.7%). (2) **Variance breakdown**: replaced the cryptic "Reconciliation variance: $2,300.00" with a row-by-row explanation. For each `(Date, Amount, Name)` collision group of size N in `databaseDuplicates`, computes `2*(N-1)*amount` contribution and lists payee/date/amount/CSV-row-count/projects-involved. Plain copy explains it's a CSV-side math artifact (vendor bills split across projects in QuickBooks), NOT data corruption. The math itself is unchanged — just made the alarm actionable. **Lesson**: when the matcher's `bestMatch` is null, don't assume "no candidate exists" — `matches[]` still has scored candidates ≥40% (the REVIEW_THRESHOLD); pick top + apply task-appropriate threshold. [src/components/ExpenseImportModal.tsx:884](src/components/ExpenseImportModal.tsx:884). |

### Medium Priority

| Issue | File(s) | Notes |
|-------|---------|-------|
| Storage bucket names untyped | `bid-media`, `bid-documents`, `project-media`, `project-documents` | Supabase `gen types` does not generate Storage bucket types — only DB schema. No user impact; bucket names are string literals in code. A manual `StorageBucket` type could be added for autocomplete but is not worth the maintenance. |
| `as any` type casts | 74 across 40 files | Remaining are Supabase type mismatches, dynamic access patterns, third-party library gaps, and form/export handlers. Lower ROI to fix. |

### Deferred (Requires Broader Planning)

| Issue | Scope | Notes |
|-------|-------|-------|
| 26 edge functions with wildcard CORS (`*`) — **DO NOT pick up without explicit user go-ahead** | All functions except `quickbooks-callback` | ⚠️ User has flagged this as high-risk: a CORS misconfig on `send-auth-email` / `forgot-password` takes the login flow down in production. Before attempting: (1) agree on a staging test plan, (2) change one function at a time, (3) verify the real email actually sends from `rcgwork.com` before moving to the next, (4) have the revert command ready. Priority targets when we do this: the 4 no-JWT functions `send-auth-email`, `forgot-password`, `send-receipt-notification`, `send-training-notification`. Wildcard CORS alone isn't exploitable but it widens the blast radius of other vulnerabilities. |
| `console.log` cleanup | 132 across 38 files | Mix of intentional logging and debug leftovers. Needs triage to distinguish. |
| **`get_allocatable_expense_candidates(...)` RPC** | `src/components/BulkExpenseAllocationSheet.tsx` | Architectural successor to commits `f2442c3` + `47267da`. Today the bulk-allocate sheet eagerly fetches 1,288 expenses + 492 correlations + 82 estimates + nested line items + 31 quotes + nested line items + 2 change orders + nested line items, then dedups + matches client-side. Even with pagination it's a ~2-3 sec load on fast network, ~5-8 sec on mobile, pegging the main thread for ~800ms during Jaro-Winkler matching. The actual answer the modal needs is < 800 candidate rows. Plan: RPC returns only un-correlated allocatable rows + payee/project joins; matching algorithm stays client-side (where the cost smell isn't). Eliminates the truncation class entirely. ~80-150 lines PL/pgSQL + ~50 lines refactor. |
