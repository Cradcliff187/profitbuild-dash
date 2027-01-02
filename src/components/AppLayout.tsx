import { useState, useEffect, useRef } from 'react';
import { useNavigate, Outlet, useLocation } from 'react-router-dom';
import { Menu } from 'lucide-react';
import { SidebarProvider, SidebarInset, useSidebar } from "@/components/ui/sidebar";
import { cn } from "@/lib/utils";
import { AppSidebar } from "@/components/AppSidebar";
import { Button } from "@/components/ui/button";
import { useIsMobile } from "@/hooks/use-mobile";
import { useAuth } from '@/contexts/AuthContext';
import { useRoles } from '@/contexts/RoleContext';
import { BrandedLoader } from '@/components/ui/branded-loader';
import { supabase } from '@/integrations/supabase/client';
import { needsCheck, type RecentCheck } from '@/utils/recentCheck';
import { useScrollToTopOnNavigate } from '@/hooks/useScrollToTopOnNavigate';
import { getCompanyBranding } from '@/utils/companyBranding';
import { useActivityTracker } from '@/hooks/useActivityTracker';
import { NotificationBell } from '@/components/notifications/NotificationBell';
import { useDbFeatureFlag } from '@/hooks/useDbFeatureFlag';
import { NextStopChip } from '@/components/field/NextStopChip';
import { FieldTabBar } from '@/components/field/FieldTabBar';

// Mobile menu trigger component (must be inside SidebarProvider)
function MobileMenuTrigger() {
  const { toggleSidebar } = useSidebar();
  
  return (
    <Button
      variant="ghost"
      size="icon"
      className="h-10 w-10 text-slate-300 hover:text-white hover:bg-slate-800 shrink-0"
      onClick={toggleSidebar}
    >
      <Menu className="h-6 w-6" />
      <span className="sr-only">Open menu</span>
    </Button>
  );
}

const logoIconDefault = 'https://clsjdxwbsjbhjibvlqbz.supabase.co/storage/v1/object/public/company-branding/large%20icon%20only%20(2).png';

// Map routes to page titles
const getPageTitle = (pathname: string): string => {
  // Remove query params and hash
  const path = pathname.split('?')[0].split('#')[0];
  
  // Exact matches first
  const exactMatches: Record<string, string> = {
    '/': 'Dashboard',
    '/dashboard': 'Dashboard',
    '/today': 'Today',
    '/dispatch': 'Crew Dispatch',
    '/projects': 'Projects',
    '/work-orders': 'Work Orders',
    '/time-tracker': 'Time Tracker',
    '/time-entries': 'Time Entries',
    '/estimates': 'Estimates',
    '/quotes': 'Quotes',
    '/expenses': 'Expenses & Invoices',
    '/profit-analysis': 'Profit Analysis',
    '/reports': 'Reports',
    '/clients': 'Clients',
    '/payees': 'Payees',
    '/field-media': 'Field Media',
    '/leads': 'Leads',
    '/estimates-out': 'Estimates out',
    '/finds': 'Finds',
    '/mentions': 'Notifications',
    '/role-management': 'Role Management',
    '/sms': 'Send SMS',
    '/training': 'My Training',
    '/settings': 'Settings',
    '/kpi-guide': 'KPI Guide',
  };
  
  if (exactMatches[path]) {
    return exactMatches[path];
  }
  
  // Pattern matches for dynamic routes (check more specific patterns first)
  if (path.startsWith('/training/admin')) {
    return 'Training Admin';
  }
  if (path.startsWith('/training/')) {
    return 'Training';
  }
  if (path.startsWith('/projects/')) {
    return 'Project Details';
  }
  if (path.startsWith('/field-media/')) {
    return 'Field Media';
  }
  if (path.startsWith('/field-schedule/')) {
    return 'Field Schedule';
  }
  if (path.startsWith('/leads/') || path.startsWith('/branch-bids/')) {
    return 'Lead Details';
  }
  // /estimates/new, /estimates/:id, /estimates/:id/edit — the same page as the
  // list, so the phone header keeps saying Estimates.
  if (path.startsWith('/estimates/')) {
    return 'Estimates';
  }
  
  // Default fallback
  return 'RCG Work';
};

export default function AppLayout() {
  const { user, loading: authLoading } = useAuth();
  // Use isFieldWorkerOnly for redirects: an admin who happens to also have
  // the field_worker role attached (rare but possible) should not be bounced
  // to /time-tracker — they're an admin first. Only pure field workers get
  // role-based redirects.
  const { isFieldWorkerOnly, loading: rolesLoading } = useRoles();
  // Plain TanStack query (no realtime, no getUser) — safe on the post-login
  // path per Gotcha #53. When field_worker_v2 is ON for this user, blocked
  // field workers land on the new "/" Today home instead of /time-tracker.
  const { enabled: fieldHomeEnabled, isLoading: fieldHomeLoading } = useDbFeatureFlag('field_worker_v2');
  const navigate = useNavigate();
  const location = useLocation();
  // Pages scroll inside <main>, not the document — reset it on every navigation.
  const mainScrollRef = useRef<HTMLElement | null>(null);
  useScrollToTopOnNavigate(mainScrollRef);
  const isMobile = useIsMobile();
  const [logoIcon, setLogoIcon] = useState(logoIconDefault);
  const [companyAbbr, setCompanyAbbr] = useState('RCG');
  
  // Track user activity
  useActivityTracker();
  
  // Get current page title
  // For v2 field users "/" IS the Today home (IndexGate) — title accordingly.
  const pageTitle =
    isFieldWorkerOnly && fieldHomeEnabled && location.pathname === '/'
      ? 'Today'
      : getPageTitle(location.pathname);

  useEffect(() => {
    if (!user) return;
    const loadBranding = async () => {
      const branding = await getCompanyBranding();
      if (branding) {
        if (branding.logo_icon_url) setLogoIcon(branding.logo_icon_url);
        if (branding.company_abbreviation) setCompanyAbbr(branding.company_abbreviation);
      }
    };
    loadBranding();
  }, [user]);

  // P0 (May 8, 2026): debounce the redirect to /auth.
  //
  // Belt-and-suspenders for the post-login bounce class: if a SIGNED_OUT
  // event fires spuriously (refresh-failure cascade, racy getUser() call,
  // BroadcastChannel sync from another tab, etc.), `user` briefly becomes
  // null but the access token in storage is often still valid. Without a
  // debounce, the redirect to /auth fires immediately and the user lands
  // back at login — the exact loop symptom reported May 8.
  //
  // 1.5s is long enough to let any in-flight signInWithPassword /
  // _saveSession resolve and re-set `user`, but short enough that a real
  // signOut still feels instant from the user's perspective. If `user`
  // comes back during the window, we cancel the pending redirect.
  useEffect(() => {
    if (authLoading) return;
    if (user) return;
    const timer = setTimeout(() => {
      navigate('/auth');
    }, 1500);
    return () => clearTimeout(timer);
  }, [user, authLoading, navigate]);

  // Check if user must change password.
  // Keyed on the user's id (the `user` object is new on every resume — Gotcha
  // #87) and remembered for a minute once it comes back clear, so it is one
  // request per load instead of three, and none on each page change. A "must
  // change" answer and a failed request are never remembered.
  const userId = user?.id;
  const passwordCheckRef = useRef<RecentCheck | null>(null);
  const passwordCheckInFlightRef = useRef<string | null>(null);
  useEffect(() => {
    if (authLoading || !userId || location.pathname === '/change-password') return;
    if (!needsCheck(passwordCheckRef.current, userId, Date.now())) return;
    if (passwordCheckInFlightRef.current === userId) return;
    passwordCheckInFlightRef.current = userId;

    (async () => {
      try {
        const { data: profile, error } = await supabase
          .from('profiles')
          .select('must_change_password')
          .eq('id', userId)
          .single();

        if (error) return;
        if (profile?.must_change_password) {
          navigate('/change-password', { replace: true });
          return;
        }
        passwordCheckRef.current = { userId, at: Date.now() };
      } finally {
        passwordCheckInFlightRef.current = null;
      }
    })();
  }, [userId, authLoading, location.pathname, navigate]);

  // Field-worker route allowlist (F2 May 2026).
  //
  // Switched from a denylist ("block /dashboard and /projects/...") to an
  // allowlist ("allow ONLY these routes; bounce everything else to
  // /time-tracker"). Future-proof: any new admin/manager route added later
  // is automatically blocked for field workers without touching this file.
  //
  // Allowed for field workers:
  //   /today                             — field home (PR 3, behind field_worker_v2;
  //                                        becomes the bounce target when the flag is ON)
  //   /my-day/:assignmentId              — assignment detail (flag-gated; opened
  //                                        from an assignment notification or a Today card)
  //   /time-tracker[?tab=...]            — primary daily surface
  //   /training, /training/:id           — My Training + viewer
  //   /mentions                          — @mention notifications
  //   /field-media[/:id]                 — photo gallery + capture flows
  //   /projects                          — list (slim card variant)
  //   /projects/:id/schedule[?tab=...]   — canonical mobile schedule
  //   /projects/:id/capture(-video)?     — photo/video capture flows
  //   /settings                          — profile + preferences
  //   /change-password, /reset-password  — auth flows
  //
  // Everything else (/, /dashboard, /quotes, /expenses, /leads,
  // /profit-analysis, /reports, /clients, /payees, /estimates,
  // /work-orders, /role-management, /sms, /kpi-guide, /time-entries,
  // /projects/:id (overview), /projects/:id/expenses, /control, etc.)
  // → bounces to /time-tracker. App-layer enforcement only; the
  // canonical security boundary is database RLS, which is queued as a
  // separate hardening session per F2 finding.
  const isFieldWorkerAllowed = (path: string): boolean => {
    // field_worker_v2 IA (PR 3): Today lives at '/', plus the tab routes.
    // All are flag-gated so flag-off behavior is byte-identical to before.
    if (fieldHomeEnabled) {
      if (path === '/') return true;
      if (path === '/receipts') return true;
      if (path === '/my-projects') return true;
      if (path.startsWith('/my-day/')) return true;
      if (path === '/notes') return true;
    }
    if (path === '/today') return true;
    if (path === '/time-tracker') return true;
    if (path === '/mentions') return true;
    if (path === '/training') return true;
    if (path.startsWith('/training/')) return true;
    if (path === '/field-media') return true;
    if (path.startsWith('/field-media/')) return true;
    if (path === '/projects') return true;
    if (/^\/projects\/[^/]+\/schedule(\/|$)/.test(path)) return true;
    if (/^\/projects\/[^/]+\/capture(-video)?(\/|$)/.test(path)) return true;
    if (path === '/settings') return true;
    if (path === '/change-password') return true;
    if (path === '/reset-password') return true;
    return false;
  };

  useEffect(() => {
    if (!authLoading && !rolesLoading && user && isFieldWorkerOnly) {
      // Wait for the flag before judging: on a cold load at '/', bouncing
      // while field_worker_v2 is still resolving reads enabled=false and
      // lands flag-ON users on /time-tracker nondeterministically. The
      // render gate below holds the loader for this window, so no blocked
      // page ever paints while we wait.
      if (fieldHomeLoading) return;
      if (!isFieldWorkerAllowed(location.pathname)) {
        navigate(fieldHomeEnabled ? '/' : '/time-tracker', { replace: true });
      }
    }
  }, [user, authLoading, rolesLoading, isFieldWorkerOnly, fieldHomeEnabled, fieldHomeLoading, location.pathname, navigate]);

  if (authLoading || rolesLoading || (isFieldWorkerOnly && fieldHomeLoading)) {
    // Field-only users also wait for field_worker_v2 to resolve so the
    // allowlist/bounce decision above is deterministic and no blocked
    // page paints in the interim. Admins/managers are never held here.
    // Centred on the screen: the same place as the symbol on the start
    // screen in index.html, which this follows (Gotcha #101).
    return <BrandedLoader message="Loading..." className="min-h-[100dvh]" />;
  }

  if (!user) {
    return null;
  }

  return (
    <SidebarProvider defaultOpen={!isMobile && !(isFieldWorkerOnly && fieldHomeEnabled)}>
      <div className="flex min-h-screen w-full overflow-x-hidden max-w-full">
        <AppSidebar />
        <SidebarInset className="flex flex-col flex-1 bg-slate-50/50">
          {/* Mobile fixed header - stays pinned at top of viewport */}
          {isMobile && (
            <header className="fixed top-0 left-0 right-0 flex flex-col lg:hidden shadow-md z-40">
              <div className="flex h-16 items-center gap-3 border-b border-slate-700 bg-gradient-to-r from-slate-900 via-slate-800 to-slate-900 px-4">
                <img
                  src={logoIcon}
                  alt={companyAbbr}
                  className="h-10 w-10 shrink-0 rounded-lg object-cover shadow-md"
                  onError={(e) => {
                    e.currentTarget.src = logoIconDefault;
                  }}
                />
                <div className="flex-1 min-w-0">
                  <div className="font-bold text-base text-white truncate tracking-tight">
                    {pageTitle}
                  </div>
                </div>
                <NotificationBell />
                <MobileMenuTrigger />
              </div>
              <div className="h-[3px] bg-gradient-to-r from-primary to-orange-400" />
            </header>
          )}

          {/* Main content area - pages render here */}
          <main ref={mainScrollRef} className={cn(
            "flex-1 overflow-auto w-full max-w-full box-border min-w-0",
            (location.pathname === '/time-tracker' || location.pathname === '/reports' || location.pathname.startsWith('/reports/')) ? '' : 'p-3 sm:p-4 md:p-6 lg:p-5',
            isMobile && "pt-[67px]",
            // Clearance for the fixed bottom FieldTabBar (field_worker_v2 shell)
            isFieldWorkerOnly && fieldHomeEnabled && "pb-20"
          )} style={{ width: '100%', maxWidth: '100%' }}>
            {/* Persistent "Next Stop" chip — field-worker screens (PR 3).
                On a PHONE the window scrolls, not this <main>, so the chip
                pins itself with `fixed top-[67px]` (this header's height) and
                keeps its room in the page — see NextStopChip. The sticky
                notes below describe tablets and up.
                Direct child of the scroll container so sticky works. Its own
                `sticky top-0` already pins it flush under the mobile fixed
                header: Chromium resolves sticky offsets against the scroll
                container's padding-inset content edge, and main's pt-[67px]
                (above) IS the header clearance. Do NOT pass an extra top
                offset here — a `!top-[67px]` override double-counts the
                padding and pushes the chip to y=134, occluding page headings
                (validation §5.4 FAIL, 2026-07-13). NOT rendered on
                project-detail routes (/projects/:id/*): ProjectDetailView is
                h-full with its own header + internal scroll, so the chip both
                overlapped the project header and added phantom outer scroll —
                and the project header already carries the site's identity. */}
            {isFieldWorkerOnly && fieldHomeEnabled &&
              !/^\/projects\/[^/]+/.test(location.pathname) && (
              <NextStopChip />
            )}
            <Outlet />
          </main>
          {/* Bottom tab shell — sibling of the scroll container (Gotcha #41) */}
          {isFieldWorkerOnly && fieldHomeEnabled && <FieldTabBar />}
        </SidebarInset>
      </div>
    </SidebarProvider>
  );
}

