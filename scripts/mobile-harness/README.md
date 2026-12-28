# Phone test harness

Drives the local dev server in touch-emulated Chromium at 390x844 with **every
request to Supabase answered from fake in-memory data**. Nothing reaches the
live database, and the app's Supabase address is not changed — requests are
intercepted inside the browser.

Used for the mobile usability work in [docs/MOBILE_USABILITY_PLAN.md](../../docs/MOBILE_USABILITY_PLAN.md):
reproduce a problem here first, fix it, then run the same script again.

## Run

```bash
npm run dev                      # http://localhost:5225
node scripts/mobile-harness/pull-to-refresh.mjs admin /projects
node scripts/mobile-harness/pull-to-refresh.mjs field /projects
node scripts/mobile-harness/pull-to-refresh.mjs admin "/expenses?tab=list"
```

Each script prints one `PASS` / `FAIL` line per check and exits non-zero on a
failure. Roles: `admin`, `field` (field worker only), `both`.

Playwright is **not** a project dependency. The scripts load it from wherever
Node can find it (`NODE_PATH`, a global install, or `npm i --no-save playwright`).
Do not add it to `package.json`.

If the dev server cannot bind IPv6 (some containers), start it with
`npx vite --host 127.0.0.1` and run the scripts with
`HARNESS_APP_URL=http://127.0.0.1:5225`.

## What is in here

| File | What it does |
|---|---|
| `harness.mjs` | `openApp({ role, device, path, signedIn, baseUrl, serviceWorkers, prepare })` — signs in a fake user (`signedIn: false` starts at the sign-in form), fakes Supabase (tables, RPCs, auth, storage, realtime), returns the page plus a log of every faked request. `baseUrl` points it at another server (a production build), `serviceWorkers: 'allow'` lets the app's service worker run, `prepare(context)` adds routes or a fake clock before the page opens. `drag()` — a real finger drag through Chromium's input pipeline (native scrolling and the page's touch handlers both run). `scrollState()`, `countCalls()`. |
| `pull-to-refresh.mjs` | Findings 1, 2, 3, 6: finger scrolls the list, mid-list drag never refreshes, pull at the top does, rows stay on screen, the page does not shift, cancelled touch, expanded card, open menu, lock released. |
| `back-keeps-place.mjs` | Finding 4: `[admin\|field] [projects\|estimates\|leads\|quotes\|expenses] [phone\|desktop]`. Sets a search (and the phone sort on Projects), scrolls down, opens a row, goes Back, and checks scroll, search and sort are where they were left; then checks a fresh visit from the menu starts clean. |
| `no-full-reloads.mjs` | Findings 5, 7: Edit on a project card, Expenses > View Project and the desktop project row must not reload the app (a marker on `window` must survive); branding fetched once per load; Projects downloads no quotes. |
| `no-blank-reloads.mjs` | Sweep B2, B4, B12, B13: the tabbed Time Tracker and Settings survive the app coming back to the front (simulated resume), All Expenses keeps rows while searching, Dashboard Refresh keeps the dashboard. |
| `touch-scroll.mjs` | Sweep S1, S2, S9: a tap in the photo viewer does not change photo; the change-orders + does not cover Attach; the + does not cover the last row at the end of a list. |
| `taps.mjs` | Sweep T10, T11, T12, B11: `[admin\|field]`. Tapping an estimate card body opens it; a note whose save fails stays in the open sheet; a double tap on Approve sends one request; a failed reject keeps the reason. `field` runs the note check only. |
| `less-loading.mjs` | Sweep W4–W9, W14, W16, W17: prints the number of data requests per screen and checks nine downloads that should not happen (job hub cost lookup, notes behind the closed note box, id lists for badges, a double reload on resume, the project switcher list on a phone, repeated "which payee am I", estimates on Expenses, time-entry statistics, all projects on the Dashboard). |
| `quote-saves.mjs` | Decisions D3, D10: Update Quote from inside a project writes the quote (phone and desktop) and a failed save keeps you on the form; ticking another line on a new quote keeps the cost typed on the first; the Quotes page in the sidebar still writes the same fields; a new quote made inside a project carries its discount and change-order links. |
| `confirm-deletes.mjs` | Decisions D5, D4: deleting an expense (row menu), a user's role (the × on the badge, phone and desktop) and a quote's attached document each ask first, do nothing on Cancel and delete once on confirm; lead photo capture keeps the photo and says so when the upload fails, says queued when offline, and still says uploaded on success (the photo is "taken" through the file chooser). |
| `roles.mjs` | Decisions D8, D2, for admin, field worker and admin + field worker: signing in through the form lands on the right home with no token refresh; one role lookup and one password-flag lookup per load; none on a page change; a role lookup that fails when the app comes back (clock moved five minutes on) keeps the roles; nothing is shown or loaded while roles are loading; a first lookup that fails twice is retried; a user who must change their password is still sent to do it. |
| `field-office-data.mjs` | Decisions D6, D1. A field worker's job page sends none of the office requests (estimates with lines, quotes, expenses, splits, change orders, pending counts, profit report) and still shows the job, also after opening a section and coming back; admin and admin + field on a phone and admin on desktop still load them once and still show the office view. The Estimates page (phone and desktop) opens no live connection, does not reload when you come straight back, reloads once when you come back after a while, and keeps its rows with no error when that background reload fails |
| `no-live-listeners.mjs` | Decision D16. Quotes, Time Entries and its Receipts tab (phone and desktop) open no live connection; coming straight back reloads nothing; coming back after a while (tab shown again AND window focus, as on a real resume) reloads once; a failed background reload keeps the rows with no error; an open quote form is never reloaded; approving a time entry refreshes the pending badge at once |
| `shrink-photos.mjs` | Decision D7. A 4000x3000 camera-style JPEG with a capture time in its metadata is fed to the file input. Add Receipt (field worker) and the job bottom bar's Camera (field worker and admin) upload a 1920px copy a fraction of the size; the media record carries the stored size and the photo's own capture time; a PNG screenshot is uploaded exactly as it is |
| `pinned-chip-pdf.mjs` | Decisions D12, D11. Field worker on a phone: the next-stop bar sits right under the header before and after scrolling, covers nothing at the top of the page, still opens today's stops; "No assignment today" is not pinned; tablet width unchanged. A PDF in a job's Drawings & docs on a phone (field worker and admin) shows no in-page frame and one full-size Open PDF link to the file; desktop keeps the in-page preview |
| `tab-filters.mjs` | Decision D9. Expenses (phone and desktop): a search typed on All Expenses and on Invoices is still there after a look at another tab; a tab not opened yet is not built; the tab you left is not visible. Time Entries (phone and desktop): the Receipts filter is kept after a look at Time Entries, and only one floating + button shows. Tabbed Time Tracker (phone): the Receipts search is kept after a look at Entries |
| `estimates-urls.mjs` | Decision D14. Phone: View, Edit and New each have their own address; the Back gesture and the form's Close return to the list at the same place with the search kept; reloading on an estimate's address shows it; the work-order link lands on New; an address for an estimate that does not exist shows the list; a field worker is kept off estimate addresses. Desktop: a row opens View on its address, Back returns, saving an edit writes once and returns to the list |
| `small-cleanups.mjs` | W10, W11, W13, W20, T14 by request counts: the tabbed Time Tracker loads the job list only when the picker opens; My Training and Reports make no "who am I" call on open; Estimates sends two list requests together with the lines inside; a field worker's phone does not ask for the Crew Dispatch flag (an admin's still does); opening the Notifications page does not ask again; two opens of the time-entry form ask for the worker list once; a double click on Update Project saves once |
| `note-required.mjs` | Rule 50, the required note on time entries (flag `time_entry_note_required`). Field worker, phone: a plain job is unchanged; a work order and job 225-065 mark the notes box Required; sick time (stored as type `work_order`, category `overhead`, as in the real database) stays Optional and saves with no pop-up; Save with no note opens the pop-up and saves nothing; the pop-up fits the screen, sits in the top half, has 48px buttons, a 16px text box that already has the cursor, and ignores a tap outside and a double tap on Save; spaces do not count, one character does; Save entry saves once with the note; a note typed on the form skips the pop-up; Back and a failed save keep the words in the form; missing hours are reported before the note is asked; editing an old entry; Copy yesterday asks for the one missing note, carries the others and does not mark a sick-time entry; flag off is the old form and asks for nothing extra. Admin, desktop: add for someone, the G&A bucket does not ask, a centred card, Ctrl+Enter saves, Escape closes the pop-up only. `SHOTS=<folder>` writes screenshots |
| `app-update.mjs` | CLAUDE.md Gotcha #99, the app update flow. **Part 1** (dev server, `/version.json` faked, fake clock), admin and field worker on a phone and admin on desktop: Settings shows the version, says "A new version is ready" with one 44px button, says so when the check cannot reach the server; one prompt at most, never over the Settings card, a dialog, a sheet or typed text; closing it keeps it away for an hour; the first character typed on a screen is kept; a browser that never answers the clean-up calls still ends in a reload; a code file that fails to load reloads the app once, only when a new version is out and nothing is typed; the deploy box is admin-only. **Part 2** (`--build`, or `UPDATE_BUILDS=<dirA>,<dirB>`: two production builds served locally with real service workers, one browser per case): Update from the prompt and from the card lands on the new build; a worker that never takes over; nothing answering, then "The update did not finish" and Try again; reopened after three minutes switches by itself; a twenty-second glance, typed text, an open menu, a camera opened earlier and a second window never reload by themselves; opened right after a publish and the sign-in page switch by themselves. `ONLY=1\|2` runs one part, `SHOTS=<folder>` writes screenshots Also the missing-file case (Dec 17 2026): a screen's file answers "Not found" on the dev server (part 1) and is removed from a real saved copy while a newer build is published (part 2); the page must reload once by itself, then show "This screen did not load" with a Reload button that lands on the new build. |
| `import-guardrails.mjs` | Estimate import (budget sheet). `IMPORT_XLSX=<folder of exported project workbooks>` (RCG's own files, never kept in this repo; without it the script skips). **Part 1**: every workbook goes through the app's own `importBudgetSheet()` in the browser, in estimate and change-order mode: each is read from its budget tab or refused with a reason, none is imported without a check against the sheet's Total Cost, every mismatch names a row, change-order mode never returns the base estimate. `IMPORT_EXPECT=<json>` compares with an expected list. **Part 2** (`IMPORT_UI=<matches>,<rows left out>,<does not match>` job numbers), desktop and phone: the dialog names the tab it read, shows "Checks out against the sheet", lists contingency / change-order rows left out, blocks Import on a mismatch until "Import anyway" is ticked and names the row, fits the screen, puts the lines in the estimate form on Import, and writes nothing. `ONLY=1\|2`, `SHOTS=<folder>` |
| `source-link.mjs` | Rule 51, link back to the budget sheet. Admin on desktop and phone, a project's Estimates tab: one request for the source links; the estimate reads "From the budget sheet (tab …), Total Cost …, checked …"; "Open sheet" goes to the Google Sheet in a new tab. `SHOTS=<folder>` |
| `sent-proof.mjs` | Rule 53: a sheet-loaded estimate shows "Proposal sent <date> by <who> to <whom>", or says there is no record of sending; one request; desktop and phone. Sent more than once, the NEWEST send reads as the current one ("This is the second send"), two files in one message are one send, and the earlier send is one tap away. |
| `lead-touches.mjs` | A lead's timeline shows a touch's summary above its preview, a summary-only row is not blank, rows logged by the mail check or the Sales chat say so, and the lead's estimate card shows when the estimate was sent (no status badge). Desktop and phone. |

## Rules

- Writes (`POST`/`PATCH`/`DELETE`) are swallowed by the fake — nothing is stored.
- Fake rows are generated in `fakeDb()`. Add a table there when a screen needs it;
  unknown tables answer `[]`.
- Chromium is not an iPhone. iOS rubber-banding, the on-screen keyboard and the
  home-screen (standalone) shell can only be checked on a real phone — the plan
  doc lists what still needs that.
