import { useState, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Separator } from "@/components/ui/separator";
import { Settings as SettingsIcon, User, Bell, Shield, Database, Hash, RefreshCw, Code2, Building2, Palette, DollarSign, Wallet, AlertTriangle, CheckCircle2, GitCommit, Flag, Loader2, Download, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/ui/page-header";
import { MobilePageWrapper } from "@/components/ui/mobile-page-wrapper";
import { AccountMappingsManager } from "@/components/AccountMappingsManager";
import { CompanyBrandingSettings } from "@/components/CompanyBrandingSettings";
import { LaborRateSettings } from "@/components/admin/LaborRateSettings";
import { QuickBooksSettings } from "@/components/QuickBooksSettings";
import { getBudgetAlertThreshold, setBudgetAlertThreshold } from "@/utils/budgetUtils";
import { getCaptionPreferences, setCaptionPreferences } from "@/utils/userPreferences";
import { getShowSandboxProject, setShowSandboxProject, SANDBOX_PROJECT_NUMBER } from "@/utils/sandboxPreferences";
import {
  formatProjectSequence,
  parseProjectSequenceInput,
  validateNextSequence,
  type ProjectNumberingStatus,
} from "@/utils/projectNumbering";
import { useAuth } from "@/contexts/AuthContext";
import { useRoles } from "@/contexts/RoleContext";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { useAppUpdate } from "@/hooks/useAppUpdate";
import { applyUpdate, checkForUpdate, describeStartProblem, setUpdateCardOnScreen } from "@/utils/appUpdate";

const Settings = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { isAdmin } = useRoles();
  
  // Profile state
  const [loading, setLoading] = useState(true);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [smsEnabled, setSmsEnabled] = useState(true);
  const [originalFirstName, setOriginalFirstName] = useState("");
  const [originalLastName, setOriginalLastName] = useState("");
  const [originalPhone, setOriginalPhone] = useState("");
  const [originalSmsEnabled, setOriginalSmsEnabled] = useState(true);
  
  // Preferences state
  const [budgetThreshold, setBudgetThresholdState] = useState<number>(10);
  const [captionPromptsEnabled, setCaptionPromptsEnabled] = useState<boolean>(true);
  const [showSandbox, setShowSandboxState] = useState<boolean>(getShowSandboxProject());
  
  // Project numbering state (admin only) — Rule 43. The DB owns the sequence;
  // this card only shows where it stands and lets an admin jump it forward.
  const [numbering, setNumbering] = useState<ProjectNumberingStatus | null>(null);
  const [nextNumberInput, setNextNumberInput] = useState<string>("");
  const [loadingCounter, setLoadingCounter] = useState(false);

  // App updates. The state lives in src/utils/appUpdate.ts and is shared with
  // the one update prompt, so this card and the prompt can never disagree.
  const update = useAppUpdate();
  const updateRowRef = useRef<HTMLDivElement | null>(null);
  // Admin only: the newest commit on main, to show "merged but not published".
  // Lovable does not publish on push; every release is a manual Publish click.
  const [latestCommit, setLatestCommit] = useState<{
    sha: string;
    date: string;
    message: string;
  } | null>(null);

  // Track if profile has changes
  const hasProfileChanges = 
    firstName !== originalFirstName || 
    lastName !== originalLastName ||
    phone !== originalPhone ||
    smsEnabled !== originalSmsEnabled;

  useEffect(() => {
    fetchProfileData();
    setBudgetThresholdState(getBudgetAlertThreshold());
    getCaptionPreferences().then(prefs => setCaptionPromptsEnabled(prefs.showCaptionPrompts));
    if (isAdmin) {
      fetchProjectNumbering();
    }
    // Ask once on opening Settings, quietly, so the App Updates card is already
    // right when someone scrolls to it.
    void checkForUpdate({ force: true });
    if (isAdmin) fetchLatestCommit();
    // Keyed on the user's id, not the user object: the object is new every time
    // the app comes back to the front, and re-running this re-seeds the profile
    // fields — wiping whatever was being typed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, isAdmin]);

  const fetchProfileData = async () => {
    if (!user) return;
    
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('full_name, email, phone, sms_notifications_enabled')
        .eq('id', user.id)
        .single();

      if (error) throw error;

      // Split full_name into firstName and lastName
      const nameParts = (data?.full_name || '').split(' ');
      const first = nameParts[0] || '';
      const last = nameParts.slice(1).join(' ') || '';
      
      setFirstName(first);
      setLastName(last);
      setOriginalFirstName(first);
      setOriginalLastName(last);
      setEmail(data?.email || user.email || '');
      setPhone(data?.phone || '');
      setSmsEnabled(data?.sms_notifications_enabled ?? true);
      setOriginalPhone(data?.phone || '');
      setOriginalSmsEnabled(data?.sms_notifications_enabled ?? true);
    } catch (error) {
      console.error('Error fetching profile:', error);
      toast.error('Failed to load profile data');
    } finally {
      setLoading(false);
    }
  };

  const handleSaveProfile = async () => {
    if (!user) return;
    
    try {
      const fullName = `${firstName.trim()} ${lastName.trim()}`.trim();
      
      const { error } = await supabase
        .from('profiles')
        .update({ 
          full_name: fullName,
          phone: phone.trim() || null,
          sms_notifications_enabled: smsEnabled,
        })
        .eq('id', user.id);

      if (error) throw error;

      setOriginalFirstName(firstName);
      setOriginalLastName(lastName);
      setOriginalPhone(phone);
      setOriginalSmsEnabled(smsEnabled);
      toast.success('Profile updated successfully');
    } catch (error) {
      console.error('Error updating profile:', error);
      toast.error('Failed to update profile');
    }
  };

  const handleCancel = () => {
    setFirstName(originalFirstName);
    setLastName(originalLastName);
    toast.info('Changes discarded');
  };

  const handleThresholdChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = parseFloat(e.target.value);
    if (!isNaN(value) && value > 0 && value <= 100) {
      setBudgetThresholdState(value);
      setBudgetAlertThreshold(value);
    }
  };

  // Project numbering (admin only) — reads/writes go through the two RPCs so
  // the forward-only guard lives in Postgres, not here (Rule 43).
  const fetchProjectNumbering = async () => {
    setLoadingCounter(true);
    try {
      const { data, error } = await supabase.rpc('get_project_numbering_status');
      if (error) throw error;
      const row = Array.isArray(data) ? data[0] : data;
      if (row) {
        setNumbering(row as ProjectNumberingStatus);
        setNextNumberInput("");
      }
    } catch (error) {
      console.error('Error fetching project numbering:', error);
      toast.error('Could not load project numbering');
    } finally {
      setLoadingCounter(false);
    }
  };

  const parsedNextSequence = parseProjectSequenceInput(nextNumberInput);
  const nextSequenceError =
    nextNumberInput.trim() === ''
      ? null
      : validateNextSequence(parsedNextSequence, numbering?.highest_sequence ?? 0);

  const handleSetNextProjectNumber = async () => {
    if (parsedNextSequence === null || nextSequenceError) {
      toast.error(nextSequenceError ?? 'Enter a project number');
      return;
    }
    setLoadingCounter(true);
    try {
      const { data, error } = await supabase.rpc('set_next_project_number', {
        p_next_sequence: parsedNextSequence,
      });
      if (error) throw error;
      const row = Array.isArray(data) ? data[0] : data;
      if (row) setNumbering(row as ProjectNumberingStatus);
      setNextNumberInput("");
      toast.success(`Next project will be ${formatProjectSequence(parsedNextSequence)}`);
    } catch (error) {
      console.error('Error setting next project number:', error);
      toast.error('Could not change the next project number', {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setLoadingCounter(false);
    }
  };

  // Admin only. The newest commit on main, from GitHub's public commits API.
  // Fails quietly (rate limit, offline): the deploy line just does not render.
  const fetchLatestCommit = async () => {
    try {
      const commitRes = await fetch(
        "https://api.github.com/repos/Cradcliff187/profitbuild-dash/commits/main",
        { headers: { Accept: "application/vnd.github+json" } }
      );
      if (!commitRes.ok) return;
      const data = await commitRes.json();
      setLatestCommit({
        sha: data.sha?.slice(0, 7) ?? "",
        date: data.commit?.committer?.date ?? data.commit?.author?.date ?? "",
        message: (data.commit?.message ?? "").split("\n")[0],
      });
    } catch {
      // leave the line out
    }
  };

  // Format an ISO timestamp as "5 min ago" / "2 hr ago" / "3 days ago";
  // a plain date for anything older than a week.
  const formatRelativeTime = (iso: string | null): string => {
    if (!iso) return "unknown";
    const then = new Date(iso).getTime();
    if (Number.isNaN(then)) return "unknown";
    const diffMs = Date.now() - then;
    const diffSec = Math.floor(diffMs / 1000);
    if (diffSec < 60) return "just now";
    if (diffSec < 3600) return `${Math.floor(diffSec / 60)} min ago`;
    if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} hr ago`;
    if (diffSec < 7 * 86400) return `${Math.floor(diffSec / 86400)} days ago`;
    return new Date(iso).toLocaleDateString();
  };

  // Publish pending: the newest commit on main is more than 5 minutes newer
  // than the live build. The 5 minutes cover the gap between a merge and the
  // end of a Lovable build without flagging a healthy deploy.
  //   'pending'  main has a commit the live build does not
  //   'in-sync'  both times known and in step
  //   'unknown'  one of the two could not be read (dev, offline, rate limit)
  const getDeployStatus = (): "pending" | "in-sync" | "unknown" => {
    if (!update.latestBuildTime || !latestCommit?.date) return "unknown";
    const deployTs = new Date(update.latestBuildTime).getTime();
    const commitTs = new Date(latestCommit.date).getTime();
    if (Number.isNaN(deployTs) || Number.isNaN(commitTs)) return "unknown";
    return commitTs - deployTs > 5 * 60 * 1000 ? "pending" : "in-sync";
  };

  const handleCheckForUpdates = () => {
    void checkForUpdate({ manual: true });
    if (isAdmin) fetchLatestCommit();
  };

  // While the card's button is on screen the floating prompt stays away: one
  // update button at a time.
  useEffect(() => {
    const row = updateRowRef.current;
    if (!row || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      ([entry]) => setUpdateCardOnScreen(entry.isIntersecting),
      { threshold: 0.6 }
    );
    observer.observe(row);
    return () => {
      observer.disconnect();
      setUpdateCardOnScreen(false);
    };
  }, [loading]);

  // R4 — Section nav. Settings is 11 cards on a single scroll; this lets
  // admins jump directly to the section they came for instead of scrolling
  // through a 4-screen-tall page. Pill-strip pattern (matches R2 across the
  // app), sticky under the page header, horizontal scroll on overflow.
  type SettingsSection = { id: string; label: string; icon: LucideIcon; show: boolean };
  const sections: SettingsSection[] = [
    { id: 'profile', label: 'Profile', icon: User, show: true },
    { id: 'notifications', label: 'Notifications', icon: Bell, show: true },
    { id: 'data-sync', label: 'Data & Sync', icon: Database, show: true },
    { id: 'project-numbers', label: 'Project Numbers', icon: Hash, show: isAdmin },
    { id: 'quickbooks', label: 'QuickBooks', icon: Wallet, show: true },
    { id: 'account-mappings', label: 'Account Mappings', icon: DollarSign, show: true },
    { id: 'branding', label: 'Branding', icon: Palette, show: true },
    { id: 'labor-rates', label: 'Labor Rates', icon: Building2, show: isAdmin },
    { id: 'developer', label: 'Developer', icon: Code2, show: isAdmin },
    { id: 'feature-flags', label: 'Feature Flags', icon: Flag, show: isAdmin },
    { id: 'app-updates', label: 'Updates', icon: RefreshCw, show: true },
    { id: 'security', label: 'Security', icon: Shield, show: true },
  ];

  const scrollToSection = (id: string) => {
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <MobilePageWrapper>
      <PageHeader
        icon={SettingsIcon}
        title="Settings"
        description="Manage your account and application preferences"
      />

      {/* Section nav — sticky pill strip. Horizontal scroll on overflow so
          all 8-11 sections (depending on role) stay reachable on a phone. */}
      <nav
        aria-label="Settings sections"
        className="sticky top-0 z-20 -mx-3 sm:mx-0 mb-4 px-3 sm:px-0 py-2 bg-background/95 backdrop-blur-sm border-b border-border"
      >
        <div className="flex items-center gap-1 overflow-x-auto scrollbar-hide">
          {sections.filter(s => s.show).map((section) => {
            const Icon = section.icon;
            return (
              <button
                key={section.id}
                type="button"
                onClick={() => scrollToSection(section.id)}
                className={cn(
                  "shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full",
                  "text-xs font-medium whitespace-nowrap",
                  "border border-border bg-card text-muted-foreground",
                  "hover:border-primary hover:text-foreground hover:bg-primary/5",
                  // 44px minimum touch target (Gotcha #74 family) — was 36px.
                  "active:bg-primary/10 transition-colors min-h-[44px]"
                )}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                {section.label}
              </button>
            );
          })}
        </div>
      </nav>

      <div className="grid gap-6">
        <section id="profile" className="scroll-mt-24">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center space-x-2">
              <User className="h-5 w-5" />
              <span>Profile Settings</span>
            </CardTitle>
            <CardDescription>Update your personal information</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="firstName">First Name</Label>
                <Input 
                  id="firstName" 
                  placeholder="Enter first name"
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  disabled={loading}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="lastName">Last Name</Label>
                <Input 
                  id="lastName" 
                  placeholder="Enter last name"
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  disabled={loading}
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="email">Email</Label>
              <Input 
                id="email" 
                type="email" 
                value={email}
                disabled
                className="bg-muted cursor-not-allowed"
              />
              <p className="text-xs text-muted-foreground">Email cannot be changed</p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="phone">Mobile Phone (for SMS)</Label>
              <Input 
                id="phone" 
                type="tel"
                placeholder="(555) 123-4567"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                disabled={loading}
              />
              <p className="text-xs text-muted-foreground">
                Used for clock-in reminders and team notifications
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Switch
                id="sms-enabled"
                checked={smsEnabled}
                onCheckedChange={setSmsEnabled}
                disabled={loading}
              />
              <Label htmlFor="sms-enabled" className="cursor-pointer">
                Receive SMS notifications
              </Label>
            </div>
          </CardContent>
        </Card>
        </section>

        <section id="notifications" className="scroll-mt-24">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center space-x-2">
              <Bell className="h-5 w-5" />
              <span>Notifications</span>
            </CardTitle>
            <CardDescription>Configure your notification preferences</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <Label>Caption Prompts</Label>
                <p className="text-sm text-muted-foreground">Show prompts to add captions when capturing media</p>
              </div>
              <Switch
                checked={captionPromptsEnabled}
                onCheckedChange={async (checked) => {
                  await setCaptionPreferences({
                    showCaptionPrompts: checked,
                    dismissedAt: checked ? null : Date.now()
                  });
                  setCaptionPromptsEnabled(checked);
                  toast.success(checked ? 'Caption prompts enabled' : 'Caption prompts disabled');
                }}
              />
            </div>
          </CardContent>
        </Card>
        </section>

        <section id="data-sync" className="scroll-mt-24">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center space-x-2">
              <Database className="h-5 w-5" />
              <span>Data & Sync</span>
            </CardTitle>
            <CardDescription>Manage data imports and synchronization</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="budgetThreshold">Budget Alert Threshold (%)</Label>
              <Input
                id="budgetThreshold"
                type="number"
                min="1"
                max="100"
                step="0.1"
                value={budgetThreshold}
                onChange={handleThresholdChange}
                placeholder="10"
              />
              <p className="text-sm text-muted-foreground">
                Alert when actual expenses exceed estimates or quotes by this percentage
              </p>
            </div>
          </CardContent>
        </Card>
        </section>

        {isAdmin && (
          <section id="project-numbers" className="scroll-mt-24">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center space-x-2">
                <Hash className="h-5 w-5" />
                <span>Project Numbers</span>
              </CardTitle>
              <CardDescription>
                Numbers are tracked automatically from every job in the system, whether it was
                created here or pushed in from the tracker. Use this only to skip ahead.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2 p-4 bg-muted/50 rounded-lg">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <Label className="text-sm font-medium">Next project number</Label>
                    <p className="text-xs text-muted-foreground">What the next New Project / Work Order gets</p>
                  </div>
                  <span className="text-lg font-mono font-bold text-primary">
                    {numbering?.next_number ?? '—'}
                  </span>
                </div>
                <Separator />
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <Label className="text-sm font-medium">Highest number in use</Label>
                    <p className="text-xs text-muted-foreground">The newest job on the books</p>
                  </div>
                  <span className="text-lg font-mono font-bold">
                    {numbering?.highest_in_use ?? '—'}
                  </span>
                </div>
                <div className="flex items-center justify-end">
                  <Button variant="ghost" size="sm" onClick={fetchProjectNumbering} disabled={loadingCounter}>
                    <RefreshCw className={cn("h-3.5 w-3.5 mr-1.5", loadingCounter && "animate-spin")} />
                    Refresh
                  </Button>
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="nextNumberInput">Start the next project at</Label>
                <div className="flex gap-2">
                  <Input
                    id="nextNumberInput"
                    inputMode="numeric"
                    value={nextNumberInput}
                    onChange={(e) => setNextNumberInput(e.target.value)}
                    placeholder={numbering ? formatProjectSequence(numbering.highest_sequence + 1) : '225-000'}
                    disabled={loadingCounter || !numbering}
                    aria-invalid={!!nextSequenceError}
                  />
                  <Button
                    onClick={handleSetNextProjectNumber}
                    disabled={loadingCounter || !numbering || parsedNextSequence === null || !!nextSequenceError}
                  >
                    Set
                  </Button>
                </div>
                <p className={cn("text-xs", nextSequenceError ? "text-destructive" : "text-muted-foreground")}>
                  {nextSequenceError
                    ?? (parsedNextSequence !== null
                      ? `Next project will be ${formatProjectSequence(parsedNextSequence)}; anything between is skipped.`
                      : 'You can skip forward (for example to start a new block) but never back onto a number already in use.')}
                </p>
              </div>
            </CardContent>
          </Card>
          </section>
        )}

        <section id="quickbooks" className="scroll-mt-24">
          <QuickBooksSettings />
        </section>

        <section id="account-mappings" className="scroll-mt-24">
          <AccountMappingsManager />
        </section>

        <section id="branding" className="scroll-mt-24">
          <CompanyBrandingSettings />
        </section>

        {isAdmin && (
          <section id="labor-rates" className="scroll-mt-24">
            <LaborRateSettings />
          </section>
        )}

        {isAdmin && (
          <section id="developer" className="scroll-mt-24">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center space-x-2">
                <Code2 className="h-5 w-5" />
                <span>Developer</span>
              </CardTitle>
              <CardDescription>Admin-only toggles for verification work</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center justify-between">
                <div className="space-y-0.5 pr-4">
                  <Label>Show sandbox test project</Label>
                  <p className="text-sm text-muted-foreground">
                    Surfaces the <code className="text-xs">{SANDBOX_PROJECT_NUMBER}</code> project on the Projects list so it can be used for verifying reactive UI flows (approve, save, delete) without touching real data. Hidden by default.
                  </p>
                </div>
                <Switch
                  checked={showSandbox}
                  onCheckedChange={(checked) => {
                    setShowSandboxProject(checked);
                    setShowSandboxState(checked);
                    toast.success(checked ? 'Sandbox project visible' : 'Sandbox project hidden', {
                      description: 'Refresh the Projects page to see the change.',
                    });
                  }}
                />
              </div>
            </CardContent>
          </Card>
          </section>
        )}

        {isAdmin && (
          <section id="feature-flags" className="scroll-mt-24">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center space-x-2">
                <Flag className="h-5 w-5" />
                <span>Feature Flags</span>
              </CardTitle>
              <CardDescription>Global toggles with per-user overrides and a change audit trail</CardDescription>
            </CardHeader>
            <CardContent>
              <Button variant="outline" onClick={() => navigate('/settings/feature-flags')}>
                Manage feature flags
              </Button>
            </CardContent>
          </Card>
          </section>
        )}

        <section id="app-updates" className="scroll-mt-24">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center space-x-2">
              <RefreshCw className="h-5 w-5" />
              <span>App Updates</span>
            </CardTitle>
            <CardDescription>
              RCG Work looks for a new version each time you open it. You can also check here.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {(() => {
              const updating = update.phase === "updating";
              const checking = update.phase === "checking";
              const available = update.phase === "available";
              const failed = available && update.lastAttemptFailed;

              let title = `Version ${update.currentVersion}`;
              let detail: string | null = null;
              if (updating) {
                title = "Updating RCG Work";
                detail = "The app will reload in a moment.";
              } else if (failed) {
                title = "The update did not finish";
                detail = "Close RCG Work completely and open it again, or tap Try again.";
              } else if (available) {
                title = "A new version is ready";
                detail = update.latestVersion
                  ? `New: ${update.latestVersion}. This device: ${update.currentVersion}.`
                  : `This device: ${update.currentVersion}.`;
              } else if (checking) {
                title = "Checking for a new version";
                detail = `This device: ${update.currentVersion}.`;
              } else if (update.phase === "current") {
                title = "You're on the latest version";
                detail = `Version ${update.currentVersion}${
                  update.checkedAt ? ` · Checked ${new Date(update.checkedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : ""
                }`;
              } else if (update.phase === "check-failed") {
                title = "Couldn't check for a new version";
                detail = "Check your connection and try again.";
              }

              return (
                <div
                  ref={updateRowRef}
                  data-testid="app-update-row"
                  data-update-phase={update.phase}
                  data-current-version={update.currentVersion}
                  className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex min-w-0 items-start gap-2">
                    {update.phase === "current" && <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-green-600" />}
                    {failed && <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />}
                    {available && !failed && <Download className="mt-0.5 h-4 w-4 shrink-0 text-primary" />}
                    <div className="min-w-0 space-y-1">
                      <p className="text-sm font-medium" aria-live="polite">{title}</p>
                      {detail && <p className="text-xs text-muted-foreground break-words">{detail}</p>}
                    </div>
                  </div>
                  {available || updating ? (
                    <Button
                      className="min-h-[44px] w-full shrink-0 sm:w-auto"
                      onClick={() => void applyUpdate({ fromScratch: failed })}
                      disabled={updating}
                    >
                      {updating ? (
                        <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                      ) : (
                        <Download className="h-4 w-4 mr-2" />
                      )}
                      {updating ? "Updating..." : failed ? "Try again" : "Update now"}
                    </Button>
                  ) : (
                    <Button
                      variant="outline"
                      className="min-h-[44px] w-full shrink-0 sm:w-auto"
                      onClick={handleCheckForUpdates}
                      disabled={checking}
                    >
                      <RefreshCw className={`h-4 w-4 mr-2 ${checking ? "animate-spin" : ""}`} />
                      {checking ? "Checking..." : "Check for updates"}
                    </Button>
                  )}
                </div>
              );
            })()}

            {/*
              The last time the app could not open, written down by the start
              guard in index.html (Gotcha #100). Shown to everyone: it is the
              one thing a person can read back when asked "what happened".
            */}
            {update.startProblem && (
              <p className="text-xs text-muted-foreground break-words" data-testid="start-problem">
                Last trouble opening the app:{" "}
                {new Date(update.startProblem.at).toLocaleString([], {
                  month: "short",
                  day: "numeric",
                  hour: "numeric",
                  minute: "2-digit",
                })}
                . {describeStartProblem(update.startProblem)}
              </p>
            )}

            {/*
              Admin only: what is live against what is on main. Lovable does
              not publish on push, so "merged but not published" is a normal
              state and worth seeing. Crews have no use for it.
            */}
            {isAdmin && (update.latestBuildTime || latestCommit) && (() => {
              const status = getDeployStatus();
              return (
                <div className="rounded-md border bg-muted/30 p-3 space-y-2" data-testid="deploy-status">
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0 flex-1">
                      <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                        Deploy status
                      </p>
                      <div className="flex items-center gap-2">
                        {status === "pending" && (
                          <>
                            <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0" />
                            <span className="text-sm font-medium text-amber-700 dark:text-amber-400">
                              Publish pending
                            </span>
                          </>
                        )}
                        {status === "in-sync" && (
                          <>
                            <CheckCircle2 className="h-4 w-4 text-green-600 shrink-0" />
                            <span className="text-sm font-medium text-green-700 dark:text-green-400">
                              In sync
                            </span>
                          </>
                        )}
                        {status === "unknown" && (
                          <span className="text-sm font-medium text-muted-foreground">
                            Status unknown
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="text-xs space-y-1 text-muted-foreground">
                    {update.latestVersion && update.latestBuildTime && (
                      <p>
                        <span className="font-medium text-foreground">Live:</span>{" "}
                        {update.latestVersion} · {formatRelativeTime(update.latestBuildTime)}
                      </p>
                    )}
                    {latestCommit && (
                      <p className="flex items-start gap-1.5">
                        <GitCommit className="h-3 w-3 mt-0.5 shrink-0" />
                        <span className="min-w-0 flex-1">
                          <span className="font-medium text-foreground">main:</span>{" "}
                          <span className="font-mono">{latestCommit.sha}</span> ·{" "}
                          {formatRelativeTime(latestCommit.date)}
                          <br />
                          <span className="text-muted-foreground/80 italic">
                            {latestCommit.message}
                          </span>
                        </span>
                      </p>
                    )}
                    {status === "pending" && (
                      <p className="text-amber-700 dark:text-amber-400 pt-1 border-t border-amber-500/20">
                        Code is on <code className="text-xs">main</code> but not live yet.
                        Open Lovable and click <strong>Publish</strong>. A publish takes a
                        few minutes to show up here.
                      </p>
                    )}
                  </div>
                </div>
              );
            })()}

            {/*
              The way out when the check above is wrong: it can say "latest"
              while this device is still showing an old screen. This skips the
              check, removes the app's saved files from the device and loads
              everything again. The native confirm is deliberate (Gotcha #73):
              it cannot be tapped by accident, and a reload loses unsaved work.
            */}
            <div className="rounded-md border border-dashed p-3 space-y-2">
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                Still seeing an old version?
              </p>
              <p className="text-xs text-muted-foreground">
                This removes the app's saved files from this device and loads it again.
                Nothing in your account changes.
              </p>
              <Button
                variant="outline"
                size="sm"
                className="min-h-[40px] w-full whitespace-normal sm:w-auto"
                disabled={update.phase === "updating"}
                onClick={() => {
                  if (
                    window.confirm(
                      'This clears the saved copy of the app on this device and reloads it. Any unsaved work will be lost. Continue?'
                    )
                  ) {
                    void applyUpdate({ fromScratch: true });
                  }
                }}
              >
                <RefreshCw className="h-4 w-4 mr-2" />
                Clear saved files and reload
              </Button>
            </div>
          </CardContent>
        </Card>
        </section>

        <section id="security" className="scroll-mt-24">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center space-x-2">
              <Shield className="h-5 w-5" />
              <span>Security</span>
            </CardTitle>
            <CardDescription>Manage your account security settings</CardDescription>
          </CardHeader>
          <CardContent>
            <Button
              variant="outline"
              className="w-full"
              onClick={() => navigate('/change-password')}
            >
              Change Password
            </Button>
          </CardContent>
        </Card>
        </section>

        <div className="flex justify-end space-x-2">
          <Button
            variant="outline"
            onClick={handleCancel}
            disabled={!hasProfileChanges || loading}
          >
            Cancel
          </Button>
          <Button
            onClick={handleSaveProfile}
            disabled={!hasProfileChanges || loading}
          >
            Save Changes
          </Button>
        </div>
      </div>
    </MobilePageWrapper>
  );
};

export default Settings;