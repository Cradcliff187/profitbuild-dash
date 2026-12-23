import { AlertTriangle, Send } from 'lucide-react';
import { format } from 'date-fns';
import { senderName, summarizeSends, type EstimateSend } from '@/utils/estimateSends';

/**
 * "Proposal sent Nov 11, 2026 by Matt to robin.brandon@uchealth.com": the proof that this estimate
 * went out to the customer, read from estimate_sends. For an estimate loaded from a budget sheet
 * with no proof on file it says so plainly (`expected`); for any other estimate it renders nothing.
 */
export function EstimateSentLine({ sends, expected = false, className = '' }: {
  sends?: EstimateSend[] | null;
  /** true for an estimate loaded from a sheet: no proof on file is worth saying */
  expected?: boolean;
  className?: string;
}) {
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
  const { first, count, recipients, more } = summary;
  return (
    <div className={`flex items-start gap-2 text-xs text-muted-foreground ${className}`}>
      <Send className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span className="min-w-0 break-words">
        Proposal sent {format(new Date(first.sent_at), 'MMM d, yyyy')} by {senderName(first.sent_by)}
        {recipients.length > 0 ? ` to ${recipients.join(', ')}` : ''}
        {more > 0 ? ` and ${more} more` : ''}
        {first.attachment_name ? ` (${first.attachment_name})` : ''}
        {count > 1 ? `. Sent ${count} times in all.` : ''}
      </span>
    </div>
  );
}
