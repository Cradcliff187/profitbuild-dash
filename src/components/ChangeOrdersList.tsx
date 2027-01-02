import React, { useState, useEffect, useMemo, useRef } from "react";
import { useBusyKeys } from "@/hooks/useBusyAction";
import { useQueryClient } from '@tanstack/react-query';
import { Edit, Trash2, CheckCircle, X, MoreHorizontal, Link as LinkIcon, Plus, FileText, Search, Filter } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ChangeOrderStatusBadge, ChangeOrderStatus } from './ChangeOrderStatusBadge';
import { supabase } from '@/integrations/supabase/client';
import { toast } from "sonner";
import { useAuth } from '@/contexts/AuthContext';
import { format } from 'date-fns';
import { formatCurrency } from '@/lib/utils';
import type { Database } from '@/integrations/supabase/types';
import { usePagination } from '@/hooks/usePagination';
import { CompletePagination } from '@/components/ui/complete-pagination';
import { useIsMobile } from '@/hooks/use-mobile';
import { BrandedLoader } from '@/components/ui/branded-loader';

type ChangeOrder = Database['public']['Tables']['change_orders']['Row'];

interface ChangeOrdersListProps {
  projectId: string;
  projectContingencyRemaining?: number;
  onEdit?: (changeOrder: ChangeOrder) => void;
  onCreateNew?: () => void;
  isChangeOrderModalOpen?: boolean;
  enablePagination?: boolean;
  pageSize?: number;
}

export const ChangeOrdersList: React.FC<ChangeOrdersListProps> = ({ 
  projectId,
  projectContingencyRemaining = 0,
  onEdit, 
  onCreateNew,
  isChangeOrderModalOpen = false,
  enablePagination = false,
  pageSize = 20
}) => {
  const [changeOrders, setChangeOrders] = useState<ChangeOrder[]>([]);
  const [loading, setLoading] = useState(true);
  // One action per change order at a time. Approve runs five or six requests
  // and inserts an accepted quote on the way; a second tap during that window
  // could insert a second one (doubling the committed cost) — see useBusyAction.
  const rowBusy = useBusyKeys();
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<ChangeOrderStatus | 'all'>('all');
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const isMobile = useIsMobile();

  const fetchChangeOrders = async () => {
    try {
      // A reload keeps the list on screen; `loading` starts true, so the first
      // load still shows "Loading change orders..." (Gotcha #84).
      const { data, error } = await supabase
        .from('change_orders')
        .select(`
          *,
          projects!inner(project_number, project_name)
        `)
        .eq('project_id', projectId)
        .order('requested_date', { ascending: false });

      if (error) throw error;
      setChangeOrders(data || []);
    } catch (error) {
      console.error('Error fetching change orders:', error);
      toast.error("Failed to load change orders.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (projectId) {
      fetchChangeOrders();
    }
  }, [projectId]);

  // The create / edit form lives in a modal owned by the project page. When it
  // closes, reload — a new or edited change order used to stay invisible until
  // you left the page and came back.
  const modalWasOpenRef = useRef(false);
  useEffect(() => {
    if (modalWasOpenRef.current && !isChangeOrderModalOpen && projectId) fetchChangeOrders();
    modalWasOpenRef.current = isChangeOrderModalOpen;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isChangeOrderModalOpen]);

  const handleDelete = async (id: string) => {
    try {
      // Step 1: Get change order line items
      const { data: coLineItems, error: coLineItemsError } = await supabase
        .from('change_order_line_items')
        .select('id')
        .eq('change_order_id', id);

      if (coLineItemsError) throw coLineItemsError;

      // Step 2: Find quotes that reference these line items
      if (coLineItems && coLineItems.length > 0) {
        const lineItemIds = coLineItems.map(item => item.id);
        
        const { data: quoteLineItems, error: quoteLineItemsError } = await supabase
          .from('quote_line_items')
          .select('quote_id')
          .in('change_order_line_item_id', lineItemIds);

        if (quoteLineItemsError) throw quoteLineItemsError;

        // Step 3: Delete auto-generated quotes (cascades to quote_line_items)
        if (quoteLineItems && quoteLineItems.length > 0) {
          const quoteIds = [...new Set(quoteLineItems.map(item => item.quote_id))];
          
          const { error: quoteDeleteError } = await supabase
            .from('quotes')
            .delete()
            .in('id', quoteIds);

          if (quoteDeleteError) throw quoteDeleteError;
        }
      }

      // Step 4: Delete the change order (cascades to change_order_line_items)
      const { error } = await supabase
        .from('change_orders')
        .delete()
        .eq('id', id);

      if (error) throw error;

      setChangeOrders(prev => prev.filter(co => co.id !== id));
      toast.success("Change Order Deleted", { description: "The change order and related quotes have been successfully deleted." });
    } catch (error) {
      console.error('Error deleting change order:', error);
      toast.error("Failed to delete change order.");
    }
  };

  const handleApprove = async (changeOrder: ChangeOrder) => {
    try {
      if (!user) {
        toast.error("You must be logged in to approve change orders.");
        return;
      }

      // Step 1: Approve the change order
      const { error: updateError } = await supabase
        .from('change_orders')
        .update({
          status: 'approved',
          approved_date: new Date().toISOString().split('T')[0],
          approved_by: user.id
        })
        .eq('id', changeOrder.id);

      if (updateError) throw updateError;

      // Step 2: Fetch change order line items
      const { data: lineItems, error: lineItemsError } = await supabase
        .from('change_order_line_items')
        .select('*')
        .eq('change_order_id', changeOrder.id)
        .order('sort_order');

      if (lineItemsError) throw lineItemsError;

      // The auto-quote records the CO's committed cost against a vendor. quotes.payee_id
      // is NOT NULL, so we can only create it when a line item carries a payee. A CO can
      // legitimately be approved before a payee is chosen — in that case we skip the quote
      // (its cost still reaches cost tracking via the line-item plan tier and the SOV) and
      // let the quote be generated on a later edit once a payee is assigned.
      const autoQuotePayeeId = lineItems?.find((li) => li.payee_id)?.payee_id ?? null;
      let autoQuoteNumber: string | null = null;

      if (autoQuotePayeeId) {
        // Get project data for quote number generation
        const { data: project, error: projectError } = await supabase
          .from('projects')
          .select('project_number')
          .eq('id', projectId)
          .single();

        if (projectError) throw projectError;

        // Generate quote number (PROJECT-QTE-00-XX for change orders)
        const { data: existingQuotes, error: quotesError } = await supabase
          .from('quotes')
          .select('quote_number')
          .eq('project_id', projectId)
          .like('quote_number', `${project.project_number}-QTE-00-%`);

        if (quotesError) throw quotesError;

        const nextSequence = (existingQuotes?.length || 0) + 1;
        autoQuoteNumber = `${project.project_number}-QTE-00-${String(nextSequence).padStart(2, '0')}`;

        // Create quote entry
        const { data: newQuote, error: quoteError } = await supabase
          .from('quotes')
          .insert({
            project_id: projectId,
            estimate_id: null,
            payee_id: autoQuotePayeeId,
            quote_number: autoQuoteNumber,
            status: 'accepted',
            date_received: new Date().toISOString().split('T')[0],
            accepted_date: new Date().toISOString(),
            total_amount: changeOrder.client_amount || 0,
            notes: `Auto-generated quote for ${changeOrder.change_order_number}`,
            includes_labor: true,
            includes_materials: true,
          })
          .select()
          .single();

        if (quoteError) throw quoteError;

        // Create quote line items from change order line items
        if (lineItems && lineItems.length > 0) {
          const quoteLineItems = lineItems.map((item, index) => ({
            quote_id: newQuote.id,
            change_order_line_item_id: item.id,
            category: item.category,
            description: item.description,
            quantity: item.quantity || 1,
            unit: item.unit,
            rate: item.price_per_unit || 0,
            cost_per_unit: item.cost_per_unit || 0,
            sort_order: item.sort_order || index,
          }));

          const { error: lineItemsInsertError } = await supabase
            .from('quote_line_items')
            .insert(quoteLineItems);

          if (lineItemsInsertError) throw lineItemsInsertError;
        }
      }

      setChangeOrders(prev => prev.map(co =>
        co.id === changeOrder.id
          ? { ...co, status: 'approved', approved_date: new Date().toISOString().split('T')[0], approved_by: user.id }
          : co
      ));

      // Approved COs now contribute their labor to the project cushion — refresh
      // cost buckets so the "Margin + Labor Opp" tile reflects it (Gotcha #27).
      queryClient.invalidateQueries({ queryKey: ['project-cost-buckets'] });

      toast.success("Change Order Approved", {
        description: autoQuoteNumber
          ? `${changeOrder.change_order_number} approved and quote ${autoQuoteNumber} created automatically.`
          : `${changeOrder.change_order_number} approved. Assign a payee to a line item and save to generate the cost quote.`,
      });
    } catch (error) {
      console.error('Error approving change order:', error);
      toast.error(error instanceof Error ? error.message : "Failed to approve change order.");
    }
  };

  const handleReject = async (changeOrder: ChangeOrder) => {
    try {
      const { error } = await supabase
        .from('change_orders')
        .update({
          status: 'rejected',
          approved_date: null,
          approved_by: null
        })
        .eq('id', changeOrder.id);

      if (error) throw error;

      setChangeOrders(prev => prev.map(co => 
        co.id === changeOrder.id 
          ? { ...co, status: 'rejected', approved_date: null, approved_by: null }
          : co
      ));
      
      toast.success("Change Order Rejected", { description: `Change Order ${changeOrder.change_order_number} has been rejected.` });
    } catch (error) {
      console.error('Error rejecting change order:', error);
      toast.error("Failed to reject change order.");
    }
  };

  // Filter change orders based on search and status
  const filteredChangeOrders = useMemo(() => {
    return changeOrders.filter(co => {
      const matchesSearch = searchQuery === '' || 
        co.change_order_number.toLowerCase().includes(searchQuery.toLowerCase()) ||
        co.description?.toLowerCase().includes(searchQuery.toLowerCase());
      const matchesStatus = statusFilter === 'all' || co.status === statusFilter;
      return matchesSearch && matchesStatus;
    });
  }, [changeOrders, searchQuery, statusFilter]);

  // Calculate totals for approved changes
  const approvedChangeOrders = changeOrders.filter(co => co.status === 'approved');
  const totalClientAmount = approvedChangeOrders.reduce((sum, co) => sum + (co.client_amount || 0), 0);
  const totalCostImpact = approvedChangeOrders.reduce((sum, co) => sum + (co.cost_impact || 0), 0);
  const totalMarginImpact = approvedChangeOrders.reduce((sum, co) => sum + (co.margin_impact || 0), 0);
  const overallMarginPercentage = totalClientAmount > 0 ? (totalMarginImpact / totalClientAmount) * 100 : 0;
  const totalContingencyDraw = approvedChangeOrders.reduce((sum, co) => sum + (co.contingency_drawdown || 0), 0);

  // Pagination
  const {
    currentPage,
    totalPages,
    startIndex,
    endIndex,
    goToPage,
  } = usePagination({
    totalItems: filteredChangeOrders.length,
    pageSize,
    initialPage: 1,
  });

  const paginatedChangeOrders = enablePagination 
    ? filteredChangeOrders.slice(startIndex, endIndex)
    : filteredChangeOrders;

  if (loading) {
    return (
      <Card>
        <CardContent className="p-3">
          <BrandedLoader size="md" message="Loading change orders..." />
        </CardContent>
      </Card>
    );
  }

  return (
    <>
    <div className="space-y-4 p-3 sm:p-4 w-full max-w-full overflow-x-hidden min-w-0">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-base font-semibold text-foreground sm:text-sm">Change Orders</h1>
        {onCreateNew && (
          <Button 
            onClick={() => {
              onCreateNew();
            }} 
            size="sm" 
            className="hidden h-8 gap-1 px-3 sm:flex"
          >
            <Plus className="w-4 h-4" />
            Create New
          </Button>
        )}
      </div>

      {/* Search and Filter Controls */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <Input
          placeholder="Search change orders..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="flex-1 h-11 w-full rounded-xl border-border text-sm shadow-sm sm:h-9 min-w-0"
        />
        <div className="w-full sm:w-[220px]">
          <Select value={statusFilter} onValueChange={(v) => setStatusFilter(v as ChangeOrderStatus | 'all')}>
            <SelectTrigger className="h-11 w-full rounded-xl border-border text-sm shadow-sm sm:h-9 min-w-0">
              <Filter className="mr-2 h-4 w-4 text-muted-foreground" />
              <SelectValue placeholder="Filter by status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Statuses</SelectItem>
              <SelectItem value="pending">Pending</SelectItem>
              <SelectItem value="approved">Approved</SelectItem>
              <SelectItem value="rejected">Rejected</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <Card>
        <CardContent className="p-3 sm:p-4">
          {/* Change Orders List */}
          {changeOrders.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-muted/10 py-12 text-center">
              <FileText className="mb-3 h-12 w-12 text-muted-foreground" />
              <p className="text-sm font-medium text-foreground">No change orders found</p>
              <p className="mt-1 text-xs text-muted-foreground max-w-xs">
                Create change orders to track project modifications and cost impacts.
              </p>
              {onCreateNew && (
                <Button onClick={onCreateNew} className="mt-4" size="sm">
                  <Plus className="w-4 h-4 mr-2" />
                  Create Change Order
                </Button>
              )}
            </div>
          ) : filteredChangeOrders.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-muted/10 py-12 text-center">
              <Search className="mb-3 h-12 w-12 text-muted-foreground" />
              <p className="text-sm font-medium text-foreground">No change orders match your search</p>
              <p className="mt-1 text-xs text-muted-foreground max-w-xs">
                Try adjusting your search or filter criteria.
              </p>
            </div>
          ) : (
            <>
              {/* Mobile Cards */}
              {isMobile && (
                <div className="space-y-3">
                  {paginatedChangeOrders.map((changeOrder) => (
                    <div key={changeOrder.id} className="rounded-2xl border border-border bg-card p-4 shadow-sm">
                      <div className="flex items-start justify-between gap-3 mb-3">
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 mb-1 flex-wrap">
                            <h3 className="text-sm font-semibold text-foreground">
                              {(changeOrder as any).projects?.project_number} / {changeOrder.change_order_number}
                            </h3>
                            <ChangeOrderStatusBadge status={changeOrder.status as ChangeOrderStatus} />
                          </div>
                          <p className="text-xs text-muted-foreground truncate">
                            {(changeOrder as any).projects?.project_name}
                          </p>
                        </div>
                      </div>

                      <p className="text-sm text-foreground mb-3 line-clamp-2">
                        {changeOrder.description}
                      </p>

                      <div className="grid grid-cols-2 gap-2 mb-3 p-2 bg-muted/30 rounded-lg">
                        <div>
                          <p className="text-[10px] text-muted-foreground mb-0.5">Client Amount</p>
                          <p className="text-xs font-semibold text-green-600 font-mono tabular-nums">
                            {changeOrder.client_amount ? formatCurrency(changeOrder.client_amount, { showCents: false }) : '—'}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] text-muted-foreground mb-0.5">Cost Impact</p>
                          <p className="text-xs font-semibold text-orange-600 font-mono tabular-nums">
                            {changeOrder.cost_impact ? formatCurrency(changeOrder.cost_impact, { showCents: false }) : '—'}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] text-muted-foreground mb-0.5">Margin</p>
                          <p className={`text-xs font-semibold font-mono tabular-nums ${
                            changeOrder.margin_impact !== null && changeOrder.margin_impact !== undefined
                              ? changeOrder.margin_impact >= 0 ? 'text-green-600' : 'text-red-600'
                              : 'text-muted-foreground'
                          }`}>
                            {changeOrder.margin_impact !== null && changeOrder.margin_impact !== undefined
                              ? formatCurrency(changeOrder.margin_impact, { showCents: false })
                              : '—'}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] text-muted-foreground mb-0.5">Date</p>
                          <p className="text-xs font-medium">
                            {changeOrder.requested_date ? format(new Date(changeOrder.requested_date), 'MMM dd') : 'N/A'}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center justify-end gap-2 pt-2 border-t">
                        {changeOrder.status === 'pending' && (
                          <>
                            <AlertDialog>
                              <AlertDialogTrigger asChild>
                                <Button variant="outline" size="sm" className="h-9 min-w-[44px] text-green-600">
                                  <CheckCircle className="h-4 w-4" />
                                </Button>
                              </AlertDialogTrigger>
                              <AlertDialogContent>
                                <AlertDialogHeader>
                                  <AlertDialogTitle>Approve Change Order</AlertDialogTitle>
                                  <AlertDialogDescription>
                                    Are you sure you want to approve change order {changeOrder.change_order_number} for {formatCurrency(changeOrder.client_amount || 0, { showCents: true })}?
                                  </AlertDialogDescription>
                                </AlertDialogHeader>
                                <AlertDialogFooter>
                                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                                  <AlertDialogAction onClick={() => rowBusy.run(changeOrder.id, () => handleApprove(changeOrder))}>
                                    Approve
                                  </AlertDialogAction>
                                </AlertDialogFooter>
                              </AlertDialogContent>
                            </AlertDialog>
                            <AlertDialog>
                              <AlertDialogTrigger asChild>
                                <Button variant="outline" size="sm" className="h-9 min-w-[44px] text-red-600">
                                  <X className="h-4 w-4" />
                                </Button>
                              </AlertDialogTrigger>
                              <AlertDialogContent>
                                <AlertDialogHeader>
                                  <AlertDialogTitle>Reject Change Order</AlertDialogTitle>
                                  <AlertDialogDescription>
                                    Are you sure you want to reject change order {changeOrder.change_order_number}? This action can be reversed later if needed.
                                  </AlertDialogDescription>
                                </AlertDialogHeader>
                                <AlertDialogFooter>
                                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                                  <AlertDialogAction onClick={() => rowBusy.run(changeOrder.id, () => handleReject(changeOrder))} className="bg-red-600 hover:bg-red-700">
                                    Reject
                                  </AlertDialogAction>
                                </AlertDialogFooter>
                              </AlertDialogContent>
                            </AlertDialog>
                          </>
                        )}
                        {onEdit && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => onEdit(changeOrder)}
                            className="h-9 w-9 rounded-full"
                          >
                            <Edit className="h-4 w-4" />
                          </Button>
                        )}
                        <AlertDialog>
                          <AlertDialogTrigger asChild>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-9 w-9 rounded-full text-destructive hover:text-destructive"
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </AlertDialogTrigger>
                          <AlertDialogContent>
                            <AlertDialogHeader>
                              <AlertDialogTitle>Delete Change Order</AlertDialogTitle>
                              <AlertDialogDescription>
                                Are you sure you want to delete change order {changeOrder.change_order_number}? 
                                This action cannot be undone.
                              </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                              <AlertDialogCancel>Cancel</AlertDialogCancel>
                              <AlertDialogAction onClick={() => rowBusy.run(changeOrder.id, () => handleDelete(changeOrder.id))}>
                                Delete
                              </AlertDialogAction>
                            </AlertDialogFooter>
                          </AlertDialogContent>
                        </AlertDialog>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Desktop Table */}
              {!isMobile && (
                <div className="border rounded-md">
                  <Table>
                    <TableHeader>
                      <TableRow>
                      <TableHead className="text-xs font-medium">Change Order #</TableHead>
                      <TableHead className="text-xs font-medium">Description</TableHead>
                      <TableHead className="text-right text-xs font-medium">Client Amount</TableHead>
                      <TableHead className="text-right text-xs font-medium">Cost Impact</TableHead>
                      <TableHead className="text-right text-xs font-medium">Margin $</TableHead>
                      <TableHead className="text-right text-xs font-medium">Margin %</TableHead>
                      <TableHead className="text-right text-xs font-medium">Contingency Draw</TableHead>
                      <TableHead className="text-xs font-medium">Status</TableHead>
                      <TableHead className="text-center text-xs font-medium">Matched</TableHead>
                      <TableHead className="text-xs font-medium">Date</TableHead>
                      <TableHead className="w-10"></TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {paginatedChangeOrders.map((changeOrder) => (
                    <TableRow key={changeOrder.id}>
                      <TableCell className="text-xs">
                        <div className="flex flex-col">
                          <span className="font-medium">
                            {(changeOrder as any).projects?.project_number} / {changeOrder.change_order_number}
                          </span>
                          <span className="text-[10px] text-muted-foreground">
                            {(changeOrder as any).projects?.project_name}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell className="text-xs">
                        <div className="max-w-xs truncate" title={changeOrder.description}>
                          {changeOrder.description}
                        </div>
                      </TableCell>
                      <TableCell className="text-right text-xs font-mono tabular-nums">
                        {changeOrder.client_amount ? 
                          formatCurrency(changeOrder.client_amount) : 
                          <span className="text-muted-foreground">—</span>
                        }
                      </TableCell>
                      <TableCell className="text-right text-xs font-mono tabular-nums">
                        {changeOrder.cost_impact ? 
                          formatCurrency(changeOrder.cost_impact) : 
                          <span className="text-muted-foreground">—</span>
                        }
                      </TableCell>
                      <TableCell className="text-right">
                        {changeOrder.margin_impact !== null && changeOrder.margin_impact !== undefined ? (
                          <span className={`font-medium text-xs font-mono tabular-nums ${
                            changeOrder.margin_impact >= 0 ? 'text-green-600' : 'text-red-600'
                          }`}>
                            {formatCurrency(changeOrder.margin_impact, { showCents: false })}
                          </span>
                        ) : (
                          <span className="text-muted-foreground text-xs">—</span>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        {changeOrder.client_amount > 0 && changeOrder.margin_impact !== null && changeOrder.margin_impact !== undefined ? (
                          <span className={`font-medium text-xs font-mono tabular-nums ${
                            changeOrder.margin_impact >= 0 ? 'text-green-600' : 'text-red-600'
                          }`}>
                            {((changeOrder.margin_impact / changeOrder.client_amount) * 100).toFixed(1)}%
                          </span>
                        ) : (
                          <span className="text-muted-foreground text-xs">—</span>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        {changeOrder.contingency_drawdown && changeOrder.contingency_drawdown > 0 ? (
                          <span className="text-xs font-mono tabular-nums text-blue-700">
                            {formatCurrency(changeOrder.contingency_drawdown, { showCents: false })}
                          </span>
                        ) : (
                          <span className="text-muted-foreground text-xs">—</span>
                        )}
                      </TableCell>
                      <TableCell>
                        <ChangeOrderStatusBadge status={changeOrder.status as ChangeOrderStatus} />
                      </TableCell>
                      <TableCell className="text-center">
                        {changeOrder.status === 'approved' ? (
                          <Badge variant="outline" className="text-xs">0%</Badge>
                        ) : (
                          <span className="text-muted-foreground text-xs">—</span>
                        )}
                      </TableCell>
                      <TableCell className="text-xs">
                        {changeOrder.requested_date ? 
                          format(new Date(changeOrder.requested_date), 'MMM dd') : 
                          'N/A'
                        }
                      </TableCell>
                      <TableCell>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="sm" className="h-7 w-7 p-0">
                              <MoreHorizontal className="h-4 w-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-40">
                            {changeOrder.status === 'pending' && (
                              <>
                                <AlertDialog>
                                  <AlertDialogTrigger asChild>
                                    <DropdownMenuItem onSelect={(e) => e.preventDefault()}>
                                      <CheckCircle className="h-4 w-4 mr-2 text-green-600" />
                                      Approve
                                    </DropdownMenuItem>
                                  </AlertDialogTrigger>
                                  <AlertDialogContent>
                                    <AlertDialogHeader>
                                      <AlertDialogTitle>Approve Change Order</AlertDialogTitle>
                                      <AlertDialogDescription>
                                        Are you sure you want to approve change order {changeOrder.change_order_number} for {formatCurrency(changeOrder.client_amount || 0, { showCents: true })}?
                                      </AlertDialogDescription>
                                    </AlertDialogHeader>
                                    <AlertDialogFooter>
                                      <AlertDialogCancel>Cancel</AlertDialogCancel>
                                      <AlertDialogAction onClick={() => rowBusy.run(changeOrder.id, () => handleApprove(changeOrder))}>
                                        Approve
                                      </AlertDialogAction>
                                    </AlertDialogFooter>
                                  </AlertDialogContent>
                                </AlertDialog>
                                <AlertDialog>
                                  <AlertDialogTrigger asChild>
                                    <DropdownMenuItem onSelect={(e) => e.preventDefault()}>
                                      <X className="h-4 w-4 mr-2 text-red-600" />
                                      Reject
                                    </DropdownMenuItem>
                                  </AlertDialogTrigger>
                                  <AlertDialogContent>
                                    <AlertDialogHeader>
                                      <AlertDialogTitle>Reject Change Order</AlertDialogTitle>
                                      <AlertDialogDescription>
                                        Are you sure you want to reject change order {changeOrder.change_order_number}? This action can be reversed later if needed.
                                      </AlertDialogDescription>
                                    </AlertDialogHeader>
                                    <AlertDialogFooter>
                                      <AlertDialogCancel>Cancel</AlertDialogCancel>
                                      <AlertDialogAction onClick={() => rowBusy.run(changeOrder.id, () => handleReject(changeOrder))} className="bg-red-600 hover:bg-red-700">
                                        Reject
                                      </AlertDialogAction>
                                    </AlertDialogFooter>
                                  </AlertDialogContent>
                                </AlertDialog>
                                <DropdownMenuSeparator />
                              </>
                            )}
                            {onEdit && (
                              <DropdownMenuItem onClick={() => onEdit(changeOrder)}>
                                <Edit className="h-4 w-4 mr-2" />
                                Edit
                              </DropdownMenuItem>
                            )}
                            {changeOrder.status === 'approved' && (
                              <DropdownMenuItem onClick={() => navigate('/expenses')}>
                                <LinkIcon className="h-4 w-4 mr-2" />
                                Match Expenses
                              </DropdownMenuItem>
                            )}
                            <DropdownMenuSeparator />
                            <AlertDialog>
                              <AlertDialogTrigger asChild>
                                <DropdownMenuItem 
                                  onSelect={(e) => e.preventDefault()}
                                  className="text-destructive focus:text-destructive"
                                >
                                  <Trash2 className="h-4 w-4 mr-2" />
                                  Delete
                                </DropdownMenuItem>
                              </AlertDialogTrigger>
                              <AlertDialogContent>
                                <AlertDialogHeader>
                                  <AlertDialogTitle>Delete Change Order</AlertDialogTitle>
                                  <AlertDialogDescription>
                                    Are you sure you want to delete change order {changeOrder.change_order_number}? 
                                    This action cannot be undone.
                                  </AlertDialogDescription>
                                </AlertDialogHeader>
                                <AlertDialogFooter>
                                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                                  <AlertDialogAction onClick={() => rowBusy.run(changeOrder.id, () => handleDelete(changeOrder.id))}>
                                    Delete
                                  </AlertDialogAction>
                                </AlertDialogFooter>
                              </AlertDialogContent>
                            </AlertDialog>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </TableCell>
                    </TableRow>
                  ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </>
          )}

          {/* Enhanced Change Orders Summary */}
          {changeOrders.length > 0 && (
            <Card className="mt-4">
              <CardHeader className="p-3">
                <CardTitle className="text-sm font-medium">Change Orders Profit Summary</CardTitle>
              </CardHeader>
              <CardContent className="p-3">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-3">
                  <div className="text-center p-3 border rounded-lg">
                    <p className="text-xs sm:text-sm text-muted-foreground mb-0.5">Total Client Amount</p>
                    <p className="text-base sm:text-lg font-bold text-green-600 font-mono tabular-nums">
                      {formatCurrency(totalClientAmount, { showCents: false })}
                    </p>
                    <p className="text-[10px] sm:text-xs text-muted-foreground">Approved change orders</p>
                  </div>
                  <div className="text-center p-3 border rounded-lg">
                    <p className="text-xs sm:text-sm text-muted-foreground mb-0.5">Total Cost Impact</p>
                    <p className="text-base sm:text-lg font-bold text-orange-600 font-mono tabular-nums">
                      {formatCurrency(totalCostImpact, { showCents: false })}
                    </p>
                    <p className="text-[10px] sm:text-xs text-muted-foreground">Our costs</p>
                  </div>
                  <div className="text-center p-3 border rounded-lg">
                    <p className="text-xs sm:text-sm text-muted-foreground mb-0.5">Net Profit Impact</p>
                    <p className={`text-base sm:text-lg font-bold font-mono tabular-nums ${totalMarginImpact >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                      {formatCurrency(totalMarginImpact, { showCents: false })}
                    </p>
                    <p className={`text-xs font-medium font-mono tabular-nums ${
                      overallMarginPercentage >= 20 ? 'text-green-600' : 
                      overallMarginPercentage >= 10 ? 'text-green-500' : 
                      overallMarginPercentage >= 0 ? 'text-yellow-600' : 'text-red-600'
                    }`}>
                      {overallMarginPercentage.toFixed(1)}% margin
                    </p>
                  </div>
                  <div className="text-center p-3 border rounded-lg bg-blue-50">
                    <p className="text-xs sm:text-sm text-muted-foreground mb-0.5">Remaining Contingency</p>
                    <p className="text-base sm:text-lg font-bold text-blue-700 font-mono tabular-nums">
                      {formatCurrency(projectContingencyRemaining, { showCents: false })}
                    </p>
                    <p className="text-[10px] sm:text-xs text-muted-foreground">
                      Available for future COs
                    </p>
                  </div>
                </div>
                <div className="flex justify-between items-center text-xs text-muted-foreground pt-3 border-t">
                  <span>
                    {approvedChangeOrders.length} of {changeOrders.length} change orders approved
                  </span>
                  {totalContingencyDraw > 0 && (
                    <span className="text-blue-600 font-medium">
                      {formatCurrency(totalContingencyDraw, { showCents: false })} contingency drawn
                    </span>
                  )}
                </div>
              </CardContent>
            </Card>
          )}

          {/* Pagination */}
          {enablePagination && filteredChangeOrders.length > pageSize && (
            <div className="flex justify-center mt-4">
              <CompletePagination
                currentPage={currentPage}
                totalPages={totalPages}
                onPageChange={goToPage}
              />
            </div>
          )}
        </CardContent>
      </Card>

    </div>
      {/* Mobile FAB - Outside container to avoid any blocking */}
      {onCreateNew && isMobile && !isChangeOrderModalOpen && (
        <Button
          variant="default"
          onClick={() => {
            onCreateNew();
          }}
          size="icon"
          // Sits ABOVE the project bottom bar (Note / Camera / Attach, ~77px tall):
          // at bottom-6 it covered Attach. z-40 = same layer as the bar, below sheets.
          className="fixed bottom-[calc(5.5rem+env(safe-area-inset-bottom))] right-6 h-14 w-14 rounded-full shadow-lg z-40 pointer-events-auto"
        >
          <Plus className="h-6 w-6 !text-white" />
        </Button>
      )}
    </>
  );
};