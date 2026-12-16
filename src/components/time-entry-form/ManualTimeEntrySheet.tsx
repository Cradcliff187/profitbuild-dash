import { useEffect, useRef, useState, useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { useIsMobile } from '@/hooks/use-mobile';
import { ManualTimeEntryForm } from './ManualTimeEntryForm';
import { NoteRequiredDialog } from './NoteRequiredDialog';
import {
  loadNoteRuleProject,
  readNoteRuleProject,
  useTimeEntryNoteFlag,
} from '@/hooks/useTimeEntryNoteRule';
import {
  getNoteRequirement,
  hasNote,
  noteRuleJobLabel,
  type NoteRequirementReason,
} from '@/utils/timeEntryNoteRule';
import type {
  TimeEntryFormData,
  TimeEntryFormInitialValues,
} from './hooks/useTimeEntryForm';
import { cn } from '@/lib/utils';

export interface ManualTimeEntrySheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: 'create' | 'edit';
  title: string;
  description?: string;
  /**
   * Partial by design — see `ManualTimeEntryFormProps.initialValues`. Create
   * mode may seed just a date; edit mode passes the whole entry.
   */
  initialValues?: Partial<TimeEntryFormInitialValues> & { receiptUrl?: string };
  /** Return true when the save persisted (sheet closes) or false to keep the sheet open. */
  onSave: (data: TimeEntryFormData) => Promise<boolean>;
  onCancel: () => void;
  /** Return true when the delete persisted (sheet closes) or false to keep the sheet open. */
  onDelete?: () => Promise<boolean>;
  disabled?: boolean;
  canEdit?: boolean;
  canDelete?: boolean;
  showReceipt?: boolean;
  showRates?: boolean;
  /** Drives the read-only explanation in the form. Pass these whenever `canEdit` can be false. */
  approvalStatus?: 'pending' | 'approved' | 'rejected' | null;
  isLocked?: boolean;
  rejectionReason?: string;
  /** When true, worker picker auto-selects current user and is read-only (field worker create). */
  restrictToCurrentUser?: boolean;
}

export function ManualTimeEntrySheet({
  open,
  onOpenChange,
  mode,
  title,
  description,
  initialValues,
  onSave,
  onCancel,
  onDelete,
  disabled = false,
  canEdit = true,
  canDelete = true,
  showRates = false,
  approvalStatus = null,
  isLocked = false,
  rejectionReason,
  restrictToCurrentUser = false,
}: ManualTimeEntrySheetProps) {
  const isMobile = useIsMobile();
  const getFormDataRef = useRef<() => TimeEntryFormData>(() => ({} as TimeEntryFormData));
  const [busy, setBusy] = useState<'save' | 'delete' | null>(null);
  // Re-entry guard lives in a ref, not state — two taps in the same tick both
  // read stale `busy` state, but the ref flips synchronously on the first tap.
  const busyRef = useRef(false);

  // Rule 50: a time entry on a work order (or a named job) needs a note. The
  // flag is only asked for while the sheet is open — callers keep this sheet
  // mounted, closed, on the page (Gotcha #90a).
  const queryClient = useQueryClient();
  const noteFlagOn = useTimeEntryNoteFlag({ ask: open });
  const setFormNotesRef = useRef<(value: string) => void>(() => {});
  const [notePrompt, setNotePrompt] = useState<{
    data: TimeEntryFormData;
    reason: NoteRequirementReason;
    jobLabel: string;
  } | null>(null);
  // What the pop-up shows. Held past close so its words don't change while it
  // fades out.
  const shownPromptRef = useRef(notePrompt);
  if (notePrompt) shownPromptRef.current = notePrompt;
  const shownPrompt = notePrompt ?? shownPromptRef.current;

  // The sheet was closed from outside: the question goes with it.
  useEffect(() => {
    if (!open) setNotePrompt(null);
  }, [open]);

  const runSave = useCallback(async (data: TimeEntryFormData) => {
    if (busyRef.current) return;
    busyRef.current = true;
    // Blur first so the iOS keyboard/dictation session tears down before the
    // save chain runs.
    (document.activeElement as HTMLElement | null)?.blur?.();
    setBusy('save');
    try {
      const ok = await onSave(data);
      if (ok === true) onOpenChange(false);
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  }, [onSave, onOpenChange]);

  const handleSave = useCallback(async () => {
    if (busyRef.current) return;
    const data = getFormDataRef.current();

    // Ask for the note LAST: only once the checks every caller runs first
    // (worker, project, date, hours in range) would pass. Otherwise the save
    // goes ahead and the caller says what is missing, as it always has.
    const otherwiseComplete =
      !!data.workerId &&
      !!data.projectId &&
      !!data.date &&
      data.hours >= 0.25 &&
      data.hours <= 24;

    if (noteFlagOn && otherwiseComplete && !hasNote(data.notes)) {
      // The form loaded this job when it was picked, so this is normally a
      // cache read and the pop-up opens in the same tick as the tap (iOS only
      // raises the keyboard for a focus made inside the tap).
      let project = readNoteRuleProject(queryClient, data.projectId);
      if (project === undefined) {
        busyRef.current = true;
        setBusy('save');
        try {
          project = await loadNoteRuleProject(queryClient, data.projectId);
        } catch {
          // Could not find out. Don't hold the worker's time hostage to a
          // lookup: carry on, and the save reports its own failure if the
          // connection is down.
          project = null;
        } finally {
          busyRef.current = false;
          setBusy(null);
        }
      }
      const reason = getNoteRequirement(project, true);
      if (reason) {
        setNotePrompt({ data, reason, jobLabel: noteRuleJobLabel(project) });
        return;
      }
    }

    await runSave(data);
  }, [noteFlagOn, queryClient, runSave]);

  const handleNoteSubmit = useCallback((note: string) => {
    const pending = notePrompt;
    if (!pending) return;
    setNotePrompt(null);
    // Into the form's own notes box too: if the save now fails (overlap,
    // no signal) the sheet stays open and the words must still be there.
    setFormNotesRef.current(note);
    void runSave({ ...pending.data, notes: note });
  }, [notePrompt, runSave]);

  const handleNoteBack = useCallback((typed: string) => {
    setNotePrompt(null);
    // Keep a half-typed note: it lands in the form's notes box.
    if (hasNote(typed)) setFormNotesRef.current(typed.trim());
  }, []);

  const handleDelete = useCallback(async () => {
    if (!onDelete || busyRef.current) return;
    busyRef.current = true;
    (document.activeElement as HTMLElement | null)?.blur?.();
    setBusy('delete');
    try {
      const ok = await onDelete();
      if (ok === true) onOpenChange(false);
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  }, [onDelete, onOpenChange]);

  const handleCancel = useCallback(() => {
    onCancel();
    onOpenChange(false);
  }, [onCancel, onOpenChange]);

  return (
    <>
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        className={cn(
          'flex flex-col p-0',
          isMobile
            ? 'w-[92%] max-h-[92vh] rounded-t-2xl inset-x-0 mx-auto sm:max-w-xl'
            : 'w-full sm:max-w-[500px]'
        )}
        side={isMobile ? 'bottom' : 'right'}
        onInteractOutside={(event) => {
          // The note pop-up sits outside this sheet in the page. A tap or a
          // focus inside it must never count as "left the sheet".
          if (notePrompt) event.preventDefault();
        }}
      >
        <SheetHeader className="space-y-1 px-6 pt-6 pb-4 border-b">
          <SheetTitle>{title}</SheetTitle>
          {description && (
            <SheetDescription>{description}</SheetDescription>
          )}
        </SheetHeader>
        <div className="flex-1 overflow-y-auto px-6 py-4 overscroll-contain touch-pan-y">
          <ManualTimeEntryForm
            mode={mode}
            initialValues={initialValues}
            disabled={disabled}
            canEdit={canEdit}
            showRates={showRates}
            approvalStatus={approvalStatus}
            isLocked={isLocked}
            rejectionReason={rejectionReason}
            restrictToCurrentUser={restrictToCurrentUser}
            onFormDataReady={(getData) => {
              getFormDataRef.current = getData;
            }}
            onNotesSetterReady={(setNotes) => {
              setFormNotesRef.current = setNotes;
            }}
          />
        </div>
        {/* Read-only entries get a single Close. Save is REMOVED, not disabled:
            it used to render enabled on approved/locked entries and silently
            do nothing when tapped (the caller's `canEdit` guard returns false
            without a toast). A control that can't work shouldn't be there. */}
        <footer className="flex gap-3 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] border-t bg-background shrink-0">
          <Button
            type="button"
            variant={canEdit ? 'ghost' : 'outline'}
            className="flex-1 min-h-[48px]"
            onClick={handleCancel}
            disabled={busy !== null || disabled}
          >
            {canEdit ? 'Cancel' : 'Close'}
          </Button>
          {mode === 'edit' && onDelete && canDelete && (
            <Button
              type="button"
              variant="destructive"
              className="flex-1 min-h-[48px]"
              onClick={handleDelete}
              disabled={busy !== null || disabled}
            >
              {busy === 'delete' ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Deleting…
                </>
              ) : (
                'Delete'
              )}
            </Button>
          )}
          {canEdit && (
            <Button
              type="button"
              className="flex-1 min-h-[48px]"
              onClick={handleSave}
              disabled={busy !== null || disabled}
            >
              {busy === 'save' ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Saving…
                </>
              ) : (
                'Save'
              )}
            </Button>
          )}
        </footer>
      </SheetContent>
    </Sheet>
    <NoteRequiredDialog
      open={notePrompt !== null}
      reason={shownPrompt?.reason ?? 'work_order'}
      jobLabel={shownPrompt?.jobLabel ?? ''}
      onSubmit={handleNoteSubmit}
      onBack={handleNoteBack}
    />
    </>
  );
}
