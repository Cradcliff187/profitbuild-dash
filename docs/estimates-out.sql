-- Estimates out: one place to see every estimate that is out, and "set a send aside" (Dec 28 2026).
-- Migration 20261228041327_estimates_out. CLAUDE.md Rule 56. Review and calls: docs/ESTIMATES_OUT_REVIEW.md.
--
-- Chris, Dec 27 2026: "one place in the app where I can see every estimate that is out and unanswered,
-- including jobs with no lead and jobs not won yet." And on an estimate sent more than once: "the later
-- send should read as the current one, the follow-up count should start from it, every send should stay
-- on record."
--
-- NOTHING HERE DECIDES ANYTHING (Rule 44). sales_estimates_out() only reads. Setting a send aside is a
-- signed-in person's act with a reason, logged on the job's timeline; no job and no chat can do it.
-- No stage moves, nothing closes, no next step is set.

-- ---------------------------------------------------------------------------------------------------
-- 1. A person can set a send aside (the file carries the wrong job number; it was not the estimate).
--    The row stays. It stops counting as the current estimate, as a send, and as proof for a load.
-- ---------------------------------------------------------------------------------------------------
ALTER TABLE public.estimate_sends
  ADD COLUMN IF NOT EXISTS set_aside_at timestamptz,
  ADD COLUMN IF NOT EXISTS set_aside_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS set_aside_reason text;
ALTER TABLE public.estimate_sends DROP CONSTRAINT IF EXISTS estimate_sends_set_aside_has_reason;
ALTER TABLE public.estimate_sends ADD CONSTRAINT estimate_sends_set_aside_has_reason
  CHECK ((set_aside_at IS NULL) = (set_aside_reason IS NULL));

CREATE OR REPLACE FUNCTION public.estimate_send_set_aside(p_send_id uuid, p_reason text, p_restore boolean DEFAULT false)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
-- Sets one send aside, or puts it back (p_restore). A send is a MESSAGE: every file that message
-- carried goes with it. Only a signed-in admin or manager: a job or a chat has no auth.uid() and is
-- refused, so nothing automated can take a send off the record's count. Logged on the job's timeline.
DECLARE
  v_uid uuid := auth.uid();
  v_send record;
  v_reason text := NULLIF(btrim(COALESCE(p_reason, '')), '');
  v_n int;
  v_day text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'a signed-in person sets a send aside; a job or a chat cannot' USING ERRCODE = '42501';
  END IF;
  IF NOT (public.has_role(v_uid, 'admin'::app_role) OR public.has_role(v_uid, 'manager'::app_role)) THEN
    RAISE EXCEPTION 'admin or manager role required' USING ERRCODE = '42501';
  END IF;
  IF NOT p_restore AND v_reason IS NULL THEN
    RAISE EXCEPTION 'say why this send is being set aside' USING ERRCODE = '22023';
  END IF;
  SELECT id, project_id, sent_by, sent_at, gmail_message_id, attachment_name INTO v_send
  FROM public.estimate_sends WHERE id = p_send_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'send not found' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.estimate_sends s
  SET set_aside_at = CASE WHEN p_restore THEN NULL ELSE now() END,
      set_aside_by = CASE WHEN p_restore THEN NULL ELSE v_uid END,
      set_aside_reason = CASE WHEN p_restore THEN NULL ELSE v_reason END
  WHERE s.project_id = v_send.project_id
    AND (s.id = v_send.id OR (v_send.gmail_message_id IS NOT NULL AND s.gmail_message_id = v_send.gmail_message_id AND s.sent_by = v_send.sent_by))
    AND (s.set_aside_at IS NOT NULL) = p_restore;
  GET DIAGNOSTICS v_n = ROW_COUNT;

  IF v_n > 0 THEN
    v_day := to_char(v_send.sent_at AT TIME ZONE 'America/New_York', 'Mon FMDD, YYYY');
    INSERT INTO public.lead_timeline (target_type, target_id, kind, occurred_at, summary, body, user_id, written_by, metadata)
    VALUES ('job', v_send.project_id, 'note', now(),
      CASE WHEN p_restore THEN 'Put back the send of ' || v_day ELSE 'Set aside the send of ' || v_day END,
      v_reason, v_uid, 'app',
      jsonb_build_object('estimate_send', CASE WHEN p_restore THEN 'put_back' ELSE 'set_aside' END,
                         'send_id', v_send.id, 'file', v_send.attachment_name, 'gmail_message_id', v_send.gmail_message_id));
  END IF;
  RETURN jsonb_build_object('status', CASE WHEN p_restore THEN 'put_back' ELSE 'set_aside' END, 'rows', v_n, 'project_id', v_send.project_id);
END;
$function$;

REVOKE ALL ON FUNCTION public.estimate_send_set_aside(uuid, text, boolean) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.estimate_send_set_aside(uuid, text, boolean) TO authenticated;

-- ---------------------------------------------------------------------------------------------------
-- 2. The sync knows about it: estimate_sync_state() reports set_aside per send, and estimate_sync_load()
--    does not take a set-aside send as proof. Full text: docs/estimate-sync-functions.sql. The migration
--    changed both in place and refused to finish unless each came out byte for byte as that file has it.
-- ---------------------------------------------------------------------------------------------------

-- ---------------------------------------------------------------------------------------------------
-- 3. The read: every construction job at Estimating, with its current send.
--      current send   the NEWEST message not set aside
--      sends          how many messages carried it (not set aside); two files in one message are one
--      days_out       calendar days (Eastern) since the current send
--      heard_at       the newest logged contact AFTER the current send: an e-mail in, a call, a text, a
--                     meeting or a site walk, on the job or on a lead linked to it. Only what is logged.
--      quiet          14 days or more since the later of the current send and heard_at
--      next_step      who follows it up and when (added Dec 28 2026, docs/job-next-step.sql, Rule 57)
--    A job leaves this list only when its status stops being Estimating (Matt's sheet, Rule 46).
--    The one number (14) lives here; the page and the mail check read it, they do not restate it.
-- ---------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.sales_estimates_out()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  c_quiet_days constant int := 14;
  v_today date := (now() AT TIME ZONE 'America/New_York')::date;
  v_jobs jsonb;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT (public.has_role(auth.uid(), 'admin'::app_role) OR public.has_role(auth.uid(), 'manager'::app_role)) THEN
    RAISE EXCEPTION 'admin or manager role required' USING ERRCODE = '42501';
  END IF;

  WITH jobs AS (
    SELECT p.id, p.project_number, p.project_name, p.client_name, p.created_at
    FROM public.projects p
    WHERE p.category = 'construction' AND p.status = 'estimating'
  ), msgs AS (
    -- one row per MESSAGE (a row with no message id stands alone)
    SELECT s.project_id, s.sent_by, COALESCE(s.gmail_message_id, s.id::text) AS msg,
      min(s.sent_at) AS sent_at,
      (array_agg(s.id ORDER BY s.recorded_at, s.id))[1] AS send_id,
      array_agg(s.attachment_name ORDER BY s.recorded_at, s.attachment_name) FILTER (WHERE s.attachment_name IS NOT NULL) AS files,
      bool_or(s.set_aside_at IS NOT NULL) AS set_aside
    FROM public.estimate_sends s JOIN jobs j ON j.id = s.project_id
    GROUP BY 1, 2, 3
  ), live AS (
    SELECT * FROM msgs WHERE NOT set_aside
  ), cur AS (
    SELECT DISTINCT ON (project_id) * FROM live ORDER BY project_id, sent_at DESC
  ), cnt AS (
    SELECT project_id, count(*) AS sends, min(sent_at) AS first_sent_at FROM live GROUP BY 1
  ), heard AS (
    SELECT c.project_id, max(t.occurred_at) AS heard_at
    FROM cur c JOIN public.lead_timeline t
      ON t.occurred_at > c.sent_at AND t.kind IN ('email_in', 'call', 'text', 'meeting', 'site_walk')
     AND ((t.target_type = 'job' AND t.target_id = c.project_id)
       OR (t.target_type = 'lead' AND t.target_id IN (SELECT l.branch_bid_id FROM public.branch_bid_projects l WHERE l.project_id = c.project_id)))
    GROUP BY 1
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'project_id', j.id, 'project_number', j.project_number, 'project_name', j.project_name, 'client_name', j.client_name,
      'job_created_at', j.created_at,
      'send_id', c.send_id, 'sent_at', c.sent_at, 'sent_by', c.sent_by, 'files', COALESCE(to_jsonb(c.files), '[]'::jsonb),
      'to', (SELECT to_jsonb(s.to_addresses) FROM public.estimate_sends s WHERE s.id = c.send_id),
      'cc', (SELECT to_jsonb(s.cc_addresses) FROM public.estimate_sends s WHERE s.id = c.send_id),
      'subject', (SELECT s.subject FROM public.estimate_sends s WHERE s.id = c.send_id),
      'sends', COALESCE(n.sends, 0), 'first_sent_at', n.first_sent_at,
      'days_out', v_today - (c.sent_at AT TIME ZONE 'America/New_York')::date,
      'heard_at', h.heard_at,
      'quiet_days', v_today - (GREATEST(c.sent_at, h.heard_at) AT TIME ZONE 'America/New_York')::date,
      'quiet', COALESCE(v_today - (GREATEST(c.sent_at, h.heard_at) AT TIME ZONE 'America/New_York')::date >= c_quiet_days, false),
      'lead', (SELECT jsonb_build_object('id', b.id, 'name', b.name, 'stage', b.stage)
               FROM public.branch_bid_projects l JOIN public.branch_bids b ON b.id = l.branch_bid_id
               WHERE l.project_id = j.id AND b.deleted_at IS NULL ORDER BY l.created_at LIMIT 1),
      -- who follows it up and when: the job's own next step, else an open linked lead's (Rule 57)
      'next_step', public.sales_job_next_step(j.id)->'step'
    ) ORDER BY c.sent_at NULLS LAST, j.project_number), '[]'::jsonb)
  INTO v_jobs
  FROM jobs j
  LEFT JOIN cur c ON c.project_id = j.id
  LEFT JOIN cnt n ON n.project_id = j.id
  LEFT JOIN heard h ON h.project_id = j.id;

  RETURN jsonb_build_object('as_of', now(), 'quiet_after_days', c_quiet_days, 'jobs', v_jobs);
END;
$function$;

REVOKE ALL ON FUNCTION public.sales_estimates_out() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sales_estimates_out() TO authenticated, service_role;

-- ---------------------------------------------------------------------------------------------------
-- 4. The page is behind a flag: off for everyone, on for Chris's two accounts first.
-- ---------------------------------------------------------------------------------------------------
INSERT INTO public.feature_flags (flag_name, enabled, description, config)
SELECT 'estimates_out', false, 'Estimates out: every estimate that is out, on one page (Sales). Rule 56.', '{}'::jsonb
WHERE NOT EXISTS (SELECT 1 FROM public.feature_flags WHERE flag_name = 'estimates_out');

INSERT INTO public.feature_flag_user_overrides (flag_id, user_id, enabled)
SELECT f.id, pr.id, true
FROM public.feature_flags f
JOIN public.profiles pr ON pr.full_name IN ('Christopher L Radcliff', 'Chris Radcliff') AND pr.is_active
JOIN public.user_roles ur ON ur.user_id = pr.id AND ur.role = 'admin'
WHERE f.flag_name = 'estimates_out'
  AND NOT EXISTS (SELECT 1 FROM public.feature_flag_user_overrides o WHERE o.flag_id = f.id AND o.user_id = pr.id);

-- ---------------------------------------------------------------------------------------------------
-- CHECKS (read-only)
-- ---------------------------------------------------------------------------------------------------
--   SELECT jsonb_array_length(r->'jobs') AS jobs_at_estimating,
--          (SELECT count(*) FROM jsonb_array_elements(r->'jobs') j WHERE j->>'sent_at' IS NOT NULL) AS with_a_send,
--          (SELECT count(*) FROM jsonb_array_elements(r->'jobs') j WHERE (j->>'quiet')::boolean) AS quiet
--   FROM (SELECT public.sales_estimates_out() r) q;
--   SELECT has_function_privilege('anon', 'public.sales_estimates_out()', 'execute'),                       -- false
--          has_function_privilege('anon', 'public.estimate_send_set_aside(uuid, text, boolean)', 'execute'), -- false
--          has_function_privilege('service_role', 'public.estimate_send_set_aside(uuid, text, boolean)', 'execute'); -- false
--
-- UNDO
--   UPDATE public.feature_flags SET enabled = false WHERE flag_name = 'estimates_out';   (hides the page)
--   DROP FUNCTION IF EXISTS public.sales_estimates_out();
--   DROP FUNCTION IF EXISTS public.estimate_send_set_aside(uuid, text, boolean);
--   ALTER TABLE public.estimate_sends DROP CONSTRAINT estimate_sends_set_aside_has_reason,
--     DROP COLUMN set_aside_at, DROP COLUMN set_aside_by, DROP COLUMN set_aside_reason;
--   then estimate_sync_state and estimate_sync_load as they were at the PR 263 commit of docs/estimate-sync-functions.sql.
