-- estimate_sends: proof that an estimate actually went out (Chris, 2026-12-22, 1:30 PM:
-- "You got to make sure that the estimate actually got sent ... It could be Tony's email, it could be
-- Chris's email, really, any of those").
--
-- One row = one message that carried the estimate to someone. Two origins:
--   mailbox  found by the estimate sync in an RCG person's Sent mail (file names and headers only)
--   app      sent from RCG Work itself (reserved: the send-from-the-app feature writes these)
-- Many rows per estimate are normal: a resend, a revised proposal, more than one recipient list.
--
-- Nothing calculates from this table. Readable by admin and manager; written only by the
-- SECURITY DEFINER functions (estimate_sync_load, estimate_sync_record_sends, estimate_sends_record) -
-- there is no insert, update or delete policy on purpose. Apply BEFORE docs/estimate-sync-functions.sql.
--
-- CHANGED Dec 28 2026 (docs/estimate-sends-one-record.sql): a send now belongs to the JOB. The table as
-- it stands has project_id uuid NOT NULL REFERENCES projects ON DELETE CASCADE; estimate_id is optional
-- and ON DELETE SET NULL; the unique index is on (project_id, sent_by, gmail_message_id, attachment_name).
-- What follows is the table as first created on Dec 22 2026.

CREATE TABLE IF NOT EXISTS public.estimate_sends (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  estimate_id uuid NOT NULL REFERENCES public.estimates(id) ON DELETE CASCADE,
  origin text NOT NULL CHECK (origin IN ('mailbox', 'app')),
  sent_at timestamptz NOT NULL,
  sent_by text NOT NULL,                       -- the mailbox it left from
  to_addresses text[] NOT NULL DEFAULT '{}',
  cc_addresses text[] NOT NULL DEFAULT '{}',
  subject text,
  attachment_name text,                        -- e.g. "225-210 UC Health EAP - Proposal.pdf"
  gmail_message_id text,                       -- the message's id in the sender's mailbox
  rfc_message_id text,                         -- the Message-ID header, the same in every mailbox
  recorded_at timestamptz NOT NULL DEFAULT now(),
  recorded_by text NOT NULL,                   -- the job or chat that recorded it
  CONSTRAINT estimate_sends_has_recipient CHECK (cardinality(to_addresses) + cardinality(cc_addresses) > 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS estimate_sends_once
  ON public.estimate_sends (estimate_id, sent_by, gmail_message_id, attachment_name)
  WHERE gmail_message_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS estimate_sends_estimate ON public.estimate_sends (estimate_id, sent_at);

ALTER TABLE public.estimate_sends ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins and managers read estimate sends" ON public.estimate_sends;
CREATE POLICY "Admins and managers read estimate sends" ON public.estimate_sends
  FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role) OR public.has_role(auth.uid(), 'manager'::app_role));

REVOKE ALL ON public.estimate_sends FROM anon;

-- Rollback: DROP TABLE IF EXISTS public.estimate_sends;
