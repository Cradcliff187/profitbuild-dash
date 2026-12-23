# Estimates out: lining the app up with what the sales desk now logs

**A review request, Dec 3 2026, with an update on Dec 23 2026 (section 0). Nothing here is built, applied or decided.**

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
