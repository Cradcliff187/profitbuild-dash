-- lead-alert v7: fraud stage, text gate, held e-mails, daily digest (Dec 13 2026).
-- Readable copy. Applied to production via MCP apply_migration as
-- lead_alert_fraud_stage; the file under supabase/migrations/ is a placeholder.
-- Additive only; every statement is idempotent.

alter table public.lead_alert_forms
  add column if not exists fraud text,
  add column if not exists fraud_reason text,
  add column if not exists fraud_signals jsonb,
  add column if not exists digested_at timestamptz;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'lead_alert_forms_fraud_check') then
    alter table public.lead_alert_forms
      add constraint lead_alert_forms_fraud_check check (fraud in ('clear', 'suspect', 'fraud'));
  end if;
end $$;

comment on column public.lead_alert_forms.fraud is
  'Fraud call from the screen: clear, suspect or fraud. A text goes out only when verdict is lead/lead_not_fit AND fraud = clear.';
comment on column public.lead_alert_forms.fraud_signals is
  'Signs the code read off the form (supabase/functions/lead-alert/signals.ts). Facts, not a verdict.';
comment on column public.lead_alert_forms.digested_at is
  'When the form was listed in the daily "set aside" digest e-mail.';

alter table public.lead_alert_settings
  add column if not exists fraud_instructions text,
  add column if not exists last_digest_on date,
  add column if not exists screen_alerted_at timestamptz;

comment on column public.lead_alert_settings.fraud_instructions is
  'Optional. Replaces the built-in fraud-stage instructions without a deploy. The fraud stage itself cannot be turned off.';

-- Forms set aside before the digest existed are not listed in the first one.
update public.lead_alert_forms set digested_at = now() where status = 'no_text' and digested_at is null;
