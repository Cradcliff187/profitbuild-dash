import { describe, expect, it } from 'vitest';
import {
  NOTE_REQUIRED_PROJECT_NUMBERS,
  getNoteRequirement,
  hasNote,
  noteRequirementSentence,
  noteRuleJobLabel,
} from '../timeEntryNoteRule';

// Shapes copied from the live `projects` table (Dec 16 2026). Time off and
// every other overhead bucket are stored as type "work_order", category
// "overhead" — the first version of this rule asked for a note on them.
const workOrder = { project_number: '225-143', project_name: 'WO CAP Eastgate Shopping Center', project_type: 'work_order', category: 'construction' };
const namedJob = { project_number: '225-065', project_name: 'Misc. UC Projects', project_type: 'construction_project', category: 'construction' };
const otherJob = { project_number: '225-136', project_name: 'Office refresh', project_type: 'construction_project', category: 'construction' };
const sick = { project_number: '006-SICK', project_name: 'Sick Time', project_type: 'work_order', category: 'overhead' };
const vacation = { project_number: '007-VAC', project_name: 'Vacation Time', project_type: 'work_order', category: 'overhead' };
const holiday = { project_number: '008-HOL', project_name: 'Holiday Time', project_type: 'work_order', category: 'overhead' };
const generalAdmin = { project_number: '002-GA', project_name: 'General & Administrative', project_type: 'work_order', category: 'overhead' };
const multiple = { project_number: 'SYS-000', project_name: 'Multiple Projects', project_type: 'work_order', category: 'system' };

describe('getNoteRequirement', () => {
  it('asks for a note on every work order', () => {
    expect(getNoteRequirement(workOrder, true)).toBe('work_order');
  });

  it('asks for a note on job 225-065, which is not a work order', () => {
    expect(NOTE_REQUIRED_PROJECT_NUMBERS).toEqual(['225-065']);
    expect(getNoteRequirement(namedJob, true)).toBe('project');
  });

  it('no longer asks on 225-165 (the number first given by mistake)', () => {
    expect(getNoteRequirement({ project_number: '225-165', project_type: 'construction_project', category: 'construction' }, true)).toBeNull();
  });

  it('a work order that is also a named job reads as a work order', () => {
    expect(getNoteRequirement({ ...namedJob, project_type: 'work_order' }, true)).toBe('work_order');
  });

  it('never asks on sick, vacation or holiday time, though they are stored as work orders', () => {
    expect(getNoteRequirement(sick, true)).toBeNull();
    expect(getNoteRequirement(vacation, true)).toBeNull();
    expect(getNoteRequirement(holiday, true)).toBeNull();
  });

  it('never asks on time off even when the category was not loaded', () => {
    expect(getNoteRequirement({ project_number: '006-SICK', project_type: 'work_order' }, true)).toBeNull();
    expect(getNoteRequirement({ project_number: '007-VAC', project_type: 'work_order', category: null }, true)).toBeNull();
    expect(getNoteRequirement({ project_number: '008-HOL', project_type: 'work_order', category: 'construction' }, true)).toBeNull();
  });

  it('does not treat other overhead or system buckets as work orders', () => {
    expect(getNoteRequirement(generalAdmin, true)).toBeNull();
    expect(getNoteRequirement(multiple, true)).toBeNull();
    expect(getNoteRequirement({ project_number: '001-GAS', project_type: 'work_order', category: 'overhead' }, true)).toBeNull();
  });

  it('a work order whose category was not loaded still asks', () => {
    expect(getNoteRequirement({ project_number: '225-143', project_type: 'work_order' }, true)).toBe('work_order');
  });

  it('asks for nothing on any other job', () => {
    expect(getNoteRequirement(otherJob, true)).toBeNull();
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
    expect(getNoteRequirement({ project_number: ' 225-065 ' }, true)).toBe('project');
    expect(getNoteRequirement({ project_number: '225-0650' }, true)).toBeNull();
    expect(getNoteRequirement({ project_number: '225065' }, true)).toBeNull();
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
    expect(noteRuleJobLabel(workOrder)).toBe('225-143 · WO CAP Eastgate Shopping Center');
    expect(noteRuleJobLabel({ project_number: '225-190' })).toBe('225-190');
    expect(noteRuleJobLabel(null)).toBe('');
  });

  it('gives the reason in plain words', () => {
    expect(noteRequirementSentence('work_order')).toBe('Work orders need a note.');
    expect(noteRequirementSentence('project')).toBe('This job needs a note.');
  });
});
