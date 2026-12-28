import { describe, it, expect } from 'vitest';
import {
  ATTEMPT_WINDOW_MS,
  AUTO_CHECK_GAP_MS,
  AWAY_BEFORE_QUIET_MS,
  FILE_PICKER_GUARD_MS,
  MISSING_FILE_RETRY_GAP_MS,
  QUIET_WINDOW_MS,
  REMIND_AFTER_MS,
  canReloadForMissingFile,
  hasWrittenText,
  isMissingCodeFileError,
  isQuietMoment,
  isReopening,
  isUpdateAvailable,
  judgeAttempt,
  readVersionPayload,
  settle,
  shouldAutoCheck,
  shouldShowPrompt,
  describeStartProblem,
  parseStartProblem,
  START_PROBLEM_KEEP_MS,
  type StartProblem,
} from '@/utils/appUpdate';

const A = '2026.12.16 (build 214334)';
const B = '2026.12.16 (build 214401)';
const NOW = 1_800_000_000_000;

describe('readVersionPayload', () => {
  it('reads what the build writes', () => {
    expect(readVersionPayload({ version: A, buildTime: '2026-12-16T21:43:51.167Z' })).toEqual({
      version: A,
      buildTime: '2026-12-16T21:43:51.167Z',
    });
  });

  it('tolerates a missing build time and trims the version', () => {
    expect(readVersionPayload({ version: ` ${A} ` })).toEqual({ version: A, buildTime: null });
  });

  it('rejects anything else (an error page, an empty file)', () => {
    expect(readVersionPayload(null)).toBeNull();
    expect(readVersionPayload('<!doctype html>')).toBeNull();
    expect(readVersionPayload({})).toBeNull();
    expect(readVersionPayload({ version: '' })).toBeNull();
    expect(readVersionPayload({ version: 42 })).toBeNull();
  });
});

describe('isUpdateAvailable', () => {
  it('is true when the server has a different version', () => {
    expect(isUpdateAvailable(A, B)).toBe(true);
  });

  it('follows a rollback too: different, not newer', () => {
    expect(isUpdateAvailable(B, A)).toBe(true);
  });

  it('is false for the same version or no answer', () => {
    expect(isUpdateAvailable(A, A)).toBe(false);
    expect(isUpdateAvailable(A, null)).toBe(false);
    expect(isUpdateAvailable(A, undefined)).toBe(false);
    expect(isUpdateAvailable(A, '')).toBe(false);
  });
});

describe('shouldAutoCheck', () => {
  it('spaces automatic checks a minute apart', () => {
    expect(shouldAutoCheck(NOW, NOW - AUTO_CHECK_GAP_MS + 1)).toBe(false);
    expect(shouldAutoCheck(NOW, NOW - AUTO_CHECK_GAP_MS)).toBe(true);
    expect(shouldAutoCheck(NOW, 0)).toBe(true);
  });
});

describe('shouldShowPrompt', () => {
  it('shows only for an update that is ready', () => {
    expect(shouldShowPrompt({ phase: 'available', dismissedAt: null, now: NOW })).toBe(true);
    for (const phase of ['idle', 'checking', 'current', 'updating', 'check-failed'] as const) {
      expect(shouldShowPrompt({ phase, dismissedAt: null, now: NOW })).toBe(false);
    }
  });

  it('stays away for an hour after Later, then comes back', () => {
    expect(shouldShowPrompt({ phase: 'available', dismissedAt: NOW - 5 * 60_000, now: NOW })).toBe(false);
    expect(shouldShowPrompt({ phase: 'available', dismissedAt: NOW - REMIND_AFTER_MS + 1, now: NOW })).toBe(false);
    expect(shouldShowPrompt({ phase: 'available', dismissedAt: NOW - REMIND_AFTER_MS, now: NOW })).toBe(true);
  });
});

describe('judgeAttempt', () => {
  it('says nothing when nothing was tried', () => {
    expect(judgeAttempt(null, A, NOW)).toBe('none');
    expect(judgeAttempt({ from: A } as never, A, NOW)).toBe('none');
  });

  it('worked when the app came back on another version', () => {
    expect(judgeAttempt({ from: A, at: NOW - 3_000 }, B, NOW)).toBe('worked');
  });

  it('failed when the app came back on the same version a moment later', () => {
    expect(judgeAttempt({ from: A, at: NOW - 3_000 }, A, NOW)).toBe('failed');
  });

  it('forgets an attempt that is too old to mean anything', () => {
    expect(judgeAttempt({ from: A, at: NOW - ATTEMPT_WINDOW_MS - 1 }, A, NOW)).toBe('none');
  });

  it('does not trust a time from the future (the clock was changed)', () => {
    expect(judgeAttempt({ from: A, at: NOW + 60_000 }, A, NOW)).toBe('none');
  });
});

describe('isReopening', () => {
  it('needs a couple of minutes away; a glance elsewhere is not a reopen', () => {
    expect(isReopening(20_000)).toBe(false);
    expect(isReopening(AWAY_BEFORE_QUIET_MS - 1)).toBe(false);
    expect(isReopening(AWAY_BEFORE_QUIET_MS)).toBe(true);
    expect(isReopening(8 * 60 * 60_000)).toBe(true);
  });
});

describe('isQuietMoment (may the app switch versions by itself)', () => {
  const quiet = {
    now: NOW,
    quietSince: NOW - 1_000,
    edited: false,
    dialogOpen: false,
    typingNow: false,
    filePickerOpenedAt: 0,
    online: true,
    otherWindowsOpen: false,
  };

  it('yes: just opened or reopened, nothing in progress', () => {
    expect(isQuietMoment(quiet)).toBe(true);
  });

  it('no once the screen has been touched (the quiet window is closed)', () => {
    expect(isQuietMoment({ ...quiet, quietSince: null })).toBe(false);
  });

  it('no when the reopening was too long ago', () => {
    expect(isQuietMoment({ ...quiet, quietSince: NOW - QUIET_WINDOW_MS })).toBe(true);
    expect(isQuietMoment({ ...quiet, quietSince: NOW - QUIET_WINDOW_MS - 1 })).toBe(false);
    expect(isQuietMoment({ ...quiet, quietSince: NOW + 5_000 })).toBe(false);
  });

  it('never over unsaved work: something edited, a sheet open, or typing', () => {
    expect(isQuietMoment({ ...quiet, edited: true })).toBe(false);
    expect(isQuietMoment({ ...quiet, dialogOpen: true })).toBe(false);
    expect(isQuietMoment({ ...quiet, typingNow: true })).toBe(false);
  });

  it('never soon after the camera or a file picker was opened', () => {
    expect(isQuietMoment({ ...quiet, filePickerOpenedAt: NOW - 4 * 60_000 })).toBe(false);
    expect(isQuietMoment({ ...quiet, filePickerOpenedAt: NOW - FILE_PICKER_GUARD_MS + 1 })).toBe(false);
    expect(isQuietMoment({ ...quiet, filePickerOpenedAt: NOW - FILE_PICKER_GUARD_MS })).toBe(true);
  });

  it('never offline, and never with the app open in another window', () => {
    expect(isQuietMoment({ ...quiet, online: false })).toBe(false);
    expect(isQuietMoment({ ...quiet, otherWindowsOpen: true })).toBe(false);
  });
});

describe('settle (a browser that does not answer must not leave a tap hanging)', () => {
  it('passes the value through', async () => {
    expect(await settle(Promise.resolve(7), 50)).toBe(7);
    expect(await settle(async () => 'done', 50)).toBe('done');
  });

  it('gives up after the time limit', async () => {
    const started = Date.now();
    expect(await settle(new Promise(() => {}), 30)).toBeUndefined();
    expect(Date.now() - started).toBeLessThan(500);
  });

  it('never throws', async () => {
    expect(await settle(Promise.reject(new Error('no')), 50)).toBeUndefined();
    expect(
      await settle(() => {
        throw new Error('no');
      }, 50),
    ).toBeUndefined();
  });
});

describe('hasWrittenText (a note dictated or pasted in, not typed)', () => {
  const page = (html: string) => {
    const root = document.createElement('div');
    root.innerHTML = html;
    return root;
  };

  it('is false with no text box, or an empty one', () => {
    expect(hasWrittenText(page('<input value="search words" />'))).toBe(false);
    expect(hasWrittenText(page('<textarea></textarea>'))).toBe(false);
    expect(hasWrittenText(page('<textarea>   </textarea>'))).toBe(false);
  });

  it('is true when a text box holds words', () => {
    expect(hasWrittenText(page('<p>x</p><textarea>North wall done</textarea>'))).toBe(true);
  });

  it('ignores text boxes that only display something', () => {
    expect(hasWrittenText(page('<textarea disabled>saved note</textarea>'))).toBe(false);
    expect(hasWrittenText(page('<textarea readonly>saved note</textarea>'))).toBe(false);
  });
});

describe("isMissingCodeFileError (a screen's code file could not be loaded)", () => {
  it('knows each browser\'s wording', () => {
    // iPhone / Safari, exactly as on the screenshot from Dec 17 2026
    expect(isMissingCodeFileError(new TypeError('Importing a module script failed.'))).toBe(true);
    expect(
      isMissingCodeFileError(new TypeError('Failed to fetch dynamically imported module: https://rcgwork.com/assets/TimesheetWeek-abc123.js')),
    ).toBe(true);
    expect(isMissingCodeFileError(new TypeError('error loading dynamically imported module: https://rcgwork.com/assets/x.js'))).toBe(true);
    expect(isMissingCodeFileError(new Error('Unable to preload CSS for /assets/index-abc.css'))).toBe(true);
    expect(isMissingCodeFileError(new TypeError("'text/html' is not a valid JavaScript MIME type."))).toBe(true);
    expect(isMissingCodeFileError('Loading chunk 12 failed.')).toBe(true);
  });

  it('leaves every other error alone', () => {
    expect(isMissingCodeFileError(new TypeError("Cannot read properties of undefined (reading 'map')"))).toBe(false);
    expect(isMissingCodeFileError(new Error('Failed to fetch'))).toBe(false); // a data request, not a code file
    expect(isMissingCodeFileError(new Error(''))).toBe(false);
    expect(isMissingCodeFileError(undefined)).toBe(false);
    expect(isMissingCodeFileError(null)).toBe(false);
    expect(isMissingCodeFileError({})).toBe(false);
  });
});

describe('canReloadForMissingFile (may the page load again by itself)', () => {
  const ok = { now: NOW, lastReloadAt: 0, workOnScreen: false, online: true };

  it('yes the first time, when nothing is typed and there is a signal', () => {
    expect(canReloadForMissingFile(ok)).toBe(true);
  });

  it('never over something typed or dictated on the screen', () => {
    expect(canReloadForMissingFile({ ...ok, workOnScreen: true })).toBe(false);
  });

  it('never with no signal: the page might not come back', () => {
    expect(canReloadForMissingFile({ ...ok, online: false })).toBe(false);
  });

  it('not twice in a row: the second time the person gets the Reload button', () => {
    expect(canReloadForMissingFile({ ...ok, lastReloadAt: NOW - 2_000 })).toBe(false);
    expect(canReloadForMissingFile({ ...ok, lastReloadAt: NOW - (MISSING_FILE_RETRY_GAP_MS - 1) })).toBe(false);
    expect(canReloadForMissingFile({ ...ok, lastReloadAt: NOW - MISSING_FILE_RETRY_GAP_MS })).toBe(true);
  });
});

describe('parseStartProblem (the note the start guard in index.html leaves)', () => {
  const now = 1_800_000_000_000;
  const note = (over: Record<string, unknown> = {}) =>
    JSON.stringify({ at: now - 60_000, kind: 'file', detail: 'index-abc123.js', action: 'reloaded', ...over });

  it('reads a note the guard wrote', () => {
    expect(parseStartProblem(note(), now)).toEqual({
      at: now - 60_000,
      kind: 'file',
      detail: 'index-abc123.js',
      action: 'reloaded',
    });
  });

  it('is null when there is no note', () => {
    expect(parseStartProblem(null, now)).toBeNull();
    expect(parseStartProblem('', now)).toBeNull();
  });

  it('is null for anything that is not what the guard writes', () => {
    expect(parseStartProblem('not json', now)).toBeNull();
    expect(parseStartProblem('null', now)).toBeNull();
    expect(parseStartProblem(note({ at: 'yesterday' }), now)).toBeNull();
    expect(parseStartProblem(note({ kind: 'gremlins' }), now)).toBeNull();
    expect(parseStartProblem(note({ action: 'ignored' }), now)).toBeNull();
  });

  it('drops a note older than two weeks, and one dated in the future', () => {
    expect(parseStartProblem(note({ at: now - START_PROBLEM_KEEP_MS - 1 }), now)).toBeNull();
    expect(parseStartProblem(note({ at: now - START_PROBLEM_KEEP_MS + 1000 }), now)).not.toBeNull();
    expect(parseStartProblem(note({ at: now + 10 * 60_000 }), now)).toBeNull();
  });

  it('keeps a missing detail as empty text and cuts a very long one', () => {
    expect(parseStartProblem(note({ detail: undefined }), now)?.detail).toBe('');
    expect(parseStartProblem(note({ detail: 'x'.repeat(500) }), now)?.detail.length).toBe(200);
  });
});

describe('describeStartProblem (the line on the App Updates card)', () => {
  const problem = (over: Partial<StartProblem> = {}): StartProblem => ({
    at: 1,
    kind: 'file',
    detail: 'index-abc123.js',
    action: 'reloaded',
    ...over,
  });

  it('says what went wrong, what the app did, and names the file', () => {
    expect(describeStartProblem(problem())).toBe(
      'A file the app needs did not arrive. It loaded itself again. (index-abc123.js)',
    );
  });

  it('has words for every kind and every action', () => {
    expect(describeStartProblem(problem({ kind: 'slow', action: 'shown', detail: '' }))).toBe(
      'The app took too long to open. It showed the Reload screen.',
    );
    expect(describeStartProblem(problem({ kind: 'error', action: 'tapped', detail: '' }))).toBe(
      'The app stopped while starting. Reload was tapped.',
    );
    expect(describeStartProblem(problem({ kind: 'offline', action: 'shown', detail: '' }))).toBe(
      'The app could not open with no signal. It showed the Reload screen.',
    );
  });
});
