import { useState } from 'react';
import { AlertTriangle, ChevronDown, Send } from 'lucide-react';
import { format } from 'date-fns';
import { ordinalWord, senderName, summarizeSends, type EstimateSend, type SentMessage } from '@/utils/estimateSends';
import { cn } from '@/lib/utils';

const day = (iso: string) => format(new Date(iso), 'MMM d, yyyy');
const files = (m: SentMessage) => (m.files.length > 0 ? m.files.join(', ') : null);

/**
 * "Proposal sent Nov 11, 2026 by Matt to robin.brandon@uchealth.com": the proof that this estimate
 * went out to the customer, read from estimate_sends. Sent more than once, the NEWEST send is the
 * current one and the earlier ones stay one tap away (Chris, Dec 27 2026). For an estimate loaded
 * from a budget sheet with no proof on file it says so plainly (`expected`); for any other estimate
 * it renders nothing.
 */
export function EstimateSentLine({ sends, expected = false, className = '' }: {
  sends?: EstimateSend[] | null;
  /** true for an estimate loaded from a sheet: no proof on file is worth saying */
  expected?: boolean;
  className?: string;
}) {
  const [showEarlier, setShowEarlier] = useState(false);
  const summary = summarizeSends(sends);
  if (!summary) {
    if (!expected) return null;
    return (
      <div className={`flex items-start gap-2 text-xs text-amber-700 ${className}`}>
        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>No record that this estimate was sent to the customer.</span>
      </div>
    );
  }
  const { current, earlier, count, recipients, more } = summary;
  const currentFiles = files(current);
  return (
    <div className={`flex items-start gap-2 text-xs text-muted-foreground ${className}`}>
      <Send className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <div className="min-w-0 break-words">
        <span>
          {count > 1 ? 'Current proposal sent' : 'Proposal sent'} {day(current.sent_at)} by {senderName(current.sent_by)}
          {recipients.length > 0 ? ` to ${recipients.join(', ')}` : ''}
          {more > 0 ? ` and ${more} more` : ''}
          {currentFiles ? ` (${currentFiles})` : ''}.
          {count > 1 ? ` This is the ${ordinalWord(count)} send.` : ''}
        </span>
        {earlier.length > 0 && (
          <>
            {' '}
            <button
              type="button"
              aria-expanded={showEarlier}
              // The row this line sits in may open the estimate on a tap: keep this tap to itself.
              onClick={(e) => { e.stopPropagation(); setShowEarlier((v) => !v); }}
              className="relative inline-flex items-center gap-0.5 font-medium text-foreground underline-offset-2 hover:underline after:absolute after:-inset-x-2 after:-inset-y-3.5 after:content-['']"
            >
              {showEarlier ? 'Hide' : 'Show'} the {earlier.length === 1 ? 'earlier send' : `${earlier.length} earlier sends`}
              <ChevronDown className={cn('h-3 w-3 transition-transform', showEarlier && 'rotate-180')} aria-hidden="true" />
            </button>
            {showEarlier && (
              <ul className="mt-1 space-y-0.5" aria-label="Earlier sends">
                {earlier.map((m, i) => (
                  <li key={`${m.sent_at}-${i}`}>
                    {day(m.sent_at)} by {senderName(m.sent_by)}
                    {files(m) ? ` (${files(m)})` : ''}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </div>
  );
}
