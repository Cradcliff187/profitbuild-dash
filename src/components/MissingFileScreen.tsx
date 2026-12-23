import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { BrandedLoader } from '@/components/ui/branded-loader';
import { isPageReloading, recoverFromMissingFile } from '@/utils/appUpdate';

/** Longer than the slowest path of an update tap (see the time limits in appUpdate.ts). */
const STILL_HERE_MS = 16_000;

/**
 * Shown by the error boundary when a screen's code file could not be loaded
 * ("Importing a module script failed" on an iPhone). That happens when a newer
 * version has been published and this page is still the old one. Resetting the
 * screen cannot fix it (the failed file stays failed), so this loads the page
 * again: by itself when nothing is typed, otherwise on the Reload button.
 * All of the deciding is in `recoverFromMissingFile` (Gotcha #99).
 */
export function MissingFileScreen({ error }: { error?: Error }) {
  const [reloading, setReloading] = useState(isPageReloading);

  useEffect(() => {
    if (recoverFromMissingFile()) setReloading(true);
  }, []);

  // A reload that was started always happens within a few seconds. If the page
  // is somehow still here after that, show the button again instead of a
  // loader that never ends.
  useEffect(() => {
    if (!reloading) return;
    const timer = window.setTimeout(() => {
      if (!isPageReloading()) setReloading(false);
    }, STILL_HERE_MS);
    return () => window.clearTimeout(timer);
  }, [reloading]);

  if (reloading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center" data-testid="missing-file-reloading">
        <BrandedLoader message="Loading the latest version..." />
      </div>
    );
  }

  const online = typeof navigator === 'undefined' || navigator.onLine !== false;

  return (
    <Card className="mx-4 mt-8 max-w-md sm:mx-auto" data-testid="missing-file-screen">
      <CardHeader>
        <div className="flex items-center space-x-2">
          <RefreshCw className="h-5 w-5 text-primary" />
          <CardTitle>This screen did not load</CardTitle>
        </div>
        <CardDescription>
          {online
            ? 'A newer version of RCG Work is probably out, and this screen needs it. Tap Reload to get it.'
            : 'You are offline. Tap Reload once you have a signal.'}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {error?.message && (
          <details className="mb-4">
            <summary className="cursor-pointer text-sm text-muted-foreground">Error details</summary>
            <pre className="mt-2 overflow-auto rounded bg-muted p-2 text-xs">{error.message}</pre>
          </details>
        )}
        <Button
          className="h-11 w-full text-sm"
          onClick={() => {
            setReloading(true);
            recoverFromMissingFile({ byTap: true });
          }}
        >
          Reload
        </Button>
      </CardContent>
    </Card>
  );
}

export default MissingFileScreen;
