import { createContext, useCallback, useContext, useEffect, useRef, useState, ReactNode } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/integrations/supabase/client';
import { sameRoles } from '@/utils/roleList';

export type AppRole = 'admin' | 'manager' | 'field_worker';

interface RoleContextType {
  roles: AppRole[];
  hasRole: (role: AppRole) => boolean;
  isAdmin: boolean;
  isManager: boolean;
  isFieldWorker: boolean;
  /**
   * True only when the user has the field_worker role AND has neither admin
   * nor manager. Use this for UI gates that should restrict an admin from
   * seeing the field-worker-only experience even if they happen to also have
   * the field_worker role attached (e.g. an admin who clocks time
   * occasionally). The bare `isFieldWorker` check is the wrong gate for those
   * cases — it would hide admin tools from someone who is in fact an admin.
   */
  isFieldWorkerOnly: boolean;
  loading: boolean;
  refreshRoles: () => Promise<void>;
}

const RoleContext = createContext<RoleContextType | undefined>(undefined);

/** How often a return to the app may re-check the roles. */
const ROLE_REFRESH_GAP_MS = 60 * 1000;
/** First load: try this many times before giving up (a phone waking up often fails the first request). */
const FIRST_LOAD_ATTEMPTS = 3;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchRoles(userId: string): Promise<AppRole[]> {
  const { data, error } = await supabase.from('user_roles').select('role').eq('user_id', userId);
  if (error) throw error;
  return data?.map((r) => r.role as AppRole) || [];
}

export const RoleProvider = ({ children }: { children: ReactNode }) => {
  const { user, loading: authLoading } = useAuth();
  // Keyed on the id, not the `user` object: that object is new on every app
  // resume (Gotcha #87), which used to reload the roles three times per page
  // load and once more every time the phone woke up.
  const userId = user?.id ?? null;

  // The roles AND whose they are. `loading` is derived from this, so there is
  // no moment where the user is known but their roles are still "not loading"
  // and empty — that gap used to paint the wrong role's screens for one
  // network round trip on every page load.
  const [loaded, setLoaded] = useState<{ userId: string | null; roles: AppRole[] }>({ userId: null, roles: [] });
  const lastLoadedAtRef = useRef(0);

  const applyRoles = useCallback((forUserId: string, roles: AppRole[]) => {
    lastLoadedAtRef.current = Date.now();
    setLoaded((prev) => (prev.userId === forUserId && sameRoles(prev.roles, roles) ? prev : { userId: forUserId, roles }));
  }, []);

  // First load for this user.
  useEffect(() => {
    if (!userId) {
      setLoaded((prev) => (prev.userId === null ? prev : { userId: null, roles: [] }));
      return;
    }
    let cancelled = false;
    lastLoadedAtRef.current = 0;
    (async () => {
      for (let attempt = 1; attempt <= FIRST_LOAD_ATTEMPTS; attempt++) {
        try {
          const roles = await fetchRoles(userId);
          if (!cancelled) applyRoles(userId, roles);
          return;
        } catch (error) {
          console.error(`🔒 RoleContext: Error loading roles (attempt ${attempt} of ${FIRST_LOAD_ATTEMPTS}):`, error);
          if (cancelled) return;
          if (attempt < FIRST_LOAD_ATTEMPTS) await wait(700 * attempt);
        }
      }
      // Could not find out. Carry on with no roles, as before — but
      // lastLoadedAtRef stays 0, so the next return to the app or the
      // connection coming back asks again and puts it right.
      if (!cancelled) setLoaded((prev) => (prev.userId === userId ? prev : { userId, roles: [] }));
    })();
    return () => {
      cancelled = true;
    };
  }, [userId, applyRoles]);

  // A later re-check. If it fails, the roles we already have stay: one failed
  // request after the phone wakes up used to empty them, and a field worker
  // was shown the office screens until a full reload.
  const refreshRoles = useCallback(async () => {
    if (!userId) return;
    try {
      applyRoles(userId, await fetchRoles(userId));
    } catch (error) {
      console.error('🔒 RoleContext: Could not refresh roles, keeping the ones already loaded:', error);
    }
  }, [userId, applyRoles]);

  // Role changes made by an admin still reach an open app: re-check when the
  // app comes back to the front (at most once a minute) and when the
  // connection returns.
  useEffect(() => {
    if (!userId) return;
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastLoadedAtRef.current < ROLE_REFRESH_GAP_MS) return;
      refreshRoles();
    };
    const onOnline = () => refreshRoles();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onOnline);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onOnline);
    };
  }, [userId, refreshRoles]);

  const roles = loaded.userId === userId ? loaded.roles : [];
  const loading = authLoading || (!!userId && loaded.userId !== userId);

  const hasRole = (role: AppRole) => roles.includes(role);

  const isAdmin = hasRole('admin');
  const isManager = hasRole('manager');
  const isFieldWorker = hasRole('field_worker');

  return (
    <RoleContext.Provider
      value={{
        roles,
        hasRole,
        isAdmin,
        isManager,
        isFieldWorker,
        isFieldWorkerOnly: isFieldWorker && !isAdmin && !isManager,
        loading,
        refreshRoles,
      }}
    >
      {children}
    </RoleContext.Provider>
  );
};

export const useRoles = () => {
  const context = useContext(RoleContext);
  if (!context) {
    throw new Error('useRoles must be used within RoleProvider');
  }
  return context;
};
