import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useBusyAction } from '@/hooks/useBusyAction';
import { nextBusinessDay, toDueDateString } from '@/utils/leadAttention';
import {
  NO_REASON_LABELS,
  NO_REASONS,
  addDays,
  answerProblem,
  laterChoices,
  longDay,
  type FindAnswer,
  type NoReason,
  type SalesFind,
} from '@/utils/salesFinds';
import { cn } from '@/lib/utils';

/**
 * The three answers to a find (Rule 58), as plain forms: used inside the find's own sheet, and inside
 * a dialog when several finds are answered at once. `onSubmit` resolves true when the answer was
 * saved; on false the form stays as typed (Gotcha #89). Nothing here writes: the caller does.
 */
interface FormProps {
  /** today in Eastern time, from the database */
  today: string;
  /** how many finds this answer is for (1 inside a find's sheet) */
  count?: number;
  onCancel: () => void;
  onSubmit: (answer: FindAnswer) => Promise<boolean>;
}

const chip = (active: boolean) => cn(
  'inline-flex min-h-[40px] items-center rounded-full border px-3 text-sm font-medium transition-colors',
  active
    ? 'border-primary bg-primary text-primary-foreground'
    : 'border-border bg-background text-foreground hover:bg-accent',
);

const FormFooter = ({ onCancel, busy, label, disabled }: { onCancel: () => void; busy: boolean; label: string; disabled: boolean }) => (
  <div className="flex gap-2 pt-1">
    <Button type="button" variant="outline" className="min-h-[44px] flex-1" onClick={onCancel} disabled={busy}>Back</Button>
    <Button type="submit" className="min-h-[44px] flex-1" disabled={busy || disabled}>{busy ? 'Saving...' : label}</Button>
  </div>
);

const useSubmit = (build: () => FindAnswer, today: string, onSubmit: FormProps['onSubmit']) =>
  useBusyAction(async () => {
    const answer = build();
    const problem = answerProblem(answer, today);
    if (problem) { toast.error(problem); return; }
    await onSubmit(answer);
  });

export function NoForm({ today, count = 1, reasons, onCancel, onSubmit }: FormProps & { reasons?: NoReason[] }) {
  const [reason, setReason] = useState<NoReason | null>(null);
  const [note, setNote] = useState('');
  const list = reasons && reasons.length > 0 ? reasons : NO_REASONS;
  const build = (): FindAnswer => ({ answer: 'no', reason: reason as NoReason, note });
  const [submit, busy] = useSubmit(build, today, onSubmit);
  const needsNote = reason === 'other';

  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <div>
        <p className="mb-2 text-sm font-medium">Why not{count > 1 ? `, for all ${count}` : ''}?</p>
        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Reason for the no">
          {list.map((r) => (
            <button key={r} type="button" role="radio" aria-checked={reason === r} onClick={() => setReason(r)} className={chip(reason === r)}>
              {NO_REASON_LABELS[r] ?? r}
            </button>
          ))}
        </div>
      </div>
      <div className="space-y-1">
        <Label htmlFor="find-no-note">{needsNote ? 'In a few words, why' : 'A note (optional)'}</Label>
        <Textarea id="find-no-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder={needsNote ? 'What rules it out' : 'Anything the scout should know'} />
      </div>
      <p className="text-xs text-muted-foreground">
        The reason is what teaches the scout. A no is not shown again.
      </p>
      <FormFooter onCancel={onCancel} busy={busy} label={count > 1 ? `No to ${count}` : 'Say no'} disabled={!reason || (needsNote && !note.trim())} />
    </form>
  );
}

export function LaterForm({ today, count = 1, dueOn, onCancel, onSubmit }: FormProps & { dueOn?: string | null }) {
  const [until, setUntil] = useState('');
  const [note, setNote] = useState('');
  const build = (): FindAnswer => ({ answer: 'later', until, note });
  const [submit, busy] = useSubmit(build, today, onSubmit);
  const tomorrow = addDays(today, 1);
  const pastDue = !!dueOn && !!until && until > dueOn;

  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <div>
        <p className="mb-2 text-sm font-medium">Bring {count > 1 ? `these ${count}` : 'it'} back when?</p>
        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="When it comes back">
          {laterChoices(today).map((c) => (
            <button key={c.label} type="button" role="radio" aria-checked={until === c.date} onClick={() => setUntil(c.date)} className={chip(until === c.date)}>
              {c.label}
            </button>
          ))}
        </div>
      </div>
      <div className="space-y-1">
        <Label htmlFor="find-later-date">Or pick the date</Label>
        <Input id="find-later-date" type="date" min={tomorrow} value={until} onChange={(e) => setUntil(e.target.value)} className="h-11" />
        {until && <p className="text-xs text-muted-foreground">Back on the list {longDay(until)}.</p>}
        {pastDue && <p className="text-xs font-medium text-destructive">That is after its due date ({longDay(dueOn)}). It will have run out by then.</p>}
      </div>
      <div className="space-y-1">
        <Label htmlFor="find-later-note">A note (optional)</Label>
        <Textarea id="find-later-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What you are waiting on" />
      </div>
      <FormFooter onCancel={onCancel} busy={busy} label={count > 1 ? `Later for ${count}` : 'Later'} disabled={!until} />
    </form>
  );
}

export function YesForm({ today, find, onCancel, onSubmit }: FormProps & { find: SalesFind }) {
  const [name, setName] = useState(find.title.slice(0, 120));
  const [nextStep, setNextStep] = useState('Make the first move');
  // The next business day: a starting value the person can change, like a new lead's first step.
  const [due, setDue] = useState(() => toDueDateString(nextBusinessDay(new Date())));
  const [linkClient, setLinkClient] = useState(!!find.client);
  const build = (): FindAnswer => ({
    answer: 'yes',
    note: '',
    lead: { name, nextStep, nextStepDue: due, clientId: linkClient && find.client ? find.client.id : null },
  });
  const [submit, busy] = useSubmit(build, today, onSubmit);

  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <p className="text-sm">
        A yes makes this a <span className="font-medium">lead</span>, so it has an owner, a next step and a place for every call and e-mail.
        It does not make a job or take a project number.
      </p>
      <div className="space-y-1">
        <Label htmlFor="find-yes-name">Lead name</Label>
        <Input id="find-yes-name" value={name} maxLength={160} onChange={(e) => setName(e.target.value)} className="h-11" />
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_11rem]">
        <div className="space-y-1">
          <Label htmlFor="find-yes-step">Next step</Label>
          <Input id="find-yes-step" value={nextStep} onChange={(e) => setNextStep(e.target.value)} className="h-11" />
        </div>
        <div className="space-y-1">
          <Label htmlFor="find-yes-due">By</Label>
          <Input id="find-yes-due" type="date" min={today || undefined} value={due} onChange={(e) => setDue(e.target.value)} className="h-11" />
        </div>
      </div>
      {find.client && (
        <label className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-lg border p-3 text-sm">
          <Checkbox checked={linkClient} onCheckedChange={(v) => setLinkClient(v === true)} aria-label={`Link the lead to client ${find.client.name}`} />
          <span>
            This is client <span className="font-medium">{find.client.name}</span>
            <span className="block text-xs text-muted-foreground">Matched on the name. Untick it if this is someone else.</span>
          </span>
        </label>
      )}
      <p className="text-xs text-muted-foreground">
        {find.first_move ? 'The first move below is saved on the lead as a draft. ' : ''}Nothing is sent to anyone.
      </p>
      <FormFooter onCancel={onCancel} busy={busy} label="Make it a lead" disabled={!name.trim() || !due} />
    </form>
  );
}
