/**
 * App updates: the one owner of "is there a new version" and "switch to it".
 *
 * Why one owner: the old flow had two. The service worker showed its own
 * "Update Available / Reload Now" toast, and the Settings button showed a
 * second "Update Available / Update Now" toast a second earlier. On a phone the
 * second toast covered the first one's button, the Settings card itself never
 * said an update was ready, and both buttons waited on the browser with no time
 * limit, so a tap could do nothing at all.
 *
 * The model now:
 *  - "Is there a new version" is one question with one answer: /version.json
 *    (written by the build) compared with the version this page is running. A
 *    downloaded service worker counts as a yes too.
 *  - It is asked when the app opens, when it comes back to the front, and when
 *    someone taps Check for updates.
 *  - `applyUpdate()` is the only way to switch. Every step has a time limit and
 *    a tap on Update always ends in a reload.
 *  - The app switches by itself only at a quiet moment: just opened, reopened
 *    after a while away, or on the sign-in page, and only when nothing is in
 *    progress (see `isQuietMoment`). Anything else gets the prompt instead. A
 *    reload must never cost someone a half-typed entry or a photo upload.
 *
 * One piece lives outside this file, because it has to work when this file
 * never arrives: the start guard in index.html (Gotcha #100). It only acts
 * before the app has drawn anything, and leaves a note that is read here.
 *
 * The screen parts are AppUpdatePrompt (the one prompt) and the App Updates card
 * in Settings. Both read this state and call these functions. Do not add another
 * update toast or another reload path anywhere else (CLAUDE.md Gotcha #99).
 */

export type AppUpdatePhase = 'idle' | 'checking' | 'current' | 'available' | 'updating' | 'check-failed';

export interface AppUpdateState {
  phase: AppUpdatePhase;
  /** The version this page is running. */
  currentVersion: string;
  /** The version on the server, once a check has answered. */
  latestVersion: string | null;
  /** When that server version was built (ISO), when known. */
  latestBuildTime: string | null;
  /** When the last check finished (ms since epoch). */
  checkedAt: number | null;
  /** An update was tried and the app came back on the same version. */
  lastAttemptFailed: boolean;
  /** This page load is the first one after an update that worked. */
  justUpdated: boolean;
  /** The App Updates card in Settings is on screen (it shows the button itself). */
  cardOnScreen: boolean;
  /**
   * A pop-up or sheet is open, or something on this screen has been edited.
   * The prompt waits: it must never sit on a Save button, where one slip onto
   * Update would cost the entry.
   */
  screenBusy: boolean;
  /**
   * The last time the app could not open, as noted by the start guard in
   * index.html. Null when there is none, or it is older than two weeks.
   */
  startProblem: StartProblem | null;
}

/**
 * What the start guard in index.html writes down when the app does not open
 * (CLAUDE.md Gotcha #100). The guard runs before any of the app's code, so
 * this note is the only way the app learns that it happened.
 */
export interface StartProblem {
  /** When (ms since epoch). */
  at: number;
  /** `file`: the main file did not load. `error`: it stopped with an error. `slow`: nothing was drawn in time. `offline`: no signal. */
  kind: 'file' | 'error' | 'slow' | 'offline';
  /** The file name or the error text, when known. */
  detail: string;
  /** `reloaded`: the page was loaded again by itself. `shown`: the Reload screen was shown. `tapped`: Reload was tapped. */
  action: 'reloaded' | 'shown' | 'tapped';
}

export interface UpdateAttempt {
  /** Version the app was on when Update was tapped. */
  from: string;
  /** When it was tapped (ms since epoch). */
  at: number;
}

// ------------------------------------------------------------------ timings

/** Automatic checks (app opened, came back to the front) are spaced this far apart. */
export const AUTO_CHECK_GAP_MS = 60_000;
/** The first automatic check waits for the app to finish starting. */
const FIRST_CHECK_DELAY_MS = 4_000;
/** A version check that has not answered by now counts as failed. */
const CHECK_TIMEOUT_MS = 8_000;
/** How long Update waits for a download that is already under way. */
const DOWNLOAD_WAIT_MS = 6_000;
/** How long Update waits for the downloaded version to take over. */
const SWITCH_WAIT_MS = 3_000;
/** How long each clean-up step of the from-scratch path may take. */
const CLEANUP_STEP_MS = 2_500;
/** Away at least this long, and coming back counts as reopening the app. */
export const AWAY_BEFORE_QUIET_MS = 2 * 60_000;
/** After opening or reopening, the app may switch by itself for this long. */
export const QUIET_WINDOW_MS = 60_000;
/** A moment for the page to settle after coming back, before switching by itself. */
const QUIET_SETTLE_MS = 800;
/** After the camera or a file picker was opened, no switching by itself for this long. */
export const FILE_PICKER_GUARD_MS = 30 * 60_000;
/** After "Later", the prompt stays away at least this long. */
export const REMIND_AFTER_MS = 60 * 60_000;
/** A recorded attempt older than this says nothing about the page that loaded. */
export const ATTEMPT_WINDOW_MS = 10 * 60_000;

const ATTEMPT_KEY = 'rcg-app-update-attempt';
/** Written by the start guard in index.html. The name there must match. */
export const START_PROBLEM_KEY = 'rcg-app-start-problem';
/** A start problem older than this is no longer shown. */
export const START_PROBLEM_KEEP_MS = 14 * 24 * 60 * 60_000;

// ------------------------------------------------------------ pure helpers

/** Reads the body of /version.json. Null when it is not what the build writes. */
export function readVersionPayload(payload: unknown): { version: string; buildTime: string | null } | null {
  if (!payload || typeof payload !== 'object') return null;
  const { version, buildTime } = payload as { version?: unknown; buildTime?: unknown };
  if (typeof version !== 'string' || !version.trim()) return null;
  return { version: version.trim(), buildTime: typeof buildTime === 'string' && buildTime ? buildTime : null };
}

/**
 * A different version on the server means there is something to switch to.
 * Different, not newer: after a rollback the server's version is the older one,
 * and the app should still follow it.
 */
export function isUpdateAvailable(current: string, latest: string | null | undefined): boolean {
  return !!latest && latest !== current;
}

/** Automatic checks are spaced out; a check someone asked for always runs. */
export function shouldAutoCheck(now: number, lastStartedAt: number, minGapMs: number = AUTO_CHECK_GAP_MS): boolean {
  return now - lastStartedAt >= minGapMs;
}

/** The prompt shows for an update that is ready, unless it was put off recently. */
export function shouldShowPrompt(args: {
  phase: AppUpdatePhase;
  dismissedAt: number | null;
  now: number;
  remindAfterMs?: number;
}): boolean {
  if (args.phase !== 'available') return false;
  if (args.dismissedAt === null) return true;
  return args.now - args.dismissedAt >= (args.remindAfterMs ?? REMIND_AFTER_MS);
}

/**
 * What a recorded attempt says about the page that just loaded:
 * `worked` (the version changed), `failed` (same version, tried a moment ago),
 * or `none` (nothing recorded, or too long ago to mean anything).
 */
export function judgeAttempt(
  attempt: UpdateAttempt | null,
  currentVersion: string,
  now: number,
  windowMs: number = ATTEMPT_WINDOW_MS,
): 'none' | 'worked' | 'failed' {
  if (!attempt || typeof attempt.from !== 'string' || typeof attempt.at !== 'number') return 'none';
  if (attempt.from !== currentVersion) return 'worked';
  if (now - attempt.at > windowMs || now < attempt.at) return 'none';
  return 'failed';
}

/** Reads the start guard's note. Null when it is missing, malformed, from the future or too old. */
export function parseStartProblem(raw: string | null | undefined, now: number, keepMs: number = START_PROBLEM_KEEP_MS): StartProblem | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<StartProblem> | null;
    if (!value || typeof value.at !== 'number' || !Number.isFinite(value.at)) return null;
    if (value.at > now + 60_000 || now - value.at > keepMs) return null;
    const kind = (['file', 'error', 'slow', 'offline'] as const).find((k) => k === value.kind);
    const action = (['reloaded', 'shown', 'tapped'] as const).find((a) => a === value.action);
    if (!kind || !action) return null;
    return { at: value.at, kind, action, detail: typeof value.detail === 'string' ? value.detail.slice(0, 200) : '' };
  } catch {
    return null;
  }
}

/** The start problem in plain words, for the App Updates card. */
export function describeStartProblem(problem: StartProblem): string {
  const what = {
    file: 'a file the app needs did not arrive',
    error: 'the app stopped while starting',
    slow: 'the app took too long to open',
    offline: 'the app could not open with no signal',
  }[problem.kind];
  const then = {
    reloaded: 'It loaded itself again.',
    shown: 'It showed the Reload screen.',
    tapped: 'Reload was tapped.',
  }[problem.action];
  const sentence = `${what.charAt(0).toUpperCase()}${what.slice(1)}. ${then}`;
  return problem.detail ? `${sentence} (${problem.detail})` : sentence;
}

/**
 * May the app switch versions by itself right now? Only when a reload costs
 * nobody anything:
 *  - the app was just opened or reopened, and has not been touched since
 *    (`quietSince` is set when that happens and cleared by the first touch)
 *  - nothing has been edited on this screen, no pop-up or sheet is open, and
 *    no text field has the cursor
 *  - the camera or a file picker was not opened recently (a photo taken a
 *    moment ago starts uploading as the app comes back)
 *  - the device is online and the app is open in this one window only
 */
export function isQuietMoment(args: {
  now: number;
  quietSince: number | null;
  edited: boolean;
  dialogOpen: boolean;
  typingNow: boolean;
  filePickerOpenedAt: number;
  online: boolean;
  otherWindowsOpen: boolean;
  windowMs?: number;
  filePickerGuardMs?: number;
}): boolean {
  if (args.quietSince === null) return false;
  const sinceQuiet = args.now - args.quietSince;
  if (sinceQuiet < 0 || sinceQuiet > (args.windowMs ?? QUIET_WINDOW_MS)) return false;
  if (args.edited || args.dialogOpen || args.typingNow) return false;
  if (args.filePickerOpenedAt > 0 && args.now - args.filePickerOpenedAt < (args.filePickerGuardMs ?? FILE_PICKER_GUARD_MS)) {
    return false;
  }
  if (!args.online || args.otherWindowsOpen) return false;
  return true;
}

/** Coming back counts as reopening the app only after being away a while. */
export function isReopening(hiddenForMs: number, minAwayMs: number = AWAY_BEFORE_QUIET_MS): boolean {
  return hiddenForMs >= minAwayMs;
}

/**
 * Waits for a promise, but never longer than `ms` and never throws.
 * Resolves `undefined` on a timeout or an error. A browser that does not answer
 * must not be able to leave a tap hanging.
 */
export function settle<T>(work: Promise<T> | (() => Promise<T>), ms: number): Promise<T | undefined> {
  return new Promise<T | undefined>((resolve) => {
    let finished = false;
    const finish = (value: T | undefined) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      resolve(value);
    };
    const timer = setTimeout(() => finish(undefined), ms);
    try {
      const promise = typeof work === 'function' ? work() : work;
      Promise.resolve(promise).then(finish, () => finish(undefined));
    } catch {
      finish(undefined);
    }
  });
}

// ------------------------------------------------------------------- state

const CURRENT_VERSION: string = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'dev';

let state: AppUpdateState = {
  phase: 'idle',
  currentVersion: CURRENT_VERSION,
  latestVersion: null,
  latestBuildTime: null,
  checkedAt: null,
  lastAttemptFailed: false,
  justUpdated: false,
  cardOnScreen: false,
  screenBusy: false,
  startProblem: null,
};

const listeners = new Set<() => void>();

function setState(patch: Partial<AppUpdateState>): void {
  state = { ...state, ...patch };
  listeners.forEach((listener) => listener());
}

export function getAppUpdateState(): AppUpdateState {
  return state;
}

export function subscribeAppUpdate(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The Settings card reports when it is on screen, so the prompt can stay out of its way. */
export function setUpdateCardOnScreen(onScreen: boolean): void {
  if (state.cardOnScreen !== onScreen) setState({ cardOnScreen: onScreen });
}

/** The "updated" confirmation has been shown; do not show it again. */
export function clearJustUpdated(): void {
  if (state.justUpdated) setState({ justUpdated: false });
}

// --------------------------------------------------------- attempt record

function readAttempt(): UpdateAttempt | null {
  try {
    const raw = window.localStorage.getItem(ATTEMPT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as UpdateAttempt;
    return parsed && typeof parsed.from === 'string' && typeof parsed.at === 'number' ? parsed : null;
  } catch {
    return null;
  }
}

function writeAttempt(attempt: UpdateAttempt | null): void {
  try {
    if (attempt) window.localStorage.setItem(ATTEMPT_KEY, JSON.stringify(attempt));
    else window.localStorage.removeItem(ATTEMPT_KEY);
  } catch {
    // Storage is unavailable; the update still runs, only the follow-up message is lost.
  }
}

// ------------------------------------------------------------------ checks

let registration: ServiceWorkerRegistration | null = null;
let lastCheckStartedAt = 0;
let checkInFlight: Promise<AppUpdateState> | null = null;
let manualCheckWaiting = false;

function hasDownloadedWorker(): boolean {
  return !!registration?.waiting && !!navigator.serviceWorker?.controller;
}

async function fetchLatestVersion(): Promise<{ version: string; buildTime: string | null } | null> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = setTimeout(() => controller?.abort(), CHECK_TIMEOUT_MS);
  try {
    const response = await fetch(`/version.json?t=${Date.now()}`, {
      cache: 'no-store',
      signal: controller?.signal,
    });
    if (!response.ok) return null;
    return readVersionPayload(await response.json());
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function runCheck(): Promise<AppUpdateState> {
  const latest = await fetchLatestVersion();
  const askedByPerson = manualCheckWaiting;
  manualCheckWaiting = false;
  if (state.phase === 'updating') return state;

  if (!latest) {
    // An update already known about stays known. Otherwise only someone who
    // asked is told that the check failed; automatic checks fail quietly.
    if (state.phase === 'available' || hasDownloadedWorker()) {
      setState({ phase: 'available' });
    } else if (askedByPerson) {
      setState({ phase: 'check-failed', checkedAt: Date.now() });
    } else if (state.phase === 'checking') {
      setState({ phase: 'idle' });
    }
    return state;
  }

  const available = isUpdateAvailable(CURRENT_VERSION, latest.version) || hasDownloadedWorker();
  setState({
    phase: available ? 'available' : 'current',
    latestVersion: latest.version,
    latestBuildTime: latest.buildTime,
    checkedAt: Date.now(),
    lastAttemptFailed: available ? state.lastAttemptFailed : false,
  });
  // Start downloading the new version in the background, so Update is quick.
  if (available) registration?.update().catch(() => {});
  return state;
}

/**
 * Asks the server which version is live.
 * `manual`: someone tapped the button, so show "Checking…" and report a failure.
 * `force`: skip the spacing between automatic checks, but stay quiet.
 */
export function checkForUpdate(options: { manual?: boolean; force?: boolean } = {}): Promise<AppUpdateState> {
  if (state.phase === 'updating') return Promise.resolve(state);
  if (options.manual) {
    manualCheckWaiting = true;
    if (state.phase !== 'available') setState({ phase: 'checking' });
  }
  if (checkInFlight) return checkInFlight;
  const now = Date.now();
  if (!options.manual && !options.force && !shouldAutoCheck(now, lastCheckStartedAt)) {
    return Promise.resolve(state);
  }
  lastCheckStartedAt = now;
  checkInFlight = runCheck().finally(() => {
    checkInFlight = null;
  });
  return checkInFlight;
}

// ------------------------------------------------------------------ update

let reloading = false;
let applying = false;
let applyingAutomatically = false;
/** The new version's worker is in charge already; only this page is still the old one. */
let newWorkerTookOver = false;

function reloadOnce(): void {
  if (reloading) return;
  reloading = true;
  window.location.reload();
}

/** The downloaded worker, waiting a little for one that is still downloading. */
function waitForDownloadedWorker(reg: ServiceWorkerRegistration, ms: number): Promise<ServiceWorker | null> {
  if (reg.waiting) return Promise.resolve(reg.waiting);
  const installing = reg.installing;
  if (!installing) return Promise.resolve(null);
  return new Promise<ServiceWorker | null>((resolve) => {
    const finish = (worker: ServiceWorker | null) => {
      clearTimeout(timer);
      installing.removeEventListener('statechange', onChange);
      resolve(worker);
    };
    const onChange = () => {
      if (installing.state === 'installed') finish(installing);
      else if (installing.state === 'redundant') finish(null);
    };
    const timer = setTimeout(() => finish(null), ms);
    installing.addEventListener('statechange', onChange);
  });
}

/** Tells the downloaded worker to take over. True when it did within `ms`. */
function switchToWorker(worker: ServiceWorker, ms: number): Promise<boolean> {
  return new Promise<boolean>((resolve) => {
    const finish = (switched: boolean) => {
      clearTimeout(timer);
      navigator.serviceWorker.removeEventListener('controllerchange', onChange);
      resolve(switched);
    };
    const onChange = () => finish(true);
    const timer = setTimeout(() => finish(false), ms);
    navigator.serviceWorker.addEventListener('controllerchange', onChange);
    try {
      worker.postMessage({ type: 'SKIP_WAITING' });
    } catch {
      finish(false);
    }
  });
}

/** Removes the installed copy of the app from this device, so the next load comes from the server. */
async function clearInstalledApp(): Promise<void> {
  if ('serviceWorker' in navigator) {
    await settle(async () => {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.all(registrations.map((r) => r.unregister()));
    }, CLEANUP_STEP_MS);
  }
  if (typeof caches !== 'undefined') {
    await settle(async () => {
      const keys = await caches.keys();
      await Promise.all(keys.map((key) => caches.delete(key)));
    }, CLEANUP_STEP_MS);
  }
}

/**
 * Switches to the new version. Always ends in a reload.
 *
 * 1. If the new version is already downloaded (or nearly), hand over to it. The
 *    reload is then instant and works with a weak signal.
 * 2. If that does not happen in a few seconds, or there is no download, remove
 *    the installed copy and load everything from the server.
 *
 * `fromScratch` goes straight to step 2 (the "clear saved files" button, and
 * Try again after an update that did not finish).
 */
export async function applyUpdate(options: { fromScratch?: boolean; automatic?: boolean } = {}): Promise<void> {
  if (applying) return;
  applying = true;
  applyingAutomatically = !!options.automatic;
  // Only an update that is known about is recorded: reloading from scratch when
  // already current is not an update that can "fail".
  if (state.phase === 'available') writeAttempt({ from: CURRENT_VERSION, at: Date.now() });
  setState({ phase: 'updating' });
  try {
    // The new version already took over (from another window, or late): the
    // only thing left to do is load this page again.
    if (newWorkerTookOver && !options.fromScratch) {
      reloadOnce();
      return;
    }
    if (!options.fromScratch && 'serviceWorker' in navigator && navigator.serviceWorker.controller) {
      const reg = registration ?? (await settle(navigator.serviceWorker.getRegistration(), 1_500)) ?? null;
      const worker = reg ? await waitForDownloadedWorker(reg, options.automatic ? 0 : DOWNLOAD_WAIT_MS) : null;
      if (worker && (await switchToWorker(worker, SWITCH_WAIT_MS))) {
        // onControllerChange has already reloaded, or (automatic, and someone
        // touched the screen meanwhile) decided to leave the page alone.
        if (!options.automatic) reloadOnce();
        return;
      }
    }
    if (options.automatic) {
      // Nobody asked for this one. If the quick hand-over did not happen, do
      // not clear anything or load from the server: go back to the prompt.
      // (The old version can hold the new one back while requests are in
      // flight; if it lets go later, onControllerChange deals with it.)
      writeAttempt(null);
      applying = false;
      applyingAutomatically = false;
      setState({ phase: 'available' });
      return;
    }
    await clearInstalledApp();
  } catch (error) {
    console.error('App update: clean-up failed, reloading anyway', error);
  }
  reloadOnce();
}

// ------------------------------------------------- switching by itself

const WINDOW_LOCK = 'rcg-work-window';
const EDIT_CONTROLS =
  'form, [role="checkbox"], [role="switch"], [role="radio"], [role="radiogroup"], [role="combobox"], [role="listbox"], [role="option"], [role="slider"], [role="spinbutton"], [contenteditable="true"]';

/** Start of the current quiet window (the app was opened or reopened). Null once it is touched. */
let quietSince: number | null = null;
let hiddenAt: number | null = null;
let lastReturnAt = 0;
/** Something outside a pop-up was typed, picked or ticked on this screen. Cleared by the next navigation. */
let editedOnPage = false;
let filePickerOpenedAt = 0;
let automaticTried = false;
let considerTimer: ReturnType<typeof setTimeout> | null = null;
let hasWorkInProgress: () => Promise<boolean> = async () => false;

function isInstalledApp(): boolean {
  try {
    return (
      window.matchMedia('(display-mode: standalone)').matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true
    );
  } catch {
    return false;
  }
}

/** True when the app is open in another tab or window too (or that cannot be ruled out). */
async function otherWindowsOpen(): Promise<boolean> {
  const locks = (navigator as Navigator & { locks?: LockManager }).locks;
  // Where the browser cannot say, only the installed app is taken to be alone.
  if (!locks?.query) return !isInstalledApp();
  const snapshot = await settle(locks.query(), 1_000);
  if (!snapshot) return true;
  return (snapshot.held ?? []).filter((lock) => lock.name === WINDOW_LOCK).length > 1;
}

const DIALOGS = '[role="dialog"], [role="alertdialog"]';

function isDialogOpen(): boolean {
  return !!document.querySelector(DIALOGS);
}

let screenBusyTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * Works out `screenBusy` again, a moment later and never inside the event that
 * caused it. The listeners below run before React has read the event. Telling
 * React to redraw at that point makes it put a text field back to its old
 * value before it has seen the new one, and the first character typed is lost.
 */
function refreshScreenBusy(): void {
  if (screenBusyTimer) return;
  screenBusyTimer = setTimeout(() => {
    screenBusyTimer = null;
    const busy = editedOnPage || isDialogOpen();
    if (busy !== state.screenBusy) setState({ screenBusy: busy });
  }, 0);
}

/** Text in a search box is not work that a reload can lose. */
function isSearchField(target: Element): boolean {
  if (!(target instanceof HTMLInputElement)) return false;
  return (
    target.type === 'search' ||
    target.getAttribute('role') === 'searchbox' ||
    /^search/i.test(target.placeholder || '') ||
    !!target.closest('[cmdk-input-wrapper]')
  );
}

/**
 * Records an edit on the page itself. Edits inside a pop-up or sheet are not
 * recorded: while it is open it counts as busy on its own, and once it has
 * closed (saved or cancelled) nothing of it is left on screen.
 */
function noteEdit(target: Element | null): void {
  if (!target || target.closest(DIALOGS) || isSearchField(target)) return;
  if (editedOnPage) return;
  editedOnPage = true;
  refreshScreenBusy();
}

/**
 * Free text sitting in a text box on the page. Typing is seen as it happens,
 * but a note can also be dictated or pasted in by the app, and that is unsaved
 * work just the same.
 */
export function hasWrittenText(root: ParentNode = document): boolean {
  for (const area of Array.from(root.querySelectorAll('textarea'))) {
    if (!area.disabled && !area.readOnly && area.value.trim()) return true;
  }
  return false;
}

function quietNow(otherWindows: boolean): boolean {
  // The cursor in a field that holds text is someone typing. An empty field
  // with the cursor (the sign-in page focuses one) has nothing to lose.
  const active = document.activeElement as (HTMLElement & { value?: unknown }) | null;
  const typingNow =
    !!active &&
    (active.isContentEditable ||
      ((active.tagName === 'INPUT' || active.tagName === 'TEXTAREA') && typeof active.value === 'string' && active.value.length > 0));
  return isQuietMoment({
    now: Date.now(),
    quietSince,
    edited: editedOnPage || hasWrittenText(),
    dialogOpen: isDialogOpen(),
    typingNow,
    filePickerOpenedAt,
    online: navigator.onLine !== false,
    otherWindowsOpen: otherWindows,
  });
}

async function considerAutomaticUpdate(): Promise<void> {
  if (applying || state.phase !== 'available') return;
  // Either the new version is downloaded and waiting, or it has already taken
  // over (another window did it, or the hand-over came late) and only this
  // page is old.
  if (!newWorkerTookOver && (automaticTried || !hasDownloadedWorker())) return;
  if (!quietNow(false)) return;
  // Handing over reloads every window of the app, so it is only done alone.
  if (!newWorkerTookOver && (await otherWindowsOpen())) return;
  // Anything waiting to upload counts as work in progress; so does not knowing.
  if ((await settle(hasWorkInProgress, 1_500)) !== false) return;
  // The answers above took a moment. Look again before acting.
  if (applying || state.phase !== 'available' || !quietNow(false)) return;
  if (newWorkerTookOver) {
    void applyUpdate();
    return;
  }
  automaticTried = true;
  void applyUpdate({ automatic: true });
}

function scheduleAutomaticUpdate(): void {
  if (considerTimer) clearTimeout(considerTimer);
  // Right after coming back, give the page a moment: a photo taken a second
  // ago reports itself as the app returns.
  const wait = Math.max(0, QUIET_SETTLE_MS - (Date.now() - lastReturnAt));
  considerTimer = setTimeout(() => {
    considerTimer = null;
    void considerAutomaticUpdate();
  }, wait);
}

/**
 * Called on every in-app navigation (AppUpdatePrompt, inside the router).
 * A new screen has nothing edited on it yet, and arriving at the sign-in page
 * is a quiet moment of its own.
 */
export function noteNavigation(pathname: string): void {
  editedOnPage = false;
  refreshScreenBusy();
  if (pathname === '/auth') {
    quietSince = Date.now();
    scheduleAutomaticUpdate();
  }
}

function watchForQuietMoments(): void {
  quietSince = Date.now(); // the app was just opened

  // Hold a lock for as long as this window lives, so other windows can be counted.
  try {
    const locks = (navigator as Navigator & { locks?: LockManager }).locks;
    void locks?.request(WINDOW_LOCK, { mode: 'shared' }, () => new Promise<void>(() => {}))?.catch(() => {});
  } catch {
    // no Web Locks here
  }

  // The first touch ends the quiet window: never reload under a finger.
  const touched = (event: Event) => {
    if (event.isTrusted) quietSince = null;
  };
  for (const type of ['pointerdown', 'keydown', 'touchstart', 'wheel']) {
    document.addEventListener(type, touched, { capture: true, passive: true });
  }

  // Anything typed, picked or ticked on this screen may be unsaved work.
  const edited = (event: Event) => {
    if (event.isTrusted) noteEdit(event.target as Element | null);
  };
  document.addEventListener('input', edited, true);
  document.addEventListener('change', edited, true);
  document.addEventListener(
    'click',
    (event) => {
      if (!event.isTrusted) return;
      const target = event.target as Element | null;
      if (target instanceof HTMLInputElement && target.type === 'file') filePickerOpenedAt = Date.now();
      if (target?.closest?.(EDIT_CONTROLS)) noteEdit(target);
    },
    true,
  );

  // Pop-ups and sheets are added to and removed from the end of the page.
  try {
    new MutationObserver(refreshScreenBusy).observe(document.body, { childList: true });
  } catch {
    // no observer here; the prompt then only waits for edits
  }

  // The camera hooks open a file input that is never put in the page, so its
  // click does not pass through the document. Catch those at the source.
  try {
    const originalClick = HTMLInputElement.prototype.click;
    HTMLInputElement.prototype.click = function click(this: HTMLInputElement) {
      if (this.type === 'file') filePickerOpenedAt = Date.now();
      return originalClick.call(this);
    };
  } catch {
    // leave the built-in alone if it cannot be wrapped
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      hiddenAt = Date.now();
      return;
    }
    const now = Date.now();
    lastReturnAt = now;
    if (hiddenAt !== null && isReopening(now - hiddenAt)) quietSince = now;
    hiddenAt = null;
    scheduleAutomaticUpdate();
  });
}

/**
 * The new version's worker has taken over. Load the page again, unless that
 * would cost someone their work.
 *  - Update was tapped in this window: reload, that is what was asked.
 *  - Otherwise (another window did it, or the hand-over came late, after the
 *    old version finished its requests): reload only at a quiet moment. If not
 *    quiet, keep the page as it is and show the prompt; Update then only has
 *    to reload.
 */
function onControllerChange(): void {
  newWorkerTookOver = true;
  if (applying && !applyingAutomatically) {
    reloadOnce();
    return;
  }
  if (quietNow(false)) {
    reloadOnce();
    return;
  }
  writeAttempt(null);
  applying = false;
  applyingAutomatically = false;
  setState({ phase: 'available' });
}

const MISSING_FILE_KEY = 'rcg-app-update-missing-file';
/** After loading the page again for a missing file, do not do it again this soon. */
export const MISSING_FILE_RETRY_GAP_MS = 30_000;

/**
 * True when the error says a screen's code file could not be loaded. Each
 * browser words it differently: Safari "Importing a module script failed.",
 * Chrome "Failed to fetch dynamically imported module", Firefox "error loading
 * dynamically imported module"; the build tool adds "Unable to preload CSS".
 */
export function isMissingCodeFileError(error: unknown): boolean {
  const message =
    typeof error === 'string'
      ? error
      : error && typeof (error as { message?: unknown }).message === 'string'
        ? (error as { message: string }).message
        : '';
  if (!message) return false;
  return /importing a module script failed|dynamically imported module|unable to preload css|loading (css )?chunk [\w-]+ failed|is not a valid javascript mime type/i.test(
    message,
  );
}

/**
 * May the page be loaded again by itself after a screen's file went missing?
 * Not over unsaved work, not with no signal (the page might not come back), and
 * not twice in a row (the second time the person is shown a button instead).
 */
export function canReloadForMissingFile(args: {
  now: number;
  /** When the page was last loaded again for this reason; 0 for never. */
  lastReloadAt: number;
  /** Something typed, picked or dictated on this screen. */
  workOnScreen: boolean;
  online: boolean;
  minGapMs?: number;
}): boolean {
  if (args.workOnScreen || !args.online) return false;
  if (!args.lastReloadAt) return true;
  return args.now - args.lastReloadAt >= (args.minGapMs ?? MISSING_FILE_RETRY_GAP_MS);
}

let recoveringMissingFile = false;

/** The page is on its way to being loaded again (shown as "loading", not as an error). */
export function isPageReloading(): boolean {
  return reloading || recoveringMissingFile || state.phase === 'updating';
}

function readMissingFileReload(): number {
  try {
    return Number(window.sessionStorage.getItem(MISSING_FILE_KEY) || 0) || 0;
  } catch {
    return Date.now(); // cannot remember that it was tried, so do not try
  }
}

async function reloadForMissingFile(): Promise<void> {
  // If the new version is downloaded and waiting, let it take over first, so
  // the page that comes back is the new one. Only when this is the only window
  // (handing over reloads the others). A plain reload otherwise.
  try {
    if (!newWorkerTookOver && 'serviceWorker' in navigator && navigator.serviceWorker.controller) {
      const reg = registration ?? (await settle(navigator.serviceWorker.getRegistration(), 1_500)) ?? null;
      const worker = reg?.waiting ?? null;
      if (worker && !(await otherWindowsOpen())) {
        // Marked as asked for, so the hand-over reloads at once (onControllerChange).
        applying = true;
        applyingAutomatically = false;
        await switchToWorker(worker, SWITCH_WAIT_MS);
      }
    }
  } catch {
    // reload anyway
  }
  reloadOnce();
}

/**
 * A screen's code file could not be loaded. Once a newer version is published
 * the old page's files are gone from the server, and a phone can also lose its
 * saved copy of them, so the way forward is to load the page again. This is
 * the one place that does it (the `vite:preloadError` event and the error
 * screen both come here).
 *
 *  - By itself: once, and only when nothing is typed on the screen and there is
 *    a signal. Saved files are never cleared without a tap.
 *  - `byTap` (the Reload button on the error screen): always. With a signal it
 *    takes the same path as Update, which ends on the published version.
 *
 * Returns true when the page is being loaded again.
 */
export function recoverFromMissingFile(options: { byTap?: boolean } = {}): boolean {
  if (typeof window === 'undefined') return false;
  if (isPageReloading()) return true;
  const online = navigator.onLine !== false;
  if (options.byTap) {
    if (online) void applyUpdate();
    else reloadOnce();
    return true;
  }
  const now = Date.now();
  if (
    !canReloadForMissingFile({
      now,
      lastReloadAt: readMissingFileReload(),
      workOnScreen: editedOnPage || hasWrittenText(),
      online,
    })
  ) {
    return false;
  }
  try {
    window.sessionStorage.setItem(MISSING_FILE_KEY, String(now));
  } catch {
    return false;
  }
  // When an update is known about, the next load can say whether it took.
  if (state.phase === 'available') writeAttempt({ from: CURRENT_VERSION, at: now });
  recoveringMissingFile = true;
  void reloadForMissingFile();
  return true;
}

/**
 * The build tool's signal that a screen's file failed to load. The error is
 * left to travel on, so the screen that asked for the file shows "loading"
 * (or the Reload button) instead of something half-drawn.
 */
function onMissingFile(): void {
  recoverFromMissingFile();
}

// ------------------------------------------------------------------- start

function onUpdateDownloaded(): void {
  if (state.phase === 'updating') return;
  setState({ phase: 'available' });
  // Learn the new version's name for the prompt. Quiet if it cannot be read.
  if (!isUpdateAvailable(CURRENT_VERSION, state.latestVersion)) void checkForUpdate({ force: true });
  scheduleAutomaticUpdate();
}

function registerServiceWorker(): void {
  navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);

  // Registered by hand, not through vite-plugin-pwa's helper, because the helper
  // has no `updateViaCache: 'none'`. Without it a cached copy of /sw.js can keep
  // a phone on an old version for days.
  navigator.serviceWorker
    .register('/sw.js', { scope: '/', updateViaCache: 'none' })
    .then((reg) => {
      registration = reg;
      reg.update().catch(() => {});

      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') reg.update().catch(() => {});
      });

      reg.addEventListener('updatefound', () => {
        const worker = reg.installing;
        if (!worker) return;
        worker.addEventListener('statechange', () => {
          // With no controller this is the first install, not an update.
          if (worker.state === 'installed' && navigator.serviceWorker.controller) onUpdateDownloaded();
        });
      });

      // A download finished earlier and is still waiting (the app was closed
      // before anyone tapped Update).
      if (reg.waiting && navigator.serviceWorker.controller) onUpdateDownloaded();
    })
    .catch((error) => {
      console.error('Service worker registration failed:', error);
    });
}

let started = false;

/**
 * Called once when the app starts (src/main.tsx).
 * `hasWorkInProgress` lets the caller name work this module cannot see (uploads
 * waiting in the offline queue); while it answers true the app never switches
 * by itself.
 */
export function startAppUpdates(options: { hasWorkInProgress?: () => Promise<boolean> } = {}): void {
  if (started || typeof window === 'undefined') return;
  started = true;
  if (options.hasWorkInProgress) hasWorkInProgress = options.hasWorkInProgress;
  // Readable from anywhere, for support and for the checks: <html data-app-version>.
  document.documentElement.dataset.appVersion = CURRENT_VERSION;
  watchForQuietMoments();
  window.addEventListener('vite:preloadError', onMissingFile);

  // Did the start guard (index.html) have to step in, this time or lately?
  try {
    const problem = parseStartProblem(window.localStorage.getItem(START_PROBLEM_KEY), Date.now());
    if (problem) setState({ startProblem: problem });
    else window.localStorage.removeItem(START_PROBLEM_KEY);
  } catch {
    // no storage: nothing to show
  }

  const verdict = judgeAttempt(readAttempt(), CURRENT_VERSION, Date.now());
  if (verdict === 'worked') {
    writeAttempt(null);
    setState({ justUpdated: true });
  } else if (verdict === 'failed') {
    setState({ lastAttemptFailed: true });
  } else {
    writeAttempt(null);
  }

  // After an update that did not take, find out straight away whether there is
  // still one to make, so the message is on screen when the app has loaded.
  window.setTimeout(() => void checkForUpdate(), verdict === 'failed' ? 300 : FIRST_CHECK_DELAY_MS);

  // A phone resumes the app far more often than it starts it. Both events fire
  // on a resume; the spacing between automatic checks makes that one request.
  const onReturn = () => {
    if (document.visibilityState === 'visible') void checkForUpdate();
  };
  document.addEventListener('visibilitychange', onReturn);
  window.addEventListener('focus', onReturn);

  if ('serviceWorker' in navigator && !import.meta.env.DEV) registerServiceWorker();
}
