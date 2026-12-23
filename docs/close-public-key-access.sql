-- =============================================================================
-- Close what the website's public key can reach          (Dec 23 2026, Rule 54)
-- =============================================================================
-- Readable copy of three migrations applied to production through the Supabase
-- connector. The files under supabase/migrations/ are placeholders, as always.
--
--   20261223135856_close_public_key_access
--   20261223140532_pause_ai_report_assistant_database_access
--   20261223144226_resume_ai_report_assistant_database_access
--
-- WHAT WAS OPEN (all checked on production before the change, with the public
-- key, no sign-in):
--   * every row of expenses (3,146), activity_feed (6,701), company_settings,
--     change_order_line_items, expense_splits, media_comments, project_aliases,
--     saved_reports, and the two owner-rights views (weekly_labor_hours,
--     estimate_financial_summary) could be READ
--   * expenses could be DELETED and change_order_line_items could be written
--   * every report (execute_simple_report), the profit function
--     (get_profit_analysis_data), any SELECT at all (execute_ai_query) and the
--     schema listing (get_database_schema) could be RUN
--   * delete_project_cascade could be RUN: its own check passed for a caller
--     who was not signed in
--   * the 46 vendor quote files could be listed, overwritten and deleted
--
-- WHY: an old rule said "a user with no roles can access everything (backward
-- compatibility)". A caller who is not signed in has no roles, so that rule
-- let them in. On top of that, Supabase's defaults give the public key every
-- table privilege and EXECUTE on every function; only row rules stood in the
-- way, and the row rules had that hole.
--
-- All 12 users have a role, and sign-up is switched off in Supabase Auth
-- (disable_signup = true, checked the same day), so the rule served nobody.
--
-- NOT CHANGED: what a signed-in user can see or do. Checked before and after as
-- a real admin and a real field worker: the row count of every table each one
-- can read is identical (same checksum), reports and Profit Analysis return the
-- same rows to the admin, and the field worker's own data is unchanged. The one
-- intended difference for a signed-in user: a field worker can no longer run
-- the report engine, and nobody signed in can call the AI query functions
-- directly (only the edge function ever needed them).
--
-- STILL TRUE AFTERWARDS (decide separately, not changed here):
--   * a SIGNED-IN account with no roles still gets full access through
--     can_access_project() and the "NOT has_any_role(auth.uid())" row rules.
--     Removing an account's last role therefore widens its access. There is no
--     such account today.
--   * get_profit_analysis_data() still answers any signed-in user. The Projects
--     page calls it for every role, so a role check there needs a screen change.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- Migration 1: 20261223135856_close_public_key_access
-- -----------------------------------------------------------------------------

-- 1. The two public views that ran with the owner's rights now run with the
--    caller's (the report engine still reads them as the owner, unchanged).
ALTER VIEW public.weekly_labor_hours SET (security_invoker = on);
ALTER VIEW public.estimate_financial_summary SET (security_invoker = on);

-- 2. A caller who is not signed in can access no project.
CREATE OR REPLACE FUNCTION public.can_access_project(_user_id uuid, _project_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT
    -- A caller who is not signed in can access nothing.
    _user_id IS NOT NULL AND (
      -- Admins and managers can access all projects
      public.has_role(_user_id, 'admin'::app_role) OR
      public.has_role(_user_id, 'manager'::app_role) OR
      -- Field workers can access ALL projects (universal access)
      public.has_role(_user_id, 'field_worker'::app_role) OR
      -- Signed-in users with no roles can access everything (backward compatibility)
      NOT public.has_any_role(_user_id)
    )
$function$;

-- 3. Reports are for admins and managers. The service key and a direct database
--    connection (no signed-in user) pass, the same shape as sales_assert_caller.
CREATE OR REPLACE FUNCTION public.reports_assert_caller()
 RETURNS void
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
BEGIN
  IF COALESCE(auth.role(), '') = 'anon' THEN
    RAISE EXCEPTION 'Sign in to run reports' USING ERRCODE = '42501';
  END IF;
  IF auth.uid() IS NOT NULL
     AND NOT (public.has_role(auth.uid(), 'admin'::app_role) OR public.has_role(auth.uid(), 'manager'::app_role)) THEN
    RAISE EXCEPTION 'Reports are for admins and managers' USING ERRCODE = '42501';
  END IF;
END;
$function$;

--    The report engine calls that check first. Nothing else in its body changed:
--    the block below reads the live definition and puts one line,
--    "PERFORM public.reports_assert_caller();", in front of its first statement.
--    (The body is about 14,000 characters; retyping it would risk changing it.)
DO $inj$
DECLARE
  v_proc regprocedure := to_regprocedure('public.execute_simple_report(text,jsonb,text,text,integer)');
  v_anchor constant text := 'v_start_time := clock_timestamp();';
  v_def text;
BEGIN
  IF v_proc IS NULL THEN RETURN; END IF;
  v_def := pg_get_functiondef(v_proc);
  IF position('reports_assert_caller' in v_def) > 0 THEN RETURN; END IF;
  IF (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1 THEN
    RAISE EXCEPTION 'execute_simple_report: expected the anchor exactly once';
  END IF;
  EXECUTE replace(v_def, v_anchor, E'PERFORM public.reports_assert_caller();\n  ' || v_anchor);
END
$inj$;

-- 4. Row rules that were true for a caller who is not signed in now apply to
--    signed-in users only. The conditions themselves are not changed.
ALTER POLICY "Users can view activities for accessible projects" ON public.activity_feed TO authenticated;
ALTER POLICY "System can insert activities" ON public.activity_feed TO authenticated;
ALTER POLICY "Admins/managers can manage change order line items" ON public.change_order_line_items TO authenticated;
ALTER POLICY "View change order line items based on role" ON public.change_order_line_items TO authenticated;
ALTER POLICY "Users can view expense splits with proper access" ON public.expense_splits TO authenticated;
ALTER POLICY "Users can delete their own pending time entries" ON public.expenses TO authenticated;
ALTER POLICY "Users can view expenses with proper access control" ON public.expenses TO authenticated;
ALTER POLICY "Anyone can view comments" ON public.media_comments TO authenticated;
ALTER POLICY "Users can view company settings" ON public.company_settings TO authenticated;
ALTER POLICY "Users can read project aliases" ON public.project_aliases TO authenticated;
ALTER POLICY "System can insert AI actions" ON public.ai_action_log TO authenticated;
ALTER POLICY "Service role can insert email messages" ON public.email_messages TO authenticated;

-- 5. The public key loses every table, view, sequence and function in the
--    public schema. It keeps one read: the sign-in page asks for the branding
--    row before anyone is signed in (and gets no row, exactly as before).
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC, anon;
GRANT SELECT ON public.company_branding_settings TO anon;

-- 6. Only the AI edge function (service key) ever needed these.
REVOKE EXECUTE ON FUNCTION public.execute_ai_query(text), public.get_database_schema(),
  public.ai_find_client_by_name(text), public.ai_get_project_summary(uuid), public.ai_resolve_project(text)
  FROM authenticated;

-- 7. New tables, sequences and functions are no longer opened to the public key
--    by default. A new function in the public schema is callable by signed-in
--    users and the service key; anything else needs its own GRANT.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON TABLES FROM anon;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

-- 8. Vendor quote files. The matching rules for signed-in users stay.
DROP POLICY IF EXISTS "Anyone can view quote attachments" ON storage.objects;
DROP POLICY IF EXISTS "Anyone can upload quote attachments" ON storage.objects;
DROP POLICY IF EXISTS "Anyone can update quote attachments" ON storage.objects;
DROP POLICY IF EXISTS "Anyone can delete quote attachments" ON storage.objects;


-- -----------------------------------------------------------------------------
-- Migration 2: 20261223140532_pause_ai_report_assistant_database_access
-- -----------------------------------------------------------------------------
-- The ai-report-assistant edge function answers anyone who holds the public key:
-- the gateway's verify_jwt accepts that key, and the deployed code (version 100)
-- checks no user. It reads data only through these two functions, with the
-- service key. Until the version that checks for a signed-in admin or manager
-- is deployed, the service key cannot run them, so the assistant returns no data
-- to anyone. Checked from outside with the public key: before, the function ran;
-- after, "permission denied for function get_database_schema".
REVOKE EXECUTE ON FUNCTION public.execute_ai_query(text), public.get_database_schema() FROM service_role;

-- -----------------------------------------------------------------------------
-- Migration 3: 20261223144226_resume_ai_report_assistant_database_access
-- -----------------------------------------------------------------------------
-- Run only after the guarded function was live and seen to refuse the public key.
-- What happened on Dec 23 2026, in order (times UTC):
--   * The guarded source was run on the Supabase preview copy built for pull
--     request #260 (same code, empty database, two throwaway accounts):
--       public key, empty question ......... 401 "Sign in to use the AI assistant."
--       public key, real question .......... 401
--       made-up token ...................... 401 (refused before the code runs)
--       signed in, no role ................. 403 "The AI assistant is for admins and managers."
--       signed in, field worker ............ 403
--       signed in, admin ................... let through
--       signed in, manager ................. let through
--     "Let through" means the reply came from the next step ("OPENAI_API_KEY not
--     configured": the preview copy has no OpenAI key, so no full answer there).
--   * 14:33:55  pull request #260 merged. 14:34:52  version 101 live: the Supabase
--     GitHub integration deploys functions on a merge to main.
--   * 14:41:01  production, public key: 401 on an empty question and on a real one.
--   * 14:42:26  this grant.
--   * 14:42:50  production again: public key 401; no sign-in header 401; public
--     key straight at execute_ai_query 401 "permission denied". As the service
--     key, execute_ai_query and get_database_schema both answer.
--   * Not checked: a full question asked by a signed-in admin on production.
GRANT EXECUTE ON FUNCTION public.execute_ai_query(text), public.get_database_schema() TO service_role;

-- IF THE AI FUNCTION EVER ANSWERS THE PUBLIC KEY AGAIN
--   How to tell: an empty question sent with the public key must come back 401.
--   A 200 "Query is required" means a version without the caller check is live.
--   1. First, switch its database access off:
--        REVOKE EXECUTE ON FUNCTION public.execute_ai_query(text), public.get_database_schema() FROM service_role;
--   2. Put the caller check back in supabase/functions/ai-report-assistant/index.ts
--      (refuseUnlessAdminOrManager, called first thing in the handler) and get it
--      to production: merge to main, or
--        npx supabase functions deploy ai-report-assistant --project-ref clsjdxwbsjbhjibvlqbz
--   3. See the 401 on production. Then, and only then, run the GRANT above.
-- Is it on?  SELECT has_function_privilege('service_role', 'public.execute_ai_query(text)', 'execute');


-- =============================================================================
-- CHECKS (read-only; run any time)
-- =============================================================================
-- What the public key can touch. Expect: one relation (company_branding_settings)
-- and zero functions.
--   SELECT
--     (SELECT jsonb_agg(c.relname) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
--       WHERE n.nspname = 'public' AND c.relkind IN ('r','v','m','p','f')
--         AND has_table_privilege('anon', c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')) AS relations,
--     (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
--       WHERE n.nspname = 'public' AND has_function_privilege('anon', p.oid, 'EXECUTE')) AS functions;
--
-- Act as the public key and count rows (both statements in one request):
--   SELECT set_config('role','anon',true), set_config('request.jwt.claims','{"role":"anon"}',true);
--   SELECT count(*) FROM public.expenses;          -- expect: permission denied
--
-- A new table or function added later must not show up in the first check. If
-- one does, it was created by a role other than postgres, or granted by hand.


-- =============================================================================
-- UNDO (only if something a signed-in user needs turns out to be broken)
-- =============================================================================
-- Each line reverses one step. Do not run the block as a whole: steps 5 and 8
-- reopen the holes described at the top.
--
--   -- step 1
--   ALTER VIEW public.weekly_labor_hours SET (security_invoker = off);
--   ALTER VIEW public.estimate_financial_summary SET (security_invoker = off);
--   -- step 3 (reports for any signed-in user again): remove the PERFORM line
--   --   from execute_simple_report with the same read-replace-execute block,
--   --   replacing E'PERFORM public.reports_assert_caller();\n  ' with ''.
--   -- step 4: ALTER POLICY "<name>" ON public.<table> TO public;
--   -- step 5: GRANT ALL ON ALL TABLES IN SCHEMA public TO anon;   (reopens reads and deletes)
--   --         GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO anon;
--   -- step 6: GRANT EXECUTE ON FUNCTION public.execute_ai_query(text), public.get_database_schema() TO authenticated;
--   -- step 7: ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO anon;  (and SEQUENCES, FUNCTIONS)
--   --         ALTER DEFAULT PRIVILEGES FOR ROLE postgres GRANT EXECUTE ON FUNCTIONS TO PUBLIC;
