import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { ChevronLeft, ChevronRight, Copy, ExternalLink, Handshake } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { LaterForm, NoForm, YesForm } from '@/components/finds/FindAnswerForms';
import { useBusyAction } from '@/hooks/useBusyAction';
import {
  KIND_HINTS,
  KIND_LABELS,
  NO_REASON_LABELS,
  dueText,
  dueTone,
  foundText,
  longDay,
  outcomeText,
  scoreText,
  type FindAnswer,
  type NoReason,
  type SalesFind,
} from '@/utils/salesFinds';
import { cn } from '@/lib/utils';

type Mode = 'view' | 'no' | 'later' | 'yes';

interface FindDetailSheetProps {
  /** the find to show; null with `missingId` set when the address names a find that is not in the list */
  find: SalesFind | null;
  missingId?: number | null;
  open: boolean;
  today: string;
  reasons: NoReason[];
  /** where this find sits in the list on the page, for "3 of 86" and the arrows */
  position: { index: number; total: number } | null;
  onStep: (direction: -1 | 1) => void;
  onClose: () => void;
  /** saves the answer; resolves true when it was saved */
  onAnswer: (find: SalesFind, answer: FindAnswer) => Promise<boolean>;
  onOpenLead: (leadId: string) => void;
}

const stated = (value: string | null | undefined): string | null => {
  const v = value?.trim();
  return v && !/^not stated$/i.test(v) ? v : null;
};

const Fact = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-3 py-1.5 text-sm">
    <dt className="text-muted-foreground">{label}</dt>
    <dd className="min-w-0 break-words">{children}</dd>
  </div>
);

/**
 * One find, in full, with its answer (Rule 58). Yes, Later and No sit at the bottom; each opens its
 * short form in this same sheet, so there is one layer on the screen. After an answer the page opens
 * the next find. Nothing is sent to anyone from here.
 */
export function FindDetailSheet({
  find, missingId, open, today, reasons, position, onStep, onClose, onAnswer, onOpenLead,
}: FindDetailSheetProps) {
  const [mode, setMode] = useState<Mode>('view');
  const findId = find?.id;
  // A different find starts on its facts, never on the last find's half-filled form.
  useEffect(() => { setMode('view'); }, [findId]);

  const submit = async (answer: FindAnswer): Promise<boolean> => {
    if (!find) return false;
    const ok = await onAnswer(find, answer);
    if (ok) setMode('view');
    return ok;
  };
  const [clearAnswer, clearing] = useBusyAction(async () => { if (find) await onAnswer(find, { answer: 'clear' }); });

  const copyFirstMove = async () => {
    if (!find?.first_move) return;
    try {
      await navigator.clipboard.writeText(find.first_move);
      toast.success('Copied');
    } catch {
      toast.error('Could not copy. Select the text and copy it by hand.');
    }
  };

  const liveLead = find?.lead && !find.lead.deleted ? find.lead : null;
  const due = find ? dueText(find) : null;
  const tone = find ? dueTone(find) : null;

  return (
    <Sheet open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-xl">
        <SheetHeader className="space-y-1 border-b px-4 py-3 pr-12 text-left">
          {find ? (
            <>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                <span className="tabular-nums">Find #{find.id}</span>
                <span title={KIND_HINTS[find.kind]}>{KIND_LABELS[find.kind]}</span>
                <span className="truncate">{find.source}</span>
                {position && position.total > 1 && (
                  <span className="ml-auto flex items-center gap-1">
                    <Button type="button" variant="ghost" size="icon" className="h-9 w-9" aria-label="Previous find" disabled={position.index <= 0} onClick={() => onStep(-1)}>
                      <ChevronLeft className="h-4 w-4" />
                    </Button>
                    <span className="tabular-nums">{position.index + 1} of {position.total}</span>
                    <Button type="button" variant="ghost" size="icon" className="h-9 w-9" aria-label="Next find" disabled={position.index >= position.total - 1} onClick={() => onStep(1)}>
                      <ChevronRight className="h-4 w-4" />
                    </Button>
                  </span>
                )}
              </div>
              <SheetTitle className="text-base leading-snug">{find.title}</SheetTitle>
              <SheetDescription asChild>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge variant="outline" className="font-semibold tabular-nums">Score {scoreText(find.score)}</Badge>
                  {due && (
                    <Badge variant="outline" className={cn('font-normal', tone === 'soon' && 'border-amber-300 text-amber-700', tone === 'past' && 'text-muted-foreground')}>
                      {due}
                    </Badge>
                  )}
                  <span className="text-xs text-muted-foreground">{foundText(find)}</span>
                </div>
              </SheetDescription>
            </>
          ) : (
            <>
              <SheetTitle className="text-base">Find {missingId ? `#${missingId}` : ''} is not on the list</SheetTitle>
              <SheetDescription>It may be an old find that was answered more than 90 days ago, or the number is wrong.</SheetDescription>
            </>
          )}
        </SheetHeader>

        {find && (
          <>
            <div className="flex-1 touch-pan-y space-y-4 overflow-y-auto overscroll-contain px-4 py-3">
              {mode === 'no' && <NoForm today={today} reasons={reasons} onCancel={() => setMode('view')} onSubmit={submit} />}
              {mode === 'later' && <LaterForm today={today} dueOn={find.due_on} onCancel={() => setMode('view')} onSubmit={submit} />}
              {mode === 'yes' && <YesForm today={today} find={find} onCancel={() => setMode('view')} onSubmit={submit} />}

              {mode === 'view' && find.state !== 'waiting' && (
                <div className="rounded-lg border bg-muted/40 p-3 text-sm">
                  {find.state === 'ran_out' && <p><span className="font-medium">Ran out.</span> It was due {longDay(find.due_on)} and had no answer. Nothing was closed: answer it below if it still matters.</p>}
                  {find.state === 'no' && <p><span className="font-medium">No</span> · {find.no_reason ? NO_REASON_LABELS[find.no_reason] ?? find.no_reason : ''}</p>}
                  {find.state === 'later' && <p><span className="font-medium">Later.</span> Back on the list {longDay(find.later_until)}.</p>}
                  {find.state === 'yes' && <p><span className="font-medium">Yes</span>{outcomeText(find) ? ` · ${outcomeText(find)}` : ''}</p>}
                  {find.feedback_note && <p className="mt-1 whitespace-pre-wrap text-muted-foreground">{find.feedback_note}</p>}
                  {find.feedback_at && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      {find.feedback_by_name ?? (find.feedback_written_by && find.feedback_written_by !== 'app' ? `Recorded by ${find.feedback_written_by}` : 'Answered')} · {longDay(find.feedback_at)}
                    </p>
                  )}
                  {find.changed_since_answer && <p className="mt-1 text-xs font-medium text-amber-700">The scout updated this find after the answer.</p>}
                  {(find.state === 'no' || find.state === 'later') && (
                    <Button type="button" variant="outline" size="sm" className="mt-2 min-h-[40px]" disabled={clearing} onClick={() => void clearAnswer()}>
                      {clearing ? 'Working...' : 'Take the answer off'}
                    </Button>
                  )}
                </div>
              )}

              {mode === 'view' && (
                <>
                  <section>
                    <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Why it is here</h3>
                    <p className="whitespace-pre-wrap text-sm">{find.why}</p>
                  </section>

                  <dl className="divide-y rounded-lg border px-3">
                    {stated(find.owner) && <Fact label="Owner">{find.owner}</Fact>}
                    {find.client && <Fact label="Client?">Looks like <span className="font-medium">{find.client.name}</span></Fact>}
                    {stated(find.location) && <Fact label="Where">{find.location}</Fact>}
                    {find.due_on && <Fact label="Due">{longDay(find.due_on)}</Fact>}
                    {find.prebid_on && <Fact label="Pre-bid">{longDay(find.prebid_on)}</Fact>}
                    {stated(find.value_text) && <Fact label="Stated value">{find.value_text} <span className="text-xs text-muted-foreground">(as the source states it)</span></Fact>}
                    {stated(find.docs_how) && <Fact label="Documents">{find.docs_how}</Fact>}
                    <Fact label="Found">{longDay(find.found_on)} · {find.source}</Fact>
                  </dl>

                  {stated(find.scope) && (
                    <section>
                      <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Scope</h3>
                      <p className="whitespace-pre-wrap text-sm">{find.scope}</p>
                    </section>
                  )}
                </>
              )}

              {(mode === 'view' || mode === 'yes') && find.first_move && (
                <section>
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">First move</h3>
                    <Button type="button" variant="ghost" size="sm" className="min-h-[36px]" onClick={() => void copyFirstMove()}>
                      <Copy className="mr-1 h-3.5 w-3.5" />Copy
                    </Button>
                  </div>
                  <p className="whitespace-pre-wrap rounded-lg border bg-muted/30 p-3 text-sm">{find.first_move}</p>
                </section>
              )}

              {mode === 'view' && find.source_url && (
                <a
                  href={find.source_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-medium text-primary underline-offset-2 hover:underline"
                >
                  <ExternalLink className="h-4 w-4" aria-hidden="true" />Open the source
                </a>
              )}
            </div>

            {mode === 'view' && (
              <div className="border-t bg-background px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
                {liveLead ? (
                  <Button type="button" className="min-h-[48px] w-full" onClick={() => onOpenLead(liveLead.id)}>
                    <Handshake className="mr-2 h-4 w-4" />Open the lead
                  </Button>
                ) : (
                  <div className="grid grid-cols-3 gap-2">
                    <Button type="button" variant="outline" className="min-h-[48px]" onClick={() => setMode('no')}>No</Button>
                    <Button type="button" variant="outline" className="min-h-[48px]" onClick={() => setMode('later')}>Later</Button>
                    <Button type="button" className="min-h-[48px]" onClick={() => setMode('yes')}>Yes</Button>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
