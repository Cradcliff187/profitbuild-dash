/**
 * "Have I already checked this for this user a moment ago?"
 *
 * The forced-password-change check read `profiles` on every page change (and
 * three times on every load). A clear answer is now remembered for a minute
 * per user, so moving around the app does not ask again each time. A "must
 * change" answer and a failed request are never remembered.
 */
export interface RecentCheck {
  userId: string;
  at: number;
}

export const PASSWORD_CHECK_GAP_MS = 60 * 1000;

export function needsCheck(last: RecentCheck | null, userId: string, now: number, gapMs = PASSWORD_CHECK_GAP_MS): boolean {
  if (!last) return true;
  if (last.userId !== userId) return true;
  return now - last.at >= gapMs;
}
