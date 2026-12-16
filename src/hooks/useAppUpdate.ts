import { useSyncExternalStore } from 'react';
import { getAppUpdateState, subscribeAppUpdate, type AppUpdateState } from '@/utils/appUpdate';

/** The app's update state (see src/utils/appUpdate.ts). Same answer everywhere it is read. */
export function useAppUpdate(): AppUpdateState {
  return useSyncExternalStore(subscribeAppUpdate, getAppUpdateState, getAppUpdateState);
}
