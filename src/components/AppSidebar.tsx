import { useNavigate, useLocation } from "react-router-dom";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarSeparator,
  SidebarRail,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import {
  LayoutDashboard,
  Building2,
  Clock,
  Calculator,
  FileText,
  Wrench,
  ClipboardCheck,
  Receipt,
  TrendingUp,
  BarChart3,
  UserCheck,
  Users,
  Camera,
  Settings,
  Shield,
  MessageSquare,
  GraduationCap,
  BookOpen,
  LogOut,
  ChevronUp,
  AtSign,
  CalendarRange,
  Sun,
  Handshake,
  Binoculars,
  Send,
} from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useRoles } from "@/contexts/RoleContext";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { useState, useEffect } from "react";
import { getCompanyBranding } from "@/utils/companyBranding";
import { supabase } from "@/integrations/supabase/client";
import { usePendingCounts } from "@/hooks/usePendingCounts";
import { useUnreadMentions } from "@/hooks/useUnreadMentions";
import { useDbFeatureFlag } from "@/hooks/useDbFeatureFlag";

const logoIconDefault = 'https://clsjdxwbsjbhjibvlqbz.supabase.co/storage/v1/object/public/company-branding/large%20icon%20only%20(2).png';
// Bundled white-text variant of the horizontal logo, designed for the dark
// sidebar (slate-900). Programmatically derived from the gray-text source
// asset: non-orange pixels mapped to white while preserving transparency,
// tonal variation in the cube, and the orange "CONSTRUCTION" word. See the
// asset in public/rcg-horizontal-white.png.
const logoHorizontalDefault = '/rcg-horizontal-white.png';

interface NavItem {
  title: string;
  url: string;
  icon: React.ComponentType<{ className?: string }>;
  show?: boolean;
  badgeCount?: number;
}

interface NavGroup {
  label: string;
  abbrev: string; // For collapsed state
  items: NavItem[];
}

export function AppSidebar() {
  const navigate = useNavigate();
  const location = useLocation();
  const { state, setOpenMobile, isMobile } = useSidebar();
  const { user, signOut } = useAuth();
  const { isAdmin, isManager, isFieldWorker, isFieldWorkerOnly, roles } = useRoles();
  const { total: pendingCount } = usePendingCounts();
  const { unreadCount: mentionCount } = useUnreadMentions();
  // Plain TanStack queries (no realtime, no getUser) — safe on the post-login
  // path per Gotcha #53. Gate the Crew Dispatch (PR 2a) and Today (PR 3) items.
  // Only admins and managers are ever shown the Crew Dispatch entry, so only
  // they ask for its flag (a field worker's phone saved two requests a load).
  const { enabled: crewDispatchEnabled } = useDbFeatureFlag("crew_dispatch_board", { ask: isAdmin || isManager });
  const { enabled: fieldHomeEnabled } = useDbFeatureFlag("field_worker_v2");
  const { enabled: estimatesOutEnabled } = useDbFeatureFlag("estimates_out", { ask: isAdmin || isManager });
  const { enabled: salesFindsEnabled } = useDbFeatureFlag("sales_finds", { ask: isAdmin || isManager });

  const collapsed = state === "collapsed";
  
  // Dynamic Branding State
  const [logoIcon, setLogoIcon] = useState(logoIconDefault);
  const [companyAbbr, setCompanyAbbr] = useState('RCG');
  const [userFullName, setUserFullName] = useState<string | null>(null);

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

  useEffect(() => {
    const loadUserProfile = async () => {
      if (!user?.id) return;
      const { data, error } = await supabase
        .from('profiles')
        .select('full_name')
        .eq('id', user.id)
        .single();
      if (error) { console.error('Failed to load user profile:', error); return; }
      if (data?.full_name) {
        setUserFullName(data.full_name);
      }
    };
    loadUserProfile();
  }, [user?.id]);

  const getInitials = (name: string): string => {
    const parts = name.trim().split(/\s+/);
    if (parts.length >= 2) {
      return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
    }
    return name.substring(0, 2).toUpperCase();
  };

  // Role-based access
  const hasFinancialAccess = roles.length === 0 || isAdmin || isManager;
  const hasClientAccess = roles.length === 0 || isAdmin || isManager;

  const navGroups: NavGroup[] = [
    {
      label: "CORE",
      abbrev: "C",
      items: [
        // Today = the field-worker home (PR 3, behind field_worker_v2).
        // Shown to admins/managers (dogfood door at /today) — NOT to pure
        // field workers, whose bottom tab shell already owns Today at "/".
        { title: "Today", url: "/today", icon: Sun, show: fieldHomeEnabled && !isFieldWorkerOnly && (isFieldWorker || isAdmin) },
        { title: "Dashboard", url: "/", icon: LayoutDashboard, show: hasFinancialAccess },
        // Hidden for v2 field users — the bottom tab shell owns Time.
        { title: "Time Tracker", url: "/time-tracker", icon: Clock, show: !(isFieldWorkerOnly && fieldHomeEnabled) },
        { title: "My Training", url: "/training", icon: GraduationCap, show: true },
        // Renamed from "Mentions" (Jul 2026): the rail now also carries
        // dispatch-assignment notifications, not just @mentions.
        { title: "Notifications", url: "/mentions", icon: AtSign, show: true, badgeCount: mentionCount },
      ],
    },
    {
      label: "ESTIMATING",
      abbrev: "E",
      items: [
        { title: "Estimates", url: "/estimates", icon: Calculator, show: hasFinancialAccess },
        { title: "Quotes", url: "/quotes", icon: FileText, show: hasFinancialAccess },
      ],
    },
    {
      // A lead is a conversation; an estimate is a number (sales design
      // vocabulary). Leads used to sit under ESTIMATING with a box icon.
      label: "SALES",
      abbrev: "S",
      items: [
        // What the scout found, waiting for a yes, a no or a later (Rule 58). Behind a flag while it is new.
        { title: "Finds", url: "/finds", icon: Binoculars, show: (isAdmin || isManager) && salesFindsEnabled },
        { title: "Leads", url: "/leads", icon: Handshake, show: isAdmin || isManager },
        // Every estimate that is out, on one page (Rule 56). Behind a flag while it is new.
        { title: "Estimates out", url: "/estimates-out", icon: Send, show: (isAdmin || isManager) && estimatesOutEnabled },
      ],
    },
    {
      label: "OPERATIONS",
      abbrev: "O",
      items: [
        // Projects is visible to every role (R3). Field workers see a
        // simplified card variant (project number + name + client + address
        // with a directions tap target) and tap into /schedule directly —
        // their safe sub-route per Rule 18. Admins/managers see the full
        // financial card variant with margin/cost KPIs as before.
        // Hidden for v2 field users — the bottom tab shell owns Projects
        // (/my-projects), same trim as Time Tracker/Receipts/Today.
        { title: "Projects", url: "/projects", icon: Building2, show: !(isFieldWorkerOnly && fieldHomeEnabled) },
        { title: "Crew Dispatch", url: "/dispatch", icon: CalendarRange, show: (isAdmin || isManager) && crewDispatchEnabled },
        { title: "Work Orders", url: "/work-orders", icon: Wrench, show: hasFinancialAccess },
        { title: "Time Approvals", url: "/time-entries", icon: ClipboardCheck, show: isAdmin || isManager, badgeCount: pendingCount },
        // Receipts — one-tap entry for everyone the bottom tab shell doesn't
        // cover. Flag ON: the standalone /receipts page for every non-field-only
        // role (admins who snap their own receipts asked for this — no detour
        // through the Time Tracker page); v2 field-only users get it as a
        // bottom tab instead. Flag OFF: byte-identical to pre-v2 — pure field
        // workers deep-link into Time Tracker's Receipts tab, admins/managers
        // reach receipts via the Time Tracker tab strip (Rule 35 discipline).
        { title: "Receipts", url: fieldHomeEnabled ? "/receipts" : "/time-tracker?tab=receipts", icon: Receipt, show: fieldHomeEnabled ? !isFieldWorkerOnly : isFieldWorkerOnly },
        { title: "Field Media", url: "/field-media", icon: Camera, show: true },
      ],
    },
    {
      label: "FINANCIALS",
      abbrev: "F",
      items: [
        { title: "Expenses & Invoices", url: "/expenses", icon: Receipt, show: hasFinancialAccess },
        { title: "Profit Analysis", url: "/profit-analysis", icon: TrendingUp, show: hasFinancialAccess },
        { title: "Reports", url: "/reports", icon: BarChart3, show: hasFinancialAccess },
      ],
    },
    {
      label: "CONTACTS",
      abbrev: "CO",
      items: [
        { title: "Clients", url: "/clients", icon: UserCheck, show: hasClientAccess },
        { title: "Payees", url: "/payees", icon: Users, show: hasClientAccess },
      ],
    },
  ];

  // Admin-only group - keep separate for role gating
  const adminGroup: NavGroup = {
    label: "ADMIN",
    abbrev: "A",
    items: [
      { title: "Role Management", url: "/role-management", icon: Shield, show: isAdmin },
      { title: "Send SMS", url: "/sms", icon: MessageSquare, show: isAdmin },
      { title: "Training Admin", url: "/training/admin", icon: GraduationCap, show: isAdmin },
    ],
  };

  const handleNavigation = (url: string) => {
    navigate(url);
    if (isMobile) {
      setOpenMobile(false);
    }
  };

  const isActive = (url: string) => {
    if (url === "/") return location.pathname === "/";
    // Handle URLs with query strings (e.g. /time-tracker?tab=receipts) so the
    // entry only highlights when the user is on that exact deep-link, not
    // whenever they're on the base path.
    if (url.includes("?")) {
      const fullUrl = location.pathname + location.search;
      return fullUrl === url;
    }
    // A whole path segment, not a text prefix: "/estimates" must not light up on "/estimates-out".
    return location.pathname === url || location.pathname.startsWith(`${url}/`);
  };

  const renderNavGroup = (group: NavGroup, showSeparator: boolean = true) => {
    const visibleItems = group.items.filter((item) => item.show !== false);
    if (visibleItems.length === 0) return null;

    return (
      <div key={group.label}>
        <SidebarGroup className={cn(collapsed && !isMobile && "p-1")}>
          {(!collapsed || isMobile) && (
            <SidebarGroupLabel className="text-xs uppercase text-sidebar-foreground/60 mb-1">
              {group.label}
            </SidebarGroupLabel>
          )}
          <SidebarGroupContent>
            <SidebarMenu>
              {visibleItems.map((item) => {
                const active = isActive(item.url);
                const Icon = item.icon;
                const showBadge = !!(item.badgeCount && item.badgeCount > 0);
                return (
                  <SidebarMenuItem key={item.title}>
                    <SidebarMenuButton
                      onClick={() => handleNavigation(item.url)}
                      isActive={active}
                      tooltip={collapsed && !isMobile ? `${item.title}${showBadge ? ` (${item.badgeCount})` : ''}` : undefined}
                      className={cn(
                        "cursor-pointer text-sidebar-foreground hover:text-white hover:bg-sidebar-accent transition-all duration-150",
                        collapsed ? "min-h-[36px] py-1.5" : "min-h-[44px] py-2.5",
                        active && "font-semibold bg-orange-500/10 text-white border-l-[3px] border-orange-500"
                      )}
                    >
                      <div className="relative">
                        <Icon className="h-5 w-5 shrink-0" />
                        {collapsed && !isMobile && showBadge && (
                          <span className="absolute -top-1.5 -right-1.5 h-2.5 w-2.5 rounded-full bg-orange-500" />
                        )}
                      </div>
                      {(!collapsed || isMobile) && (
                        <>
                          <span className="text-sm flex-1">{item.title}</span>
                          {showBadge && (
                            <Badge className="ml-auto h-5 min-w-[1.25rem] px-1.5 text-xs bg-orange-500 hover:bg-orange-600 text-white border-0">
                              {item.badgeCount}
                            </Badge>
                          )}
                        </>
                      )}
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
        {showSeparator && (!collapsed || isMobile) && <SidebarSeparator className="my-2 bg-gradient-to-r from-transparent via-sidebar-border to-transparent" />}
      </div>
    );
  };

  // Get user initials for avatar - prefer full name, fall back to email
  const userInitials = userFullName
    ? getInitials(userFullName)
    : user?.email
      ? user.email.substring(0, 2).toUpperCase()
      : "??";

  return (
    <Sidebar collapsible="icon" className="border-r border-sidebar-border">
      <SidebarRail />
      {/* Header with Logo. Mobile uses /rcg-horizontal-white.png (white-text
          variant of the RCG horizontal logo), which reads directly on the
          dark sidebar — no white strip backdrop needed. Desktop uses a
          separate icon + "RCG Work" text layout. */}
      <SidebarHeader className={cn(
        "border-b border-sidebar-border/50",
        collapsed ? "px-1 py-3" : "px-3 py-3"
      )}>
        <div className={cn(
          "flex items-center justify-between",
          collapsed && !isMobile && "flex-col gap-2 items-center"
        )}>
          {isMobile ? (
            <div className="flex items-center justify-center flex-1 min-w-0 h-12">
              <img
                src={logoHorizontalDefault}
                alt={companyAbbr}
                className="w-auto max-h-[44px] max-w-[80%] object-contain drop-shadow-md"
                onError={(e) => {
                  e.currentTarget.src = logoIconDefault;
                }}
              />
            </div>
          ) : collapsed ? (
            <div className="flex flex-col gap-1.5 items-center">
              <img
                src={logoIcon}
                alt={companyAbbr}
                className="shrink-0 rounded-lg object-cover h-9 w-9"
                onError={(e) => {
                  e.currentTarget.src = logoIconDefault;
                }}
              />
              <span className="font-bold text-xs text-white text-center leading-tight">
                {companyAbbr}
              </span>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <img
                src={logoIcon}
                alt={companyAbbr}
                className="shrink-0 rounded-lg object-cover h-9 w-9"
                onError={(e) => {
                  e.currentTarget.src = logoIconDefault;
                }}
              />
              <span className="font-bold text-base text-white">RCG Work</span>
            </div>
          )}
          {!collapsed && (
            <SidebarTrigger className="h-7 w-7 text-sidebar-foreground/60 hover:text-white shrink-0" />
          )}
        </div>
      </SidebarHeader>

      {/* Orange gradient accent bar — signature brand moment, matches the
          identical 3px bar below the mobile app header in AppLayout.tsx:192.
          Repeating the same element across surfaces makes the app feel
          intentional rather than assembled. */}
      <div className="h-[3px] bg-gradient-to-r from-primary to-orange-400 shrink-0" />

      {/* Main Navigation */}
      <SidebarContent className="px-2 py-2">
        {/* Main navigation groups */}
        {navGroups.map((group, idx) =>
          renderNavGroup(group, idx < navGroups.length - 1)
        )}

        {/* Admin section - only shows if user has admin items visible */}
        {adminGroup.items.some(item => item.show) && (
          <>
            {(!collapsed || isMobile) && <SidebarSeparator className="my-2" />}
            {renderNavGroup(adminGroup, false)}
          </>
        )}
      </SidebarContent>

      {/* Footer with User */}
      <SidebarFooter className="border-t border-sidebar-border bg-sidebar-accent/30">
        {/* User Profile Dropdown */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton
              size="lg"
              className="w-full justify-start gap-3 px-2 text-sidebar-foreground hover:text-white hover:bg-sidebar-accent"
            >
              <Avatar className="h-8 w-8">
                <AvatarFallback className="bg-sidebar-accent text-sidebar-foreground text-xs">
                  {userInitials}
                </AvatarFallback>
              </Avatar>
              {(!collapsed || isMobile) && (
                <div className="flex flex-col items-start text-left flex-1 min-w-0">
                  <span className="text-sm font-medium truncate w-full text-white">
                    {userFullName || user?.email?.split("@")[0] || "User"}
                  </span>
                  <span className="text-xs text-sidebar-foreground/60 truncate w-full">
                    {user?.email}
                  </span>
                </div>
              )}
              {!collapsed && <ChevronUp className="h-4 w-4 shrink-0 text-sidebar-foreground/60" />}
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent 
            align="end" 
            className="w-56 z-[100]" 
            sideOffset={4}
            onCloseAutoFocus={(e) => {
              // Prevent focus issues on mobile
              if (isMobile) {
                e.preventDefault();
              }
            }}
          >
            <DropdownMenuItem
              onSelect={() => handleNavigation("/settings")}
              className="cursor-pointer min-h-[44px]"
            >
              <Settings className="mr-2 h-4 w-4" />
              Settings
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={() => handleNavigation("/kpi-guide")}
              className="cursor-pointer min-h-[44px]"
            >
              <BookOpen className="mr-2 h-4 w-4" />
              KPI Guide
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onSelect={() => signOut()}
              className="cursor-pointer min-h-[44px]"
            >
              <LogOut className="mr-2 h-4 w-4" />
              Sign Out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarFooter>
    </Sidebar>
  );
}

