# Mobile usability plan

**Goal:** RCG Work should stop feeling finicky on a phone — no refreshes while
scrolling, no lists that blank out, Back returns you to where you were.
Used from the iPhone home-screen icon (Chris) and on Android (crews).

**Started:** 2026-12-15 · **Owner of decisions:** Chris · **Keep this file current** —
it is the hand-off for whoever picks the work up next.

---

## Status

| PR | What | State |
|---|---|---|
| **1** | Pull-to-refresh: false refreshes, blanked lists, blocked scrolling, pull polish (findings 1, 2, 3, 6) | **Merged** (#234, `9d305e4`) |
| 2 | Back keeps search, filters, sort and scroll (finding 4) — Projects, then Estimates, Leads, Quotes, Expenses | **Merged** (#235). All five screens pass in the harness |
| 3 | No full app reloads on in-app links; stop wasted loading; lint rule (findings 5, 7) | **Merged** (#236) |
| 4 | Sweep: screens that blank or lose typed input when they reload (B2–B22) | **Merged** (#237) |
| 5 | Sweep: touch and scroll (S1–S16) | **Merged** (#238) |
| 6 | Sweep: taps — buttons that fire twice, card taps that do nothing, typed text lost on a failed save (T1, T2, T4–T7, T10–T12, T15, B1, B11) | **Merged** (#239) |
| 7 | Sweep: wasted loading (W4–W9, W12, W14, W16, W17, W19) | **Merged** (#240) |
| 8 | Decisions D3 + D10: quotes save what was typed | **Merged** — "Update Quote" from inside a project now writes; ticking another line keeps typed costs; one shared save (`utils/quoteSave.ts`) |
| 9 | Decisions D5 + D4: deletes ask first; lead capture says what really happened | **Merged** — an expense, a user's role and a quote's attached document each ask before deleting; a failed lead photo/video upload keeps the capture and says so |
| 10 | Decisions D8 + D2: roles survive a failed lookup; fewer sign-in lookups | **Merged** — a role lookup that fails when the app comes back keeps the roles; one role read and one password-flag read per load (was 3 + 3) and none per page change; nothing is shown or loaded until the roles are known |
| 11 | Decisions D6 + D1: field job screen loads no office data; Estimates has no live listener | **Merged** — a field-only user's job page fetches the project row and nothing else from the shared loader (was 12 requests: every estimate with its lines, quotes, expenses, splits, change orders, two counts, media, documents and a company-wide profit report); the Estimates page opens no live connection and reloads quietly when the app comes back after a minute |
| 12 | Decisions D9 + D14: filters kept across tabs; Estimates View / Edit / New are real addresses | **Merged** — on Expenses, Time Entries and the tabbed Time Tracker a tab keeps its search, filters and loaded rows after a look at another tab (a tab is built when first opened, then kept hidden); on Estimates, View / Edit / New each have an address, so the phone's Back gesture returns to the list at the same place |
| 13 | Small cleanups: W10, W11, W13, W18, W20, T14, W8b (lazy part) | **Merged** — tabbed Time Tracker: the job picker's project list loads when the picker opens and the clock ticks every 15s (was every second); My Training, Reports and the receipt edit dialog no longer make a "who am I" server call on open; Estimates loads in two side-by-side requests with the lines inside each estimate (was three in a row, lines cut off at 1,000); Work Orders' duplicate fallback query removed; a field worker's phone no longer asks for the Crew Dispatch flag; notifications and the worker list are shared answers; office buttons guarded against a double click; lead gallery images load lazily |
| 14 | Decision D15: a new quote can be made on a phone | **Merged** (#248) — the phone form lists every line with its box |
| 15 | Decision D16: Quotes, Time Entries and Receipts open no live connection | **Merged** (#249) — they refresh after your own action, on pull, and on return to the app |
| 16 | Decision D7 (option 1): receipt photos and bottom-bar job photos stored at 1920px | **Merged** (#250) — new photos only |
| 17 | Decisions D11 + D12 (chip) + D13 (left alone): PDFs open in the device's viewer on phones; the next-stop bar stays in view on phones | **Merged** (#251) |
| 18 | App update flow (asked for separately on 2026-12-16; not part of the sweep) | **Merged** — one owner (`src/utils/appUpdate.ts`), one prompt, one Update button that always ends in a reload; the Settings card shows the same state; the app switches by itself when opened, reopened after two minutes away, or on the sign-in page, and never over work in progress. CLAUDE.md Gotcha #99 |
| 19 | A screen's file that fails to load after a publish ("Importing a module script failed", reported from the iPhone on 2026-12-17) | **Merged** (#254) — the page loads again by itself once; if that is not enough, a plain "This screen did not load" screen with a Reload button that ends on the published version. The old Try Again could not fix it. CLAUDE.md Gotcha #99 |
| — | What is left | No code. On 2026-12-16 Chris left the last calls (D7, D11, D12, D13, D15, D16) to the session; each is recorded under "For Chris to decide". Still open by choice: D7 options 2 and 3 (old photos), the other sticky bars in D12, `viewport-fit` in D13. Everything under "Needs a real phone" is still to do |

**Merged, not yet published or checked on a phone.** The plan was to hold PRs 2–7
until Chris had checked PR 1 on his iPhone. On 2026-12-16 Chris lifted the hold
and asked for the whole set to be merged, so all seven go out in one Lovable
publish. Before merging, the combined code passed `npm run pre-deploy`,
`npx vitest run` (195 tests), a production build and every harness script
(18 runs, admin and field worker, phone and desktop). **Nothing has been tried
on a real iPhone or Android phone** — the lists under "Needs a real phone" are
still to do after the publish. Publishing is always Chris, in Lovable.

If something is wrong on the phone after the publish, each PR is one squash
commit on `main` and can be reverted on its own (later ones first: #240, #239,
… ), then published again.

---

## How problems are reproduced and re-tested

[scripts/mobile-harness/](../scripts/mobile-harness/README.md) drives the local
dev server in touch-emulated Chromium at 390x844. Every Supabase request is
answered from fake data inside the browser — the live database is never
touched and the app's database address is not changed.

```bash
npm run dev
node scripts/mobile-harness/pull-to-refresh.mjs admin /projects
```

Rule for every PR: run the script on `main` and see it FAIL, apply the fix, run
the same script and see it PASS, on an admin and a field-worker view where both
apply, then check desktop.

**What this cannot tell us:** Chromium is not an iPhone. iOS rubber-banding,
the on-screen keyboard and the home-screen shell need a real phone — see
"Needs a real phone" at the bottom.

---

## Findings

### 1. False refreshes — FIXED in PR 1

`usePullToRefresh` decided "at the top" with
`container.scrollTop <= 0 || window.scrollY <= 0`, where `container` was the
page wrapper. That wrapper never scrolls (the window does, on a phone), so the
test was always true. Mid-list, a short downward drag fired a refresh.

- **Reproduced on main:** at 4,000px down Projects, a 140px downward drag sent 1 reload.
- **Fix:** [`isScrolledToTop`](../src/utils/pullToRefresh.ts) walks from the
  touched element up to the window; anything scrolled means "not at the top".
  Checked at touch start and again on every move.
- **After:** same drag, 0 reloads. A pull at the very top still reloads.
- **Screens:** Projects, Estimates, Expenses & Invoices, Clients, Time Entries, field Time.

### 2. Blanked lists — FIXED in PR 1

`loadProjects` and `loadEstimates` began by setting the loading flag back to
true, so every reload replaced the page with the loader. That also unmounted
the phone list, which reset its sort.

- **Reproduced on main:** during a refresh the Projects list was gone from the page.
- **Fix:** the flag is cleared after the first load and never set again; rows
  swap in place. Applies to pull-to-refresh and to reloads after a bulk status
  change, bulk delete, "Set source", estimate save/delete and the Estimates
  realtime listener.
- **After:** rows stay on screen for the whole refresh; phone sort is kept.
- **Also fixed by this:** on Estimates the loader was checked before the
  create/edit form, so a reload (for example the realtime listener firing
  because someone else touched any estimate) threw away an estimate that was
  being typed on that page.

### 3. Blocked scrolling — FIXED in PR 1

`MobilePageWrapper` set `overscroll-behavior: none` on itself as soon as a
finger touched it. Because of `overflow-x-hidden` that wrapper is a scroll
container that never scrolls, so the lock cut the scroll chain to the window.

- **Reproduced on main:** the same finger swipe scrolls Quotes 593px and Projects 0px.
- **Fix:** the wrapper carries no lock. The hook locks the page root, only once
  a real pull has begun, and releases it when the pull or refresh ends.
- **After:** Projects scrolls 590px on the same swipe; still scrolls after a pull.

### 4. Back loses your place — FIXED in PR 2 (#235)

**Confirmed** on main + PR 1 (phone harness, same test before and after):

| Screen | Before | After |
|---|---|---|
| Projects (admin) | scroll 4000px → 470px; search lost; phone sort back to Status | 4000px → 4000px; search kept; sort still Number |
| Projects (field worker) | 4000px → 0px; search and sort lost | 4000px → 4000px; kept |
| Estimates | list → View → Close: 4000px → 286px, and the estimate opened already scrolled 286px down | 4000px → 4000px; the estimate opens at its top |
| Leads | 2500px → 276px; search lost | 2500px → 2500px; kept |
| Quotes | 2500px → 79px (search was kept: the page stays mounted) | 2500px → 2500px |
| Expenses (All Expenses) | 4000px → 0px; search lost | 4000px → 4000px; kept |
| Leads, desktop table | 1541px → 40px | 1541px → 1541px |
| Time tab (field): tap a day from 150px down | jumps to 0px | stays at 150px (S12) |

Why it happened: (a) search / filters / sort were plain component state, and
the list component is destroyed when a row opens; (b) the browser tried to put
the scroll back while the page was still showing its loader, so there was
nothing to scroll to. The comment in `useScrollToTopOnNavigate.ts` claiming
Back kept your place was wrong.

What changed:

- `src/hooks/useHistoryState.ts` — `useState` that is remembered per browser
  history entry and restored only on Back / Forward. A fresh visit from the
  menu starts clean (checked).
- `src/hooks/useScrollToTopOnNavigate.ts` — records each entry's scroll
  position, turns the browser's own restoration off, and on Back re-applies the
  position as soon as the page is tall enough; gives up the moment the user
  touches the screen. Also: `useKeepListScroll` for pages that swap list and
  detail without a route change (Estimates), and `data-scroll-restore` for
  lists that scroll in their own box (desktop tables).
- Projects loads through a cached query, so Back paints the list at once
  instead of the loader.
- Remembered: Projects (search, filters, sort, page, page size), Estimates
  (search, filters), Leads (search, filters, sort, page, page size), Quotes
  (search, filters, sort), Expenses (search, all filters, period, sort, page,
  expanded rows).

Known limits (not regressions):

- **Estimates**: View / Edit are still a swap inside the page, so the phone's
  Back *gesture* leaves Estimates. The form's own Close / Back button returns
  to the list where you were. Decision D14.
- **Desktop Projects table**: its row link does a full page reload (finding 5),
  which wipes everything remembered. Fixed by PR 3.
- **Expenses "View Project"** from a row menu: same full reload until PR 3.
- Tabs inside a page (Expenses, Time Entries) still reset the hidden tab's
  filters. Decision D9.
- Desktop Quotes and Estimates tables were not driven by the harness.

### 5. Full app reloads — FIXED in PR 3 (#236)

**Confirmed**: ten in-app links set `window.location.href`, which reloads the
whole app (bundle re-parsed, every query refetched, everything a page was
remembering gone). All ten now use React Router:

| File | Link |
|---|---|
| `src/pages/Projects.tsx` | Edit on a project card / row |
| `src/components/ProjectsTableView.tsx` | desktop project row |
| `src/components/ProjectsList.tsx` (×3) | desktop card branch — not rendered today (the page mounts this list on phones only); converted so the rule passes |
| `src/components/ExpensesList.tsx` | "View Project" in the row menu |
| `src/components/ExpenseAllocationSheet.tsx` | "View Project" |
| `src/components/EstimateActionsMenu.tsx` | "Create quote" |
| `src/components/schedule/ProjectScheduleView.tsx` | "Create Estimate" |
| `src/components/ExpenseImportModal.tsx` | "View Unassigned Project" |

Left alone on purpose: `window.location.reload()` for a new version (since
Dec 16 2026 all in `src/utils/appUpdate.ts`, CLAUDE.md Gotcha #99) and in
`ScheduleErrorBoundary.tsx` are deliberate reloads; `window.open(window.location.href, '_blank')` opens a second tab.

**Lint rule**: `eslint-rules/in-app-navigation.js` blocks assigning
`window.location` / `.href` and calling `.assign()` / `.replace()`. It is in
the normal ESLint config (editor) and runs on its own as
`npm run lint:navigation`, which `npm run pre-deploy` now calls — so the PR
check enforces it. (The full `npm run lint` still reports long-standing
problems elsewhere and cannot gate a PR yet.)

Harness (`no-full-reloads.mjs`), before → after: Edit on a project card
reloaded the app → no reload; Expenses > View Project reloaded → no reload;
desktop project row reloaded, and Back reloaded again → neither. With the
reload gone, the desktop Projects table now also keeps its scroll and search
on Back (1704px → 1704px).

### 6. Smaller issues in the pull code — FIXED in PR 1

| Issue | Fix |
|---|---|
| Spinner pushed the page down mid-drag (67px on Projects) | Indicator is an overlay; content does not move (0px) |
| Pull distance snapped from 60 back to 30 at the threshold | One constant resistance; distance never goes backwards (unit-tested) |
| No touch-cancel handler (a cancelled touch left the pull armed) | `onTouchCancel` resets without refreshing |
| Any expanded card or open filter panel turned the pull off (`[data-state="open"]`) | Only real overlays block: dialogs, sheets, drawers, menus/selects/popovers |
| A second finger (pinch) mid-pull | Resets the pull |
| Every touch re-rendered the wrapper | Gesture state is in refs; state changes only while a pull is visible |

### 7. Wasted loading — FIXED in PR 3 (#236)

- **Projects downloaded every quote and never read it.** Removed. Harness:
  1 `quotes` request per Projects load → 0.
- **`getCompanyBranding()` was not cached.** Measured 8 identical
  `company_branding_settings` requests on one page load and 18 after opening
  one more page. Now cached in memory for 10 minutes, shared between callers
  that ask at the same moment, and never caching "no row" (so the signed-out
  sign-in page cannot poison the signed-in app). Harness: 8 → 1, and 1 in
  total after the next page. Unit-tested (`companyBranding.test.ts`).

The rest of the wasted loading found by the sweep is in "The sweep" below
(W2–W20).

---

## Found along the way

| # | Where | Problem | Status |
|---|---|---|---|
| A1 | Expenses & Invoices | Pull-to-refresh reloaded estimates and invoices but **not the expense rows, totals or pending badge** — it spun and nothing visible changed | **Fixed in PR 1** (the pull now refetches the expense queries too) |
| A2 | Estimates | Realtime listener reloads the whole list on any estimate change by anyone. With finding 2 fixed it no longer blanks the page | Listed for decision (D1) |
| A3 | Every page | `profiles` fetched 4x and `user_roles` 3x per page load | In sign-in/session code — off-limits here. Listed for decision (D2) |

---

## The sweep

Whole-app search for problems of the same kind, admin and field-worker screens:

1. Touch and scroll — gesture code, scroll areas inside scroll areas, scroll locks left on, `100vh` heights.
2. Screens that blank or jump on reload, including after save / delete / status change.
3. Lost state — tabs, filters, sort, expanded cards, half-typed forms.
4. Wasted work — unused fetches, repeated fetches, whole tables for a few rows, full reloads.
5. Taps with no immediate response, or that can fire twice.

**State: all four searches are back.** Everything below came from reading code. An
item is only marked *verified* once it has been reproduced in the phone
harness. Call: **fix** (same kind, contained, screen otherwise unchanged) or
**decide** (changes how a screen works, needs a database change, or is a large
rewrite — see "For Chris to decide").

### Taps — no response, or can fire twice

A busy flag set on the first line of a handler does stop a double tap. These
are the handlers with no flag, a flag set after a network wait, or a flag the
button never re-renders from.

| # | Where | Problem | Call | State |
|---|---|---|---|---|
| T1 | `ChangeOrdersList.tsx` `handleApprove` | Approve stays live for 5–6 requests; a second tap can create a second **accepted** auto-quote on the same lines (doubles committed cost) or throw an error after the first succeeded. Reject/Delete have the same gap but are harmless | fix | **fixed in PR 6** — the three actions share one synchronous per-row guard (`useBusyKeys`). Read and type-checked; not driven in the harness (the approve chain needs six faked writes) |
| T2 | `QuoteForm.tsx` `handleSave` (+ `Quotes.tsx`, `useProjectData.tsx` `handleSaveQuote`) | Create/Update Quote never disables. Create retries on a duplicate number, so a double tap makes two quotes; two overlapping updates can double the line items | fix | **fixed in PR 6** — Save runs once (`useBusyAction`), the button greys out and says "Saving..." until the save and reload finish. Not driven in the harness |
| T3 | `project-routes/QuoteEditRoute.tsx` | "Update Quote" on the project-scoped edit page (`/projects/:id/estimates/quotes/:quoteId/edit`) reloads and navigates but **never writes the quote** (`QuoteForm` only hands the quote to `onSave`; this route's `onSave` ignores it; the project-side `handleSaveQuote` is insert-only) | decide (D3) | confirmed by reading |
| T4 | `PayeesList.tsx` / `PayeeForm.tsx` | Add/Update Payee reads a ref for `disabled`, so the button never greys out or says "Saving…"; second tap shows "Failed to save" after a success | fix | **fixed in PR 6** — the form guards itself and tells the list, whose buttons now grey out and say "Saving..." |
| T5 | `reports/SimpleReportBuilder.tsx` | Save Report can insert twice | fix | **fixed in PR 6** |
| T6 | `pages/TrainingAdmin.tsx` | Assign Training sends every assignee two e-mails on a double tap; content create inserts twice | fix | **fixed in PR 6** — Assign Training and Create/Update each run once |
| T7 | `FieldVideoCapture`, `BidVideoCapture`, `FieldPhotoCapture`, `BidPhotoCapture` | Upload button's busy flag flips only inside the upload hook, after the page has already waited on a file read — a double tap uploads the same video twice | fix (page-local flag; the offline queue is not touched) | **fixed in PR 6** — a page-local guard on all four screens; the upload hooks and the offline queue are untouched. Not driven in the harness (needs a camera capture) |
| T8 | `BidPhotoCapture`, `BidVideoCapture` | Says "uploaded" and throws the capture away when the upload failed (`upload()` returns null for both "failed" and "queued offline") | decide (D4) — the clean fix changes the upload hook that owns the offline queue | open |
| T9 | `ExpensesList.tsx` row menu Delete; quote attachment Remove; Role Management role "×" | One tap deletes, no confirmation. Revenues already confirm | decide (D5) | open |
| T10 | `ui/mobile-list-card.tsx` `handleCardTap` | Ignores a tap when any ancestor has `data-state`; Radix tab panels have one, so tapping a card body does nothing on Estimates, the project Estimates tab and the Documents hub (the ⋮ menu still works) | fix | **fixed in PR 6** — only a Radix element *inside* the card blocks the tap. Harness: list cards 60 → 60 before (nothing opened), 60 → 0 after |
| T11 | `notes/NoteComposer.tsx` | Clears the text and closes before the save is known to have worked; a failed save loses the typed or dictated note | fix (sheet stays open, "Sending…", until saved) | **fixed in PR 6** — the composer waits for the save; on failure the sheet stays open with the text. Harness (admin and field): "sheet closed, text gone" before, text kept after. Editing a note on the timeline waits the same way |
| T12 | `TimeEntriesCardView`, `receipts/ReceiptsCardView` (+ action hooks) | Approve / Reject / bulk buttons show nothing until the network answers; double tap gives two toasts. Receipt actions also call `auth.getUser()` first | fix | **fixed in PR 6** for the row Approve / Reject buttons on both lists — one request per double tap (harness: 2 writes before, 1 after), button says "Approving...". Bulk buttons and the `auth.getUser()` in the receipt hooks are unchanged |
| T13 | `schedule/FieldTaskCard.tsx` Mark Complete | No pending state (harmless duplicate) | fix | left as is — both taps write the same value (complete), so nothing visible happens |
| T14 | `WorkOrderCard`, `WorkOrdersTableView`, `Projects.tsx` delete/bulk, `PdfPreviewModal` download, `ClientsList`, `PayeesList` toggles, `TaskEditPanel` Save, `ProjectEditForm` | No in-flight state; `ProjectEditForm` sets its flag after a network validation | fix the phone-visible ones | **partly fixed in PR 6**: the work-order card's Mark Complete and Delete run once. **Rest fixed in PR 13** (`useBusyAction` / `useBusyKeys`): the desktop work-order table's Mark Complete, Projects delete / bulk status / bulk delete, the PDF download, Clients delete, Payees delete / bulk delete / bulk type, and Update Project (its flag was set after a network check). Added by reading; a double click could not be made to double-fire in the harness, so there is no before number. `TaskEditPanel` Save was left: it is a plain function that hands the task to the schedule page and does no saving of its own |
| T15 | `NoteCard` menu (16–20px) and Save/Cancel (24px), `mobile-list-card` ⋮ (32px), `NoteComposer` remove-attachment (24px) | Tap targets under 44px | fix by enlarging the hit area only, no visual change | **fixed in PR 6** — an invisible `::after` widens the tap area to about 44px on the note ⋮ and Save/Cancel, the card ⋮ and the remove-attachment ×. Nothing looks different. Class change only, not measured on a phone |

Checked and already guarded: the time-entry sheets, receipt add/edit, Approve
week, field and lead quick-action bars, lead screens, dispatch, expense /
revenue / estimate / change-order forms, allocation sheets, document upload
and edit, SMS, user admin.

### Wasted work — unused, repeated or oversized loading

Request counts are from reading the code, not a network trace.

| # | Where | Problem | Call | State |
|---|---|---|---|---|
| W1 | `utils/companyBranding.ts` + AppLayout, AppSidebar, `branded-loader`, Auth | Finding 7: no cache; 8–9 requests per load, again on every loader and every resume | fix | **fixed in PR 3** (8 → 1 requests) |
| W2 | `AppLayout.tsx` must-change-password check | `profiles` re-read on every navigation | decide (D2 — session-adjacent) | open |
| W3 | `hooks/useProjectData.tsx` | Field job hub loads every estimate version with all lines, all quotes, all expenses, change orders and a whole-company financials RPC that a field worker never sees. The RPC also runs after the rest instead of alongside | fix the ordering; decide (D6) skipping the admin data for field-only users | **fixed in PR 11** — `useProjectData(id, { officeData })`; field-only users get the project row only; for everyone else the financials RPC now runs alongside the other requests |
| W4 | `schedule/hooks/useScheduleTasks.ts` | Three one-after-another requests (`useProgressTracking`) whose result no field screen reads, and they hold the loader. Estimate lines fetched three times per hub load. Reload handler registered on both `visibilitychange` and `focus`, so every resume reloads twice | fix | **fixed in PR 7** — the three progress requests are gone from the field hub (nothing there read them) and a resume reloads the task list once, not twice. Harness: cost lookup 1 → 0, reloads on resume 2 → 1 |
| W5 | `notes/NoteComposer.tsx` → `useProjectNotes` | The closed composer on every mobile project page downloads the whole notes timeline | fix | **fixed in PR 7** — the composer no longer loads the timeline (`useProjectNotes(id, { loadNotes: false })`). Harness: 3 note downloads → 0 on the job hub |
| W6 | `ProjectDetailView.tsx` project switcher | ~205 projects loaded on mobile for a desktop-only popover | fix | **fixed in PR 7** — the list loads only in the desktop layout. Harness: 1 → 0 on a phone; desktop still shows 60 options |
| W7 | `schedule/MobileScheduleView.tsx` badges | Counts by downloading id lists | fix (head counts) | **fixed in PR 7** — four id-list downloads became four counts. Badges show the same numbers (7 notes, 4 photos in the harness) |
| W8 | `time-tracker/ReceiptsList.tsx` | `select('*')` on up to 1,000 receipts (includes the scan result blob), no stale time, refetched on every mount and focus | fix | **partly fixed in PR 7** — named columns only (no scan blob). The stale time was left alone: not every screen that adds a receipt refreshes this list, so a stale time could hide a new receipt for a minute |
| W8b | Receipt and media thumbnails | Full-size originals used as 40px thumbnails; `BidMediaGallery` images are not lazy | lazy: fix. Smaller files: decide (D7) | lazy part **fixed in PR 13** (`loading="lazy"` + `decoding="async"` on both lead gallery layouts). Smaller files: see D7 for the options |
| W9 | `utils/ownTimeEntries.ts` `fetchMyPayeeIds` | Looked up again, in series, inside 5 time queries (4 identical requests on the Time tab) | fix | **fixed in PR 7** — remembered for one minute, shared between simultaneous callers, never remembers a failure. Harness: 3 lookups → 1 on the Time tab. 5 unit tests |
| W10 | `time-tracker/MobileTimeTracker.tsx` | Effect keyed on the whole `user` object reloads on every resume **and swaps the screen for a loader, which unmounts an open entry sheet** (half-typed entry lost on app switch). A 1-second timer re-renders the whole screen for a clock that shows minutes. 500 projects loaded before first paint for one button | fix | reload-on-resume and loader **fixed in PR 4** (B2); the rest **fixed in PR 13**: the clock ticks every 15 seconds; the project list is a query that runs when "Open a job" is first tapped; the loader now waits on today's entries (what the screen shows), not on the project list |
| W11 | `useTrainingAssignments`, `EditReceiptDialog`, `useReportTemplates` | `auth.getUser()` on mount/open (Gotcha #63) | fix | **fixed in PR 13** — all three read `useAuth()`. My Training also stopped flipping its loader back on when it reloads after Mark complete |
| W12 | `pages/Quotes.tsx` | All quotes then all estimates with every line, one after the other; the realtime listener reloads both behind a full-screen loader on any quote change by anyone | fix (parallel, silent refresh) | **partly fixed in PR 7** — the two downloads run together instead of one after the other. The loader on reload was fixed in PR 4. The realtime listener is untouched (same family as D1) |
| W13 | `pages/Estimates.tsx` | Three serial requests; line items fetched with every estimate id in the URL and no paging, so it stops at 1,000 rows (list totals could be short) | fix | **fixed in PR 13** — the lines are embedded in the estimates request (the 1,000 limit then applies per estimate, not to the whole list) and the quotes request runs alongside: 2 requests together instead of 3 in a row |
| W14 | `pages/Expenses.tsx` | Downloads every estimate with lines for a prop `ExpenseImportModal` never reads, again after every approve/delete/allocate. Invoices data loads on every tab | fix | **fixed in PR 7** — the estimates download is gone, and with it the full-screen loader that waited for it (the page now shows straight away). Harness: 1 → 0. Invoices still load on every tab (left as is) |
| W15 | `pages/Projects.tsx` | Finding 7: all quotes downloaded and never read | fix | **fixed in PR 3** |
| W16 | `hooks/useTimeEntries.ts`, `pages/TimeEntries.tsx` | Statistics download nobody reads, after every list fetch. A 500ms timer re-renders the Receipts tab twice a second | fix | **fixed in PR 7** — the statistics download is removed (1 → 0 in the harness); the Receipts tab no longer re-renders twice a second (the timer still polls, but only changes state when the data changed) |
| W17 | `pages/Dashboard.tsx` | All projects loaded for a number that is never shown; one request per work order in a loop; Refresh blanks the page | fix | **partly fixed in PR 7** — the all-projects load is gone (1 → 0); Refresh was fixed in PR 4. The one-request-per-work-order loop is unchanged |
| W18 | `pages/WorkOrders.tsx` | Every expense row of every work order embedded to show a total; a fallback that repeats the same query | fix the dead fallback | fallback **removed in PR 13**. The embedded expense rows are unchanged (a total would need a database view or function) |
| W19 | `hooks/useBidMedia.ts` | The lead-media realtime channel is torn down and re-joined on every render (new query-key array each render in the effect deps). Fix stabilises an existing subscription; it adds none | fix | **fixed in PR 7** — the key is memoised, so the existing channel is joined once per lead page instead of on every render. No new subscription. Read and type-checked; the lead page renders in the harness, the channel itself is not observable there |
| W20 | Feature flags (2 requests per flag), `useUnreadMentions` (`*`, no stale time), `WorkerPicker` | Small repeats | fix where trivial | **partly fixed in PR 13** — `useDbFeatureFlag(name, { ask })`: the sidebar no longer asks for the Crew Dispatch flag for someone who is not an admin or manager; notifications have a 30s stale time (one answer shared by the bell, sidebar, page and Today strip); the worker list is a shared query. Still 2 requests per flag: folding them into one needs a request shape that could not be tried against the real database from this session, and a mistake there turns every flag off |

Root cause behind several: `user` from `useAuth()` is a new object on every
auth event, including every return to the app, so effects keyed on `[user]`
re-run on each resume. The auth context is off-limits; consumers should depend
on `user?.id`.

Found clean: the field v2 screens (Today, Time, Projects, Notes, assignment
detail), the paged expenses view, receipts admin data, dispatch, leads list,
clients, payees, profit analysis.

Not looked at in depth: Cost Analysis loading chain, report builder, Role
Management, Settings, SMS, training admin, estimate/quote form internals.

### Touch and scroll

Read from code, then five of the mechanisms reproduced in touch-emulated
Chrome against small static copies of the app's class strings ("probe") — not
the running app, and not a real phone.

| # | Where | What you see on the phone | Call | State |
|---|---|---|---|---|
| S1 | `hooks/useSwipeGesture.ts` — every photo / video viewer (Field Media, project Media, lead media, note attachments) | A plain **tap** is read as a swipe: tapping Delete, Edit, a comment box or the video controls jumps to the next photo (or closes the note viewer) first. The end position is only set on a move, so a tap compares against 0 or the last drag | fix | **fixed in PR 5**, verified before/after in the harness (1 of 4 → 2 of 4 on a plain tap, now stays) |
| S2 | `ChangeOrdersList.tsx` "+" button vs the project bottom bar | The round + sits on top of Attach in the Note / Camera / Attach bar | fix | **fixed in PR 5**, verified before/after in the harness (overlap 2352px² → 0) |
| S3 | `MediaCommentsList.tsx`, `notes/MentionTextarea.tsx` (phone @mention picker) | List is cut off and cannot be scrolled — only the first few comments / team members are reachable (`max-h` on a ScrollArea root never scrolls) | fix | **fixed in PR 5** (class change; by reading, not driven in the harness) |
| S4 | Bottom sheets that scroll themselves: `EstimateForm` Create New Project, `bids/TouchComposer`, `field/NextStopChip` stops | Sheet will not move under a finger, so lower fields and Save cannot be reached (every bottom sheet is `touch-none`; these three are their own scroller) | fix (`touch-pan-y`) | **fixed in PR 5** (class change; by reading, not driven in the harness) |
| S5 | `TimelineStoryView.tsx` (Field Media > Timeline) | A fixed-height scroll box inside the scrolling page: two scrolls fight | fix (flow in the page on phones; day headers stop sticking there) | **fixed in PR 5** (class change; by reading, not driven in the harness) |
| S6 | `ChangeOrderModal`, `PdfPreviewModal`, `OfficeDocumentPreviewModal` (`!h-screen`), `ChangeOrderForm` footer | In a browser tab Save/Cancel sits partly below the screen; the form wobbles sideways ~12px | fix | **fixed in PR 5** (class change; by reading, not driven in the harness) — height only; the form footer margins were left |
| S7 | `PdfPreviewModal.tsx` (job > Drawings & docs), `TrainingViewer.tsx` | PDF shown in an iframe: iPhone shows page 1 only with no scroll or zoom; Android Chrome shows a blank frame | decide (D11) | suspected — needs a phone |
| S8 | `NextStopChip`, Settings pills, old Time Tracker tabs, receipts select bar, lead timeline and media day headers | "Sticky" bars scroll away with the page. On a phone the window scrolls, and sticky pins to the nearest scroll container (`<main>`), which never scrolls | decide (D12) | probe-confirmed |
| S9 | Eleven list pages with the floating "+" (Projects, Expenses, Quotes, Time Entries, Work Orders, Leads, Clients, Payees, Estimates, Reports, Training admin) | Scrolled to the end, the + covers the right side of the last row (on Time Entries, part of Reject) | fix (bottom padding) | **fixed in PR 5**, verified before/after in the harness (overlap 666px² → 0 on Leads; same spacer on the other ten pages) |
| S10 | `notes/NoteLightbox`, `documents/DocumentPreviewModals`, `time-tracker/ProjectScheduleSelector` | The page behind an open viewer / picker still scrolls | fix | open (low) |
| S11 | `MentionTextarea` phone sheet, `QuickAddPayee` | Sheet opens with the keyboard up and its content behind it (React `autoFocus`) | fix | left as is — the keyboard staying up is what lets you keep typing the name after "@" |
| S12 | `FieldTimeLanding` day tap (`?date=`, replace), `TimeEntries` `?view=`, `Expenses` `?tab=` | Picking a day from lower down the Time page snaps the page to the top | fix (in the scroll hook: no top reset for a same-page REPLACE) | **fixed in PR 2**, verified (150px → 0 before, stays at 150px after) |
| S13 | `ProjectNotesTimeline.tsx` on a phone | A note with a long link makes the whole list slide sideways | fix | **fixed in PR 5** (class change; by reading, not driven in the harness) |
| S14 | `ProjectPicker`, `WorkerPicker` inside the time-entry sheet | A scroll that starts on the short list moves the list, not the form | fix (`overscroll-contain`) | **fixed in PR 5** (class change; by reading, not driven in the harness) |
| S15 | `index.html` viewport (no `viewport-fit=cover`) | iPhone safe-area insets probably read as zero: bottom bars may not clear the home indicator | decide (D13) | suspected — needs a phone |
| S16 | Photo viewers | Panning a zoomed photo sideways may flip photos | fix with S1 | **fixed in PR 5** with S1 (no swipe while pinch-zoomed) |

Found clean: the filter sheet, the time-entry / receipt / copy-day sheets, the
project section sheet, popovers and selects (Gotchas #48, #77), scroll locks
(none left on), the field v2 screens, bottom-bar padding, mobile grids
(Gotcha #78).

### Blanking screens and lost state

One root cause sits behind several of these (and behind W10): every time the
app comes back to the front, the sign-in library re-announces the session and
the auth context hands out a **new `user` object**. Every effect keyed on
`[user]` runs again. Fix on the consumer side — depend on `user?.id`.

| # | Where | What you see on the phone | Call | State |
|---|---|---|---|---|
| B1 | `notes/NoteComposer.tsx`, `ProjectNotesTimeline.tsx` edit | Same as T11: the note is cleared before the save is known to have worked | fix | **fixed in PR 6** — see T11 |
| B2 | `time-tracker/MobileTimeTracker.tsx` (admins, managers, admin+field, flag-off field workers) | After unlocking the phone or switching back, the tracker flashes "Loading time tracker..." and a half-typed time entry or receipt is gone. Probably also when returning from the camera on Android | fix (`[user?.id]`, never flip the loading flag back on) | **fixed in PR 4**, verified before/after in the harness |
| B3 | `contexts/RoleContext.tsx` | Roles are refetched on every resume; one failed request empties them and the app swaps to the wrong role's screens until a full reload | decide (D8 — role/session code) | open |
| B4 | `pages/Settings.tsx` | Start changing your phone number, glance at a text, come back: the field shows the old value | fix (`[user?.id, isAdmin]`) | **fixed in PR 4**, verified before/after in the harness |
| B5 | `schedule/MobileScheduleView.tsx` + `useScheduleTasks` | A failed background reload replaces the job's task list (and an open note sheet) with "Couldn't load the schedule" although the tasks are still in memory | fix (error card only when there are no tasks) | **fixed in PR 4** (same one-line pattern; by reading, not driven in the harness) |
| B6 | `pages/Quotes.tsx` | Whole page flashes "Loading quotes..." after status change, attach, save, delete, accept — and on any quote change by anyone (realtime). On `/quotes/new` that wipes the half-typed quote | fix (same as Projects: never set loading back to true) | **fixed in PR 4** (same one-line pattern; by reading, not driven in the harness) |
| B7 | `QuoteForm.tsx` seed effect (+ `QuoteEditRoute`, `Quotes.tsx`) | Editing a quote, switch to e-mail for the vendor's PDF, come back: every number typed is back to the saved value (the form re-seeds whenever data refetches) | fix (seed once per quote id) | **fixed in PR 4**, verified before/after in the harness |
| B8 | `pages/WorkOrders.tsx` | Blanks to "Loading work orders..." after every action, including cancelling the create dialog | fix | **fixed in PR 4** (same one-line pattern; by reading, not driven in the harness) |
| B9 | `hooks/useLineItemControl.ts` (Cost Tracking) | Mark a line final / allocate and the page is replaced by "Loading line..." and returns at the top | fix (loading flag only — no calculation touched) | **fixed in PR 4** (same one-line pattern; by reading, not driven in the harness) |
| B10 | `pages/RoleManagement.tsx` (+ `CreateUserModal`) | Page becomes skeletons after every role change; after creating a user the "copy the temporary password now" screen never shows | fix | **fixed in PR 4** (same one-line pattern; by reading, not driven in the harness) |
| B11 | `RejectTimeEntryDialog.tsx` (time entries and receipts) | Rejection reason is lost if the reject fails | fix | **fixed in PR 6** — the reject handlers now answer true/false and the dialog only clears and closes on true. Harness: "dialog closed, reason gone" before, reason kept after |
| B12 | `useExpensesQuery.ts` / `ExpensesList.tsx` | All Expenses shows "No expenses found" between keystrokes while searching, so the page jumps | fix (keep previous rows while the next search loads) | **fixed in PR 4**, verified before/after in the harness |
| B13 | `pages/Dashboard.tsx` | Refresh replaces the whole dashboard with a loader | fix | **fixed in PR 4**, verified before/after in the harness |
| B14 | `ActivityFeedList.tsx` | "Load more" throws the feed away and scrolls it to the top | fix | **fixed in PR 4** (same one-line pattern; by reading, not driven in the harness) |
| B15 | `Expenses.tsx`, `TimeEntries.tsx`, `MobileTimeTracker.tsx` tabs | Filters and list state reset when you look at another tab inside the page and come back | decide (D9) | **fixed in PR 12** — `useKeepVisitedTabs` (Radix tabs) and `KeepMounted` (hand-rolled view switch); 11/18 before, 18/18 after in `tab-filters.mjs` |
| B16 | `QuoteForm.tsx` line-item effect | New quote: ticking another line resets the costs already typed on the other lines back to the estimate — can save wrong numbers | decide (D10 — data-entry behaviour) | open |
| B17 | `useTimeEntries.ts` / `TimeEntriesTable.tsx` | Desktop table blanks and loses scroll after approve / reject / delete | fix | **fixed in PR 4** (same one-line pattern; by reading, not driven in the harness) |
| B18 | `schedule/ProjectScheduleView.tsx` (desktop Gantt) | Blanks on every task save and on any line-item edit company-wide | fix (never set loading back to true) | **fixed in PR 4** (same one-line pattern; by reading, not driven in the harness) |
| B19 | `timesheet/TimesheetWeek.tsx` | Team week flashes zero hours when stepping weeks | fix | open (low) |
| B20 | `contracts/ContractsListView.tsx` | Blanks after deleting a contract | fix | **fixed in PR 4** (same one-line pattern; by reading, not driven in the harness) |
| B21 | `pages/TrainingViewer.tsx` | Android in a browser tab: rotating restarts the video behind a loader | fix | open (low) |
| B22 | `ChangeOrdersList.tsx` | A new or edited change order does not appear until you leave and return | fix (reload after the modal saves) | **fixed in PR 4** (same one-line pattern; by reading, not driven in the harness) |

Also noted: `use-mobile.tsx` now treats every iOS device, iPads included, as
mobile — CLAUDE.md Rule 35 still says iPads land on the desktop side.

Found fine: the field v2 screens, the time-entry and receipt sheets (seeded
once, close only on success), project detail loader, estimate edit form,
expense / revenue forms, leads, clients, payees, dispatch, receipts admin,
payment applications.

Not audited: SMS, import history, estimate analytics, QuickBooks (flag off),
line-item reports, timesheet grid, revenues list internals.

---

## For Chris to decide

| # | Question | Recommendation |
|---|---|---|
| D1 | Remove the Estimates realtime listener? (A2) | **DONE in PR 11.** The listener is gone. The list reloads on pull-to-refresh, after a save or delete, and quietly when the app comes back to the front after a minute or more (a failed background reload keeps the rows and shows no error). What changes for the user: an estimate someone else edits no longer appears on its own while the page sits open; it appears on the next pull, save or return to the app. |
| D2 | Cut the repeated `profiles` / `user_roles` requests on every page load? (A3) | **DONE in PR 10.** Per load: 1 role read + 1 password-flag read (was 3 + 3). Per page change: 0 (was 1). The password flag is re-read at most once a minute per user; a "must change" answer is never remembered. Login tested for each role in `roles.mjs`. Still there and cheap: `profiles.full_name` once for the sidebar and the last-active update. Original note: Yes, but as its own change with a login test on each role — it lives in sign-in/session code, which this work was told not to touch. |
| D3 | Make "Update Quote" on a project's quote edit page actually save? (T3) | **DONE in PR 8.** The project pages and the Quotes page now share one save (`utils/quoteSave.ts`). A failed save stays on the form. Found on the way and fixed by the same change: a NEW quote made inside a project was saved without its discount and without its change-order line links. Original note: **Yes — this is the most serious thing found.** Editing a quote from inside a project shows "Saving", returns to the list and writes nothing. The same edit from the Quotes page in the sidebar does save. Fix: use that same save for both. Not done here because it changes what a screen does to financial records and cannot be tested against the live database from this session. |
| D4 | Lead photo/video capture says "uploaded" when the upload failed (T8) | **DONE in PR 9.** The upload hook now also reports which of three things happened (uploaded / queued offline / failed); the queue code itself is unchanged. A failed capture stays on screen with "did not upload"; offline says queued only. The phone's Attach bar no longer calls a queued file a failure. Left as is: the two desktop upload boxes and the Log-touch attach still call a queued file "failed" (offline at a desk is rare, and a touch cannot carry a file that has not uploaded). Original note: Yes, fix. The clean fix changes the lead upload hook, which also owns the offline photo queue, so it was left alone. |
| D5 | Ask "are you sure?" before one-tap deletes: an expense, a quote attachment, a user's role (T9) | **DONE in PR 9** with the shared confirm dialog. Original note: Yes for all three. Revenues already ask. |
| D6 | Stop loading estimates, quotes, expenses and company financials on the field worker's job screen (W3) | **DONE in PR 11.** Field-only users: 1 request from the shared loader instead of 12. Admin, manager and admin + field are unchanged (checked on phone and desktop). The only caller of the loader is `ProjectDetailView`; every field-only screen under it reads the project and nothing else from it. |
| D7 | Make receipt and media thumbnails small files (W8b) | **Option 1 DONE (2026-12-16, Chris left the call to me).** Receipt photos (add, and replace on edit) and photos from a job's bottom bar (Camera / Attach) are shrunk to 1920px before they are stored. The capture time is read from the photo first. PNG screenshots are stored as they are. If a photo cannot be shrunk it is stored full size; a save never fails because of it. The full-size original is no longer kept. New photos only: existing ones are unchanged, so old receipts still load a large file for their thumbnail. Options 2 and 3 below are still open if old photos need fixing. Check: `shrink-photos.mjs`. |
| D8 | Keep the last known roles when the role lookup fails on resume (B3) | **DONE in PR 10** (`RoleContext`): a failed re-check keeps the roles; the first lookup is tried three times; roles are re-checked when the app comes back (at most once a minute) and when the connection returns, so a role an admin removes still reaches an open app. Found and fixed on the way: on every page load there was a gap where the user was known but the roles were not, and the app painted a no-role version of itself — a field worker's phone started three office data requests before switching to the field screens. `AuthContext` was not changed. Residual: a cold start where the lookup fails all three times still opens with no roles until the next return to the app corrects it. Original note: Yes. Today one failed request after the phone wakes can drop a field worker onto admin screens until a full reload. It is role/session code, so it was left alone. A one-line alternative in the auth context (keep the same `user` object when the id has not changed) would fix B2, B3, B4 and W10 together. |
| D9 | Keep filters when switching tabs inside a page — Expenses, Time Entries, old Time Tracker (B15) | **DONE in PR 12.** A tab is built the first time it is opened and then stays mounted, hidden, while another tab shows. Nothing loads for a tab never opened. One side effect to know about: the Receipts tab on Time Entries has its own live listener (`useReceiptsData`); once opened it now stays connected while you are on the Time Entries tab — see D16. |
| D10 | New quote: ticking another line item resets costs already typed on other lines (B16) | **DONE in PR 8** (`utils/quoteLineSelection.ts`, unit-tested): a line that stays ticked keeps what was typed; a line unticked and ticked again starts from the estimate. Original note: Yes, fix — it can save wrong numbers. Left alone because it changes data-entry behaviour in a financial form. |
| D11 | On phones, open PDFs in the phone's own viewer instead of an in-page frame (S7) | **DONE (2026-12-16, Chris left the call to me).** On a phone or tablet the PDF dialog shows no in-page frame: one large **Open PDF** link (opens the file in the device's own viewer) and Download. Desktop keeps the in-page preview. Covers job Drawings & docs, quote documents and PDFs attached to notes (all use `PdfPreviewModal`). The training viewer already had its own phone layout with a Download button and was left alone. Rule for which devices: `src/utils/nativePdfViewer.ts` (unit-tested). Check: `pinned-chip-pdf.mjs`. **Not seen on a real phone**: that the link opens the viewer from the home-screen app. |
| D12 | Make "sticky" bars really stick on phones — next-stop chip, tab strips, day headers (S8) | **Chip DONE (2026-12-16, Chris left the call to me); the rest left as is.** On a phone the next-stop bar is pinned under the header while there is a stop to show (`fixed`, with a placeholder keeping its room, so nothing shifts or is covered). "No assignment today" is not pinned. Tablets are unchanged (the bar still scrolls away there: pinning it needs the sidebar's width). The other bars (Settings pills, old Time Tracker tabs, receipts select bar, lead day headers) still scroll with the page; making them stick means making the inner page area the scroller on phones, which is the large change. Check: `pinned-chip-pdf.mjs`. |
| D13 | Add `viewport-fit=cover` so iPhone safe areas are honoured (S15) | **Left as it is, on purpose (2026-12-16, Chris left the call to me).** It moves the top and bottom padding of every screen at once, the app runs under a see-through status bar (`black-translucent`) so the header would move too, and none of it can be checked without a real iPhone. Nobody has reported the bottom bars crowding the home line. If they do: add `viewport-fit=cover` to the viewport tag in `index.html`, then look at the top and bottom of every main screen on an iPhone before publishing (and check the Lovable Publish dialog keeps the tag, Gotcha #31). |
| D15 | **New (found 2026-12-16).** On a phone a new quote cannot be made at all: the form shows "Items in this quote · 0 items" with nothing to tick, so Create Quote stays off. The desktop table has the checkboxes; the phone layout lists only lines that are already ticked | **DONE (2026-12-16, Chris left the call to me).** Making a NEW quote on a phone lists every estimate and change-order line with its box, a count ("2 of 4 selected") and Select All / Clear; a tap anywhere on a row ticks it. Editing or viewing a quote still lists only that quote's own lines. Check: `quote-saves.mjs` (D15 rows). |
| D16 | **New (found 2026-12-16).** Four more whole-table live (realtime) listeners of the kind D1 removed from Estimates: the Quotes list (`pages/Quotes.tsx`, `quotes-changes`), the Time Entries page (two: the pending count and receipts, `pages/TimeEntries.tsx`) and the Receipts tab (`hooks/useReceiptsData.ts`). Each reloads its list whenever anyone changes any row. Since PR 12 keeps an opened tab mounted, the Receipts one stays connected while you are on the Time Entries tab. The other listeners in the app are tied to one project or one lead and were left alone | **DONE (2026-12-16, Chris left the call to me).** All four removed. Quotes: reloads after your own save, delete or status change, on pull, and quietly on return to the app or window (never while a form is open). Time Entries: the two tab badges are plain count queries, refreshed at once by every action on the page, re-checked every two minutes while the page is on screen, and refreshed with both lists on return. Receipts tab: refreshed by every action on it and on return. Shared hook `useRefreshOnReturn` (listens for the tab coming back AND the desktop window getting focus, at most once a minute). Check: `no-live-listeners.mjs` (13 of 26 on main, 26 of 26 after). Still live, on purpose: listeners tied to ONE project, lead or quote. |
| D14 | Estimates: make View / Edit a real page address, so the phone's Back gesture returns to the list instead of leaving Estimates | **DONE in PR 12.** `/estimates/new`, `/estimates/:id`, `/estimates/:id/edit` (same page component, like Quotes). Back gesture and the form's own Close both return to the list at the same place with the search kept; reloading on an estimate's address shows that estimate; the old `?create=work_order` / `?projectId=` links land on the New address; an address for an estimate that does not exist shows the list. |

### D7: the choice

What is true today (read from the code, 2026-12-16):

- **Receipts** are stored exactly as the phone took them (up to 15 MB each) in a private bucket, and the receipt lists use that same file for the 40px thumbnail. This is the heaviest case.
- **Job photos** taken on the capture page and **lead photos** are already shrunk to 1920px (about 0.3–0.6 MB) before upload. Job photos added from the **bottom bar** (Camera / Attach) are not; they go up full size (the gallery averaged 2.9 MB a photo in July).
- Every gallery uses the stored file as its thumbnail. There are no small copies for photos (videos have one).

Three ways to fix it. They are not exclusive.

| | What it does | Helps old photos? | Cost and risk |
|---|---|---|---|
| **1. Shrink before storing** (recommended first) | Receipts, and job photos from the bottom bar, are resized to 1920px before upload, as the capture pages already do | No, new ones only | Free. No database change. The full-resolution original is not kept (1920px is still easy to read for a receipt). For job photos the capture time is read from the photo before it is shrunk, as today |
| **2. Resized links** | The server makes a small copy on request (Supabase image resizing; the media report already uses it) | Yes, every existing photo at once | Supabase bills $5 per 1,000 different photos resized in a month, after the first 100 (Pro plan; from their pricing page, 2026-12-16). Simple for job photos (public bucket). For receipts and lead photos (private buckets) each thumbnail needs its own signed link: either one extra request per thumbnail or a new database column to keep the link |
| **3. Store a small copy** | The phone makes a ~400px copy at upload and stores both | No, unless a one-time job makes copies for old photos | Free to run. Receipts need a new database column; changes the upload code for receipts, job photos and leads (the lead path includes the offline photo queue) |

Option **1** is done (2026-12-16). Decide on **2 for job photos** after a month of seeing what option 1 did. Option 3 only if you want to keep full originals and have fast lists without a monthly fee.

---

## Needs a real phone

Nothing here has been run on a real iPhone or Android phone.

**PR 1 — iPhone, from the home-screen icon:**

1. Projects: scroll halfway down, then drag down a little. It should only scroll. No spinner, no reload.
2. Projects: flick up and down fast a few times. The list should always follow the finger.
3. Projects: at the very top, pull down slowly. A round spinner appears over the list; the list does not jump down. Let go past about a thumb's length: it reloads and the rows stay on screen.
4. Change the sort to Number, then pull to refresh. The sort should still be Number afterwards.
5. Pull down a little and let go early. Nothing reloads.
6. Open the menu (top right), try to pull down behind it. Nothing reloads.
7. Repeat 1 and 3 on Estimates, Expenses & Invoices (All Expenses tab), Clients and Time Entries.
8. On All Expenses, pull to refresh: the "Loaded N of N" line and rows should stay put.

**PR 2 — iPhone, from the home-screen icon (after it is merged and published):**

1. Projects: type something in search, change the sort to Number, scroll well down, open a job, then go Back (swipe from the left edge). Same place, same search, same sort.
2. Same on Leads and Quotes (open a row, swipe Back).
3. Estimates: scroll down, open an estimate from its ⋮ menu → View. It should open at the top. Tap Close: the list is where you left it. (Since PR 12 the swipe-Back gesture does the same — see the PR 12 list below.)
4. Expenses & Invoices → All Expenses: search, scroll down, open the menu and go to another page, swipe Back.
5. Open Projects from the menu again: it should start at the top with an empty search.
6. Time tab: scroll down a little, tap a day in the week strip. The page should not jump to the top.

**PR 3 — iPhone (after it is merged and published):**

1. Projects: open a card's ⋮ menu → Edit. It should open straight away, with no full-screen loader in between. Back returns to the list where you were.
2. Expenses & Invoices → All Expenses: a row's ⋮ menu → View Project. Same: no loader, and Back returns to the expense list with your search still there.
3. Moving between pages should no longer flash the logo loader as often.

**PR 4 — iPhone (after it is merged and published):**

1. Time Tracker (the tabbed one you see as an admin): start a manual time entry, type a note, switch to another app for a few seconds and come back. The sheet and the note should still be there.
2. Settings: start changing your phone number, lock the phone, unlock it. The number you typed should still be there.
3. Expenses & Invoices → All Expenses: type in the search box. The rows should stay on screen while it searches, not flash "No expenses found".
4. Quotes: change a quote's status from the list. The page should not flash "Loading quotes...".
5. Open a quote from inside a project → Edit, type in Notes, switch apps for 30 seconds or more, come back. What you typed should still be there. (Save from this screen works since PR 8.)
6. Dashboard: ⋮ → Refresh. The dashboard should stay on screen.

**PR 5 — iPhone (after it is merged and published):**

1. Open a job's photos, tap a photo, then tap things in the viewer (the ✕, Info, Edit, the comment box). The photo should stay put. Swipe sideways to change photo.
2. Pinch-zoom a photo and drag it sideways: it should pan, not jump to the next photo.
3. A photo with several comments: the comment list should scroll.
4. In a note, type @ : the list of people should scroll with a finger.
5. Leads → open a lead → Log touch (with the keyboard up, or on a small phone): the sheet should scroll so Save is reachable.
6. A project's Change Orders: the round + should sit above the Note / Camera / Attach bar, not on top of Attach.
7. Scroll to the very end of Projects, Leads or Quotes: the last row should be fully visible above the + button.
8. Field Media → Timeline: one smooth scroll, not a box that scrolls inside the page.

**PR 6 (taps):**

1. Estimates: tap the body of an estimate card (not the ⋮). It should open.
2. In a project, tap Note, type a line, turn on airplane mode, tap send. The
   sheet should stay open with your words in it and show "Failed to add note".
   Turn airplane mode off and send again.
3. Time Entries → All entries: tap Approve twice fast on a pending entry. One
   "approved" message, not two.
4. Reject an entry with airplane mode on: the reason you typed should still be
   there.
5. Take a photo or video in a project and tap Upload twice fast: one photo in
   Media, not two. (This one could not be tested without a camera.)
6. The small ⋮ on a note and on a list card should be easier to hit.

**PR 7 (less loading):**

Nothing here should look different. These are things to notice, not steps:

1. A job page (the hub with Schedule / Photos / Drawings / Notes) should open a
   little faster on a weak signal, and the four count badges should be right.
2. Expenses & Invoices should open without the full-screen "Loading expenses…".
3. The Time tab should fill in a little faster.
4. Leave a job page open, switch to another app and come back: the task list
   should not flicker twice.

**PR 8 (quotes save):**

1. Inside a project, open a quote → Edit, change the notes or a cost, tap
   Update Quote. Open it again: the change should be there. **Do this on the
   SYS-TEST sandbox project first** — it was only tested against a fake
   database.
2. New quote on a computer: tick two line items, type a cost on one, tick a
   third. The cost you typed should still be there.

**PR 9 (deletes ask first; lead capture):**

1. All Expenses: a row's ⋮ → Delete Expense. It should ask first. Cancel
   leaves it alone.
2. Role Management: the × on a role badge should ask first.
3. A quote's attached document → Remove should ask first.
4. Leads → open a lead → Camera, take a photo with airplane mode on. It should
   say the photo is saved to send later, not "uploaded". (The lead **video**
   page got the same change but could not be driven in the test.)

**PR 10 (roles and sign-in):**

1. Sign out and sign in as yourself and, if you can, as a field worker. Each
   should land on the right home with no bounce back to the sign-in page.
2. As a field worker: leave the app in the background for a few minutes in a
   place with poor signal, then come back. The five bottom tabs should still
   be there (before, a failed check could show the office screens).

**PR 11 (field job screen; Estimates):**

1. As a field worker, open a job. It should open faster on a weak signal and
   look the same: job name, address, Schedule / Photos / Drawings / Materials
   / Notes.
2. As an admin, open the same job on the phone: the money summary and the
   Manage rows should be there as before.
3. Estimates: leave it open, switch apps for a few minutes, come back. The
   list should refresh without flashing or losing your place.

**PR 12 (tab filters; Estimates addresses):**

1. Expenses & Invoices → All Expenses: type a search, tap Invoices, tap All
   Expenses. The search should still be there.
2. Time Entries → Receipts: tap Pending, go to Time Entries, come back. Pending
   should still be on.
3. Estimates: scroll down, open one, then **swipe Back from the left edge**.
   You should be on the Estimates list at the same place (before, this left
   Estimates). Same after Edit, and after the + button.

**PR 13 (small cleanups):**

Nothing should look different. The tabbed Time Tracker's "Open a job" list
shows "Loading jobs…" for a moment the first time it opens.

**PRs 14–17 (#248–#251, the last decisions):**

1. New quote on the phone: Quotes → + → pick a project and a vendor. Every
   line item should be listed with a box; tick two, type a cost, Create Quote.
   **Do this on the SYS-TEST sandbox project first.**
2. Add a receipt with the camera. Open it afterwards and zoom in: the small
   print should still read clearly. (Photos are now stored at 1920px.)
3. In a job, take a photo with the bottom bar's Camera. In Photos it should be
   the right way up and filed under today.
4. Open a PDF (a job's Drawings & docs, or a quote's attached document). You
   should see one **Open PDF** button, not a preview. Tap it: the PDF opens in
   the phone's own viewer with scroll and zoom. Check that you can get back to
   the app afterwards, from the home-screen icon in particular.
5. As a field worker with a job assigned today: scroll down the Today page.
   The orange next-stop bar should stay just under the header, with no gap and
   nothing hidden behind it. On an iPhone with a notch, check the bar is not
   cut off at the top.
6. Time Entries: approve an entry. The count on the tab should drop at once.
7. Quotes and Receipts: nothing should look different. A change made by
   someone else shows up when you pull down, or when you come back to the app.

**App update flow (PR 18) — iPhone, from the home-screen icon, after a publish:**

1. Close RCG Work completely (swipe it away), open it again. Settings → App Updates should show the new version with "You're on the latest version". No tap needed.
2. With the app open on any list, publish. Switch to another app for three minutes, come back and do not touch the screen. Within a few seconds it reloads once and says "RCG Work is up to date".
3. Same, but come back within twenty seconds, or with a time entry half filled in. It must NOT reload. On a plain screen one message appears, "A new version is ready", with an Update button; with a form open the message waits until the form is closed.
4. Tap Update. The screen reloads within a few seconds and says "RCG Work is up to date".
5. Settings → App Updates → Check for updates, right after a publish: the card itself says "A new version is ready" with an "Update now" button, and no second message floats over it.
6. Sign out after a publish: the sign-in page switches to the new version by itself.

Could not be tested from a cloud session: whether the installed iPhone app reports
"came back to the app" the way Chromium does, and how fast the hand-over to the new
version is on a phone. If step 2 does not switch by itself on the iPhone, step 4
still works; say so and the automatic part can be looked at again.

**A screen that does not load after a publish (PR 19):**

7. On a phone that already has this fix: open the app, publish, then (without closing the
   app) open a screen you have not opened yet in that session, such as KPI Guide or Time.
   It should either open normally or reload once and then open. It must never show
   "Something went wrong / Importing a module script failed".
8. If "This screen did not load" appears, tap Reload: the app comes back on the new
   version, on the screen you asked for.

What happened on 2026-12-17, for the record: rcgwork.com was serving the latest build, but
the phone was still running a build from the afternoon before (the server log shows it
sending the pre-fix request for job 225-065), so the note was not asked for, and the first
not-yet-loaded screen it opened asked the server for a file that no longer existed. A phone
on a build from before this fix can show that old screen once more after a publish; closing
the app fully and reopening it gets past it.

**Things only a real phone can show:**

- iOS rubber-band: at the top, iOS also bounces the whole page while you pull.
  The spinner and the bounce may both show. If that looks wrong, say so.
- Whether the pull distance feels right (about 130px of travel arms it — the
  same as before, minus the bug).
- Android (crews): the same list, in Chrome from the home-screen icon.

---

## Notes for the next session

- `claude/confident-ride-fwzvca` is PR 1's branch. Later PRs each get their own
  `claude/mobile-…` branch off `main` so they can be open at the same time.
- PRs 2–7 (#235–#240) were a stack: each branch was cut from the one before it.
  They were squash-merged in order on 2026-12-16. After each merge the next
  branch conflicts with `main` on a plain `git merge origin/main` (main holds
  the earlier PR as one commit; the branch holds the same changes plus more on
  the same lines). When `git diff origin/main <previous PR head>` is empty, the
  branch already contains everything on main, so `git merge -s ours origin/main`
  is the right merge — check the tree is unchanged afterwards. If that diff is
  not empty, someone else changed main: do a real merge and resolve by hand.
- PRs 8–13 (#241–#246) were done one at a time instead: work on a local
  branch cut from the open PR's head, and when that PR merges, move only the
  uncommitted work onto the new main (`git stash push -u`, `git checkout -B
  <branch> origin/main`, `git stash pop`). Nothing to resolve.
- PRs 14–17 (#248–#251) and the required-note feature (#247, Rule 50 in
  CLAUDE.md; not part of this plan) were each built on
  `claude/confident-ride-fwzvca`, restarted from `main` after every merge.
- A PR opened as a draft and marked ready in the same second can start two
  check runs that cancel each other (#243 did). The `pre-deploy` check then
  reads "cancelled", not "failed": re-run that one job once.
- Could not be tested from a cloud session: any save against the real
  database (quotes, estimates), the real sign-in service, a real camera (lead
  video capture), and a real phone. `rcgwork.com` is not reachable from here,
  so "is it published?" has to be answered by Chris.
- The app update check (`scripts/mobile-harness/app-update.mjs`) has two parts.
  Part 1 runs on the dev server. Part 2 needs two production builds: it makes
  them itself with `--build`, or takes `UPDATE_BUILDS=<dirA>,<dirB>`. After a
  service worker changes hands, Playwright stalls on any navigation while
  requests are intercepted, so part 2 opens a new browser for each case. Never
  run a page against the real backend to get round that: the fake stays on.
- The dev server needs `npx vite --host 127.0.0.1` in containers without IPv6.
- `npm run pre-deploy` is the CI gate; it does **not** run tests. Run
  `npx vitest run` yourself.
- Local dev talks to the live database. Use the harness. If something real
  must be saved, only the SYS-TEST sandbox project.
