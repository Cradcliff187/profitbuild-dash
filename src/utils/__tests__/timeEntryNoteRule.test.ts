import { describe, expect, it } from 'vitest';
import {
  NOTE_REQUIRED_PROJECT_NUMBERS,
  getNoteRequirement,
  hasNote,
  noteRequirementSentence,
  noteRuleJobLabel,
} from '../timeEntryNoteRule';

const workOrder = { project_number: '225-190', project_name: 'Lobby ceiling', project_type: 'work_order' };
const namedJob = { project_number: '225-165', project_name: 'Hoxworth ground floor flooring', project_type: 'construction_project' };
const otherJob = { project_number: '225-136', project_name: 'Office refresh', project_type: 'construction_project' };
const pto = { project_number: '007-VAC', project_name: 'Vacation Time', project_type: 'construction_project' };

describe('getNoteRequirement', () => {
  it('asks for a note on every work order', () => {
    expect(getNoteRequirement(workOrder, true)).toBe('work_order');
  });

  it('asks for a note on job 225-165, which is not a work order', () => {
    expect(NOTE_REQUIRED_PROJECT_NUMBERS).toContain('225-165');
    expect(getNoteRequirement(namedJob, true)).toBe('project');
  });

  it('a work order that is also a named job reads as a work order', () => {
    expect(getNoteRequirement({ ...namedJob, project_type: 'work_order' }, true)).toBe('work_order');
  });

  it('asks for nothing on any other job, or on time off', () => {
    expect(getNoteRequirement(otherJob, true)).toBeNull();
    expect(getNoteRequirement(pto, true)).toBeNull();
  });

  it('asks for nothing while the flag is off', () => {
    expect(getNoteRequirement(workOrder, false)).toBeNull();
    expect(getNoteRequirement(namedJob, false)).toBeNull();
  });

  it('asks for nothing when the project is not known', () => {
    expect(getNoteRequirement(null, true)).toBeNull();
    expect(getNoteRequirement(undefined, true)).toBeNull();
    expect(getNoteRequirement({}, true)).toBeNull();
  });

  it('matches the job number exactly, ignoring stray spaces', () => {
    expect(getNoteRequirement({ project_number: ' 225-165 ' }, true)).toBe('project');
    expect(getNoteRequirement({ project_number: '225-1650' }, true)).toBeNull();
    expect(getNoteRequirement({ project_number: '225165' }, true)).toBeNull();
  });
});

describe('hasNote', () => {
  it('one character is enough', () => {
    expect(hasNote('x')).toBe(true);
    expect(hasNote('  ok  ')).toBe(true);
  });

  it('nothing, spaces and line breaks do not count', () => {
    expect(hasNote('')).toBe(false);
    expect(hasNote('   ')).toBe(false);
    expect(hasNote('\n \t')).toBe(false);
    expect(hasNote(null)).toBe(false);
    expect(hasNote(undefined)).toBe(false);
  });
});

describe('what the pop-up says', () => {
  it('names the job by number and name', () => {
    expect(noteRuleJobLabel(workOrder)).toBe('225-190 · Lobby ceiling');
    expect(noteRuleJobLabel({ project_number: '225-190' })).toBe('225-190');
    expect(noteRuleJobLabel(null)).toBe('');
  });

  it('gives the reason in plain words', () => {
    expect(noteRequirementSentence('work_order')).toBe('Work orders need a note.');
    expect(noteRequirementSentence('project')).toBe('This job needs a note.');
  });
});
