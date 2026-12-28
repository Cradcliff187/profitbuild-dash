-- A next step and an owner for a job that has no lead (Dec 28 2026).
-- Migration 20261228044423_job_next_step. CLAUDE.md Rule 57. Call 2 of docs/ESTIMATES_OUT_REVIEW.md.
--
-- Only 2 of the 73 jobs at Estimating are linked to a lead, so "who follows this up, and when" had
-- nowhere to live for the other 71. It does not go on `projects` (field workers read project rows, and
-- every write there fires the project triggers) and it does not go on a made-up lead (Rule 45).
-- It gets a table of its own: ONE ROW PER JOB.
--
-- A PERSON WRITES EVERY VALUE (Rule 44). The function records what a person said. It refuses the mail
-- check by name (call 3: the mail check proposes, a person sets). Nothing here sets a date on a clock.

-- ---------------------------------------------------------------------------------------------------
-- 1. The table. Admin and manager can read it; it is written only through the function below.
-- ---------------------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.job_next_steps (
  project_id    uuid PRIMARY KEY REFERENCES public.projects(id) ON DELETE CASCADE,
  next_step     text,
  next_step_due date,
  owner_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at    timestamptz NOT NULL DEFAULT now(),
  updated_by    uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  written_by    text NOT NULL DEFAULT 'app'
);
CREATE INDEX IF NOT EXISTS job_next_steps_owner ON public.job_next_steps (owner_user_id);
CREATE INDEX IF NOT EXISTS job_next_steps_updated_by ON public.job_next_steps (updated_by);
CREATE INDEX IF NOT EXISTS job_next_steps_due ON public.job_next_steps (next_step_due);

ALTER TABLE public.job_next_steps ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins/managers can view job next steps" ON public.job_next_steps;
CREATE POLICY "Admins/managers can view job next steps" ON public.job_next_steps
  FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role) OR public.has_role(auth.uid(), 'manager'::app_role));
-- No insert, update or delete policy: rows are written by sales_set_job_next_step only.
REVOKE ALL ON public.job_next_steps FROM PUBLIC, anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.job_next_steps FROM authenticated;
GRANT SELECT ON public.job_next_steps TO authenticated;

-- ---------------------------------------------------------------------------------------------------
-- 2. Set it, change it, or clear it. All three values are given each time; all three empty clears the row.
-- ---------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.sales_set_job_next_step(
  p_project_id    uuid,
  p_text          text,
  p_due_date      date DEFAULT NULL,
  p_owner_user_id uuid DEFAULT NULL,
  p_written_by    text DEFAULT 'app'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_text text := NULLIF(btrim(COALESCE(p_text, '')), '');
BEGIN
  PERFORM public.sales_assert_caller(p_written_by);
  -- Call 3: the mail check proposes a next step in its note; a person sets it.
  IF p_written_by ~* 'mail[-_ ]?check' THEN
    RAISE EXCEPTION 'the mail check proposes a next step; a person sets it' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.projects p WHERE p.id = p_project_id AND p.category = 'construction') THEN
    RAISE EXCEPTION 'job % not found', p_project_id USING ERRCODE = 'P0002';
  END IF;

  IF v_text IS NULL AND p_due_date IS NULL AND p_owner_user_id IS NULL THEN
    DELETE FROM public.job_next_steps WHERE project_id = p_project_id;
    RETURN jsonb_build_object('status', 'cleared', 'project_id', p_project_id);
  END IF;

  INSERT INTO public.job_next_steps (project_id, next_step, next_step_due, owner_user_id, updated_at, updated_by, written_by)
  VALUES (p_project_id, v_text, p_due_date, p_owner_user_id, now(), auth.uid(), p_written_by)
  ON CONFLICT (project_id) DO UPDATE
    SET next_step = EXCLUDED.next_step, next_step_due = EXCLUDED.next_step_due, owner_user_id = EXCLUDED.owner_user_id,
        updated_at = now(), updated_by = auth.uid(), written_by = EXCLUDED.written_by;
  RETURN jsonb_build_object('status', 'set', 'project_id', p_project_id, 'next_step', v_text, 'due', p_due_date, 'owner_user_id', p_owner_user_id);
END;
$function$;

REVOKE ALL ON FUNCTION public.sales_set_job_next_step(uuid, text, date, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sales_set_job_next_step(uuid, text, date, uuid, text) TO authenticated, service_role;

-- ---------------------------------------------------------------------------------------------------
-- 3. Read it. ONE rule for which next step a job shows, used by the job's card and by the Estimates out
--    page: the job's own when it has one; otherwise the next step of an OPEN lead linked to it (marked
--    "lead"); otherwise none. `state` is derived from the due date: overdue, due_today, or nothing.
-- ---------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.sales_job_next_step(p_project_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_today date := (now() AT TIME ZONE 'America/New_York')::date;
  v_lead record;
  v_step jsonb;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT (public.has_role(auth.uid(), 'admin'::app_role) OR public.has_role(auth.uid(), 'manager'::app_role)) THEN
    RAISE EXCEPTION 'admin or manager role required' USING ERRCODE = '42501';
  END IF;

  SELECT b.id, b.name, b.stage, b.next_step, b.next_step_due, b.owner_user_id INTO v_lead
  FROM public.branch_bid_projects l JOIN public.branch_bids b ON b.id = l.branch_bid_id
  WHERE l.project_id = p_project_id AND b.deleted_at IS NULL AND b.stage <> 'closed'
  ORDER BY l.created_at LIMIT 1;

  SELECT jsonb_build_object('text', n.next_step, 'due', n.next_step_due, 'owner_user_id', n.owner_user_id, 'on', 'job',
           'updated_at', n.updated_at) INTO v_step
  FROM public.job_next_steps n WHERE n.project_id = p_project_id;

  IF v_step IS NULL AND v_lead.id IS NOT NULL
     AND (v_lead.next_step IS NOT NULL OR v_lead.next_step_due IS NOT NULL OR v_lead.owner_user_id IS NOT NULL) THEN
    v_step := jsonb_build_object('text', v_lead.next_step, 'due', v_lead.next_step_due, 'owner_user_id', v_lead.owner_user_id, 'on', 'lead');
  END IF;

  IF v_step IS NOT NULL THEN
    v_step := v_step || jsonb_build_object(
      'owner_name', (SELECT COALESCE(NULLIF(btrim(pr.full_name), ''), pr.email) FROM public.profiles pr WHERE pr.id = (v_step->>'owner_user_id')::uuid),
      'state', CASE WHEN (v_step->>'due')::date < v_today THEN 'overdue' WHEN (v_step->>'due')::date = v_today THEN 'due_today' END);
  END IF;

  RETURN jsonb_build_object(
    'step', v_step,
    'open_lead', CASE WHEN v_lead.id IS NOT NULL THEN jsonb_build_object('id', v_lead.id, 'name', v_lead.name, 'stage', v_lead.stage) END);
END;
$function$;

REVOKE ALL ON FUNCTION public.sales_job_next_step(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sales_job_next_step(uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------------------------------------------
-- 4. The Estimates out list carries it: each job's `next_step` (the same rule, the same function).
--    Full text of sales_estimates_out() as changed: docs/estimates-out.sql. The migration changed it in
--    place and refused to finish unless it came out byte for byte as that file has it.
-- ---------------------------------------------------------------------------------------------------

-- ---------------------------------------------------------------------------------------------------
-- CHECKS (read-only)
-- ---------------------------------------------------------------------------------------------------
--   SELECT count(*) FROM public.job_next_steps;
--   SELECT has_function_privilege('anon', 'public.sales_set_job_next_step(uuid, text, date, uuid, text)', 'execute'),  -- false
--          has_function_privilege('anon', 'public.sales_job_next_step(uuid)', 'execute'),                              -- false
--          has_table_privilege('anon', 'public.job_next_steps', 'select'),                                              -- false
--          has_table_privilege('authenticated', 'public.job_next_steps', 'insert');                                     -- false
--
-- UNDO
--   sales_estimates_out() as it was at the PR 264 commit of docs/estimates-out.sql, then
--   DROP FUNCTION IF EXISTS public.sales_job_next_step(uuid);
--   DROP FUNCTION IF EXISTS public.sales_set_job_next_step(uuid, text, date, uuid, text);
--   DROP TABLE IF EXISTS public.job_next_steps;
