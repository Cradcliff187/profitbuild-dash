import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  noteRequirementSentence,
  type NoteRequirementReason,
} from '@/utils/timeEntryNoteRule';

interface NotesFieldProps {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  /**
   * Set when this entry's job needs a note (Rule 50). The box says so; the
   * pop-up on Save is the backstop for a worker who misses it. `null` leaves
   * the field exactly as it was before the rule existed.
   */
  requiredReason?: NoteRequirementReason | null;
}

export function NotesField({
  value,
  onChange,
  disabled = false,
  requiredReason = null,
}: NotesFieldProps) {
  const required = requiredReason !== null;

  return (
    <div className="space-y-1.5">
      <Label
        htmlFor="time-entry-notes"
        className="flex items-center gap-2 text-sm font-medium"
      >
        Time Entry Notes
        {required && (
          <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-semibold leading-none text-primary">
            Required
          </span>
        )}
      </Label>
      <Textarea
        id="time-entry-notes"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={
          required
            ? 'What was done?'
            : 'Add notes about this shift (e.g., rain delay, material pickup, waiting on inspector)...'
        }
        rows={2}
        disabled={disabled}
        aria-required={required || undefined}
        className="resize-none text-base md:text-sm"
      />
      <p className="text-xs text-muted-foreground">
        {required
          ? `${noteRequirementSentence(requiredReason)} Visible to managers reviewing this time entry.`
          : 'Optional — visible to managers reviewing this time entry'}
      </p>
    </div>
  );
}
