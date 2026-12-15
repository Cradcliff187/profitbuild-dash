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
| **1** | Pull-to-refresh: false refreshes, blanked lists, blocked scrolling, pull polish (findings 1, 2, 3, 6) | **In review** — branch `claude/confident-ride-fwzvca` |
| 2 | Back keeps search, filters, sort and scroll (finding 4) — Projects, then Estimates, Leads, Quotes, Expenses | Not started |
| 3 | No full app reloads on in-app links; stop wasted loading; lint rule (findings 5, 7) | Not started |
| 4+ | What the sweep finds, grouped by type | Sweep in progress |

**Merge hold:** after PR 1 merges, nothing else merges until Chris confirms PR 1
is good on his iPhone. Later PRs can be opened and tested, not merged.
Publishing is always Chris, in Lovable.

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

### 4. Back loses your place — PR 2 (not started)

From 4,000px down Projects, open a job, go Back: lands near the top with sort,
search and filters reset (all held in page state that is thrown away). The
comment in `useScrollToTopOnNavigate.ts` and CLAUDE.md Gotcha #80 say Back
keeps your place; on a phone it does not.

### 5. Full app reloads — PR 3 (not started)

In-app links that use `window.location.href` reload the whole app (sign-in
check, roles, flags, branding, every chunk) instead of changing screens:

| File | Line (main `aac7c2b`) | Link |
|---|---|---|
| `src/pages/Projects.tsx` | 286 | Edit on a project card / row |
| `src/components/ProjectsList.tsx` | 526, 580, 592 | phone card: open project, estimates, details |
| `src/components/ProjectsTableView.tsx` | 252 | desktop row |
| `src/components/ExpensesList.tsx` | 1354 | "View project" in the row menu |
| `src/components/ExpenseAllocationSheet.tsx` | 665 | project link |
| `src/components/EstimateActionsMenu.tsx` | 70 | "Create quote" |
| `src/components/schedule/ProjectScheduleView.tsx` | 676 | "Go to estimates" |
| `src/components/ExpenseImportModal.tsx` | 2439 | "Go to projects" |

Deliberate reloads that stay: `main.tsx:30` and `Settings.tsx:344` (app
update), `ScheduleErrorBoundary.tsx:92` (error recovery).

### 6. Smaller issues in the pull code — FIXED in PR 1

| Issue | Fix |
|---|---|
| Spinner pushed the page down mid-drag (67px on Projects) | Indicator is an overlay; content does not move (0px) |
| Pull distance snapped from 60 back to 30 at the threshold | One constant resistance; distance never goes backwards (unit-tested) |
| No touch-cancel handler (a cancelled touch left the pull armed) | `onTouchCancel` resets without refreshing |
| Any expanded card or open filter panel turned the pull off (`[data-state="open"]`) | Only real overlays block: dialogs, sheets, drawers, menus/selects/popovers |
| A second finger (pinch) mid-pull | Resets the pull |
| Every touch re-rendered the wrapper | Gesture state is in refs; state changes only while a pull is visible |

### 7. Wasted loading — PR 3 (not started)

- `Projects.tsx` downloads every quote and never uses the result.
- `getCompanyBranding()` is not cached. Measured in the harness: **8–9
  identical `company_branding_settings` requests on one page load**.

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

**State: searching.** Confirmed candidates get listed here with file, symptom
and a call: *fix* (same kind, contained, screen otherwise unchanged) or
*decide* (changes how a screen works, needs a database change, or is a large
rewrite).

_(results pending — updated in the next commit)_

---

## For Chris to decide

| # | Question | Recommendation |
|---|---|---|
| D1 | Remove the Estimates realtime listener? (A2) | Yes. It reloads the list for every admin whenever anyone edits any estimate, and it is the pattern CLAUDE.md Gotchas #53/#55 moved away from. Pull-to-refresh and reload-after-save cover it. Not done here because removing it changes how the screen behaves. |
| D2 | Cut the repeated `profiles` / `user_roles` requests on every page load? (A3) | Yes, but as its own change with a login test on each role — it lives in sign-in/session code, which this work was told not to touch. |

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
- The dev server needs `npx vite --host 127.0.0.1` in containers without IPv6.
- `npm run pre-deploy` is the CI gate; it does **not** run tests. Run
  `npx vitest run` yourself.
- Local dev talks to the live database. Use the harness. If something real
  must be saved, only the SYS-TEST sandbox project.
