/**
 * Which time entries must carry a note (Rule 50).
 *
 * Pure — no React, no Supabase — so the form, the pop-up and the copy sheet
 * all read one definition, pinned by `__tests__/timeEntryNoteRule.test.ts`.
 *
 * The rule: with the `time_entry_note_required` flag on, a time entry on a
 * WORK ORDER, or on one of the named jobs below, needs a note. It is a screen
 * rule: nothing in the database enforces it.
 *
 * A work order here is what the Work Orders page lists: `project_type =
 * 'work_order'` on a real job. The database ALSO stores every overhead bucket
 * as that type — sick, vacation and holiday time, G&A, gas — and those never
 * need a note.
 */
import { isPTOProject } from '@/utils/timeEntries';

/** `feature_flags.flag_name` that switches the rule on. */
export const TIME_ENTRY_NOTE_FLAG = 'time_entry_note_required';

/** Jobs that need a note although they are not work orders. Add a job here. */
export const NOTE_REQUIRED_PROJECT_NUMBERS: readonly string[] = ['225-065'];

/** Project categories that are internal buckets, never work orders. */
const INTERNAL_CATEGORIES: readonly string[] = ['overhead', 'system'];

export type NoteRequirementReason = 'work_order' | 'project';

/** The project fields the rule (and the pop-up's job line) reads. */
export interface NoteRuleProject {
  project_number?: string | null;
  project_name?: string | null;
  project_type?: string | null;
  /** `construction` | `overhead` | `system`. Overhead and system never need a note. */
  category?: string | null;
}

/**
 * Why this project's time entries need a note, or `null` when they don't.
 * `flagOn` false, or no project, is always `null`.
 *
 * Order matters:
 *  1. time off (sick / vacation / holiday) never asks, whatever else is true —
 *     checked by number, so it holds even when `category` was not loaded;
 *  2. a work order asks, unless it is an overhead or system bucket;
 *  3. a named job asks.
 */
export function getNoteRequirement(
  project: NoteRuleProject | null | undefined,
  flagOn: boolean,
): NoteRequirementReason | null {
  if (!flagOn || !project) return null;
  const number = (project.project_number ?? '').trim();
  if (isPTOProject(number)) return null;
  const internalBucket = !!project.category && INTERNAL_CATEGORIES.includes(project.category);
  if (project.project_type === 'work_order' && !internalBucket) return 'work_order';
  if (number && NOTE_REQUIRED_PROJECT_NUMBERS.includes(number)) return 'project';
  return null;
}

/** A note counts once it has one character that is not a space or a line break. */
export function hasNote(text: string | null | undefined): boolean {
  return (text ?? '').trim().length > 0;
}

/** "225-190 · Lobby ceiling repair" — the job line shown in the pop-up. */
export function noteRuleJobLabel(project: NoteRuleProject | null | undefined): string {
  const number = (project?.project_number ?? '').trim();
  const name = (project?.project_name ?? '').trim();
  if (number && name) return `${number} · ${name}`;
  return number || name;
}

/** One short sentence saying why, used under the notes box and in the pop-up. */
export function noteRequirementSentence(reason: NoteRequirementReason): string {
  return reason === 'work_order'
    ? 'Work orders need a note.'
    : 'This job needs a note.';
}
