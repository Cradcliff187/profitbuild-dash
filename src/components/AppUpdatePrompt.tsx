import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { toast } from 'sonner';
import { useAppUpdate } from '@/hooks/useAppUpdate';
import { applyUpdate, clearJustUpdated, noteNavigation, shouldShowPrompt } from '@/utils/appUpdate';

const PROMPT_ID = 'app-update';

// Sonner's own action button is 24px tall, which is a poor target on a phone.
// Its rule is more specific than a utility class, hence the `!`.
const BUTTON_CLASS = '!h-11 !shrink-0 !rounded-md !px-4 !text-sm !font-semibold';

/**
 * The one prompt for a new version. Mounted once, in App, inside the router.
 *
 * It is a single toast with a fixed id, so there is never a second one. It stays
 * until it is answered, turns into "Updating…" when Update is tapped (the tap
 * always has something to show for it), and steps aside while the App Updates
 * card in Settings is on screen, because that card carries the same button.
 *
 * It also waits while a pop-up or sheet is open or something on the screen has
 * been edited. A toast sits at the bottom of a phone, exactly where a sheet's
 * Save button is; one slip onto Update there would cost the entry.
 */
export function AppUpdatePrompt() {
  const update = useAppUpdate();
  const { pathname } = useLocation();
  const dismissedAt = useRef<number | null>(null);
  const showing = useRef<'prompt' | 'updating' | null>(null);
  // Each time the prompt comes back it gets a new id. Re-using the id of a
  // toast that is still sliding away makes Sonner treat the new one as part of
  // the old one, and it disappears with it.
  const round = useRef(0);
  const promptId = () => `${PROMPT_ID}-${round.current}`;

  // The update module needs to know when the screen changes (see noteNavigation).
  useEffect(() => {
    noteNavigation(pathname);
  }, [pathname]);

  // One confirmation after an update that worked.
  useEffect(() => {
    if (!update.justUpdated) return;
    toast.success('RCG Work is up to date', { description: `Version ${update.currentVersion}` });
    clearJustUpdated();
  }, [update.justUpdated, update.currentVersion]);

  useEffect(() => {
    const hide = () => {
      if (showing.current === null) return;
      const id = promptId();
      showing.current = null;
      round.current += 1;
      toast.dismiss(id);
      // Sonner puts a toast on screen a moment after it is asked to, and a
      // dismiss that gets there first is lost. Ask again once it is up.
      window.setTimeout(() => toast.dismiss(id), 80);
      window.setTimeout(() => toast.dismiss(id), 500);
    };

    if (update.phase === 'updating') {
      // Keep the Settings card's own spinner as the only sign when that is where the tap was.
      if (update.cardOnScreen && showing.current === null) return;
      showing.current = 'updating';
      toast.loading('Updating RCG Work', {
        id: promptId(),
        description: 'The app will reload in a moment.',
        duration: Infinity,
        dismissible: false,
        action: undefined,
      });
      return;
    }

    const wanted =
      !update.cardOnScreen &&
      !update.screenBusy &&
      shouldShowPrompt({ phase: update.phase, dismissedAt: dismissedAt.current, now: Date.now() });

    if (!wanted) {
      hide();
      return;
    }

    const failed = update.lastAttemptFailed;
    const show = () => {
      showing.current = 'prompt';
      toast(failed ? 'The update did not finish' : 'A new version is ready', {
        id: promptId(),
        description: failed
          ? 'Close RCG Work completely and open it again, or tap Try again.'
          : 'Tap Update to switch. It takes a few seconds.',
        duration: Infinity,
        dismissible: true,
        // An open drop-down menu switches off taps on everything behind it. The
        // prompt has to stay tappable, or the button looks live and does nothing.
        className: 'pointer-events-auto',
        classNames: { actionButton: BUTTON_CLASS },
        action: {
          label: failed ? 'Try again' : 'Update',
          onClick: (event) => {
            // Keep the toast: it becomes "Updating…" until the reload.
            event.preventDefault();
            void applyUpdate({ fromScratch: failed });
          },
        },
        onDismiss: () => {
          // Closed with the X or swiped away: "later".
          showing.current = null;
          round.current += 1;
          dismissedAt.current = Date.now();
        },
      });
    };

    // Already up: refresh it in place (its wording can change).
    if (showing.current === 'prompt') {
      show();
      return;
    }
    // Otherwise wait until this has held for a moment, so a screen that is only
    // passing through (scrolling past the card, a menu opening) does not flash it.
    const timer = window.setTimeout(show, 250);
    return () => window.clearTimeout(timer);
    // checkedAt is here so a later check (the app coming back to the front)
    // re-runs this and can bring a dismissed prompt back after an hour.
  }, [update.phase, update.cardOnScreen, update.screenBusy, update.lastAttemptFailed, update.checkedAt]);

  return null;
}
