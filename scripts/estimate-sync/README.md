# Estimate sync

Keeps RCG Work's estimates in step with the project budget sheets in Drive (Rule 52 in `CLAUDE.md`).

An estimate goes into the app from a sheet only when its lines add up to the sheet's own **Total Cost** and
**Total Contract**, and there is **proof the proposal was sent** to the customer (Rule 53). It goes in as a
**draft**, with a link back to the sheet. Everything else is listed for a person. Nothing already in the app
is ever rewritten.

Separately, and for **every job the app has, won or not**, a proposal found in Sent mail is put on the job's
record (`estimate_sends`, Rule 55). That is the one record of when an estimate went out. Recording a send
changes nothing else: no status, no next step.

## It runs by itself

Every day at 5:45 AM Eastern: `.github/workflows/estimate-sync.yml` in `rcg-gdrive-monitor` (started by the
RCG Daily database, `starter_jobs` job `estimate-sync`). The day's report is the RCG Daily row
`reports` estimating / estimate-sync and the run's artifact; an e-mail goes out only if the run fails.

By hand, from any chat with the repos attached:
`gh workflow run estimate-sync.yml -R Cradcliff187/rcg-gdrive-monitor --ref main -f mode=plan`
(`plan` reads and checks and writes nothing; `live` is what the morning run does).

That job runs this folder's planner as one compiled file. **After changing the parser, the import service or
anything in this folder, rebuild it and commit it in `rcg-gdrive-monitor`:**
`node scripts/estimate-sync/build-bundle.mjs <path to rcg-gdrive-monitor>/tools/estimate_sync/plan.bundle.cjs`

## The steps, by hand

1. **Export the workbooks** (read-only, Google Workspace service account, no laptop):
   `gh workflow run estimate-actuals.yml -R Cradcliff187/rcg-gdrive-monitor --ref main -f xlsx=yes`,
   then `gh run download <run id> -R Cradcliff187/rcg-gdrive-monitor -n estimate-actuals-pull`.
2. **Read what the app holds**: `select estimate_sync_state();` saved as `state.json` (the array itself).
3. **Plan**:
   `node scripts/estimate-sync/run.mjs --xlsx <out/xlsx> --pull <out/estimate_actuals_pull.json> --state <state.json> --sent <out/estimate_sent_mail.json> --out <folder>`

   The sent-proposal list comes from the same workflow run with `-f sent="matt@radcliffcg.com,tony@radcliffcg.com,chris@radcliffcg.com,don@radcliffcg.com"`.
   Without `--sent` nothing can load.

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
| `changed` | The estimate part of the sheet now says something else (its Total Cost moved, or it no longer adds up). | A person: the app's estimate is not touched. |
| `held` | Sheet does not add up, contract differs, two workbooks, a $0 estimate in the app, or no proof the proposal was sent. | A person. |
| `sends` | Proposals found in Sent mail that are not on the job's record yet. Any job the app has, whatever its status. | The sync records them (`estimate_sends_record`). |
| `notInApp` | A sent proposal whose job number the app has no project for (a new job not in yet, or a mistyped number). | Nobody, unless it stays: then a person looks at the file name. Listed for six weeks. |
| `noProof` | Loaded from a sheet, and no proof anywhere that it was sent. | A person: find the send, or take the draft out. |
| `waiting` | Won job whose budget tab has no priced rows yet. | Nobody yet. |

A send a person set aside in the app (Rule 56) stays on record and is reported by `estimate_sync_state()` with `set_aside: true`. The planner never records it again and does not take it as proof for loading an estimate (`liveProofsFor`); the database applies the same test.

## Files

- `decide.ts`: the rules, with no file or network access. Tests: `src/utils/__tests__/estimateSyncDecide.test.ts`.
- `proofCases.ts`: the ONE list of examples for "this e-mail is the estimate". The tests run it through
  `isProofOfSend()`; `npx tsx scripts/estimate-sync/print-proof-cases-sql.ts` prints a query that runs it
  through the database's copy of the rule (no rows back = the two agree). Change the rule by adding a case first.
- `plan.ts`: reads the workbooks with the app's import code and calls `decide.ts`.
- `run.mjs`: bundles and runs `plan.ts` (esbuild ships with Vite; no dependency added).
- `build-bundle.mjs`: the same bundle as one file for the daily cloud job.
- `supabaseStub.ts`: stands in for the browser Supabase client, so the planner cannot reach the database.
- Database side: `docs/estimate-sync-functions.sql`, `docs/estimate-sends.sql`, `docs/estimate-sends-one-record.sql`.

## Removing a loaded estimate

`delete from estimates where id = '<id>' and status = 'draft';` Its lines go with it. The record of its sends
stays on the job (since Dec 28 2026). The first batch
(19 estimates, Dec 22 2026) all carry `source_checked_at = '2026-12-22T18:02:00Z'`.
