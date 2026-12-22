-- Link back to the source budget sheet (Chris, 2026-12-22: anything moved into the app must
-- "link directly back to that document ... for validation").
--
-- Additive only: seven nullable columns on estimates and on change_orders. Nothing reads them in a
-- calculation; no trigger, view or RPC changes. An estimate typed in by hand leaves them all NULL.
--
--   source_sheet_id           Google Sheets file id of the project workbook
--   source_sheet_url          link that opens the workbook on the tab that was read
--   source_tab                name of the tab that was read (e.g. "Copy of Budget Sheet")
--   source_file_name          the workbook's name at the time it was read
--   source_total_cost         the sheet's own Total Cost that the lines were checked against
--   source_checked_at         when that check passed
--   source_sheet_modified_at  the sheet's last-modified time when it was read (a later change = stale)

ALTER TABLE public.estimates
  ADD COLUMN IF NOT EXISTS source_sheet_id text,
  ADD COLUMN IF NOT EXISTS source_sheet_url text,
  ADD COLUMN IF NOT EXISTS source_tab text,
  ADD COLUMN IF NOT EXISTS source_file_name text,
  ADD COLUMN IF NOT EXISTS source_total_cost numeric(15,2),
  ADD COLUMN IF NOT EXISTS source_checked_at timestamptz,
  ADD COLUMN IF NOT EXISTS source_sheet_modified_at timestamptz;

ALTER TABLE public.change_orders
  ADD COLUMN IF NOT EXISTS source_sheet_id text,
  ADD COLUMN IF NOT EXISTS source_sheet_url text,
  ADD COLUMN IF NOT EXISTS source_tab text,
  ADD COLUMN IF NOT EXISTS source_file_name text,
  ADD COLUMN IF NOT EXISTS source_total_cost numeric(15,2),
  ADD COLUMN IF NOT EXISTS source_checked_at timestamptz,
  ADD COLUMN IF NOT EXISTS source_sheet_modified_at timestamptz;

-- Only a Google Sheets link may be stored, so the app can never be made to show a link elsewhere.
ALTER TABLE public.estimates DROP CONSTRAINT IF EXISTS estimates_source_sheet_url_check;
ALTER TABLE public.estimates ADD CONSTRAINT estimates_source_sheet_url_check
  CHECK (source_sheet_url IS NULL OR source_sheet_url LIKE 'https://docs.google.com/spreadsheets/d/%');
ALTER TABLE public.change_orders DROP CONSTRAINT IF EXISTS change_orders_source_sheet_url_check;
ALTER TABLE public.change_orders ADD CONSTRAINT change_orders_source_sheet_url_check
  CHECK (source_sheet_url IS NULL OR source_sheet_url LIKE 'https://docs.google.com/spreadsheets/d/%');

CREATE INDEX IF NOT EXISTS idx_estimates_source_sheet_id ON public.estimates (source_sheet_id) WHERE source_sheet_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_change_orders_source_sheet_id ON public.change_orders (source_sheet_id) WHERE source_sheet_id IS NOT NULL;

-- Rollback (loses only the link-back data):
--   ALTER TABLE public.estimates DROP COLUMN source_sheet_id, DROP COLUMN source_sheet_url, DROP COLUMN source_tab,
--     DROP COLUMN source_file_name, DROP COLUMN source_total_cost, DROP COLUMN source_checked_at, DROP COLUMN source_sheet_modified_at;
--   (same for public.change_orders)
