-- estimate_sends: ONE record of when an estimate went out, for every job (Dec 28 2026).
-- Migration 20261228034529_estimate_sends_one_record. The functions are in docs/estimate-sync-functions.sql.
--
-- Chris, Dec 27 2026: "one rule for 'this e-mail is the estimate', one record of when it went out ...
-- including jobs with no lead and jobs not won yet." And, Dec 28: "Do your best let's finish."
--
-- Before this, a send could only be kept beside an estimate that had been loaded from its budget sheet,
-- which happens only once a job is won. A job still at Estimating had no place to hold it, so the weekday
-- mail check kept its own marks on the job's timeline: two records of the same thing, by two rules.
--
-- What changed:
--   1. A send belongs to the JOB (project_id, required). estimate_id is filled in when the job has an
--      estimate loaded from its sheet, and is cleared, not cascaded, when that estimate is deleted:
--      taking a draft out no longer erases the proof that it was sent.
--   2. One row per job + mailbox + message + file.
--   3. estimate_sends_record(payload, written_by) records sends for any construction job, by the same
--      rule as everything else (estimate_sync_valid_sends). It writes nothing but estimate_sends.
--   4. The rule takes RCG's name for a revised proposal: "... - Revised 12_4_2026.pdf".
--   5. One time: the 45 sends the mail check had marked on jobs were put through the rule. 44 pass; 16
--      were already on record; 28 were added (24 on jobs at Estimating). The one refused went only to
--      Matt's personal mail (225-177, Oct 1 2026).
--
-- Rehearsed on production in a transaction that rolled itself back, then applied. Before: 26 rows on
-- 16 jobs. After: 54 rows on 40 jobs.

-- 1. A send belongs to the JOB. The estimate is filled in when the job has one loaded from its sheet.
ALTER TABLE public.estimate_sends ADD COLUMN IF NOT EXISTS project_id uuid REFERENCES public.projects(id) ON DELETE CASCADE;
UPDATE public.estimate_sends s SET project_id = e.project_id FROM public.estimates e WHERE e.id = s.estimate_id AND s.project_id IS NULL;
ALTER TABLE public.estimate_sends ALTER COLUMN project_id SET NOT NULL;
ALTER TABLE public.estimate_sends ALTER COLUMN estimate_id DROP NOT NULL;

-- Taking a draft estimate out no longer erases the proof that it was sent: the link is cleared, the row stays.
ALTER TABLE public.estimate_sends DROP CONSTRAINT IF EXISTS estimate_sends_estimate_id_fkey;
ALTER TABLE public.estimate_sends ADD CONSTRAINT estimate_sends_estimate_id_fkey
  FOREIGN KEY (estimate_id) REFERENCES public.estimates(id) ON DELETE SET NULL;

-- One row per job + mailbox + message + file.
DROP INDEX IF EXISTS public.estimate_sends_once;
CREATE UNIQUE INDEX estimate_sends_once
  ON public.estimate_sends (project_id, sent_by, gmail_message_id, attachment_name)
  WHERE gmail_message_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS estimate_sends_project ON public.estimate_sends (project_id, sent_at);

-- 2. The functions: see docs/estimate-sync-functions.sql. The migration changed each existing function in
--    place and refused to finish unless the result was byte for byte the body in that file.

-- 3. One time: the sends the weekday mail check had already logged on jobs (lead_timeline rows marked
--    "looks like the estimate"), put through the SAME rule. A message already on record is skipped.
WITH marked AS (
  SELECT p.project_number AS job, p.id AS project_id, t.occurred_at, t.metadata AS m
  FROM public.lead_timeline t JOIN public.projects p ON p.id = t.target_id
  WHERE t.target_type = 'job' AND t.metadata->>'looks_like_estimate' = 'true'
    AND p.category = 'construction' AND p.project_number ~ '^\d{3}-\d{3}$'
), shaped AS (
  SELECT k.job, k.project_id, jsonb_build_object(
    'job', k.job, 'by', lower(k.m->>'mailbox'), 'sent_at', k.occurred_at, 'subject', k.m->>'subject',
    'file', k.m->>'estimate_file', 'gmail_id', k.m->>'gmail_id', 'message_id', k.m->>'rfc822_message_id',
    'to', (SELECT COALESCE(jsonb_agg(lower(x[1])), '[]'::jsonb)
           FROM regexp_matches(COALESCE(k.m->>'to', ''), '[A-Za-z0-9._%+''-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}', 'g') x),
    'cc', (SELECT COALESCE(jsonb_agg(lower(x[1])), '[]'::jsonb)
           FROM regexp_matches(COALESCE(k.m->>'cc', ''), '[A-Za-z0-9._%+''-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}', 'g') x)
  ) AS send
  FROM marked k
), valid AS (
  SELECT s.project_id, v.value AS send
  FROM shaped s CROSS JOIN LATERAL jsonb_array_elements(public.estimate_sync_valid_sends(s.job, jsonb_build_array(s.send))) v
)
INSERT INTO public.estimate_sends (project_id, estimate_id, origin, sent_at, sent_by, to_addresses, cc_addresses, subject, attachment_name,
  gmail_message_id, rfc_message_id, recorded_by)
SELECT v.project_id,
  (SELECT e.id FROM public.estimates e WHERE e.project_id = v.project_id AND e.source_sheet_id IS NOT NULL ORDER BY e.created_at DESC LIMIT 1),
  'mailbox', (v.send->>'sent_at')::timestamptz, v.send->>'by',
  ARRAY(SELECT a FROM jsonb_array_elements_text(v.send->'to') a),
  ARRAY(SELECT a FROM jsonb_array_elements_text(v.send->'cc') a),
  left(v.send->>'subject', 300), btrim(v.send->>'file'), btrim(v.send->>'gmail_id'),
  NULLIF(btrim(COALESCE(v.send->>'message_id', '')), ''),
  'backfill Dec 28 2026: sends the mail check had logged on the job'
FROM valid v
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------------------------------------------
-- CHECKS (read-only)
-- ---------------------------------------------------------------------------------------------------
-- Every send has a job, and a send's estimate belongs to that job:
--   SELECT count(*) FILTER (WHERE s.project_id IS NULL) AS no_job,
--          count(*) FILTER (WHERE e.id IS NOT NULL AND e.project_id <> s.project_id) AS wrong_job
--   FROM public.estimate_sends s LEFT JOIN public.estimates e ON e.id = s.estimate_id;        -- 0, 0
--
-- The functions are the ones in docs/estimate-sync-functions.sql (md5 of each body, Dec 28 2026):
--   SELECT proname, md5(prosrc) FROM pg_proc WHERE proname LIKE 'estimate_s%' ORDER BY 1;
--     estimate_sends_record       41835d4c9e56752fc406ec7cee1505f9
--     estimate_sync_load          9c218e7e2525dc218453aa8c79ffaac9
--     estimate_sync_record_sends  664b3b79c6d6bd650283c1efb02bff01
--     estimate_sync_state         85c01a031c421e4d3e19a833355ac961
--     estimate_sync_valid_sends   6efd5a0504ebaab57f77ead2408918fc
--
-- The database's copy of the rule agrees with decide.ts on every example:
--   npx tsx scripts/estimate-sync/print-proof-cases-sql.ts     (prints one query; no rows back = they agree)
--
-- Sends by the job's status today:
--   SELECT p.status, count(*) AS sends, count(DISTINCT s.project_id) AS jobs
--   FROM public.estimate_sends s JOIN public.projects p ON p.id = s.project_id GROUP BY 1 ORDER BY 1;
--
-- ---------------------------------------------------------------------------------------------------
-- UNDO
-- ---------------------------------------------------------------------------------------------------
-- The backfilled rows only:
--   DELETE FROM public.estimate_sends WHERE recorded_by LIKE 'backfill Dec 28 2026%';
-- The whole change (rows with no estimate have to go first, because estimate_id becomes required again):
--   DELETE FROM public.estimate_sends WHERE estimate_id IS NULL;
--   DROP FUNCTION IF EXISTS public.estimate_sends_record(jsonb, text);
--   DROP INDEX IF EXISTS public.estimate_sends_once;
--   DROP INDEX IF EXISTS public.estimate_sends_project;
--   ALTER TABLE public.estimate_sends ALTER COLUMN estimate_id SET NOT NULL;
--   ALTER TABLE public.estimate_sends DROP CONSTRAINT estimate_sends_estimate_id_fkey;
--   ALTER TABLE public.estimate_sends ADD CONSTRAINT estimate_sends_estimate_id_fkey
--     FOREIGN KEY (estimate_id) REFERENCES public.estimates(id) ON DELETE CASCADE;
--   ALTER TABLE public.estimate_sends DROP COLUMN project_id;
--   CREATE UNIQUE INDEX estimate_sends_once ON public.estimate_sends (estimate_id, sent_by, gmail_message_id, attachment_name)
--     WHERE gmail_message_id IS NOT NULL;
--   then the four functions as they were at commit d054571 of docs/estimate-sync-functions.sql.
