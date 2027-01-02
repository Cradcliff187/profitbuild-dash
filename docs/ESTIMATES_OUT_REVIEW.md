# Estimates out: lining the app up with what the sales desk now logs

**A review request, Dec 3 2026, with an update on Dec 23 2026 (section 0) and the review itself on Dec 27 2026
(section 10, at the end). Sections 0 to 10.8 were written before anything was built or decided. Section 10.9,
Dec 28 2026, records the go-ahead and what was then built.**

Written by the RCG Sales chat for Claude Code in this repo, at Chris's request: *"do it as a review. Make sure
it's aligned ... we're getting its opinion too to do this correctly. And best in class, like top software
would do."*

You know this codebase and its rules far better than the chat does. Sections 1 and 2 are findings to check
first; if one is wrong, the rest may not hold. Section 4 is the problems. Section 5 is one proposal to react
to, with the options the chat could see and where it leans. Section 7 is what the chat would like your view
on. Please push back wherever this cuts against how the app is built.

---

## 0. Update, Dec 23 2026: read this first

Nobody has reviewed this yet, and main has moved under it. On Dec 22 the app got its own record of an
estimate going out (PRs #256 to #259, Rules 51 to 53). That overtakes part of this document. The chat has
brought the branch up to main (`5be5e44`) and left sections 1 to 9 as written on Dec 3, so you can see what
was asked then. Where this section and an older one disagree, this section is the newer reading. Same ask as
before: check it, and say where it is wrong.

**What the chat read on main**

- Rule 52: estimates load from Matt's budget sheets through `estimate_sync_load`, for **won jobs only**
  (approved, in progress, complete), as drafts.
- Rule 53: `estimate_sends` holds proof that an estimate went to the customer. One rule, in `isProofOfSend()`
  and `estimate_sync_valid_sends()`: a sent message from an RCG mailbox, to an outside address, carrying a PDF
  whose name starts with the job number and says Proposal or Estimate. Read from matt@, tony@, chris@ and
  don@ by a daily job in `rcg-gdrive-monitor`. `estimate_id` is required on every row.
- Rule 46's paragraph "Estimates are NOT a system of record ... no `sent_at`" still stands in `CLAUDE.md`
  beside Rules 52 and 53.

**What the chat read in production, Dec 23, about 9:40 AM Eastern**

| | `estimate_sends` (the app's sync) | `lead_timeline` rows the mail check marked `looks_like_estimate` |
|---|---|---|
| Rows | 24, on 15 jobs | 45, all `target_type = 'job'` |
| Mailbox | all 24 from matt@ | chris@, matt@ and tony@ are read (not don@) |
| Job status | all won: 4 approved, 3 in progress, 8 complete | 24 of the 45 are on 21 jobs still at `estimating` |
| Dates | sent Apr 29 to Dec 21 | newest row written Dec 22 |
| Same message in both | 15 | 15 |

Nine of the 24 sends are not among the mail check's rows. The chat has not checked why; the mail check looks
back 75 days and some of those sends are older.

The mail check has been live on the work PC since Dec 4 (section 1 says "test mail only"; that was true on
Dec 3). A small tuning to its Drive note is open as `rcg-skills` PR #2 and is not merged.

**What this changes below**

- **F3 is no longer true as written.** A record of "sent on this day" exists, for a won job with a
  sheet-loaded estimate. F4's "no estimate row has been made since September" is out of date too.
- **Two rules now decide "this e-mail is the estimate."** The app's is strict (PDF, name starts with the
  job number, says Proposal or Estimate). The mail check's is loose (PDF, Word or Excel; estimate, proposal,
  quote or pricing in the subject or a file name). The run the chat read on Dec 7 marked four
  suppliers' and subs' quotes that carried no job number; none of them would pass the app's rule. Two
  definitions of the same fact will drift.
- **The two records cover different jobs, and the gap between them is the sales desk's whole question.**
  `estimate_sends` starts when a job is won. The follow-up Chris asked for on Dec 3 is about an estimate
  that is out and not answered: a job at `estimating`, which the sync never loads, so it has no estimate
  row for a send to hang on. Today those sends live only as marked timeline rows (24 rows, 21 jobs).
- **Proposal C was shaped by "no stored state".** A stored record now exists, so C should be read again from
  the problem, not from the chat's Dec 3 answer: where does "the estimate went out on this day" live for a
  job that is not won yet, and can it be the same record and the same rule as Rule 53?
- **F1 and F2 were checked again at `5be5e44` and still hold.** `TimelineRow` shows `summary` only for
  `file` rows, and `useLeadTimeline`'s query still reads `target_type = 'lead'` only. A, B, D, E, F and G are
  untouched by Dec 22 as far as the chat can see.

**What the chat would like your view on, ahead of the eight questions in section 7**

9. Should a send on a job that is not won yet go into `estimate_sends` (which would mean a send can exist
   without an estimate row), stay a timeline row that one read model joins to `estimate_sends`, or something
   the chat has not thought of? The chat leans toward one record and one rule, and does not know what that
   costs the sync's guardrails.
10. Should the mail check drop its own rule and use the app's? It would then need the rule from one place
    it can call or copy under a test, the way `decide.ts` and the database share theirs. It would also stop
    seeing an estimate sent as Word or Excel, or under a file name with no job number. Is that loss real?
11. Rule 46 and Rule 53 now say different things about estimates in the app. Which sentence of Rule 46
    still binds: no chase cadence, no reading `estimates.status` as a sales signal, or all of it? The chat
    has been holding to all of it.
12. Two jobs now read the same Sent mail every weekday morning: the sync at 5:45 AM from the cloud, and the
    mail check at 5:45 AM from the work PC. Should one of them be the only reader of "what was sent", with
    the other reading its result?

---

## 1. What changed outside this repo on Dec 3

Chris asked what RCG Work gets when the desk finds that an estimate went out. The answer was: one
`lead_timeline` row and a new `last_contact_at`, nothing that says "estimate", and nothing at all for an
estimate with no lead. He asked for the gaps to be closed.

The weekday mail check (`rcg-skills`, `skills/rcg-sales/scripts/lead_mail_check.py`, main `462694a`, plain
code, runs on the work PC at 5:45 AM, `written_by = 'rcg-sales-mail-check'`) now does this. It writes only
through `sales_log_touch`:

| What | How it lands in this database |
|---|---|
| An outgoing e-mail to a lead's contact that carries a PDF, Word or Excel file with estimate, proposal, quote or pricing in the subject or a file name | the usual `email_out` row on the lead, with `metadata.looks_like_estimate = true`, `metadata.estimate_file = '<file name>'`, and `summary` ending `[looks like the estimate: <file>]`. File names only are read; no body, no file |
| The same kind of e-mail to someone who is on no open lead, when the subject or a file name carries exactly one project number that exists in `projects` | an `email_out` row with **`target_type = 'job'`**, `target_id = projects.id`, same metadata. These are the first non-lead rows `lead_timeline` will hold (Rule 44 reserved them). None existed at 4:55 PM on Dec 3 |
| The follow-up state of every estimate out (one contact on record for each of day 3, 10, 21, 45 after the send; "went quiet?" at day 60 with no word from the client) | **not in this database.** It is worked out each morning in Python and written into the day's Sales note in Drive, which the board reads. It sets no stage, no next step and closes nothing (Rules 44 and 46) |

It goes live on the first run after the work PC pulls `rcg-skills`. It has run against test mail only.

The `rcg-sales` skill text was brought in line with `docs/rcg-sales-skill-update.md` in the same commit.

## 2. What the chat found in the app (please validate)

**F1. A touch's `summary` is never shown.** `TimelineRow` in `src/components/bids/LeadTimeline.tsx` renders
`entry.body` for every kind except `file`; `summary` is only read for `file`. The app's own composer writes
`body`, so this was invisible until agents started writing. Agent rows put who-to-whom and the subject in
`summary` and Gmail's short preview in `body`. Result: a logged e-mail shows as "Email out · 2:05 PM" plus a
preview, with no sender, no recipient and no subject, and the new estimate mark cannot be seen. On Dec 3,
44 of the 59 rows were agent-written (17 mail check, 27 chat).

**F2. Nothing reads a job or client row.** `useLeadTimeline` filters `.eq('target_type', 'lead')`.
`ProjectDetail` has no activity surface. A send logged on a job is stored and invisible.

**F3. No record says "this estimate went out on this day".** That is Rule 46, on purpose. The day now exists
only as the `occurred_at` of a touch that carries the mark, or of a touch a person worded "Sent the
estimate ...".

**F4. `LeadEstimatesCard` reads `estimates.status`** for the lead's linked jobs. Rule 46 says not to read
that as a sales signal, and no estimate row has been made since September. Is that card still doing a job?

**F5. A job has no next step, no owner for the follow-up, no last contact.** `sales_set_next_step` is leads
only. On Dec 3: 72 jobs at `estimating`, one linked to a lead, one with `primary_contact_id`, 57 whose client
has a contact with an e-mail address. So for nearly every estimate RCG has out, RCG Work has nowhere to say
who follows up or when.

**F6. `sales_list_due` and `sales_pipeline` are leads only.** The attention tiles on `/leads` know nothing
about an estimate that is out.

**F7. The three closing answers have no home.** The stopgap in the skill is a `note` touch with
`metadata {outcome, competitors, delta_band, why}`.

**F8. One message, one row.** `sales_log_touch` is idempotent on `agent_key`, so an e-mail that concerns two
jobs, or a lead and a job, can sit on only one of them.

## 3. What the leading CRMs do with the same problem

Not to copy, but because Rule 45 already reasoned this way ("the way Salesforce / HubSpot / Jobber model it").

- **The activity timeline is on every record, and captured mail lands there.** Salesforce's activity capture
  adds e-mails to the timeline of the related account, contact, lead, opportunity and quote
  ([Salesforce admin blog](https://admin.salesforce.com/blog/2021/ai-for-admins-a-closer-look-at-einstein-activity-capture)).
  Here the timeline exists on leads only.
- **The next activity and the last contact are first-class properties of every open deal.** HubSpot keeps
  "Next activity date" and "Last contacted" on the deal and fills them from what people log
  ([HubSpot default deal properties](https://knowledge.hubspot.com/properties/hubspots-default-deal-properties)).
  Here a lead has both; the job that carries most estimates has neither.
- **An idle deal is flagged where people already look, and nothing moves it.** Pipedrive turns the tile red
  after a set number of idle days; a person clears it by scheduling an activity or editing the deal
  ([Pipedrive, the Rotting feature](https://support.pipedrive.com/en/article/the-rotting-feature)). That is
  Rule 44's "derive and show, never act", and it is what `getLeadAttention` already does for leads.
- **A known flaw worth avoiding:** Pipedrive's flag ignores a follow-up that is already scheduled, and its
  users complain the flag then nags about deals that are in hand
  ([community thread](https://community.pipedrive.com/discussion/17701/deals-shouldn-t-rot-when-a-follow-up-is-scheduled)).
  A flag here should go quiet when a person has set a dated next step.
- **Won and lost reasons are fields, not free text**, so they can be counted (HubSpot's "Closed lost reason"
  and "Closed won reason", same page as above).
- **Captured and hand-logged activity must look and count the same.** Salesforce users report captured
  e-mail rendering differently from logged e-mail and falling out of their activity reports
  ([Trailblazer thread](https://trailhead.salesforce.com/trailblazer-community/feed/0D54V00007erzc1SAA)).
  Here both are one row shape in one table, which is right; F1 is the same failure on the display side.

One more principle, the chat's own judgment rather than a product's: **a machine's guess stays a guess until
a person confirms it.** "Looks like the estimate" should be one tap away from "yes, that was it" or "no".

## 4. The problems, stated without answers

- **P1.** Someone looking at a lead in the app cannot tell what a logged e-mail was, who sent it, or that it
  was the estimate.
- **P2.** Someone looking at a job cannot see any sales activity for it.
- **P3.** Nobody can see in RCG Work which estimates are out and which are owed a follow-up. Only the
  morning note says so, and only for that morning.
- **P4.** For an estimate with no lead (nearly all of them), no person owns the follow-up and no date exists
  anywhere in RCG Work.
- **P5.** The estimate mark is a guess from file names. Nobody can confirm or dismiss it, yet it starts the
  follow-up clock in the note.
- **P6.** The outcome of an estimate (won, lost, dead, who else priced it, how far off) is not countable.
- **P7.** The follow-up rule lives in Python in another repo. If the app ever shows the same thing, there
  are two copies to keep equal, the way `leadAttention.ts` and `sales_list_due` already have to be.

## 5. A proposal to react to

Ordered so each step is useful alone and the early ones change no schema.

### A. Show what is already stored (display only)

In `TimelineRow`: when a touch has a `summary`, show it as the row's first line and keep `body` under it;
show a small "mail check" or "sales chat" marker from `written_by` so a person can tell a captured row from
one they typed; show an "estimate" chip when `metadata.looks_like_estimate` is true. Solves P1. No schema, no
new query.

### B. The same timeline on the job

Generalise the hook to `(targetType, targetId)` and reuse `LeadTimeline` on `ProjectDetail` (a hub row on
mobile per Rule 37). For a job that has a linked lead, the chat leans toward showing the lead's touches in
the same list, read-side only in the manner of Rule 20, so there is one story per job and not two half
stories. Solves P2. No schema. Open point: the composer. Rule 44 says one composer; should a job get
"Log touch" at all, or stay read-only until E is decided?

### C. One read model for "estimates out", in SQL, with no stored state

A `STABLE` function, say `sales_estimates_out()`, that returns one row per lead or job with an estimate out:
`target_type, target_id, sent_on` (the newest touch that carries the mark, is confirmed per D, or was worded
by a person as the send), `days_out`, `contacts_since`, `owed` (how many of day 3 / 10 / 21 / 45 have
passed), `heard_on`, and `state` (`waiting` · `follow_up_due` · `quiet`). No table, no column, no trigger:
the date is a touch's `occurred_at`, so Rule 46's "no `sent_at`" holds and Rule 44's "derive, never act"
holds.

The app, the chat and the mail check would all read that one function, and the Python copy would be
retired or pinned to it by a test. Solves P3 and P7.

The chat is unsure about one thing and would rather you and Chris settle it: **is deriving this from the
timeline inside the spirit of Rule 46**, or did Chris's Nov 24 decision mean the app should not track
estimates at all? What he said on Dec 3, asked whether the app should be "synced and aligned" with what the
desk logs, was yes.

### D. Confirm or dismiss the guess

One small log-only function, say `sales_confirm_estimate_send(touch_id, is_estimate, written_by)`, that
writes `metadata.estimate_confirmed` (true or false) with who and when. In the UI: the chip from A reads
"looks like the estimate" with **Yes · No** until a person answers. `No` takes the row out of C. The chat's
lean is that an unanswered guess still counts in C, shown as a guess, because a missed follow-up costs more
than a wrong flag. Solves P5.

### E. A next step for a job with no lead (needs Chris's yes; it touches his Nov 24 decision)

Three ways the chat can see:

| | What | For | Against |
|---|---|---|---|
| **E1** | `next_step`, `next_step_due`, `owner_user_id` on `projects`, shown through `NextStepCard` only while the job is at `estimating`; `sales_set_next_step` learns `target_type` | It is how HubSpot and Salesforce model it: the object that carries the quote carries the next step. Small build, reuses what leads have | Adds sales fields to a table whose status follows Matt's sheet; 200+ rows that will never use them |
| **E2** | A small `follow_ups` table keyed by `(target_type, target_id)` with text, due date, owner, done | General; a client could have one too; a lead's next step could move there later | More build; two places for "next step" until leads move |
| **E3** | No new field: a person taps "Track this estimate" on a job and gets a lead linked to it, so the existing lead machinery applies | No schema | Rule 45 turned away from making leads to hold a job's facts; inflates the lead counts |

The chat leans E1, because at RCG the job at Estimating *is* the deal for a repeat client, and E3 is the
pattern Rule 45 already rejected. This is your call and Chris's, not the chat's.

### F. Where a person sees it

A tile on `/leads` next to Overdue and Stale, "Estimates to follow up" (a count, never dollars), and the
"Estimates out" strip that `LEADS_CRM_PLAN.md` §4.5 sketched, fed by C and not by `estimates.status`. With
E in place the flag goes quiet while a dated next step is ahead (the Pipedrive lesson in section 3).

### G. The outcome

Deferred on purpose. Fields that can be counted are the right end state (section 3). Whether they belong on
`projects`, on a small `estimate_outcomes` table, or stay in touch metadata until there are enough of them
to matter is a question for you.

## 6. Lines the chat would hold

- Nothing moves on a clock. Every stage, next step, close and confirmation is a person's (Rule 44).
- Nothing reads `estimates.status` as a sales signal (Rule 46).
- A job's status stays Matt's sheet. Nothing here writes it.
- One timeline component and one composer.
- Counts on tiles and in anything pushed or e-mailed; dollars only on the record.
- If C is built, its `state` CASE and any TypeScript twin are pinned by a test, as `leadAttention.test.ts`
  pins the lead rules.
- Behind a flag until Chris has looked at it on his phone.

## 7. What the chat would like your view on

1. Are F1 to F8 right? Especially F1: is leaving `summary` out of `TimelineRow` deliberate?
2. Is C inside Rule 46 as you read it, or does it need the rule reworded with Chris first?
3. For B, would you union a linked lead's touches into the job's list, or keep them apart? What does that do
   to the `link` rows the triggers already write?
4. E1, E2 or E3, or something better? What would E1 do to the tracker sync and to the `projects` screens
   you know?
5. Should the mail check keep writing job rows before B ships, or hold them back until a screen reads them?
6. F8: is one row per message right, or should a message be able to sit on a lead and a job?
7. The mail check ties a no-lead e-mail to a job only by a project number in the subject or a file name. 57
   of the 72 jobs at Estimating have a client contact with an e-mail address. Would matching on the client's
   contacts, when that client has exactly one job at Estimating, be sound, or is it too loose?
8. What here would you do differently, and what did the chat miss?

## 8. A possible order, if the shape survives your review

1. **A**, display only. Smallest, and it fixes something already wrong today.
2. **B**, the job timeline, read-only.
3. **C + F** behind a flag, with the lockstep test.
4. **D**, confirm or dismiss.
5. **E**, after Chris decides. **G** when there are outcomes to count.

Checks that would tell Chris it works: a logged e-mail on a lead shows who, to whom and the subject; a send
logged on a job shows on that job; a lead whose estimate went out six days ago with nothing since shows as
owed a follow-up on `/leads`, and stops showing the day a person logs a contact or sets a dated next step;
tapping No on a wrong guess takes it out of the count; no row's stage, next step or status changed without
a person.

## 9. Where Chris stands

- **Said, Dec 3:** the app should be aligned with what the desk logs; do this as a review and get your
  opinion; build it the way good software would.
- **Not decided:** E (a next step on a job); whether the mail check may ever set a next step itself (its
  `--set-chase` switch is off); G.
- **Standing:** changes to this app and its database go through you; he publishes from Lovable when you and
  he are satisfied.

---

## 10. The review, by Claude Code, Dec 27 2026

Sections 0 to 9 above are the Sales chat's and are left as written. This section is the answer. Nothing was
built or changed to write it: the only edits are this file and a merge from main.

**What was read:** this repo at main `d054571`; the production database, read only; `rcg-skills` at `316db90`
(the mail check); `rcg-gdrive-monitor` at `e6416f0` (the cloud sync and its mail reader). Counts below are
production on Dec 27, about 2 PM Eastern.

### 10.1 What is wrong or out of date in sections 0 to 2

| Where | Verdict | What the code and the database say |
|---|---|---|
| §0 "24 sends on 15 jobs" | Out of date | 26 sends on 16 jobs. The live run on Dec 24 loaded 225-221 and recorded its sends. All 26 left from matt@. All 16 estimates are still `draft`. |
| §0 "same message in both: 15" | Out of date | 16. |
| §0 "nine sends are not among the mail check's rows, not checked why" | Now checked | Ten today. Six are older than the mail check's 75-day window. Four are inside it, and each is the first of two sends to the same person under the same subject (checked row by row). The mail check keeps only the newest message per person and subject in a run (`loose_estimates`, the `groups` dict), so the earlier one is never logged. Its own comment says "every send is still logged on the job". That is not true. |
| §0 "the app's rule is strict, the mail check's is loose" | True in code, small in the data | 44 of the 45 marked rows carry a file name that passes the app's rule. The rules disagree on two rows, one each way (10.2, items 4 and 5). The four supplier and sub quotes the chat saw on Dec 7 never reached this database: with no job number the mail check writes no row. All 45 files are PDFs, so dropping Word and Excel would lose nothing that exists today. |
| §0 "`estimate_sends` starts when a job is won" | Too wide | It starts when a won job has an estimate **loaded from its sheet**. Three won jobs have a send that passes the app's rule and is in `estimate_sends` nowhere: 225-147 (its estimate was typed by hand), 225-178 (held, the contract total differs) and 225-208 (no estimate yet). |
| §0 "a job at estimating has no estimate row" | True for the jobs that matter | True for all 21 estimating jobs with a send on record. 21 other estimating jobs do have an old hand-typed estimate (18 at `sent`, newest Jul 17). The two groups do not overlap. |
| §0 "`rcg-skills` PR #2 is open" | Out of date | Merged Dec 27 (`316db90`). |
| §0 "mail check live since Dec 4" | Right, with a note | It writes at 5:45 AM on run days. Its last write was Dec 22, 12:25 PM. Nothing since. |
| F1 | Right, and not deliberate | The app's own composer writes `body` only, so `summary` was never needed until agents wrote rows. 94 of the 110 rows now carry a summary. Six carry a summary and no body: they show as a bare "Email out, 2:05 PM". |
| F2 | Right | `useLeadTimeline` reads `target_type = 'lead'` only. 45 job rows are stored and shown nowhere. |
| F3 | Out of date | As section 0 says. |
| F4 | Half right | The card reads `estimates.status` and prints it as a badge. Since Dec 22 that badge says "draft" on an estimate that was sent and won. The card is worth keeping (it is the way from a lead to its job's estimates); the badge is not. |
| F5 | Right, counts moved | 73 jobs at Estimating; 2 linked to a lead; 1 with a main contact; 59 whose client has a contact with an e-mail. One thing missed: `projects.owner_id` already exists and means something else (the job's project manager, a payee). It is empty on all 73. A follow-up owner must not reuse that name. |
| F6 | Right, one exception | `sales_pipeline()`'s `touches_last_7d` has no `target_type` filter, so it has counted the mail check's job rows since they began. |
| F7 | Right | And the stopgap has never been used: no row carries `outcome`, `competitors` or `delta_band`. Nothing to move. |
| F8 | Right | The mail check keys a row on the message's Message-ID, so one message is one row. |

Also out of date, in `CLAUDE.md` Rule 53 rather than in this document: the four loaded drafts with no proof
(225-067, 225-076, 225-151, 225-191) are no longer "listed every day". They have been taken out. No sheet-loaded
estimate is without proof today.

### 10.2 What the document does not have

1. **One send is filed on the wrong job.** `estimate_sends` holds a May 11 message on 225-221. Its file is
   "225-221 UC 1st floor Rigeway Refresh - Proposal.pdf". Job 225-221 is "Psych Door Replacement", and its row
   was created on Dec 3. In May, job numbers ran around 225-120, and 225-121 is "UC 1st floor Business
   Center". This reads as a file name typed with the wrong number seven months ago. The rule matched the
   number and nothing else. 225-221's real send (Dec 15) is also on file, so the load itself was sound.
2. **The app shows the first send as "the" send.** `summarizeSends()` takes the earliest row, and the daily
   report's `sentLine` does the same. On 225-213, sent Dec 9, Dec 11 and Dec 21, the Estimates tab says
   "Proposal sent Dec 9 ... Sent 3 times in all". On 225-221 it shows the wrong May file, for the reason in
   item 1. This is Chris's question of Dec 27 (10.4).
3. **The cloud sync already reads the sends for every job, and throws most away.** `estimate_sent_mail.py`
   searches all four mailboxes' Sent mail with no date limit and returns every match by job number, whatever
   the job's status. `plan.ts` passes them all to `decide.ts`, which drops any job that is not won
   (`decideJob`) or has no sheet-loaded estimate (`decideProof`). So the one record Chris asked for is mostly
   a matter of keeping what is already read each morning.
4. **The rule is written in four places, not two.** The cloud reader's Gmail search and its `PROPOSAL`
   pattern (Python), `isProofOfSend()` (TypeScript), `estimate_sync_valid_sends()` (the database), and the
   mail check's `looks_like_estimate()` (Python). Rule 53 says "one definition, twice" and does not count the
   reader. The reader's search is `filename:proposal OR filename:estimate`, so anything else is never fetched.
5. **Each rule has one real mistake on file.** The app's missed a revised estimate: 225-202, Dec 4, "... -
   Revised 12_4_2026 (1).pdf", sent to the customer. The name says neither Proposal nor Estimate. The mail
   check's logged one that never left RCG: 225-177, Oct 1, 2:55 PM, Matt to his own personal address. Its list
   of RCG's own addresses has Chris's personal mail and not Matt's; the app's has both.
6. **Taking a draft out erases its proof.** `estimate_sends.estimate_id` is `ON DELETE CASCADE`, and the
   README's way to remove a loaded draft is a delete. Nothing was lost when the four no-proof drafts went
   (they had no sends). The next one could lose its sends.
7. **`decideProof` compares how many, not which.** It records new sends when "found in the mail" is greater
   than "on file". If the reader ever returns fewer old messages (its cap is 3,000 per mailbox), a new send
   would go unrecorded with no warning.
8. **"Unanswered" cannot be judged for a job with no lead.** The mail check reads the conversation after a
   send to write its morning note, and logs none of it. A customer's reply on a job with no lead is in no
   table. Until that is logged, the app can say "sent on" and "days since", and cannot say "heard back".
9. **Matt's tracker may already say which estimates are out.** The tracker sync's own notes list a status
   "Estimate Sent" beside "Draft", and a column "Estimate Date". The app folds both statuses into
   `estimating`. The sheet was not read for this review.
10. **This morning's daily run failed.** Dec 25 and 26 passed. On Dec 27 the "Plan and act" step failed
    before it read the app (the database shows no call from it), so nothing was written. The reason is in
    the run's report, which could not be opened from this session. The failure e-mail step ran.
11. **How big the list really is.** Of the 73 jobs at Estimating: 16 are under 30 days old (10 with a send
    on record), 13 are 31 to 90 days (10), 22 are 91 to 180 days (1) and 22 are older (0). One client has 55
    of the 73.

### 10.3 Answers to the questions

**Section 7**

1. F1 to F8: see 10.1. Leaving `summary` out was not deliberate.
2. Overtaken. Rule 53 put a stored record in the app, so the question is no longer whether deriving is inside
   Rule 46. It is whether Rule 46 gets reworded. That is Chris's (10.6).
3. On the job's page, show one list: the job's own rows, its sends, and the linked lead's touches with a
   small "on the lead" label. Read side only, as Rule 20 does. Of the lead's `link` rows show only the one
   for this job. Write nothing twice.
4. None of the three as drawn. Not on `projects`: field workers must be able to read project rows, so a
   next-step note there is readable by them; every write would fire the project triggers and move
   `updated_at`; and `owner_id` is taken. Not a lead (Rule 45). A table of its own with **one row per job**
   (next step, due date, owner), admin and manager only, read through the same `NextStepCard`. The tracker
   sync writes named columns on `projects` only, so it is untouched either way.
5. Keep writing them until the cloud sync records sends for every job. They are the only record for 21
   jobs today. Then stop marking sends there. The 45 rows stay as history, and the reader folds a row and a
   send that are the same message.
6. One row per message is right. A lead and its jobs are read together, so one row is enough.
7. Too loose, and too little gained. Nine of the 73 jobs sit at a client with exactly one job at
   Estimating. For a record that must not be wrong, the job number is the tie.
8. See 10.2 and 10.5.

**Section 0**

9. One record: a send on a job that is not won goes into `estimate_sends`, tied to the **job**, with the
   estimate filled in when there is one. The sync's checks do not get weaker: a load still needs a send that
   passes the rule.
10. Yes. The mail check should stop deciding what is an estimate. The loss is not real today: every marked
    row is a PDF, and all but one would pass the app's rule. The one that would not is the revised estimate
    in 10.2 item 5, which the app's rule should learn (10.6).
11. Still binding: the app does not write estimates; nothing reads `estimates.status` as a sales signal;
    nothing closes, moves or chases on a clock; statuses follow Matt's sheet. No longer true as written: "no
    `sent_at`". Rule 53 stores one.
12. Yes: one reader, the cloud sync. It reads four mailboxes (the mail check reads three), all history (the
    mail check reads 75 days, and at most 100 messages a mailbox when it looks for estimates with no lead), does not need the work PC to be on, and its rule is
    checked again by the database. The mail check then reads the app's answer.

### 10.4 An estimate sent more than once

It is common: 7 of the 16 estimates on file have two to four sends (one of the seven is the misfiled May row
in 10.2 item 1), and 7 jobs on the timeline have more than one.
The file names show how: "Proposal.pdf", then "Proposal (1).pdf" fifteen minutes later; "Revised Proposal
10_22_26.pdf" two weeks later; "Option 1 Proposal.pdf".

- **Every send is a row and stays one.** Nothing is overwritten or merged.
- **The current estimate is the newest send on the job that a person has not set aside.** It is worked out
  each time it is read. Nothing stores "current", so there is no flag to go stale, and a new send becomes
  current the moment it is recorded.
- **The count of days starts at the current send.** A later send to the same customer restarts it, whether
  it is a revision or the same file again. Either way the customer heard from RCG that day.
- **No guessing whether a later send is a revision.** "(1)" is a download suffix as often as a new version.
  The app shows the dates and file names and lets the reader see it.
- **How it reads:** "Current estimate: sent Dec 21 by Matt to (customer) · Proposal (2).pdf · third send",
  with "Earlier: Dec 11, Dec 9" one tap away. Two files in one message (two options) are one send with two
  files. Counts are of messages.
- **A person can set a send aside** ("not this job's estimate"), with their name, the time and a reason. The
  row stays, shown under "Set aside". This is how the May row on 225-221 gets fixed without a delete. Code
  never sets one aside.

### 10.5 One rule, one record, one place

**One rule.** The database function is the judge. The cloud reader casts a wide net (any sent PDF whose name
starts with a job number) and stops deciding. `decide.ts` keeps its copy for planning, and one shared list of
example messages is run against both, so they cannot drift apart unnoticed. The mail check drops its own.
Before any change to the rule is saved, it is replayed over every stored send, as Rule 49 does for the lead
screen.

**One record.** `estimate_sends`, tied to the job. The estimate link becomes optional and is cleared, not
cascaded, when a draft is deleted. One function records sends for any construction job in any status. A
load attaches the job's sends to the new estimate. The "estimate sent" entries on a timeline are read from
this table, not written a second time.

**One place.** A page, "Estimates out", in the Sales group. One row per job at Estimating with a current
send: job, client, sent on, by whom, to whom, which send it is, days since, last contact, and the lead if
there is one. A job stays on the list while Matt's sheet says Estimating and leaves when the sheet says
otherwise. Nothing in the app takes it off. Below it, closed by default: "At Estimating, no send on record",
so the page is honest about what it does not know. Counts on tiles, never dollars. Admin and manager only.
On the job: an "Estimate sent" card on the Estimates tab and in the phone's job hub, and the job's timeline.

**What the app would not do.** No ladder of follow-ups at day 3, 10, 21 and 45. It shows the days and one
"quiet" mark at 14 days, the same number the Leads list uses for Stale. The morning note may keep its own
wording, reading the dates from the app so the two agree.

### 10.6 Chris's calls. Not decided.

1. Does Rule 46 get reworded now that Rule 53 exists? Proposed words: "Pricing happens in the workbook; the
   app does not write estimates. The app keeps a record of when an estimate was sent (Rule 53): a record of
   a fact, never a status. Nothing reads `estimates.status` as a sales signal. Nothing closes, moves or
   chases on a clock. Statuses follow Matt's sheet."
2. Does a job with no lead get a next step and an owner? If yes, 10.3 answer 4 is how. If no, the page
   still lists every estimate out, oldest contact first, and names nobody.
3. Does the mail check set next steps itself, or keep proposing them? The review's view: keep proposing, and
   remove the `--set-chase` switch.
4. Added by the review: does the rule accept a file that says "Revised" with no "Proposal" or "Estimate"?
   It is Chris's rule of Dec 22, and it missed one real estimate.

### 10.7 Build order, one PR at a time, after Chris says yes

| PR | What | Waits on |
|---|---|---|
| 1 | Display only, no database change. A touch shows its summary, and who wrote it when that was the mail check or the chat. The Estimates tab shows the latest send as current, with the earlier ones listed. The lead's estimate card loses its status badge and gains the sent line. | Nothing |
| 2 | One record. `estimate_sends` tied to the job; one function to record sends for any job; the planner keeps the sends it now drops; the rule's shared test list. The compiled planner and the runner change in `rcg-gdrive-monitor`. | Calls 1 and 4 |
| 3 | One place. The read function, the "Estimates out" page, the "Estimate sent" card with set-aside, the job's timeline (read only). Behind a flag, on for Chris first. | PR 2 |
| 4 | A next step and an owner for a job, and "Log touch" on the job. | Call 2, and only if yes |
| 5 | In `rcg-skills`: the mail check stops marking sends, reads the app's list, and logs the replies on a job. `--set-chase` per call 3. | PR 3, call 3 |

Each PR says what was tested and what was not. Nothing in any of them moves a stage, closes anything or sets
a follow-up (Rule 44). The outcome of an estimate (won, lost, why) stays deferred.

### 10.8 What was not checked

- Matt's tracker sheet (10.2 item 9).
- Why this morning's run failed (10.2 item 10).
- How many jobs at Estimating the cloud reader already has sends for. Its daily file could not be opened
  from this session. The 21 known today come from the mail check's 75 days.
- Whether the mail check's cap of 100 messages a mailbox has cut anything off in practice.
- Anything on a real phone. Nothing was built.

### 10.9 The go-ahead, and what was built (Dec 28 2026)

Chris, Dec 28, after reading 10.1 to 10.8: **"Do your best let's finish."** That was taken as yes to the build
order in 10.7, and as yes to the review's own recommendation on each call in 10.6. No call was answered one by
one, so each is written down here with how to turn it back.

| Call | Taken as | Where | To turn it back |
|---|---|---|---|
| 1. Reword Rule 46? | Yes. The paragraph now says an estimate's status is not a sales signal, and that when it was sent is on record. | CLAUDE.md Rule 46, last paragraph (in #264) | Edit the paragraph. No code reads it. |
| 2. A next step and an owner for a job with no lead? | Yes. One row per job in its own table, written through one function. A job with an open lead keeps its follow-up on the lead. | Rule 57, #265 | Turn the `estimates_out` flag off, or revert #265 alone. The page from #264 works without it. |
| 3. Does the mail check set next steps? | No. It keeps proposing. `--set-chase` is removed, and the database refuses the mail check's name on a job's next step. | rcg-skills #3; the refusal is in #265's function | Put the switch back in the script, and take the one refusal line out of `sales_set_job_next_step`. |
| 4. Does the rule take "Revised" and a date? | Yes. "Revised" followed by a date counts. "Revised" before any other word does not. | Rule 55, #263 | Remove the pattern in both copies of the rule and its cases in `proofCases.ts`. The check in `docs/estimate-sends-one-record.sql` shows which stored sends would stop passing. |

**The PRs, in the order to merge them.** All are drafts. Each says what was tested and what was not.

| # | PR | What |
|---|---|---|
| 1 | profitbuild-dash #262 | Display only: a touch shows its summary and who wrote it; the latest send reads as current. |
| 2 | profitbuild-dash #263 | One record: a send belongs to the job (Rule 55). Database change applied Dec 28. |
| 3 | rcg-gdrive-monitor #1 | The cloud job records sends for every job the app has, and takes "Revised". Wait for one live morning run after merging. |
| 4 | profitbuild-dash #264 | One place: the Estimates out page, the "Estimate sent" card, setting a send aside (Rule 56). Database change applied Dec 28. Behind `estimates_out`, on for Chris only. |
| 5 | profitbuild-dash #265 | A next step and an owner for a job with no lead; Log touch on a job (Rule 57). Database change applied Dec 28. Same flag. |
| 6 | rcg-skills #3 | The mail check reads the app's list, judges no mail, logs what came after a send on the job, sets nothing. Merge last. |

The three database changes are additive and are live already (migrations `20261228034529`, `20261228041327`,
`20261228044423`). The screens appear when the app is published in Lovable, and only for an account with the flag.

**What the numbers were when this was written (production, Dec 28):** 73 jobs at Estimating; 21 with a send on
record, 52 with none; 15 of the 21 quiet (14 days or more with no word); 3 sent more than once; 2 linked to a
lead. A plan run of the new cloud job on real data found 192 sent proposals it would put on record on its
first live run, so "52 with none" should fall sharply that morning.

**Still open, for a person:**

- **A send nobody mailed with the job number.** An estimate that went by portal, text or hand, or in a file not
  named with its job number, cannot be put on record by anyone. Buckeye Home Health (225-216) is the live
  case: the chat logged "estimate sent" on Dec 2, and the app has no send for it. The morning note keeps its
  clock and says the send is not on record; the Estimates out page lists the job under "no send on record".
  Letting a signed-in person add a send by hand is a small change, and a decision: it would be a send with no
  proof behind it, and it must never count as proof for loading an estimate (Rule 53).
- **Job 225-221** carries a May 11 2026 send of a file that names a different job. It can be set aside from the
  job's Estimates tab once #264 is published. Nothing sets it aside for you.
- **Why the Dec 27 morning run failed** is still unknown (10.2 item 10). The new runner prints the reason on
  the run's page the next time.
- **After the profitbuild-dash PRs merge**, the planner file in `rcg-gdrive-monitor` should be rebuilt once from
  `main`, so its first line names a commit that exists there. The code will be the same.
- **Not checked on a real phone, and not in a signed-in browser against production.** The screens were checked
  in a phone-sized browser on faked data.
