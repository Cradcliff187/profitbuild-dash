import { useEffect, useRef, useState } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import {
  hasNote,
  noteRequirementSentence,
  type NoteRequirementReason,
} from '@/utils/timeEntryNoteRule';

export interface NoteRequiredDialogProps {
  open: boolean;
  reason: NoteRequirementReason;
  /** "225-190 · Lobby ceiling repair" — names the job the note is for. */
  jobLabel: string;
  /** Text to start with, e.g. what was typed before going Back. */
  initialNote?: string;
  /** The main button. Defaults to "Save entry". */
  submitLabel?: string;
  /** "1 of 2" when several entries each need a note (the copy sheet). */
  stepLabel?: string;
  /** Changes when the pop-up moves on to another entry, so the box starts fresh. */
  promptKey?: string;
  onSubmit: (note: string) => void;
  /** Back or Escape. Nothing is saved; `typed` lets the caller keep the words. */
  onBack: (typed: string) => void;
}

/**
 * The pop-up that asks for a note when a time entry that needs one is saved
 * without it (Rule 50). One text box, two buttons. The box is in the pop-up
 * itself, so the worker types and saves in one step.
 *
 * Layout notes, each one deliberate:
 * - Pinned near the TOP of the screen, not centred: on a phone the keyboard
 *   takes the bottom half, and a centred or bottom card ends up under it.
 * - Placed with `inset-x-4 mx-auto`, never a translate: the enter animation
 *   owns `transform` (Gotcha #72).
 * - z-[75] / z-[72]: the time-entry sheet is z-[60] (Gotcha #73).
 * - A tap outside does nothing: the second tap of a double tap on Save lands
 *   on the dimmed area and would close the pop-up the first tap just opened.
 */
export function NoteRequiredDialog({
  open,
  reason,
  jobLabel,
  initialNote = '',
  submitLabel = 'Save entry',
  stepLabel,
  promptKey,
  onSubmit,
  onBack,
}: NoteRequiredDialogProps) {
  const [text, setText] = useState(initialNote);
  const boxRef = useRef<HTMLTextAreaElement>(null);

  // Start from `initialNote` each time the pop-up opens or moves to another entry.
  useEffect(() => {
    if (!open) return;
    setText(initialNote);
    // After the first open Radix has already focused the box (onOpenAutoFocus);
    // this covers the move to the next entry, where the pop-up stays open.
    boxRef.current?.focus();
    // `initialNote` is read once per open/step on purpose.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, promptKey]);

  const ready = hasNote(text);
  const submit = () => {
    if (ready) onSubmit(text.trim());
  };

  return (
    <DialogPrimitive.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) onBack(text);
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-[72] bg-black/50 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          data-note-required-dialog=""
          className="fixed inset-x-4 top-[max(8vh,calc(env(safe-area-inset-top)+0.75rem))] z-[75] mx-auto max-w-sm rounded-2xl border bg-background p-5 shadow-xl outline-none data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 sm:top-[20vh]"
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            const box = boxRef.current;
            if (!box) return;
            box.focus();
            const end = box.value.length;
            box.setSelectionRange(end, end);
          }}
          onPointerDownOutside={(event) => event.preventDefault()}
          onInteractOutside={(event) => event.preventDefault()}
        >
          <div className="flex items-baseline justify-between gap-3">
            <DialogPrimitive.Title className="text-lg font-semibold leading-tight">
              Add a note
            </DialogPrimitive.Title>
            {stepLabel && (
              <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                {stepLabel}
              </span>
            )}
          </div>
          <DialogPrimitive.Description className="mt-1 text-sm text-muted-foreground">
            {noteRequirementSentence(reason)}
          </DialogPrimitive.Description>

          {jobLabel && (
            <p className="mt-3 truncate rounded-lg bg-muted px-3 py-2 text-sm font-medium">
              {jobLabel}
            </p>
          )}

          <Textarea
            ref={boxRef}
            value={text}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              // Desktop: Ctrl/Cmd + Enter saves. Plain Enter is a new line.
              if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
                event.preventDefault();
                submit();
              }
            }}
            rows={3}
            placeholder="What was done?"
            aria-label="Note"
            autoCapitalize="sentences"
            className="mt-3 min-h-[88px] resize-none text-base md:text-sm"
          />

          <div className="mt-4 flex gap-3">
            <Button
              type="button"
              variant="ghost"
              className="min-h-[48px] flex-1"
              onClick={() => onBack(text)}
            >
              Back
            </Button>
            <Button
              type="button"
              className="min-h-[48px] flex-1"
              disabled={!ready}
              onClick={submit}
            >
              {submitLabel}
            </Button>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
