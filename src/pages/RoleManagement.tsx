import { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useRoles, AppRole } from '@/contexts/RoleContext';
import { supabase } from '@/integrations/supabase/client';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { toast } from 'sonner';
import { useConfirmDialog } from '@/components/ui/confirm-dialog';
import { Loader2, ShieldCheck, Users, UserPlus, KeyRound, Search, X, Trash2, Clock, Mail, Calendar, ChevronDown, Shield } from 'lucide-react';
import { PageHeader } from '@/components/ui/page-header';
import { MobilePageWrapper } from '@/components/ui/mobile-page-wrapper';
import { formatDistanceToNow, parseISO, format, differenceInMinutes } from 'date-fns';
import CreateUserModal from '@/components/CreateUserModal';
import ResetPasswordModal from '@/components/ResetPasswordModal';
import EditProfileModal from '@/components/EditProfileModal';
import { DeleteUserDialog } from '@/components/DeleteUserDialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, DropdownMenuSeparator } from '@/components/ui/dropdown-menu';
import { MoreVertical, UserCog } from 'lucide-react';
import { ActiveTimersTable } from '@/components/role-management/ActiveTimersTable';
import {
  useEmployeesAudit,
  useCreateLinkedPayee,
  useLinkExistingPayee,
  useDeactivatePayee,
  useReactivatePayee,
  useHardDeletePayee,
  useToggleMentionable,
  type EmployeeAuditRow,
} from '@/hooks/useEmployeesAudit';
import { AlertTriangle, CheckCircle2, Link2, Plus, Archive, UserX, UserCheck, RotateCcw, MessageSquare } from 'lucide-react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useIsMobile } from '@/hooks/use-mobile';
import { Collapsible, CollapsibleTrigger, CollapsibleContent } from '@/components/ui/collapsible';

interface Profile {
  id: string;
  email: string;
  full_name: string;
}

interface UserWithRoles extends Profile {
  roles: AppRole[];
  must_change_password?: boolean;
  last_sign_in_at?: string | null;
  last_active_at?: string | null;
  confirmed_at?: string | null;
  has_password?: boolean;
  is_active?: boolean;
  deactivated_at?: string | null;
}

export default function RoleManagement() {
  const { isAdmin, loading: rolesLoading } = useRoles();
  const navigate = useNavigate();
  const isMobile = useIsMobile();
  const [users, setUsers] = useState<UserWithRoles[]>([]);
  const [loading, setLoading] = useState(true);
  const [createUserOpen, setCreateUserOpen] = useState(false);
  const [resetPasswordOpen, setResetPasswordOpen] = useState(false);
  const [editProfileOpen, setEditProfileOpen] = useState(false);
  const [deleteUserOpen, setDeleteUserOpen] = useState(false);
  const [selectedUser, setSelectedUser] = useState<UserWithRoles | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedUserIds, setSelectedUserIds] = useState<Set<string>>(new Set());
  const [bulkRoleOpen, setBulkRoleOpen] = useState(false);
  const [activeFilter, setActiveFilter] = useState<'all' | 'active' | 'inactive'>('active');
  const [expandedCards, setExpandedCards] = useState<Set<string>>(new Set());
  const [deactivateUserTarget, setDeactivateUserTarget] = useState<UserWithRoles | null>(null);
  const [deactivatingUser, setDeactivatingUser] = useState(false);
  const [reactivateUserTarget, setReactivateUserTarget] = useState<UserWithRoles | null>(null);
  const [reactivatingUser, setReactivatingUser] = useState(false);

  // Employee record (payee) data — keyed by user_id so each row in the Users table
  // can show its own payee status + actions without a separate section.
  const { data: auditRows } = useEmployeesAudit();
  const auditByUserId = useMemo(() => {
    const map = new Map<string, EmployeeAuditRow>();
    (auditRows ?? []).forEach((r) => map.set(r.user_id, r));
    return map;
  }, [auditRows]);
  const createLinkedPayee = useCreateLinkedPayee();
  const linkExistingPayee = useLinkExistingPayee();
  const deactivatePayee = useDeactivatePayee();
  const reactivatePayee = useReactivatePayee();
  const hardDeletePayee = useHardDeletePayee();
  const toggleMentionable = useToggleMentionable();
  const [payeeRetireTarget, setPayeeRetireTarget] = useState<EmployeeAuditRow | null>(null);
  const [payeeDeleteTarget, setPayeeDeleteTarget] = useState<EmployeeAuditRow | null>(null);

  useEffect(() => {
    if (!rolesLoading && !isAdmin) {
      toast.error("Access Denied", { description: 'Only administrators can manage user roles' });
      navigate('/');
    }
  }, [isAdmin, rolesLoading, navigate]);

  const loadUsers = useCallback(async () => {
    // A reload after a role change keeps the table (and any open dialog — the
    // "copy the temporary password" screen lives in one) on screen. The flag
    // starts true, so the skeleton still shows on first load (Gotcha #84).
    try {
      // Get all user auth status using secure RPC function
      const { data: profiles, error: profilesError } = await supabase
        .rpc('get_user_auth_status');

      if (profilesError) throw profilesError;

      // Get all user roles
      const { data: userRoles, error: rolesError } = await supabase
        .from('user_roles')
        .select('user_id, role');

      if (rolesError) throw rolesError;

      // Combine profiles with their roles
      const usersWithRoles: UserWithRoles[] = (profiles || []).map(profile => ({
        ...profile,
        roles: (userRoles || [])
          .filter(ur => ur.user_id === profile.id)
          .map(ur => ur.role as AppRole),
      }));

      setUsers(usersWithRoles);
    } catch (error) {
      console.error('Error loading users:', error);
      toast.error('Failed to load users');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isAdmin) {
      loadUsers();
    }
  }, [isAdmin, loadUsers]);

  const openResetPassword = (user: UserWithRoles) => {
    setSelectedUser(user);
    setResetPasswordOpen(true);
  };

  const openEditProfile = (user: UserWithRoles) => {
    setSelectedUser(user);
    setEditProfileOpen(true);
  };

  const openDeleteUser = (user: UserWithRoles) => {
    setSelectedUser(user);
    setDeleteUserOpen(true);
  };

  const addRole = async (userId: string, role: AppRole) => {
    try {
      const { error } = await supabase
        .from('user_roles')
        .insert({ user_id: userId, role });

      if (error) throw error;

      toast.success("Role Added", { description: `Successfully assigned ${role} role` });
      
      await loadUsers();
    } catch (error: any) {
      console.error('Error adding role:', error);
      toast.error(error.message || 'Failed to add role');
    }
  };

  const { confirm: confirmAction, dialog: confirmDialog } = useConfirmDialog();

  // The × on a role badge used to remove the role on one tap.
  const confirmAndRemoveRole = async (user: { id: string; full_name?: string | null; email?: string | null }, role: AppRole) => {
    const roleName = role.replace('_', ' ');
    const ok = await confirmAction({
      title: `Remove the ${roleName} role?`,
      description: `${user.full_name || user.email || 'This user'} will lose ${roleName} access the next time they open the app.`,
      confirmLabel: 'Remove role',
      destructive: true,
    });
    if (ok) await removeRole(user.id, role);
  };

  const removeRole = async (userId: string, role: AppRole) => {
    try {
      const { error } = await supabase
        .from('user_roles')
        .delete()
        .eq('user_id', userId)
        .eq('role', role);

      if (error) throw error;

      toast.success("Role Removed", { description: `Successfully removed ${role} role` });
      
      await loadUsers();
    } catch (error: any) {
      console.error('Error removing role:', error);
      toast.error(error.message || 'Failed to remove role');
    }
  };

  const bulkAddRole = async (role: AppRole) => {
    const userIds = Array.from(selectedUserIds);
    if (userIds.length === 0) return;

    try {
      const inserts = userIds.map(userId => ({ user_id: userId, role }));
      const { error } = await supabase
        .from('user_roles')
        .insert(inserts);

      if (error) throw error;

      toast.success("Roles Added", { description: `Successfully assigned ${role} to ${userIds.length} user(s)` });
      
      setSelectedUserIds(new Set());
      await loadUsers();
    } catch (error: any) {
      console.error('Error adding roles:', error);
      toast.error(error.message || 'Failed to add roles');
    }
  };

  const toggleUserSelection = (userId: string) => {
    const newSelection = new Set(selectedUserIds);
    if (newSelection.has(userId)) {
      newSelection.delete(userId);
    } else {
      newSelection.add(userId);
    }
    setSelectedUserIds(newSelection);
  };

  const toggleSelectAll = () => {
    if (selectedUserIds.size === filteredUsers.length) {
      setSelectedUserIds(new Set());
    } else {
      setSelectedUserIds(new Set(filteredUsers.map(u => u.id)));
    }
  };

  const toggleCard = (userId: string) => {
    setExpandedCards(prev => {
      const next = new Set(prev);
      if (next.has(userId)) {
        next.delete(userId);
      } else {
        next.add(userId);
      }
      return next;
    });
  };

  // Helper function to determine password status
  const getPasswordStatus = (user: UserWithRoles): {
    label: string;
    variant: 'default' | 'secondary' | 'destructive' | 'outline';
    className?: string;
  } => {
    if (!user.has_password) {
      return { label: 'No Password', variant: 'destructive' };
    }
    if (!user.confirmed_at) {
      return { label: 'Not Confirmed', variant: 'outline', className: 'border-warning text-warning-fg' };
    }
    if (user.must_change_password) {
      return { label: 'Must Change', variant: 'outline', className: 'border-primary text-primary' };
    }
    return { label: 'Active', variant: 'secondary' };
  };

  // Helper function to format last sign-in
  const formatLastSignIn = (lastSignIn: string | null | undefined): string => {
    if (!lastSignIn) return 'Never';
    try {
      return formatDistanceToNow(parseISO(lastSignIn), { addSuffix: true });
    } catch {
      return 'Invalid date';
    }
  };

  // Helper function to format full timestamp for tooltip
  const formatFullTimestamp = (timestamp: string | null | undefined): string => {
    if (!timestamp) return 'Never signed in';
    try {
      return format(parseISO(timestamp), 'MMM dd, yyyy h:mm a');
    } catch {
      return 'Invalid date';
    }
  };

  // Helper function to format last active with color coding
  const formatLastActive = (lastActive: string | null | undefined, lastSignIn: string | null | undefined): { text: string; color: string; tooltip: string } => {
    if (!lastActive) {
      return { 
        text: 'Never active', 
        color: 'text-muted-foreground',
        tooltip: 'User has never been active in the application'
      };
    }
    
    try {
      const activeDate = parseISO(lastActive);
      const signInDate = lastSignIn ? parseISO(lastSignIn) : null;
      const now = new Date();
      
      const diffMinutes = differenceInMinutes(now, activeDate);
      
      if (diffMinutes < 5) {
        return { text: 'Active now', color: 'text-success', tooltip: formatFullTimestamp(lastActive) };
      } else if (diffMinutes < 60) {
        return { text: `${diffMinutes}m ago`, color: 'text-success', tooltip: formatFullTimestamp(lastActive) };
      } else if (diffMinutes < 1440) {
        const hours = Math.floor(diffMinutes / 60);
        return { text: `${hours}h ago`, color: 'text-info', tooltip: formatFullTimestamp(lastActive) };
      } else {
        const days = Math.floor(diffMinutes / 1440);
        return { 
          text: `${days}d ago`, 
          color: days > 7 ? 'text-destructive' : 'text-warning',
          tooltip: formatFullTimestamp(lastActive)
        };
      }
    } catch {
      return { text: 'Invalid date', color: 'text-muted-foreground', tooltip: 'Invalid date' };
    }
  };

  // Filter users based on search and active status
  const filteredUsers = users.filter(user => {
    const matchesSearch = user.full_name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      user.email.toLowerCase().includes(searchQuery.toLowerCase());
    
    if (activeFilter === 'active') {
      return matchesSearch && user.is_active !== false;
    } else if (activeFilter === 'inactive') {
      return matchesSearch && user.is_active === false;
    }
    return matchesSearch;
  });

  const renderSkeletonLoader = () => (
    <Card>
      <CardHeader className="pb-3">
        <Skeleton className="h-5 w-40 mb-2" />
        <Skeleton className="h-3 w-full" />
      </CardHeader>
      <CardContent className="p-0">
        <div className="border-t">
          {[1, 2, 3, 4, 5].map(i => (
            <div key={i} className="px-3 py-2 border-b">
              <Skeleton className="h-4 w-48 mb-2" />
              <Skeleton className="h-3 w-64 mb-2" />
              <Skeleton className="h-5 w-32" />
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );

  // Helper: one-line summary + inline actions describing the user's employee (payee) state.
  // Compact on purpose — details live in the dialog confirms. See Architectural Rule 11.
  const renderEmployeeRecord = (user: UserWithRoles) => {
    const audit = auditByUserId.get(user.id);
    const isFieldWorker = user.roles.includes('field_worker');
    const busy = createLinkedPayee.isPending || linkExistingPayee.isPending
      || deactivatePayee.isPending || reactivatePayee.isPending;

    if (!audit) {
      // User has no role → not in the audit set. Usually won't render if filtered, but be safe.
      return <span className="text-xs text-muted-foreground">—</span>;
    }

    switch (audit.linkage_status) {
      case 'OK':
        return (
          <div className="flex items-center gap-2 text-xs">
            <Badge variant="secondary" className="h-5 px-1.5 text-[10px] gap-1">
              <CheckCircle2 className="h-3 w-3 text-success" /> Enabled
            </Badge>
            {audit.provides_labor === true && (
              <span className="text-[10px] text-muted-foreground">logs time</span>
            )}
          </div>
        );
      case 'NO_PAYEE':
        if (isFieldWorker) {
          // Field worker → MUST pick W2 vs Subcontractor up-front. The DB trigger
          // routes their time entries to category='labor_internal' (W2) or
          // category='subcontractors' (sub, with amount=0) based on the linked
          // payee's shape. Picking the wrong one silently miscategorizes their
          // labor cost. Dropdown matches CreateUserModal's Worker Type prompt.
          return (
            <div className="flex items-center gap-2">
              <Badge variant="destructive" className="h-5 px-1.5 text-[10px] gap-1">
                <AlertTriangle className="h-3 w-3" /> Required
              </Badge>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-6 text-[11px] px-2"
                    disabled={busy}
                  >
                    <Plus className="h-3 w-3 mr-1" />
                    Enable
                    <ChevronDown className="h-3 w-3 ml-1" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-72">
                  <DropdownMenuItem
                    className="flex flex-col items-start gap-0.5 py-2 cursor-pointer"
                    onClick={() => createLinkedPayee.mutate({ row: audit, workerType: 'internal' })}
                  >
                    <span className="text-xs font-medium">Internal Employee (W2)</span>
                    <span className="text-[10px] text-muted-foreground">
                      Clocked time × rate flows into the project as labor cost.
                    </span>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    className="flex flex-col items-start gap-0.5 py-2 cursor-pointer"
                    onClick={() => createLinkedPayee.mutate({ row: audit, workerType: 'subcontractor' })}
                  >
                    <span className="text-xs font-medium">Subcontractor with hourly time tracking</span>
                    <span className="text-[10px] text-muted-foreground">
                      Time captured for visibility only — actual cost flows through normal vendor bills.
                    </span>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          );
        }
        // Admin/manager — no Worker Type prompt; defaults to internal.
        // (Their use case is rare: project ownership or expense allocation. They
        // never log labor through the time tracker, so the W2/sub distinction
        // doesn't affect them.)
        return (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <span>Not enabled</span>
            <span className="text-[10px]">(optional)</span>
            <Button
              size="sm"
              variant="ghost"
              className="h-6 text-[11px] px-2 text-muted-foreground"
              disabled={busy}
              onClick={() => createLinkedPayee.mutate({ row: audit, workerType: 'internal' })}
              title="Only needed if they'll own a project or be billed an expense"
            >
              Enable
            </Button>
          </div>
        );
      case 'PAYEE_NOT_LINKED':
        return (
          <div className="flex items-center gap-2">
            <Badge variant="destructive" className="h-5 px-1.5 text-[10px] gap-1" title={`An employee record named "${audit.payee_name ?? ''}" exists with this email but isn't attached to this user`}>
              <AlertTriangle className="h-3 w-3" /> Unattached
            </Badge>
            <Button
              size="sm"
              variant="outline"
              className="h-6 text-[11px] px-2"
              disabled={busy}
              onClick={() => linkExistingPayee.mutate(audit)}
              title={`Attach the existing "${audit.payee_name ?? ''}" record to this user`}
            >
              <Link2 className="h-3 w-3 mr-1" />
              Attach
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="h-6 text-[11px] px-2 text-muted-foreground"
              disabled={busy}
              onClick={() => setPayeeRetireTarget(audit)}
              title="Retire the existing record (keeps history, marks inactive)"
            >
              Retire
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="h-6 text-[11px] px-2 text-destructive hover:text-destructive"
              disabled={busy || hardDeletePayee.isPending}
              onClick={() => setPayeeDeleteTarget(audit)}
              title="Delete permanently — only succeeds if nothing in the system references this record"
            >
              Delete
            </Button>
          </div>
        );
      case 'PAYEE_INACTIVE':
        return (
          <div className="flex items-center gap-2">
            <Badge variant="outline" className="h-5 px-1.5 text-[10px]">
              Retired
            </Badge>
            <Button
              size="sm"
              variant="outline"
              className="h-6 text-[11px] px-2"
              disabled={busy || !audit.payee_id}
              onClick={() => audit.payee_id && reactivatePayee.mutate(audit.payee_id)}
            >
              <RotateCcw className="h-3 w-3 mr-1" />
              Restore
            </Button>
          </div>
        );
      default:
        return <span className="text-xs text-muted-foreground">—</span>;
    }
  };

  const handleDeactivateUser = async (target: UserWithRoles) => {
    setDeactivatingUser(true);
    try {
      const { data, error } = await supabase.functions.invoke('admin-disable-user', {
        body: { userId: target.id },
      });
      if (error) throw error;
      if (data && data.success === false) {
        throw new Error(data.error || 'Failed to deactivate user');
      }
      toast.success(`${target.full_name || target.email} deactivated`);
      setDeactivateUserTarget(null);
      await loadUsers();
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Unknown error';
      toast.error(`Failed to deactivate: ${msg}`);
    } finally {
      setDeactivatingUser(false);
    }
  };

  const handleReactivateUser = async (target: UserWithRoles) => {
    setReactivatingUser(true);
    try {
      const { data, error } = await supabase.functions.invoke('admin-enable-user', {
        body: { userId: target.id },
      });
      if (error) throw error;
      if (data && data.success === false) {
        throw new Error(data.error || 'Failed to reactivate user');
      }
      toast.success(`${target.full_name || target.email} reactivated`);
      setReactivateUserTarget(null);
      await loadUsers();
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Unknown error';
      toast.error(`Failed to reactivate: ${msg}`);
    } finally {
      setReactivatingUser(false);
    }
  };

  if (rolesLoading || loading) {
    return (
      <div className="w-full overflow-x-hidden px-2 sm:px-3 py-2 sm:py-4 max-w-7xl mx-auto">
        <div className="mb-4">
          <Skeleton className="h-6 w-48 mb-2" />
          <Skeleton className="h-3 w-96" />
        </div>
        {renderSkeletonLoader()}
      </div>
    );
  }

  if (!isAdmin) {
    return null;
  }

  return (
    <MobilePageWrapper>
      <PageHeader
        icon={Shield}
        title="Role Management"
        description="Manage user roles and permissions"
        actions={
          <Button
            onClick={() => setCreateUserOpen(true)}
            size="sm"
            className="h-8"
          >
            <UserPlus className="h-4 w-4 mr-2" />
            Create User
          </Button>
        }
        mobileActions={[
          {
            label: "Create User",
            icon: UserPlus,
            onClick: () => setCreateUserOpen(true),
          },
        ]}
      />

      {/* Search and Bulk Actions Bar */}
      <div className="mb-3 flex items-center gap-1.5 sm:gap-2 flex-wrap">
        <div className="relative flex-1 max-w-md">
          <Input
            id="user-search"
            type="text"
            placeholder="Search users by name or email..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="h-8 pl-3 pr-8 text-xs"
          />
          {searchQuery && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setSearchQuery('')}
              className="absolute right-1 top-1/2 -translate-y-1/2 h-6 w-6 p-0"
            >
              <X className="h-3 w-3" />
            </Button>
          )}
        </div>
        
        <Select value={activeFilter} onValueChange={(v) => setActiveFilter(v as typeof activeFilter)}>
          <SelectTrigger className="h-8 w-[110px] text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="active" className="text-xs">Active Only</SelectItem>
            <SelectItem value="inactive" className="text-xs">Inactive Only</SelectItem>
            <SelectItem value="all" className="text-xs">All Users</SelectItem>
          </SelectContent>
        </Select>
        
        {selectedUserIds.size > 0 && (
          <div className="flex items-center gap-2 animate-fade-in">
            <Badge variant="secondary" className="h-7 px-2 text-xs">
              {selectedUserIds.size} selected
            </Badge>
            <Select onValueChange={(value) => bulkAddRole(value as AppRole)}>
              <SelectTrigger className="h-7 w-[140px] text-xs">
                <span>Bulk Add Role</span>
              </SelectTrigger>
              <SelectContent>
                {(['admin', 'manager', 'field_worker'] as AppRole[]).map(role => (
                  <SelectItem key={role} value={role} className="text-xs">
                    {role.replace('_', ' ').replace(/\b\w/g, l => l.toUpperCase())}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setSelectedUserIds(new Set())}
              className="h-7 text-xs"
            >
              Clear
            </Button>
          </div>
        )}
      </div>

      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Users className="h-4 w-4" />
                Users & Roles
                <Badge variant="outline" className="h-5 px-1.5 text-[10px] font-normal">
                  {filteredUsers.length} {filteredUsers.length === 1 ? 'user' : 'users'}
                </Badge>
              </CardTitle>
              <CardDescription className="text-xs">
                Admin: full access | Manager: projects & financials | Field Worker: assigned projects only
              </CardDescription>
            </div>
            {filteredUsers.length > 0 && (
              <div className="flex items-center gap-2">
                <Checkbox
                  checked={selectedUserIds.size === filteredUsers.length}
                  onCheckedChange={toggleSelectAll}
                  className="h-4 w-4"
                />
                <span className="text-xs text-muted-foreground">Select all</span>
              </div>
            )}
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {filteredUsers.length === 0 ? (
            <div className="px-3 py-8 text-center">
              <Users className="h-8 w-8 mx-auto mb-2 text-muted-foreground opacity-50" />
              <p className="text-sm font-medium text-muted-foreground">
                {searchQuery ? 'No users found' : 'No users yet'}
              </p>
              <p className="text-xs text-muted-foreground mt-1">
                {searchQuery ? 'Try a different search term' : 'Create your first user to get started'}
              </p>
            </div>
          ) : (
            <>
              {/* Mobile Card View */}
              {isMobile ? (
                <div className="space-y-3">
                  {filteredUsers.map((user) => {
                    const passwordStatus = getPasswordStatus(user);
                    const isInactive = user.is_active === false;
                    const isExpanded = expandedCards.has(user.id);
                    
                    return (
                      <Card 
                        key={user.id} 
                        className={`${isInactive ? 'opacity-60' : ''}`}
                      >
                        <Collapsible open={isExpanded} onOpenChange={() => toggleCard(user.id)}>
                          {/* Collapsed Header */}
                          <CardHeader className="p-3 bg-gradient-to-r from-primary/5 to-transparent">
                            <div className="flex items-start gap-3">
                              <Checkbox
                                checked={selectedUserIds.has(user.id)}
                                onCheckedChange={() => toggleUserSelection(user.id)}
                                className="mt-0.5"
                                onClick={(e) => e.stopPropagation()}
                              />
                              <div className="flex-1 min-w-0 space-y-0.5">
                                <div className="flex items-center justify-between gap-2">
                                  <CardTitle className="text-sm font-medium truncate">
                                    {user.full_name || 'No name'}
                                  </CardTitle>
                                  <div className="flex items-center gap-1 shrink-0">
                                    {isInactive && (
                                      <Badge variant="outline" className="h-4 px-1.5 text-[10px] border-warning text-warning-fg bg-warning-bg/50">
                                        Inactive
                                      </Badge>
                                    )}
                                    <Badge 
                                      variant={passwordStatus.variant} 
                                      className={`h-4 px-1.5 text-[10px] ${passwordStatus.className || ''}`}
                                    >
                                      {passwordStatus.label}
                                    </Badge>
                                  </div>
                                </div>
                                <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                                  <Mail className="h-3 w-3 shrink-0" />
                                  <span className="truncate">{user.email}</span>
                                </div>
                              </div>
                            </div>
                          </CardHeader>

                          {/* Collapsible Trigger */}
                          <CollapsibleTrigger asChild>
                            <Button
                              variant="ghost"
                              className="w-full justify-between px-3 py-2 h-auto hover:bg-muted/50 border-t"
                            >
                              <div className="flex items-center gap-2 flex-wrap">
                                {user.roles.length === 0 ? (
                                  <span className="text-xs text-muted-foreground">No roles assigned</span>
                                ) : (
                                  <div className="flex flex-wrap gap-1">
                                    {user.roles.map((role) => (
                                      <Badge key={role} variant="secondary" className="h-5 px-1.5 text-[10px]">
                                        {role.replace('_', ' ')}
                                      </Badge>
                                    ))}
                                  </div>
                                )}
                                {/* Employee record status chip */}
                                {(() => {
                                  const audit = auditByUserId.get(user.id);
                                  if (!audit) return null;
                                  if (audit.linkage_status === 'OK') {
                                    return (
                                      <Badge variant="secondary" className="h-5 px-1.5 text-[10px] gap-1">
                                        <CheckCircle2 className="h-3 w-3 text-success" /> Employee
                                      </Badge>
                                    );
                                  }
                                  if (audit.linkage_status === 'NO_PAYEE' && user.roles.includes('field_worker')) {
                                    return (
                                      <Badge variant="destructive" className="h-5 px-1.5 text-[10px] gap-1">
                                        <AlertTriangle className="h-3 w-3" /> Required
                                      </Badge>
                                    );
                                  }
                                  if (audit.linkage_status === 'PAYEE_NOT_LINKED') {
                                    return (
                                      <Badge variant="destructive" className="h-5 px-1.5 text-[10px] gap-1">
                                        <AlertTriangle className="h-3 w-3" /> Unattached
                                      </Badge>
                                    );
                                  }
                                  if (audit.linkage_status === 'PAYEE_INACTIVE') {
                                    return (
                                      <Badge variant="outline" className="h-5 px-1.5 text-[10px]">
                                        Retired
                                      </Badge>
                                    );
                                  }
                                  return null;
                                })()}
                              </div>
                              <ChevronDown className={`h-4 w-4 transition-transform shrink-0 ${isExpanded ? 'rotate-180' : ''}`} />
                            </Button>
                          </CollapsibleTrigger>

                          {/* Expanded Content */}
                          <CollapsibleContent>
                            <CardContent className="p-3 space-y-3 pt-2" onClick={(e) => e.stopPropagation()}>
                              {/* Role Management */}
                              <div className="space-y-2">
                                <div className="text-xs font-medium text-muted-foreground">Assigned Roles</div>
                                <div className="flex flex-wrap gap-1.5">
                                  {user.roles.length === 0 ? (
                                    <Badge variant="outline" className="h-6 px-2 text-xs text-muted-foreground">
                                      No roles
                                    </Badge>
                                  ) : (
                                    user.roles.map((role) => (
                                      <Badge key={role} variant="secondary" className="h-6 px-2 text-xs gap-1.5">
                                        {role.replace('_', ' ')}
                                        <button
                                          onClick={() => confirmAndRemoveRole(user, role)}
                                          className="ml-0.5 hover:text-destructive font-bold"
                                        >
                                          ×
                                        </button>
                                      </Badge>
                                    ))
                                  )}
                                </div>
                              </div>

                              {/* Messages — clickable toggle (requires a role) */}
                              <div className="space-y-2 pt-2 border-t">
                                <div className="text-xs font-medium text-muted-foreground">Messages</div>
                                {user.roles.length === 0 ? (
                                  <span className="text-xs text-muted-foreground">Off — user has no role</span>
                                ) : (() => {
                                  const audit = auditByUserId.get(user.id);
                                  const mentionOn = audit?.can_be_mentioned ?? true;
                                  return (
                                    <div className="flex flex-col gap-1">
                                      <Button
                                        type="button"
                                        variant={mentionOn ? 'secondary' : 'outline'}
                                        size="sm"
                                        className="h-5 px-1.5 text-[10px] gap-1 w-fit"
                                        disabled={toggleMentionable.isPending || !audit}
                                        onClick={() =>
                                          toggleMentionable.mutate({ userId: user.id, canBeMentioned: !mentionOn })
                                        }
                                      >
                                        <MessageSquare className={`h-3 w-3 ${mentionOn ? 'text-info' : 'text-muted-foreground'}`} />
                                        {mentionOn ? 'On · can be @mentioned' : 'Off · hidden from @mentions'}
                                      </Button>
                                      <span className="text-[10px] text-muted-foreground">
                                        {mentionOn
                                          ? 'Tap the chip to exclude them from @mentions'
                                          : 'Tap the chip to include them in @mentions'}
                                      </span>
                                    </div>
                                  );
                                })()}
                              </div>

                              {/* Expense & time setup (payee linkage) */}
                              <div className="space-y-2 pt-2 border-t">
                                <div className="text-xs font-medium text-muted-foreground">Expense & time setup</div>
                                {renderEmployeeRecord(user)}
                              </div>

                              {/* Account Info */}
                              <div className="space-y-2 text-xs pt-2 border-t">
                                <div className="grid grid-cols-2 gap-3">
                                  <div>
                                    <div className="text-muted-foreground text-[10px] mb-0.5">Last Sign-In</div>
                                    <div className="font-medium">{formatLastSignIn(user.last_sign_in_at)}</div>
                                  </div>
                                  <div>
                                    <div className="text-muted-foreground text-[10px] mb-0.5">Last Active</div>
                                    <div className={`font-medium ${formatLastActive(user.last_active_at, user.last_sign_in_at).color}`}>
                                      {formatLastActive(user.last_active_at, user.last_sign_in_at).text}
                                    </div>
                                  </div>
                                </div>
                                <div>
                                  <div className="text-muted-foreground text-[10px] mb-0.5">Account Status</div>
                                  <Badge 
                                    variant={passwordStatus.variant} 
                                    className={`h-5 px-1.5 text-[10px] ${passwordStatus.className || ''}`}
                                  >
                                    {passwordStatus.label}
                                  </Badge>
                                </div>
                              </div>

                              {/* Actions */}
                              <div className="flex gap-2 pt-2 border-t">
                                <Select onValueChange={(value) => addRole(user.id, value as AppRole)}>
                                  <SelectTrigger className="h-8 flex-1 text-xs">
                                    <div className="flex items-center gap-1.5">
                                      <UserPlus className="h-3 w-3" />
                                      <span>Add Role</span>
                                    </div>
                                  </SelectTrigger>
                                  <SelectContent>
                                    {(['admin', 'manager', 'field_worker'] as AppRole[])
                                      .filter(role => !user.roles.includes(role))
                                      .map(role => (
                                        <SelectItem key={role} value={role} className="text-xs">
                                          {role.replace('_', ' ').replace(/\b\w/g, l => l.toUpperCase())}
                                        </SelectItem>
                                      ))}
                                  </SelectContent>
                                </Select>

                                <DropdownMenu>
                                  <DropdownMenuTrigger asChild>
                                    <Button variant="outline" size="sm" className="h-8 w-8 p-0 shrink-0">
                                      <MoreVertical className="h-4 w-4" />
                                    </Button>
                                  </DropdownMenuTrigger>
                                  <DropdownMenuContent align="end" className="w-52">
                                    <DropdownMenuItem onClick={() => openEditProfile(user)} className="text-xs">
                                      <UserCog className="h-3 w-3 mr-2" />
                                      Edit Profile
                                    </DropdownMenuItem>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem onClick={() => openResetPassword(user)} className="text-xs">
                                      <KeyRound className="h-3 w-3 mr-2" />
                                      Reset Password
                                    </DropdownMenuItem>
                                    <DropdownMenuSeparator />
                                    {user.is_active !== false ? (
                                      <DropdownMenuItem
                                        onClick={() => setDeactivateUserTarget(user)}
                                        className="text-xs text-amber-700 focus:text-amber-700"
                                      >
                                        <UserX className="h-3 w-3 mr-2" />
                                        Deactivate User
                                      </DropdownMenuItem>
                                    ) : (
                                      <DropdownMenuItem
                                        onClick={() => setReactivateUserTarget(user)}
                                        className="text-xs text-emerald-700 focus:text-emerald-700"
                                      >
                                        <UserCheck className="h-3 w-3 mr-2" />
                                        Reactivate User
                                      </DropdownMenuItem>
                                    )}
                                    <DropdownMenuItem
                                      onClick={() => openDeleteUser(user)}
                                      className="text-xs text-destructive focus:text-destructive"
                                    >
                                      <Trash2 className="h-3 w-3 mr-2" />
                                      Delete User
                                    </DropdownMenuItem>
                                  </DropdownMenuContent>
                                </DropdownMenu>
                              </div>
                            </CardContent>
                          </CollapsibleContent>
                        </Collapsible>
                      </Card>
                    );
                  })}
                </div>
              ) : (
                /* Desktop Table View */
                <div className="border-t overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-12">
                          <Checkbox
                            checked={selectedUserIds.size === filteredUsers.length && filteredUsers.length > 0}
                            onCheckedChange={toggleSelectAll}
                          />
                        </TableHead>
                        <TableHead>User</TableHead>
                        <TableHead>Roles</TableHead>
                        <TableHead>Messages</TableHead>
                        <TableHead>Expense &amp; time setup</TableHead>
                        <TableHead>Password Status</TableHead>
                        <TableHead>Last Sign-In</TableHead>
                        <TableHead>Last Active</TableHead>
                        <TableHead className="text-right">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredUsers.map((user) => {
                        const passwordStatus = getPasswordStatus(user);
                        const isInactive = user.is_active === false;
                        return (
                          <TableRow key={user.id} className={isInactive ? 'opacity-60 bg-muted/20' : ''}>
                            {/* Checkbox Column */}
                            <TableCell>
                              <Checkbox
                                checked={selectedUserIds.has(user.id)}
                                onCheckedChange={() => toggleUserSelection(user.id)}
                              />
                            </TableCell>

                            {/* User Column */}
                            <TableCell>
                              <div className="flex flex-col">
                                <div className="flex items-center gap-2">
                                  <span className="font-medium text-sm">{user.full_name || 'No name'}</span>
                                  {isInactive && (
                                    <Badge variant="outline" className="h-4 px-1 text-[10px] border-warning text-warning-fg bg-warning-bg/50">
                                      Inactive
                                    </Badge>
                                  )}
                                </div>
                                <span className="text-xs text-muted-foreground">{user.email}</span>
                              </div>
                            </TableCell>

                            {/* Roles Column */}
                            <TableCell>
                              <div className="flex flex-wrap gap-1">
                                {user.roles.length === 0 ? (
                                  <span className="text-xs text-muted-foreground">No roles</span>
                                ) : (
                                  user.roles.map((role) => (
                                    <Badge key={role} variant="secondary" className="h-5 px-1.5 text-[10px] gap-1">
                                      {role.replace('_', ' ')}
                                      <button
                                        onClick={() => confirmAndRemoveRole(user, role)}
                                        className="ml-0.5 hover:text-destructive font-bold"
                                      >
                                        ×
                                      </button>
                                    </Badge>
                                  ))
                                )}
                              </div>
                            </TableCell>

                            {/* Messages — clickable toggle (requires a role) */}
                            <TableCell>
                              {user.roles.length === 0 ? (
                                <span className="text-xs text-muted-foreground" title="User has no role — cannot be @mentioned">—</span>
                              ) : (() => {
                                const audit = auditByUserId.get(user.id);
                                const mentionOn = audit?.can_be_mentioned ?? true;
                                return (
                                  <Button
                                    type="button"
                                    variant={mentionOn ? 'secondary' : 'outline'}
                                    size="sm"
                                    className="h-5 px-1.5 text-[10px] gap-1"
                                    disabled={toggleMentionable.isPending || !audit}
                                    onClick={() =>
                                      toggleMentionable.mutate({ userId: user.id, canBeMentioned: !mentionOn })
                                    }
                                    title={
                                      mentionOn
                                        ? 'Click to exclude this user from @mentions (they can still log in)'
                                        : 'Click to include this user in @mentions'
                                    }
                                  >
                                    <MessageSquare className={`h-3 w-3 ${mentionOn ? 'text-info' : 'text-muted-foreground'}`} />
                                    {mentionOn ? 'On' : 'Off'}
                                  </Button>
                                );
                              })()}
                            </TableCell>

                            {/* Employee Record Column */}
                            <TableCell>{renderEmployeeRecord(user)}</TableCell>

                            {/* Password Status Column */}
                            <TableCell>
                              <Badge variant={passwordStatus.variant} className={passwordStatus.className}>
                                {passwordStatus.label}
                              </Badge>
                            </TableCell>

                            {/* Last Sign-In Column */}
                            <TableCell>
                              {user.last_sign_in_at ? (
                                <TooltipProvider>
                                  <Tooltip>
                                    <TooltipTrigger asChild>
                                      <span className="text-xs cursor-help">
                                        {formatLastSignIn(user.last_sign_in_at)}
                                      </span>
                                    </TooltipTrigger>
                                    <TooltipContent>
                                      {formatFullTimestamp(user.last_sign_in_at)}
                                    </TooltipContent>
                                  </Tooltip>
                                </TooltipProvider>
                              ) : (
                                <span className="text-xs text-muted-foreground">Never</span>
                              )}
                            </TableCell>

                            {/* Last Active Column */}
                            <TableCell>
                              <TooltipProvider>
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <span className={`text-xs cursor-help ${formatLastActive(user.last_active_at, user.last_sign_in_at).color}`}>
                                      {formatLastActive(user.last_active_at, user.last_sign_in_at).text}
                                    </span>
                                  </TooltipTrigger>
                                  <TooltipContent>
                                    <div className="space-y-1">
                                      <div>Last Active: {formatFullTimestamp(user.last_active_at)}</div>
                                      <div>Last Sign-In: {formatFullTimestamp(user.last_sign_in_at)}</div>
                                    </div>
                                  </TooltipContent>
                                </Tooltip>
                              </TooltipProvider>
                            </TableCell>

                            {/* Actions Column */}
                            <TableCell className="text-right">
                              <div className="flex items-center justify-end gap-1.5">
                                <Select onValueChange={(value) => addRole(user.id, value as AppRole)}>
                                  <SelectTrigger className="h-7 w-[100px] sm:w-[120px] text-xs">
                                    <div className="flex items-center gap-1.5">
                                      <UserPlus className="h-3 w-3" />
                                      <span>Add Role</span>
                                    </div>
                                  </SelectTrigger>
                                  <SelectContent>
                                    {(['admin', 'manager', 'field_worker'] as AppRole[])
                                      .filter(role => !user.roles.includes(role))
                                      .map(role => (
                                        <SelectItem key={role} value={role} className="text-xs">
                                          {role.replace('_', ' ').replace(/\b\w/g, l => l.toUpperCase())}
                                        </SelectItem>
                                      ))}
                                  </SelectContent>
                                </Select>

                                <DropdownMenu>
                                  <DropdownMenuTrigger asChild>
                                    <Button variant="ghost" size="sm" className="h-7 w-7 p-0">
                                      <MoreVertical className="h-3.5 w-3.5" />
                                    </Button>
                                  </DropdownMenuTrigger>
                                  <DropdownMenuContent align="end" className="w-52">
                                    <DropdownMenuItem onClick={() => openEditProfile(user)} className="text-xs">
                                      <UserCog className="h-3 w-3 mr-2" />
                                      Edit Profile
                                    </DropdownMenuItem>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem onClick={() => openResetPassword(user)} className="text-xs">
                                      <KeyRound className="h-3 w-3 mr-2" />
                                      Reset Password
                                    </DropdownMenuItem>
                                    <DropdownMenuSeparator />
                                    {user.is_active !== false ? (
                                      <DropdownMenuItem
                                        onClick={() => setDeactivateUserTarget(user)}
                                        className="text-xs text-amber-700 focus:text-amber-700"
                                      >
                                        <UserX className="h-3 w-3 mr-2" />
                                        Deactivate User
                                      </DropdownMenuItem>
                                    ) : (
                                      <DropdownMenuItem
                                        onClick={() => setReactivateUserTarget(user)}
                                        className="text-xs text-emerald-700 focus:text-emerald-700"
                                      >
                                        <UserCheck className="h-3 w-3 mr-2" />
                                        Reactivate User
                                      </DropdownMenuItem>
                                    )}
                                    <DropdownMenuItem
                                      onClick={() => openDeleteUser(user)}
                                      className="text-xs text-destructive focus:text-destructive"
                                    >
                                      <Trash2 className="h-3 w-3 mr-2" />
                                      Delete User
                                    </DropdownMenuItem>
                                  </DropdownMenuContent>
                                </DropdownMenu>
                              </div>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>

      {confirmDialog}

      <CreateUserModal
        open={createUserOpen}
        onOpenChange={setCreateUserOpen}
        onUserCreated={loadUsers}
      />

      {selectedUser && (
        <>
          <ResetPasswordModal
            open={resetPasswordOpen}
            onOpenChange={setResetPasswordOpen}
            userId={selectedUser.id}
            userEmail={selectedUser.email}
          />
          <EditProfileModal
            open={editProfileOpen}
            onOpenChange={setEditProfileOpen}
            user={selectedUser}
            onSuccess={loadUsers}
          />
          <DeleteUserDialog
            open={deleteUserOpen}
            onOpenChange={setDeleteUserOpen}
            user={selectedUser}
            onSuccess={loadUsers}
          />
        </>
      )}

      {/* Deactivate User confirmation */}
      <AlertDialog
        open={deactivateUserTarget !== null}
        onOpenChange={(open) => !open && setDeactivateUserTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Deactivate this user?</AlertDialogTitle>
            <AlertDialogDescription>
              <span className="font-medium">{deactivateUserTarget?.full_name || deactivateUserTarget?.email}</span> will be signed out and blocked from logging in. Their employee record is retired too — they won't appear in @mentions or the time tracker. All of their historical data (expenses, time entries, notes) stays intact. You can bring them back later, or delete permanently.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deactivatingUser}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={deactivatingUser}
              onClick={(e) => {
                e.preventDefault();
                if (deactivateUserTarget) handleDeactivateUser(deactivateUserTarget);
              }}
            >
              {deactivatingUser ? 'Deactivating...' : 'Deactivate'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Reactivate User confirmation */}
      <AlertDialog
        open={reactivateUserTarget !== null}
        onOpenChange={(open) => !open && setReactivateUserTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Reactivate this user?</AlertDialogTitle>
            <AlertDialogDescription>
              <span className="font-medium">{reactivateUserTarget?.full_name || reactivateUserTarget?.email}</span> will be unbanned and able to sign in again. Their employee record is restored too — they'll reappear in @mentions and the time tracker. All historical data (expenses, time entries, notes) was preserved.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={reactivatingUser}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={reactivatingUser}
              onClick={(e) => {
                e.preventDefault();
                if (reactivateUserTarget) handleReactivateUser(reactivateUserTarget);
              }}
            >
              {reactivatingUser ? 'Reactivating...' : 'Reactivate'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Hard delete employee record confirmation */}
      <AlertDialog
        open={payeeDeleteTarget !== null}
        onOpenChange={(open) => !open && setPayeeDeleteTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this record permanently?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm text-muted-foreground">
                <p>
                  <span className="font-medium text-foreground">{payeeDeleteTarget?.payee_name}</span> will be removed from the database entirely. This cannot be undone.
                </p>
                <p>
                  The database will block this if anything still points at this record (expenses, contracts, quotes, receipts, change-order lines, project ownership). In that case we'll show an error and you should use <span className="font-medium text-foreground">Retire</span> instead, which keeps the audit trail intact.
                </p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={hardDeletePayee.isPending}
              onClick={(e) => {
                e.preventDefault();
                if (payeeDeleteTarget?.payee_id) {
                  hardDeletePayee.mutate(payeeDeleteTarget.payee_id, {
                    onSettled: () => setPayeeDeleteTarget(null),
                  });
                }
              }}
            >
              {hardDeletePayee.isPending ? 'Deleting...' : 'Delete permanently'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Retire employee record confirmation */}
      <AlertDialog
        open={payeeRetireTarget !== null}
        onOpenChange={(open) => !open && setPayeeRetireTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Retire this record?</AlertDialogTitle>
            <AlertDialogDescription>
              This retires <span className="font-medium">{payeeRetireTarget?.payee_name}</span>. The user's login and role are unaffected. Past expenses and contracts stay intact. Use this when the record is a duplicate or legacy placeholder.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (payeeRetireTarget?.payee_id) {
                  deactivatePayee.mutate(payeeRetireTarget.payee_id);
                }
                setPayeeRetireTarget(null);
              }}
            >
              Retire
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Active Timers Section - Admin Only */}
      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Clock className="h-5 w-5" />
            Active Timers
          </CardTitle>
          <CardDescription>
            Timer rows still open from before the live timer was retired (Sep 2026). Close each with a corrected end time, or discard it.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ActiveTimersTable onTimerClosed={loadUsers} />
        </CardContent>
      </Card>
    </MobilePageWrapper>
  );
}
