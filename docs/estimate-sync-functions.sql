-- Estimate sync: the ONE write path for an estimate loaded from a project budget sheet
-- (Chris, 2026-12-22: the job "will probably run daily"; anything moved into the app must link
-- back to its sheet; "You can't have bullshit that's fake").
--
-- Two SECURITY DEFINER functions, the same shape as the sales_* functions (Rule 46):
--   estimate_sync_state()                         what the job needs to read, in one call
--   estimate_sync_load(p, p_written_by, dry_run)  loads ONE estimate as a draft, or says why not
--
-- The guardrails live HERE, not in the caller. Whatever calls estimate_sync_load (a chat, a
-- scheduled job, a script) can only do the safe thing:
--   * the project must exist, be a construction job and be won (approved / in progress / complete)
--   * the lines must add up to the sheet's own Total Cost AND Total Contract (5 cents)
--   * the estimate goes in as a DRAFT with no contingency, never approved, never sent
--   * a project that already has an estimate is never touched: the answer is "held", or
--     "changed" when its sheet was edited after the load, for a person to look at
--   * the link back is built here from the sheet id, so it can only be a Google Sheets link
--   * (added 2026-12-22, 1:30 PM, Chris: "You got to make sure that the estimate actually got sent")
--     the payload must carry proof the proposal went out: a sent message from an RCG mailbox, to at
--     least one address outside RCG, with a PDF named "<job> ... Proposal/Estimate ....pdf".
--     No proof, no load ("not_sent"). The proof is stored in estimate_sends (docs/estimate-sends.sql).
--
-- Functions:
--   estimate_sync_state()                           what the job reads
--   estimate_sync_valid_sends(job, sent)            the one definition of "proof it was sent"
--   estimate_sync_load(p, written_by, dry_run)      loads ONE estimate as a draft, or says why not
--   estimate_sync_record_sends(p, written_by)       adds proof to an estimate already loaded from that sheet
--   estimate_sends_record(p, written_by)            records sends for ANY construction job, won or not
--
-- Changed 2026-12-28 (docs/estimate-sends-one-record.sql has the table change and the backfill):
--   * a send belongs to the JOB (estimate_sends.project_id); the estimate is filled in when the job
--     has one loaded from its sheet. A job still at Estimating has its sends on record too.
--   * the rule also accepts RCG's own name for a revised proposal, "... - Revised 12_4_2026.pdf":
--     the word Revised followed by a date. Decided by Chris, Dec 28 2026 ("Do your best"), after the
--     rule missed 225-202's revised proposal of Dec 4. "Revised" before any other word is not enough.
--   * estimate_sync_state() says WHICH messages are on file for each job, so the planner compares
--     messages, not counts.
--
-- Changed again 2026-12-28 (docs/estimates-out.sql): a person can set a send aside. State reports it
-- (set_aside) and the load does not take a set-aside send as proof.

CREATE OR REPLACE FUNCTION public.estimate_sync_state()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT (public.has_role(auth.uid(), 'admin'::app_role) OR public.has_role(auth.uid(), 'manager'::app_role)) THEN
    RAISE EXCEPTION 'admin or manager role required' USING ERRCODE = '42501';
  END IF;

  RETURN (
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'project_number', p.project_number,
      'project_id', p.id,
      'name', p.project_name,
      'status', p.status,
      -- every send on file for the job, whatever its status: the planner records only what is new
      'sends_on_file', (
        SELECT COALESCE(jsonb_agg(jsonb_build_object('by', s.sent_by, 'gmail_id', s.gmail_message_id, 'file', s.attachment_name,
                                                     'set_aside', s.set_aside_at IS NOT NULL)
                                  ORDER BY s.sent_at), '[]'::jsonb)
        FROM public.estimate_sends s WHERE s.project_id = p.id
      ),
      'estimates', (
        SELECT COALESCE(jsonb_agg(jsonb_build_object(
          'id', e.id,
          'number', e.estimate_number,
          'status', e.status,
          'total_cost', e.total_cost,
          'total_amount', e.total_amount,
          'source_sheet_id', e.source_sheet_id,
          'source_total_cost', e.source_total_cost,
          'source_sheet_modified_at', e.source_sheet_modified_at,
          'source_checked_at', e.source_checked_at,
          'sends', (SELECT count(*) FROM public.estimate_sends s WHERE s.estimate_id = e.id),
          -- edited by a person since it was loaded (the load itself finishes within seconds)
          'touched', (e.updated_at > e.created_at + interval '2 minutes')
        ) ORDER BY e.created_at), '[]'::jsonb)
        FROM public.estimates e WHERE e.project_id = p.id
      )
    ) ORDER BY p.project_number), '[]'::jsonb)
    FROM public.projects p
    WHERE p.category = 'construction' AND p.project_number ~ '^\d{3}-\d{3}$'
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.estimate_sync_valid_sends(p_job text, p_sent jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path TO 'public'
AS $function$
-- Returns the elements of p_sent that prove the estimate for p_job was sent. One rule, used by the
-- load and by the record function:
--   job      = p_job
--   file     a PDF whose name starts with the job number and says Proposal or Estimate, or says
--            Revised followed by a date ("225-202 UC Emil Frank 3rd Floor - Revised 12_4_2026.pdf")
--   by       an RCG mailbox (radcliffcg.com / radcliffconstructiongroup.com)
--   to + cc  at least one address that is NOT RCG's own (the company domains, the website domain,
--            Matt's and Chris's personal mail)
--   sent_at  a real time, not in the future
--   gmail_id the message's id in that mailbox
DECLARE
  v_out jsonb := '[]'::jsonb;
  v_el jsonb;
  v_at timestamptz;
  v_outside int;
  c_own constant text := '@(radcliffcg\.com|radcliffconstructiongroup\.com|teamradcliff\.com)$';
BEGIN
  IF p_job IS NULL OR p_job !~ '^\d{3}-\d{3}$' OR p_sent IS NULL OR jsonb_typeof(p_sent) <> 'array' THEN
    RETURN v_out;
  END IF;
  FOR v_el IN SELECT * FROM jsonb_array_elements(p_sent) LOOP
    BEGIN
      CONTINUE WHEN jsonb_typeof(v_el) <> 'object';
      CONTINUE WHEN COALESCE(v_el->>'job', '') <> p_job;
      CONTINUE WHEN COALESCE(v_el->>'file', '') !~* ('^\s*' || p_job || '\M.*(proposal|estimate|revised\s+\d).*\.pdf\s*$');
      CONTINUE WHEN COALESCE(v_el->>'by', '') !~* '^[^@\s]+@(radcliffcg\.com|radcliffconstructiongroup\.com)$';
      CONTINUE WHEN btrim(COALESCE(v_el->>'gmail_id', '')) = '';
      v_at := (v_el->>'sent_at')::timestamptz;
      CONTINUE WHEN v_at IS NULL OR v_at > now() + interval '1 day';
      SELECT count(*) INTO v_outside
      FROM (
        SELECT lower(btrim(a)) AS a FROM jsonb_array_elements_text(COALESCE(v_el->'to', '[]'::jsonb)) a
        UNION ALL
        SELECT lower(btrim(a)) FROM jsonb_array_elements_text(COALESCE(v_el->'cc', '[]'::jsonb)) a
      ) x
      WHERE x.a ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' AND x.a !~* c_own
        AND x.a NOT IN ('matt.s.radcliff@gmail.com', 'chris.l.radcliff@gmail.com');
      CONTINUE WHEN v_outside = 0;
      v_out := v_out || jsonb_build_array(v_el);
    EXCEPTION WHEN others THEN
      CONTINUE;  -- an element that cannot be read is not proof
    END;
  END LOOP;
  RETURN v_out;
END;
$function$;

CREATE OR REPLACE FUNCTION public.estimate_sync_load(p jsonb, p_written_by text, p_dry_run boolean DEFAULT false)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_job text := btrim(COALESCE(p->>'job', ''));
  v_sheet_id text := btrim(COALESCE(p->>'sheet_id', ''));
  v_tab text := NULLIF(btrim(COALESCE(p->>'tab', '')), '');
  v_file text := NULLIF(btrim(COALESCE(p->>'file_name', '')), '');
  v_sheet_cost numeric;
  v_sheet_contract numeric;
  v_modified timestamptz;
  v_lines jsonb := p->'lines';
  v_project record;
  v_existing record;
  v_n int;
  v_bad int;
  v_cost numeric;
  v_price numeric;
  v_id uuid;
  v_number text;
  v_row record;
  v_sends jsonb;
  c_tol constant numeric := 0.05;
BEGIN
  IF p_written_by IS NULL OR btrim(p_written_by) = '' THEN
    RAISE EXCEPTION 'p_written_by is required (the task or chat name doing the writing)' USING ERRCODE = '22023';
  END IF;
  IF auth.uid() IS NOT NULL AND NOT (public.has_role(auth.uid(), 'admin'::app_role) OR public.has_role(auth.uid(), 'manager'::app_role)) THEN
    RAISE EXCEPTION 'admin or manager role required' USING ERRCODE = '42501';
  END IF;

  -- The payload itself
  IF v_job = '' OR v_sheet_id !~ '^[A-Za-z0-9_-]{20,}$' THEN
    RETURN jsonb_build_object('status', 'held', 'reason', 'bad_payload', 'job', v_job, 'detail', 'job number or sheet id missing or not a Google Sheets id');
  END IF;
  BEGIN
    v_sheet_cost := (p->>'sheet_total_cost')::numeric;
    v_sheet_contract := (p->>'sheet_total_contract')::numeric;
    v_modified := (p->>'sheet_modified')::timestamptz;
  EXCEPTION WHEN others THEN
    RETURN jsonb_build_object('status', 'held', 'reason', 'bad_payload', 'job', v_job, 'detail', 'sheet totals or modified time not readable');
  END;
  IF v_sheet_cost IS NULL OR v_sheet_contract IS NULL OR v_modified IS NULL THEN
    RETURN jsonb_build_object('status', 'held', 'reason', 'bad_payload', 'job', v_job, 'detail', 'sheet_total_cost, sheet_total_contract and sheet_modified are all required');
  END IF;

  -- The project
  SELECT id, project_number, status, category INTO v_project FROM public.projects WHERE project_number = v_job;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'held', 'reason', 'project_not_found', 'job', v_job);
  END IF;
  IF v_project.category::text <> 'construction' OR v_project.status::text NOT IN ('approved', 'in_progress', 'complete') THEN
    RETURN jsonb_build_object('status', 'held', 'reason', 'project_not_won', 'job', v_job, 'detail', v_project.status::text);
  END IF;

  -- Already loaded from this sheet? Never touch it: say whether the sheet moved on.
  SELECT id, estimate_number, status, total_cost, source_total_cost, source_sheet_modified_at
    INTO v_existing
  FROM public.estimates
  WHERE project_id = v_project.id AND source_sheet_id = v_sheet_id
  ORDER BY created_at DESC LIMIT 1;
  IF FOUND THEN
    IF v_modified > v_existing.source_sheet_modified_at + interval '1 second' THEN
      RETURN jsonb_build_object('status', 'changed', 'job', v_job, 'estimate_id', v_existing.id, 'estimate_number', v_existing.estimate_number,
        'estimate_status', v_existing.status, 'loaded_total_cost', v_existing.source_total_cost, 'sheet_total_cost_now', v_sheet_cost,
        'loaded_sheet_modified', v_existing.source_sheet_modified_at, 'sheet_modified_now', v_modified);
    END IF;
    RETURN jsonb_build_object('status', 'unchanged', 'job', v_job, 'estimate_id', v_existing.id, 'estimate_number', v_existing.estimate_number);
  END IF;

  -- Any other estimate on the project: a person decides, the job never adds a second one.
  SELECT count(*) INTO v_n FROM public.estimates WHERE project_id = v_project.id;
  IF v_n > 0 THEN
    RETURN jsonb_build_object('status', 'held', 'reason', 'has_estimate', 'job', v_job, 'detail', v_n || ' estimate(s) already on the project');
  END IF;

  -- The lines
  IF v_lines IS NULL OR jsonb_typeof(v_lines) <> 'array' OR jsonb_array_length(v_lines) = 0 THEN
    RETURN jsonb_build_object('status', 'held', 'reason', 'no_lines', 'job', v_job);
  END IF;
  SELECT count(*) INTO v_bad
  FROM jsonb_array_elements(v_lines) l
  WHERE COALESCE(l->>'category', '') NOT IN ('labor_internal', 'subcontractors', 'materials', 'equipment', 'permits', 'management', 'other')
     OR btrim(COALESCE(l->>'description', '')) = ''
     OR COALESCE((l->>'quantity')::numeric, 0) <= 0
     OR COALESCE((l->>'cost_per_unit')::numeric, -1) < 0
     OR (l->>'price_per_unit') IS NULL;
  IF v_bad > 0 THEN
    RETURN jsonb_build_object('status', 'held', 'reason', 'bad_line', 'job', v_job, 'detail', v_bad || ' line(s) with no description, a bad category or a bad amount');
  END IF;

  -- The proof: what Postgres will store (each line rounded to cents) against the sheet's own totals.
  SELECT COALESCE(sum(round((l->>'quantity')::numeric * (l->>'cost_per_unit')::numeric, 2)), 0),
         COALESCE(sum(round((l->>'quantity')::numeric * (l->>'price_per_unit')::numeric, 2)), 0)
    INTO v_cost, v_price
  FROM jsonb_array_elements(v_lines) l;
  IF abs(v_cost - v_sheet_cost) > c_tol THEN
    RETURN jsonb_build_object('status', 'held', 'reason', 'cost_mismatch', 'job', v_job, 'lines_cost', v_cost, 'sheet_total_cost', v_sheet_cost);
  END IF;
  IF abs(v_price - v_sheet_contract) > c_tol THEN
    RETURN jsonb_build_object('status', 'held', 'reason', 'contract_mismatch', 'job', v_job, 'lines_price', v_price, 'sheet_total_contract', v_sheet_contract);
  END IF;

  -- Was it sent? No proof that the proposal went out to someone outside RCG, no load.
  v_sends := public.estimate_sync_valid_sends(v_job, p->'sent');
  -- A send a person has set aside (the wrong job's file, not the estimate) is not proof.
  SELECT COALESCE(jsonb_agg(s.value), '[]'::jsonb) INTO v_sends
  FROM jsonb_array_elements(v_sends) s
  WHERE NOT EXISTS (SELECT 1 FROM public.estimate_sends x
                    WHERE x.project_id = v_project.id AND x.set_aside_at IS NOT NULL
                      AND x.sent_by = lower(s.value->>'by') AND x.gmail_message_id = btrim(s.value->>'gmail_id'));
  IF jsonb_array_length(v_sends) = 0 THEN
    RETURN jsonb_build_object('status', 'held', 'reason', 'not_sent', 'job', v_job,
      'detail', 'no sent proposal for this job number in the payload (a PDF named with the job number, from an RCG mailbox, to someone outside RCG)');
  END IF;

  IF p_dry_run THEN
    RETURN jsonb_build_object('status', 'would_load', 'job', v_job, 'total_cost', v_cost, 'total_amount', v_price,
      'lines', jsonb_array_length(v_lines), 'sends', jsonb_array_length(v_sends));
  END IF;

  -- The load: a draft, no contingency, linked to its sheet.
  v_id := gen_random_uuid();
  v_number := public.generate_estimate_number(v_project.project_number, v_project.id);
  INSERT INTO public.estimates (id, project_id, estimate_number, date_created, status, is_draft, total_amount, total_cost, notes,
    contingency_percent, discount_value, revision_number, version_number, parent_estimate_id, is_current_version, valid_for_days,
    source_sheet_id, source_sheet_url, source_tab, source_file_name, source_total_cost, source_checked_at, source_sheet_modified_at)
  VALUES (v_id, v_project.id, v_number, (now() AT TIME ZONE 'America/New_York')::date, 'draft', true, v_price, v_cost, NULL,
    0, 0, 1, 1, NULL, true, 30,
    v_sheet_id, 'https://docs.google.com/spreadsheets/d/' || v_sheet_id || '/edit', v_tab, v_file, v_sheet_cost, now(), v_modified);

  INSERT INTO public.estimate_line_items (estimate_id, category, description, quantity, price_per_unit, unit, sort_order, cost_per_unit,
    markup_percent, markup_amount, labor_hours, billing_rate_per_hour, actual_cost_rate_per_hour)
  SELECT v_id, (l.v->>'category')::expense_category, btrim(l.v->>'description'), (l.v->>'quantity')::numeric, (l.v->>'price_per_unit')::numeric,
    NULLIF(l.v->>'unit', ''), (l.ord - 1)::int, (l.v->>'cost_per_unit')::numeric,
    (l.v->>'markup_percent')::numeric, NULL,
    CASE WHEN l.v->>'category' = 'labor_internal' THEN (l.v->>'labor_hours')::numeric END,
    CASE WHEN l.v->>'category' = 'labor_internal' THEN (l.v->>'billing_rate_per_hour')::numeric END,
    CASE WHEN l.v->>'category' = 'labor_internal' THEN (l.v->>'actual_cost_rate_per_hour')::numeric END
  FROM jsonb_array_elements(v_lines) WITH ORDINALITY l(v, ord);

  -- Read it back. If what landed is not what the sheet says, nothing is kept.
  SELECT total_cost, total_amount, status, COALESCE(contingency_amount, 0) AS contingency INTO v_row FROM public.estimates WHERE id = v_id;
  IF abs(v_row.total_cost - v_sheet_cost) > c_tol OR abs(v_row.total_amount - v_sheet_contract) > c_tol
     OR v_row.status::text <> 'draft' OR v_row.contingency <> 0 THEN
    RAISE EXCEPTION 'estimate_sync_load: % did not land as the sheet says (cost % vs %, price % vs %); nothing kept',
      v_job, v_row.total_cost, v_sheet_cost, v_row.total_amount, v_sheet_contract;
  END IF;

  -- The proof of sending, kept on the job. Sends recorded while the job was still at Estimating are
  -- already there; they, and any new ones, are tied to the estimate that has just been loaded.
  INSERT INTO public.estimate_sends (project_id, estimate_id, origin, sent_at, sent_by, to_addresses, cc_addresses, subject, attachment_name,
    gmail_message_id, rfc_message_id, recorded_by)
  SELECT v_project.id, v_id, 'mailbox', (s->>'sent_at')::timestamptz, lower(s->>'by'),
    ARRAY(SELECT lower(btrim(a)) FROM jsonb_array_elements_text(COALESCE(s->'to', '[]'::jsonb)) a),
    ARRAY(SELECT lower(btrim(a)) FROM jsonb_array_elements_text(COALESCE(s->'cc', '[]'::jsonb)) a),
    left(s->>'subject', 300), btrim(s->>'file'), btrim(s->>'gmail_id'), NULLIF(btrim(COALESCE(s->>'message_id', '')), ''), p_written_by
  FROM jsonb_array_elements(v_sends) s
  ON CONFLICT DO NOTHING;
  UPDATE public.estimate_sends SET estimate_id = v_id WHERE project_id = v_project.id AND estimate_id IS NULL;

  RETURN jsonb_build_object('status', 'loaded', 'job', v_job, 'estimate_id', v_id, 'estimate_number', v_number,
    'total_cost', v_row.total_cost, 'total_amount', v_row.total_amount, 'lines', jsonb_array_length(v_lines),
    'sends', jsonb_array_length(v_sends), 'written_by', p_written_by);
END;
$function$;

CREATE OR REPLACE FUNCTION public.estimate_sync_record_sends(p jsonb, p_written_by text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
-- Adds proof of sending to an estimate that was ALREADY loaded from the given sheet (a later resend,
-- or an estimate loaded before the rule existed). Touches estimate_sends only, never the estimate.
DECLARE
  v_job text := btrim(COALESCE(p->>'job', ''));
  v_sheet_id text := btrim(COALESCE(p->>'sheet_id', ''));
  v_est record;
  v_sends jsonb;
  v_added int;
  v_total int;
BEGIN
  IF p_written_by IS NULL OR btrim(p_written_by) = '' THEN
    RAISE EXCEPTION 'p_written_by is required (the task or chat name doing the writing)' USING ERRCODE = '22023';
  END IF;
  IF auth.uid() IS NOT NULL AND NOT (public.has_role(auth.uid(), 'admin'::app_role) OR public.has_role(auth.uid(), 'manager'::app_role)) THEN
    RAISE EXCEPTION 'admin or manager role required' USING ERRCODE = '42501';
  END IF;
  IF v_job = '' OR v_sheet_id = '' THEN
    RETURN jsonb_build_object('status', 'held', 'reason', 'bad_payload', 'job', v_job);
  END IF;
  SELECT e.id, e.estimate_number, e.project_id INTO v_est
  FROM public.estimates e JOIN public.projects pr ON pr.id = e.project_id
  WHERE pr.project_number = v_job AND e.source_sheet_id = v_sheet_id
  ORDER BY e.created_at DESC LIMIT 1;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'held', 'reason', 'no_estimate_from_this_sheet', 'job', v_job);
  END IF;
  v_sends := public.estimate_sync_valid_sends(v_job, p->'sent');
  IF jsonb_array_length(v_sends) = 0 THEN
    RETURN jsonb_build_object('status', 'held', 'reason', 'not_sent', 'job', v_job, 'estimate_number', v_est.estimate_number);
  END IF;
  WITH ins AS (
    INSERT INTO public.estimate_sends (project_id, estimate_id, origin, sent_at, sent_by, to_addresses, cc_addresses, subject, attachment_name,
      gmail_message_id, rfc_message_id, recorded_by)
    SELECT v_est.project_id, v_est.id, 'mailbox', (s->>'sent_at')::timestamptz, lower(s->>'by'),
      ARRAY(SELECT lower(btrim(a)) FROM jsonb_array_elements_text(COALESCE(s->'to', '[]'::jsonb)) a),
      ARRAY(SELECT lower(btrim(a)) FROM jsonb_array_elements_text(COALESCE(s->'cc', '[]'::jsonb)) a),
      left(s->>'subject', 300), btrim(s->>'file'), btrim(s->>'gmail_id'), NULLIF(btrim(COALESCE(s->>'message_id', '')), ''), p_written_by
    FROM jsonb_array_elements(v_sends) s
    ON CONFLICT DO NOTHING
    RETURNING 1
  )
  SELECT count(*) INTO v_added FROM ins;
  -- a send recorded while the job had no estimate is tied to this one now
  UPDATE public.estimate_sends SET estimate_id = v_est.id WHERE project_id = v_est.project_id AND estimate_id IS NULL;
  SELECT count(*) INTO v_total FROM public.estimate_sends WHERE estimate_id = v_est.id;
  RETURN jsonb_build_object('status', 'recorded', 'job', v_job, 'estimate_id', v_est.id, 'estimate_number', v_est.estimate_number,
    'added', v_added, 'sends', v_total);
END;
$function$;

CREATE OR REPLACE FUNCTION public.estimate_sends_record(p jsonb, p_written_by text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
-- Records the sends for ONE job, whatever its status: a job still at Estimating has no estimate row
-- in the app, and its proposal going out is exactly what the sales side needs on record (Chris,
-- Dec 27 2026: "one record of when it went out ... including jobs with no lead and jobs not won yet").
-- The same rule as everywhere (estimate_sync_valid_sends). Touches estimate_sends only: no estimate,
-- no project, no status, no next step is written or changed here.
--   p = {"job": "225-230", "sent": [ {job, by, sent_at, subject, to, cc, file, gmail_id, message_id}, ... ]}
DECLARE
  v_job text := btrim(COALESCE(p->>'job', ''));
  v_project record;
  v_est_id uuid;
  v_sends jsonb;
  v_added int;
  v_total int;
BEGIN
  IF p_written_by IS NULL OR btrim(p_written_by) = '' THEN
    RAISE EXCEPTION 'p_written_by is required (the task or chat name doing the writing)' USING ERRCODE = '22023';
  END IF;
  IF auth.uid() IS NOT NULL AND NOT (public.has_role(auth.uid(), 'admin'::app_role) OR public.has_role(auth.uid(), 'manager'::app_role)) THEN
    RAISE EXCEPTION 'admin or manager role required' USING ERRCODE = '42501';
  END IF;
  IF v_job = '' THEN
    RETURN jsonb_build_object('status', 'held', 'reason', 'bad_payload', 'job', v_job);
  END IF;
  SELECT id, status, category INTO v_project FROM public.projects WHERE project_number = v_job;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'held', 'reason', 'project_not_found', 'job', v_job);
  END IF;
  IF v_project.category::text <> 'construction' THEN
    RETURN jsonb_build_object('status', 'held', 'reason', 'not_a_construction_job', 'job', v_job);
  END IF;
  v_sends := public.estimate_sync_valid_sends(v_job, p->'sent');
  IF jsonb_array_length(v_sends) = 0 THEN
    RETURN jsonb_build_object('status', 'held', 'reason', 'not_sent', 'job', v_job);
  END IF;
  -- the job's estimate loaded from its sheet, when it has one
  SELECT id INTO v_est_id FROM public.estimates
  WHERE project_id = v_project.id AND source_sheet_id IS NOT NULL ORDER BY created_at DESC LIMIT 1;
  WITH ins AS (
    INSERT INTO public.estimate_sends (project_id, estimate_id, origin, sent_at, sent_by, to_addresses, cc_addresses, subject, attachment_name,
      gmail_message_id, rfc_message_id, recorded_by)
    SELECT v_project.id, v_est_id, 'mailbox', (s->>'sent_at')::timestamptz, lower(s->>'by'),
      ARRAY(SELECT lower(btrim(a)) FROM jsonb_array_elements_text(COALESCE(s->'to', '[]'::jsonb)) a),
      ARRAY(SELECT lower(btrim(a)) FROM jsonb_array_elements_text(COALESCE(s->'cc', '[]'::jsonb)) a),
      left(s->>'subject', 300), btrim(s->>'file'), btrim(s->>'gmail_id'), NULLIF(btrim(COALESCE(s->>'message_id', '')), ''), p_written_by
    FROM jsonb_array_elements(v_sends) s
    ON CONFLICT DO NOTHING
    RETURNING 1
  )
  SELECT count(*) INTO v_added FROM ins;
  SELECT count(*) INTO v_total FROM public.estimate_sends WHERE project_id = v_project.id;
  RETURN jsonb_build_object('status', 'recorded', 'job', v_job, 'project_id', v_project.id, 'project_status', v_project.status::text,
    'estimate_id', v_est_id, 'added', v_added, 'sends', v_total);
END;
$function$;

REVOKE ALL ON FUNCTION public.estimate_sync_state() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.estimate_sync_load(jsonb, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.estimate_sync_state() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.estimate_sync_load(jsonb, text, boolean) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.estimate_sync_record_sends(jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.estimate_sync_record_sends(jsonb, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.estimate_sync_valid_sends(text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.estimate_sync_valid_sends(text, jsonb) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.estimate_sends_record(jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.estimate_sends_record(jsonb, text) TO authenticated, service_role;

-- Rollback:
--   DROP FUNCTION IF EXISTS public.estimate_sync_load(jsonb, text, boolean);
--   DROP FUNCTION IF EXISTS public.estimate_sync_state();
--   DROP FUNCTION IF EXISTS public.estimate_sync_record_sends(jsonb, text);
--   DROP FUNCTION IF EXISTS public.estimate_sync_valid_sends(text, jsonb);
--   DROP FUNCTION IF EXISTS public.estimate_sends_record(jsonb, text);
-- To remove one loaded estimate (its lines go with it): DELETE FROM estimates WHERE id = '<id>' AND status = 'draft';
