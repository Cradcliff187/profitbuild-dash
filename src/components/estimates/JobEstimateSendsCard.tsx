import { useState } from 'react';
import { format } from 'date-fns';
import { ChevronDown, Send, Undo2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useConfirmDialog } from '@/components/ui/confirm-dialog';
import { useBusyAction } from '@/hooks/useBusyAction';
import { useDbFeatureFlag } from '@/hooks/useDbFeatureFlag';
import { useJobEstimateSends, useJobTimeline, useSetSendAside, type JobTimelineRow } from '@/hooks/useJobEstimateSends';
import { useRoles } from '@/contexts/RoleContext';
import {
  ordinalWord,
  outsideRecipients,
  senderName,
  sentMessages,
  setAsideMessages,
  type SentMessage,
} from '@/utils/estimateSends';
import { formatTimelineKind, formatTimelineWriter, timelineSummary } from '@/utils/leadLabels';
import { cn } from '@/lib/utils';

const day = (iso: string) => format(new Date(iso), 'MMM d, yyyy');
const to = (m: SentMessage) => outsideRecipients(m).slice(0, 3).join(', ');
const files = (m: SentMessage) => m.files.join(', ');

/**
 * "Estimate sent" on the job (Rule 56): the current send, every earlier one, and the ones a person
 * set aside. Reads estimate_sends by JOB, so a job at Estimating with no estimate in the app shows
 * its send like any other. Setting a send aside takes a reason and is logged on the job; nothing
 * here moves a status or sets a follow-up. Admin and manager only, behind the `estimates_out` flag.
 */
export function JobEstimateSendsCard({ projectId, className }: { projectId: string; className?: string }) {
  const { isAdmin, isManager } = useRoles();
  const allowed = isAdmin || isManager;
  const { enabled: flagOn } = useDbFeatureFlag('estimates_out', { ask: allowed });
  const on = allowed && flagOn;
  const { data: sends, isError } = useJobEstimateSends(projectId, on);
  const { data: timeline } = useJobTimeline(projectId, on);
  const setAside = useSetSendAside(projectId);
  const { confirm, dialog } = useConfirmDialog();

  const [showEarlier, setShowEarlier] = useState(false);
  const [showLog, setShowLog] = useState(false);
  const [asking, setAsking] = useState<SentMessage | null>(null);
  const [reason, setReason] = useState('');

  const [saveAside, saving] = useBusyAction(async () => {
    if (!asking || !reason.trim()) return;
    try {
      await setAside(asking.id, reason.trim());
      toast.success(`Set aside the send of ${day(asking.sent_at)}`);
      // Only now: the reason stays in the box if the save failed (Gotcha #89).
      setAsking(null);
      setReason('');
    } catch (e) {
      toast.error('Could not set the send aside', { description: e instanceof Error ? e.message : undefined });
    }
  });

  const [putBack, puttingBack] = useBusyAction(async (m: SentMessage) => {
    const ok = await confirm({
      title: `Put back the send of ${day(m.sent_at)}?`,
      description: 'It will count as a send of this estimate again.',
      confirmLabel: 'Put back',
    });
    if (!ok) return;
    try {
      await setAside(m.id, null, true);
      toast.success(`Put back the send of ${day(m.sent_at)}`);
    } catch (e) {
      toast.error('Could not put the send back', { description: e instanceof Error ? e.message : undefined });
    }
  });

  if (!on || sends === undefined) return isError && on ? (
    <Card className={className}><CardContent className="p-4 text-sm text-muted-foreground">Could not load the sends for this job.</CardContent></Card>
  ) : null;

  const live = sentMessages(sends).filter((m) => !m.set_aside_at).reverse(); // newest first
  const aside = setAsideMessages(sends);
  const current = live[0];
  const earlier = live.slice(1);
  const log = timeline ?? [];

  return (
    <Card className={className} aria-label="Estimate sent">
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-base">
          <Send className="h-4 w-4" aria-hidden="true" />
          Estimate sent
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {current ? (
          <SendRow
            message={current}
            lead={live.length > 1 ? 'Current proposal sent' : 'Proposal sent'}
            note={live.length > 1 ? `This is the ${ordinalWord(live.length)} send.` : undefined}
            badge={live.length > 1 ? 'Current' : undefined}
            onSetAside={() => { setReason(''); setAsking(current); }}
          />
        ) : (
          <p className="text-muted-foreground">No send on record for this job.</p>
        )}

        {earlier.length > 0 && (
          <div>
            <button
              type="button"
              aria-expanded={showEarlier}
              onClick={() => setShowEarlier((v) => !v)}
              className="inline-flex min-h-[44px] items-center gap-1 text-sm font-medium underline-offset-2 hover:underline"
            >
              {showEarlier ? 'Hide' : 'Show'} the {earlier.length === 1 ? 'earlier send' : `${earlier.length} earlier sends`}
              <ChevronDown className={cn('h-4 w-4 transition-transform', showEarlier && 'rotate-180')} aria-hidden="true" />
            </button>
            {showEarlier && (
              <ul aria-label="Earlier sends" className="space-y-2 border-l-2 border-border pl-3">
                {earlier.map((m) => (
                  <li key={m.id}>
                    <SendRow message={m} lead="Sent" onSetAside={() => { setReason(''); setAsking(m); }} />
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {aside.length > 0 && (
          <ul aria-label="Sends set aside" className="space-y-2 rounded-md border border-dashed p-3">
            {aside.map((m) => (
              <li key={m.id} className="flex flex-wrap items-start justify-between gap-2 text-muted-foreground">
                <div className="min-w-0 break-words">
                  <p>
                    <span className="font-medium">Set aside:</span> the send of {day(m.sent_at)} by {senderName(m.sent_by)}
                    {files(m) ? ` (${files(m)})` : ''}. It does not count.
                  </p>
                  {m.set_aside_reason && <p className="text-xs">Why: {m.set_aside_reason}</p>}
                </div>
                <Button variant="outline" size="sm" className="min-h-[44px] shrink-0" disabled={puttingBack} onClick={() => void putBack(m)}>
                  <Undo2 className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                  Put back
                </Button>
              </li>
            ))}
          </ul>
        )}

        {log.length > 0 && (
          <div>
            <button
              type="button"
              aria-expanded={showLog}
              onClick={() => setShowLog((v) => !v)}
              className="inline-flex min-h-[44px] items-center gap-1 text-sm font-medium underline-offset-2 hover:underline"
            >
              {showLog ? 'Hide' : 'Show'} what is logged on this job ({log.length})
              <ChevronDown className={cn('h-4 w-4 transition-transform', showLog && 'rotate-180')} aria-hidden="true" />
            </button>
            {showLog && (
              <ul aria-label="Logged on this job" className="space-y-2 border-l-2 border-border pl-3">
                {log.map((row) => <LogRow key={row.id} row={row} />)}
              </ul>
            )}
          </div>
        )}
      </CardContent>

      <Dialog open={!!asking} onOpenChange={(open) => { if (!open && !saving) setAsking(null); }}>
        {/* Pinned near the top, not centred: on a phone the keyboard covers the bottom half (Rule 50's lesson). */}
        <DialogContent className="top-[max(6vh,calc(env(safe-area-inset-top)+0.75rem))] translate-y-0 sm:top-[18vh] sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Set this send aside?</DialogTitle>
            <DialogDescription>
              {asking ? `The send of ${day(asking.sent_at)} by ${senderName(asking.sent_by)}${files(asking) ? ` (${files(asking)})` : ''}. ` : ''}
              It stays on record and stops counting as this job's estimate. You can put it back.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="set-aside-reason">Why</Label>
            <Textarea
              id="set-aside-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="The file carries the wrong job number, it was a drawing, ..."
              rows={3}
            />
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" className="min-h-[44px]" disabled={saving} onClick={() => setAsking(null)}>Cancel</Button>
            <Button className="min-h-[44px]" disabled={saving || !reason.trim()} onClick={() => void saveAside()}>
              {saving ? 'Saving...' : 'Set aside'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {dialog}
    </Card>
  );
}

function SendRow({ message, lead, note, badge, onSetAside }: {
  message: SentMessage;
  lead: string;
  note?: string;
  badge?: string;
  onSetAside: () => void;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="min-w-0 break-words">
        <p>
          {/* a span, not the Badge component: Badge is a div and this sits inside a paragraph */}
          {badge && <span className="mr-2 inline-flex items-center rounded-full border border-primary/40 px-2 py-0.5 text-xs text-primary">{badge}</span>}
          {lead} {day(message.sent_at)} by {senderName(message.sent_by)}
          {to(message) ? ` to ${to(message)}` : ''}.
          {note ? ` ${note}` : ''}
        </p>
        {files(message) && <p className="text-xs text-muted-foreground">{files(message)}</p>}
      </div>
      <Button variant="ghost" size="sm" className="min-h-[44px] shrink-0 text-muted-foreground" onClick={onSetAside}>
        Set aside
      </Button>
    </div>
  );
}

function LogRow({ row }: { row: JobTimelineRow }) {
  const summary = timelineSummary(row.summary);
  const body = row.body && row.body.trim() !== summary ? row.body : null;
  const writer = row.author_name ? null : formatTimelineWriter(row.written_by);
  return (
    <li className="min-w-0 break-words">
      <p className="flex flex-wrap items-baseline gap-x-2 text-xs text-muted-foreground">
        <span className="font-medium text-foreground">{formatTimelineKind(row.kind)}</span>
        {row.author_name && <span>{row.author_name}</span>}
        {writer && <span className="rounded border border-border px-1 py-px text-[10px] font-medium uppercase tracking-wide">{writer}</span>}
        <span className="tabular-nums">{format(new Date(row.occurred_at), 'MMM d, yyyy h:mm a')}</span>
      </p>
      {summary && <p className="text-sm">{summary}</p>}
      {body && <p className={cn('whitespace-pre-wrap text-sm', summary && 'text-muted-foreground')}>{body}</p>}
    </li>
  );
}
