import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';

/**
 * Where an estimate or change order came from: the project budget sheet it was read from and
 * the sheet total it was checked against. All null for a record typed in by hand.
 */
export interface SourceSheet {
  id: string;
  source_sheet_id: string | null;
  source_sheet_url: string | null;
  source_tab: string | null;
  source_file_name: string | null;
  source_total_cost: number | null;
  source_checked_at: string | null;
  source_sheet_modified_at: string | null;
}

const COLUMNS =
  'id, source_sheet_id, source_sheet_url, source_tab, source_file_name, source_total_cost, source_checked_at, source_sheet_modified_at';

/** Only a Google Sheets address is ever rendered as a link (the database enforces the same rule). */
export function isSheetUrl(url: string | null | undefined): url is string {
  return typeof url === 'string' && url.startsWith('https://docs.google.com/spreadsheets/d/');
}

/**
 * Source-sheet links for a set of estimates (or change orders), keyed by record id.
 * One bounded request for the ids on screen; records with no source are left out of the map.
 */
export function useSourceSheets(table: 'estimates' | 'change_orders', ids: string[]) {
  const key = [...ids].sort().join(',');
  return useQuery({
    queryKey: ['source-sheets', table, key],
    enabled: ids.length > 0,
    staleTime: 60 * 1000,
    queryFn: async (): Promise<Record<string, SourceSheet>> => {
      const { data, error } = await supabase
        .from(table)
        .select(COLUMNS)
        .in('id', ids)
        .not('source_sheet_id', 'is', null);
      if (error) throw error;
      const map: Record<string, SourceSheet> = {};
      for (const row of (data ?? []) as unknown as SourceSheet[]) map[row.id] = row;
      return map;
    },
  });
}
