import { ExternalLink, FileSpreadsheet } from 'lucide-react';
import { format } from 'date-fns';
import { formatCurrency } from '@/lib/utils';
import { isSheetUrl, type SourceSheet } from '@/hooks/useSourceSheets';

/**
 * "From the budget sheet": the document this estimate or change order was read from, the sheet
 * total it was checked against, and a link that opens it. Renders nothing for a record with no
 * source, and never renders a link that is not a Google Sheets address.
 */
export function SourceSheetLink({ source, className = '' }: { source?: SourceSheet | null; className?: string }) {
  if (!source || !source.source_sheet_id) return null;
  const checked = source.source_checked_at ? format(new Date(source.source_checked_at), 'MMM d, yyyy') : null;
  return (
    <div className={`flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground ${className}`}>
      <FileSpreadsheet className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>
        From the budget sheet{source.source_tab ? ` (tab "${source.source_tab}")` : ''}
        {source.source_total_cost !== null ? `, Total Cost ${formatCurrency(Number(source.source_total_cost))}` : ''}
        {checked ? `, checked ${checked}` : ''}
      </span>
      {isSheetUrl(source.source_sheet_url) && (
        <a
          href={source.source_sheet_url}
          target="_blank"
          rel="noopener noreferrer"
          onClick={e => e.stopPropagation()}
          className="inline-flex min-h-[44px] items-center gap-1 font-medium text-primary underline-offset-2 hover:underline sm:min-h-0"
        >
          Open sheet
          <ExternalLink className="h-3 w-3" aria-hidden="true" />
        </a>
      )}
    </div>
  );
}
