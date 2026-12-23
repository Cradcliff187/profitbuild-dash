import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";
import { startSyncService } from '@/utils/backgroundSync';
import { startAppUpdates } from '@/utils/appUpdate';
import { getQueue } from '@/utils/syncQueue';
import 'react-pdf/dist/Page/TextLayer.css';
import 'react-pdf/dist/Page/AnnotationLayer.css';

createRoot(document.getElementById("root")!).render(<App />);

// Initialize background sync service
startSyncService();

// New versions: one owner for checking, downloading and switching, including
// the service worker registration. See src/utils/appUpdate.ts.
// Photos waiting in the offline queue count as work in progress: the app never
// switches versions by itself while any are waiting.
startAppUpdates({
  hasWorkInProgress: async () => (await getQueue()).length > 0,
});
