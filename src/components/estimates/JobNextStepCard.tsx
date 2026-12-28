import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CalendarClock, Check, MessageSquarePlus, Pencil, UserRound } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import { TOUCH_KIND_ICONS } from '@/components/bids/touchKindIcons';
import { useBusyAction } from '@/hooks/useBusyAction';
import { useDbFeatureFlag } from '@/hooks/useDbFeatureFlag';
import { useJobNextStep, useLogJobTouch, useSetJobNextStep } from '@/hooks/useJobNextStep';
import { useMentionableUsers } from '@/hooks/useMentionableUsers';
import { useRoles } from '@/contexts/RoleContext';
import { TIMELINE_KIND_LABELS, type TouchKind } from '@/types/bid';
import { attentionBadgeClass, describeDue, nextBusinessDay, toDueDateString } from '@/utils/leadAttention';
import { cn } from '@/lib/utils';

const KIND_ORDER: TouchKind[] = ['call', 'email_in', 'email_out', 'text', 'meeting', 'site_walk', 'note'];
// Pinned near the top, not centred: on a phone the keyboard covers the bottom half (Rule 50's lesson).
const TOP_DIALOG = 'top-[max(4vh,calc(env(safe-area-inset-top)+0.5rem))] translate-y-0 sm:top-[12vh] sm:max-w-md';

const inAWeek = () => { const d = new Date(); d.setDate(d.getDate() + 7); return toDueDateString(d); };

/**
 * "Next step" on a job (Rule 57): what happens next, when, and who owns it, for a job that has no lead.
 * A job with an OPEN lead keeps its follow-up on the lead; this card then points there and edits nothing.
 * A person writes every value; nothing here sets a date by itself or moves a status (Rule 44).
 * Admin and manager only, behind the `estimates_out` flag.
 */
export function JobNextStepCard({ projectId, className }: { projectId: string; className?: string }) {
  const navigate = useNavigate();
  const { isAdmin, isManager } = useRoles();
  const allowed = isAdmin || isManager;
  const { enabled: flagOn } = useDbFeatureFlag('estimates_out', { ask: allowed });
  const on = allowed && flagOn;
  const { data: followUp } = useJobNextStep(projectId, on);
  const { data: people = [] } = useMentionableUsers();
  const setNextStep = useSetJobNextStep(projectId);
  const logTouch = useLogJobTouch(projectId);

  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  const [due, setDue] = useState('');
  const [owner, setOwner] = useState('');

  const [logging, setLogging] = useState(false);
  const [kind, setKind] = useState<TouchKind>('call');
  const [words, setWords] = useState('');
  const [stepText, setStepText] = useState('');
  const [stepDue, setStepDue] = useState('');

  const step = followUp?.step ?? null;
  const onLead = !!followUp?.open_lead && step?.on !== 'job';

  // Seed the edit fields when editing starts, not on every refetch (a refetch must not wipe typing).
  useEffect(() => {
    if (!editing) return;
    setText(step?.text ?? '');
    setDue(step?.due ?? '');
    setOwner(step?.owner_user_id ?? '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing]);

  const [save, saving] = useBusyAction(async () => {
    try {
      await setNextStep({ text, due, ownerUserId: owner });
      setEditing(false);
    } catch (e) {
      toast.error('Could not save the next step', { description: e instanceof Error ? e.message : undefined });
    }
  });

  const openLog = (afterDone = false) => {
    setKind('call');
    setWords('');
    setStepText(afterDone ? '' : step?.text ?? '');
    setStepDue(afterDone ? '' : step?.due ?? '');
    setLogging(true);
  };

  const [markDone, finishing] = useBusyAction(async () => {
    try {
      // The owner stays; what was to be done is done.
      await setNextStep({ text: null, due: null, ownerUserId: step?.owner_user_id ?? null });
      toast.success('Done. Log what happened and set the next one.');
      openLog(true);
    } catch (e) {
      toast.error('Could not save', { description: e instanceof Error ? e.message : undefined });
    }
  });

  const [saveTouch, savingTouch] = useBusyAction(async () => {
    if (!words.trim()) return;
    try {
      await logTouch({ kind, body: words });
    } catch (e) {
      toast.error('Could not log that', { description: e instanceof Error ? e.message : undefined });
      return; // the words stay in the box
    }
    const changed = (stepText.trim() || null) !== (step?.text ?? null) || (stepDue || null) !== (step?.due ?? null);
    if (changed) {
      try {
        await setNextStep({ text: stepText, due: stepDue, ownerUserId: step?.owner_user_id ?? null });
      } catch (e) {
        // The touch is saved; say that the next step is not, and leave it in the box.
        toast.error('Logged, but the next step did not save', { description: e instanceof Error ? e.message : undefined });
        setWords('');
        return;
      }
    }
    toast.success('Logged');
    setLogging(false);
    setWords('');
  });

  if (!on || followUp === undefined) return null;

  const dueLabel = describeDue(step?.due);
  const hasStep = !!(step?.text || step?.due);

  return (
    <Card className={cn(step?.state === 'overdue' && 'border-destructive/50', className)} aria-label="Next step">
      <CardContent className="space-y-3 p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-primary">
            <CalendarClock className="h-3.5 w-3.5" aria-hidden />
            Next step
          </div>
          {!onLead && !editing && (
            <Button variant="ghost" size="icon" className="h-11 w-11" onClick={() => setEditing(true)} aria-label="Edit next step">
              <Pencil className="h-4 w-4" />
            </Button>
          )}
        </div>

        {editing ? (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="job-next-step-text">What happens next</Label>
              <Input id="job-next-step-text" value={text} onChange={(e) => setText(e.target.value)} placeholder="e.g. Call to ask where it stands" />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="job-next-step-due">Due</Label>
                <Input id="job-next-step-due" type="date" value={due} onChange={(e) => setDue(e.target.value)} />
                <QuickDue onPick={setDue} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="job-next-step-owner">Owner</Label>
                <NativeSelect id="job-next-step-owner" value={owner} onValueChange={setOwner} className="h-10 text-sm">
                  <option value="">Unassigned</option>
                  {people.map((p) => <option key={p.user_id} value={p.user_id}>{p.display_name}</option>)}
                </NativeSelect>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" className="min-h-[44px]" onClick={() => setEditing(false)} disabled={saving}>Cancel</Button>
              <Button className="min-h-[44px]" onClick={() => void save()} disabled={saving}>{saving ? 'Saving...' : 'Save'}</Button>
            </div>
          </div>
        ) : (
          <>
            {hasStep ? (
              <div className="rounded-lg border-l-2 border-primary bg-primary/5 px-3 py-2">
                <p className="break-words text-sm font-medium">{step?.text || 'Follow up'}</p>
                {dueLabel && (
                  <span className={cn('mt-1 inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium', (step?.state && attentionBadgeClass(step.state)) || 'border-border text-muted-foreground')}>
                    {dueLabel}
                  </span>
                )}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                {onLead ? 'Nothing scheduled on the lead.' : 'Nothing scheduled. Nobody is down to follow this one up.'}
              </p>
            )}
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <UserRound className="h-3.5 w-3.5" aria-hidden />
              {step?.owner_name ? `Owner · ${step.owner_name}` : 'No owner'}
            </div>

            {onLead ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-dashed p-3 text-sm text-muted-foreground">
                <span className="min-w-0 break-words">The follow-up for this job is on its lead: {followUp.open_lead!.name}.</span>
                <Button variant="outline" className="min-h-[44px] shrink-0" onClick={() => navigate(`/leads/${followUp.open_lead!.id}`)}>Open the lead</Button>
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" className="min-h-[44px] gap-1.5" onClick={() => openLog()}>
                  <MessageSquarePlus className="h-4 w-4" aria-hidden /> Log touch
                </Button>
                {hasStep ? (
                  <Button variant="outline" className="min-h-[44px] gap-1.5" onClick={() => void markDone()} disabled={finishing}>
                    <Check className="h-4 w-4" aria-hidden /> Done
                  </Button>
                ) : (
                  <Button variant="outline" className="min-h-[44px]" onClick={() => setEditing(true)}>Set one</Button>
                )}
              </div>
            )}
          </>
        )}
      </CardContent>

      <Dialog open={logging} onOpenChange={(open) => { if (!open && !savingTouch) setLogging(false); }}>
        <DialogContent className={TOP_DIALOG}>
          <DialogHeader>
            <DialogTitle>Log a touch on this job</DialogTitle>
            <DialogDescription>What happened, and what happens next.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Kind of touch">
              {KIND_ORDER.map((k) => {
                const Icon = TOUCH_KIND_ICONS[k];
                const active = kind === k;
                return (
                  <button
                    key={k}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setKind(k)}
                    className={cn(
                      'inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors',
                      active ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground',
                    )}
                  >
                    <Icon className="h-3.5 w-3.5" aria-hidden />
                    {TIMELINE_KIND_LABELS[k]}
                  </button>
                );
              })}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="job-touch-words">What happened</Label>
              <Textarea id="job-touch-words" value={words} onChange={(e) => setWords(e.target.value)} rows={3} placeholder="Who said what, what they need, when..." />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="job-touch-next">Next step</Label>
                <Input id="job-touch-next" value={stepText} onChange={(e) => setStepText(e.target.value)} placeholder="Leave empty for none" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="job-touch-due">Due</Label>
                <Input id="job-touch-due" type="date" value={stepDue} onChange={(e) => setStepDue(e.target.value)} />
                <QuickDue onPick={setStepDue} />
              </div>
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" className="min-h-[44px]" disabled={savingTouch} onClick={() => setLogging(false)}>Cancel</Button>
            <Button className="min-h-[44px]" disabled={savingTouch || !words.trim()} onClick={() => void saveTouch()}>
              {savingTouch ? 'Saving...' : 'Log it'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

/** Two one-tap dates. A person picks one; nothing is filled in for them. */
function QuickDue({ onPick }: { onPick: (value: string) => void }) {
  const link = "relative text-xs text-primary hover:underline after:absolute after:-inset-x-1 after:-inset-y-3 after:content-['']";
  return (
    <div className="flex gap-3 pt-1">
      <button type="button" className={link} onClick={() => onPick(toDueDateString(nextBusinessDay(new Date())))}>Next business day</button>
      <button type="button" className={link} onClick={() => onPick(inAWeek())}>In a week</button>
    </div>
  );
}
