# Estimate sync

Keeps RCG Work's estimates in step with the project budget sheets in Drive (Rule 52 in `CLAUDE.md`).

An estimate goes into the app from a sheet only when its lines add up to the sheet's own **Total Cost** and
**Total Contract**. It goes in as a **draft**, with a link back to the sheet. Everything else is listed for a
person. Nothing already in the app is ever rewritten.

## The three steps

1. **Export the workbooks** (read-only, Google Workspace service account, no laptop):
   `gh workflow run estimate-actuals.yml -R Cradcliff187/rcg-gdrive-monitor --ref main -f xlsx=yes`,
   then `gh run download <run id> -R Cradcliff187/rcg-gdrive-monitor -n estimate-actuals-pull`.
2. **Read what the app holds**: `select estimate_sync_state();` saved as `state.json` (the array itself).
3. **Plan**:
   `node scripts/estimate-sync/run.mjs --xlsx <out/xlsx> --pull <out/estimate_actuals_pull.json> --state <state.json> --out <folder>`

   This reads every won job's workbook with the app's own import code (`importBudgetSheet`, the same code the
   Import File dialog runs) and writes `plan.json` and `Estimate sync - <date>.md`. It changes nothing.

Then, for each entry in `plan.json` under `load`:

```sql
select estimate_sync_load('<the entry''s payload as JSON>'::jsonb, 'estimate sync');
```

The function checks everything again and answers `loaded`, `unchanged`, `changed` or `held` with a reason.
Pass `true` as a third argument for a dry run.

## What each list means

| List | Meaning | Who acts |
|---|---|---|
| `load` | Sheet adds up on cost and contract; the job is won and has no estimate. | The sync loads it as a draft. |
| `changed` | The sheet was edited after its estimate was loaded. | A person: the app's estimate is not touched. |
| `held` | Sheet does not add up, contract differs, two workbooks, or a $0 estimate in the app. | A person, usually by fixing the sheet. |
| `waiting` | Won job whose budget tab has no priced rows yet. | Nobody yet. |

## Files

- `decide.ts`: the rules, with no file or network access. Tests: `src/utils/__tests__/estimateSyncDecide.test.ts`.
- `plan.ts`: reads the workbooks with the app's import code and calls `decide.ts`.
- `run.mjs`: bundles and runs `plan.ts` (esbuild ships with Vite; no dependency added).
- `supabaseStub.ts`: stands in for the browser Supabase client, so the planner cannot reach the database.
- Database side: `docs/estimate-sync-functions.sql`.

## Removing a loaded estimate

`delete from estimates where id = '<id>' and status = 'draft';` Its lines go with it. The first batch
(19 estimates, Dec 22 2026) all carry `source_checked_at = '2026-12-22T18:02:00Z'`.
