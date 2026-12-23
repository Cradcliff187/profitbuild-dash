import { useQuery, type QueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useDbFeatureFlag } from '@/hooks/useDbFeatureFlag';
import {
  TIME_ENTRY_NOTE_FLAG,
  getNoteRequirement,
  type NoteRequirementReason,
  type NoteRuleProject,
} from '@/utils/timeEntryNoteRule';

/**
 * The project facts the note rule needs, cached per project.
 *
 * Its own small read (not the picker's list) because the picker only lists
 * jobs a worker can pick TODAY: an older entry being edited may sit on a job
 * that has since left that list, and the rule still has to know its type.
 */
export const noteRuleProjectKey = (projectId: string) =>
  ['time-entry-note-project', projectId] as const;

async function fetchNoteRuleProject(projectId: string): Promise<NoteRuleProject | null> {
  const { data, error } = await supabase
    .from('projects')
    .select('project_number, project_name, project_type, category')
    .eq('id', projectId)
    .maybeSingle();
  if (error) throw error;
  return data ?? null;
}

const noteRuleProjectQuery = (projectId: string) => ({
  queryKey: noteRuleProjectKey(projectId),
  queryFn: () => fetchNoteRuleProject(projectId),
  // A job's number and type do not change under an open form.
  staleTime: 5 * 60 * 1000,
});

/** Is the rule switched on for this person? `ask: false` skips the lookup (a closed sheet). */
export function useTimeEntryNoteFlag({ ask = true }: { ask?: boolean } = {}): boolean {
  return useDbFeatureFlag(TIME_ENTRY_NOTE_FLAG, { ask }).enabled;
}

/**
 * Does a time entry on this project need a note? Used by the form to mark the
 * notes box. Asks for nothing while the flag is off or no project is picked.
 */
export function useTimeEntryNoteRule(projectId: string | null | undefined): {
  reason: NoteRequirementReason | null;
  project: NoteRuleProject | null;
} {
  const flagOn = useTimeEntryNoteFlag();
  const { data } = useQuery({
    ...noteRuleProjectQuery(projectId ?? ''),
    enabled: flagOn && !!projectId,
  });
  const project = data ?? null;
  return { reason: getNoteRequirement(project, flagOn), project };
}

/**
 * For a Save handler. Returns the project straight from the cache when the
 * form has already loaded it (the usual case), so the pop-up can open in the
 * same tick as the tap. `undefined` means "not loaded yet" — then use
 * `loadNoteRuleProject`.
 */
export function readNoteRuleProject(
  queryClient: QueryClient,
  projectId: string,
): NoteRuleProject | null | undefined {
  return queryClient.getQueryData<NoteRuleProject | null>(noteRuleProjectKey(projectId));
}

export function loadNoteRuleProject(
  queryClient: QueryClient,
  projectId: string,
): Promise<NoteRuleProject | null> {
  return queryClient.fetchQuery(noteRuleProjectQuery(projectId));
}
