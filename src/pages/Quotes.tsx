import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { useSearchParams, useNavigate, useParams, useLocation } from "react-router-dom";
import { useHistoryState } from "@/hooks/useHistoryState";
import { FileText, Plus, BarChart3, Download } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { MobilePageWrapper } from "@/components/ui/mobile-page-wrapper";
import { Button } from "@/components/ui/button";
import { QuoteForm } from "@/components/QuoteForm";
import { QuoteViewHero } from "@/components/quotes/QuoteViewHero";
import { QuoteCoverageCard } from "@/components/quotes/QuoteCoverageCard";
import { QuoteDocumentsCard } from "@/components/quotes/QuoteDocumentsCard";
import { QuoteNotesCard } from "@/components/quotes/QuoteNotesCard";
import { ContractGenerationModal } from "@/components/contracts/ContractGenerationModal";
import { QuotesList } from "@/components/QuotesList";
import { QuoteComparisonPeer } from "@/components/quotes/QuoteComparisonPeer";
import { QuoteFilters, QuoteSearchFilters } from "@/components/QuoteFilters";
import { QuoteExportModal } from "@/components/QuoteExportModal";
import { Quote, QuoteStatus } from "@/types/quote";
import {
  countLineItemPeerQuotes,
  getMarginIfAccepted,
  getSignedCostVariance,
} from "@/utils/quoteFinancials";
import { Estimate } from "@/types/estimate";
import { supabase } from "@/integrations/supabase/client";
import type { Contract } from "@/types/contract";
import { toast } from "sonner";
import { AppBreadcrumbs } from "@/components/layout/AppBreadcrumbs";
import { useIsMobile } from "@/hooks/use-mobile";
import { BrandedLoader } from "@/components/ui/branded-loader";

type QuoteView = 'list' | 'create' | 'edit' | 'view' | 'compare';

const Quotes = () => {
  const navigate = useNavigate();
  const isMobile = useIsMobile();
  const [searchParams] = useSearchParams();
  const params = useParams<{ id?: string }>();
  const location = useLocation();

  // View is derived from the URL (the page is mounted on 5 distinct routes —
  // see App.tsx). State stays local only for the things that need it
  // (selectedQuote, in-memory form data, optimistic status updates).
  const view: QuoteView = !params.id
    ? location.pathname === '/quotes/new'
      ? 'create'
      : 'list'
    : location.pathname.endsWith('/edit')
      ? 'edit'
      : location.pathname.endsWith('/compare')
        ? 'compare'
        : 'view';

  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [filteredQuotes, setFilteredQuotes] = useState<Quote[]>([]);
  const [estimates, setEstimates] = useState<Estimate[]>([]);
  const [selectedQuote, setSelectedQuote] = useState<Quote>();
  const [loading, setLoading] = useState(true);
  const [clients, setClients] = useState<Array<{ id: string; client_name: string; }>>([]);
  const [payees, setPayees] = useState<Array<{ id: string; payee_name: string; }>>([]);
  const [showExportModal, setShowExportModal] = useState(false);
  const [showContractModal, setShowContractModal] = useState(false);
  const [viewedQuoteStatus, setViewedQuoteStatus] = useState<QuoteStatus | string>(QuoteStatus.PENDING);
  const [quoteContracts, setQuoteContracts] = useState<Contract[]>([]);
  const [preSelectedEstimateId, setPreSelectedEstimateId] = useState<string | undefined>();
  const [returnUrl, setReturnUrl] = useState<string | null>(null);
  // Remembered per history entry, so Back to the list keeps the search and filters.
  const [searchFilters, setSearchFilters] = useHistoryState<QuoteSearchFilters>('quotes.filters', {
    searchText: '',
    status: [],
    payeeName: [],
    clientName: [],
    dateRange: { start: null, end: null },
    amountRange: { min: null, max: null },
  });

  const currentViewedQuoteIdRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    currentViewedQuoteIdRef.current = selectedQuote?.id;
  }, [selectedQuote?.id]);

  // Keep selectedQuote in sync with the URL id. On /quotes or /quotes/new we
  // clear selection; on /quotes/:id/* we look up from the loaded quotes array.
  useEffect(() => {
    if (!params.id) {
      setSelectedQuote(undefined);
      return;
    }
    if (quotes.length > 0) {
      const found = quotes.find((q) => q.id === params.id);
      if (found) setSelectedQuote(found);
    }
  }, [params.id, quotes]);

  // Load data from Supabase on mount
  useEffect(() => {
    fetchData();
    loadClients();
    loadPayees();
  }, []);

  // Sync viewed quote status when viewing a quote
  useEffect(() => {
    if (view === 'view' && selectedQuote) {
      setViewedQuoteStatus(selectedQuote.status);
    }
  }, [view, selectedQuote?.id, selectedQuote?.status]);

  // Fetch contracts for the selected quote
  const fetchQuoteContracts = useCallback(async () => {
    if (!selectedQuote?.id || view !== 'view') {
      setQuoteContracts([]);
      return;
    }
    try {
      const { data, error } = await supabase
        .from("contracts")
        .select("*")
        .eq("quote_id", selectedQuote.id)
        .order("created_at", { ascending: false });
      if (error) throw error;
      setQuoteContracts((data as unknown as Contract[]) ?? []);
    } catch {
      setQuoteContracts([]);
    }
  }, [selectedQuote?.id, view]);

  useEffect(() => {
    fetchQuoteContracts();
  }, [fetchQuoteContracts]);

  const handleDeleteContract = useCallback(async (contractId: string) => {
    try {
      const { data: contract } = await supabase
        .from("contracts")
        .select("docx_storage_path, pdf_storage_path")
        .eq("id", contractId)
        .single();
      const pathsToRemove: string[] = [];
      if (contract?.docx_storage_path) pathsToRemove.push(contract.docx_storage_path);
      if (contract?.pdf_storage_path) pathsToRemove.push(contract.pdf_storage_path);
      if (pathsToRemove.length > 0) {
        await supabase.storage.from("project-documents").remove(pathsToRemove);
      }
      const { error } = await supabase.from("contracts").delete().eq("id", contractId);
      if (error) throw error;
      toast.success("Contract deleted", { description: "The contract has been removed." });
      await fetchQuoteContracts();
    } catch (err) {
      console.error("Error deleting contract:", err);
      toast.error("Delete failed", { description: err instanceof Error ? err.message : "Failed to delete contract" });
    }
  }, [fetchQuoteContracts]);

  // Apply filters when quotes or filters change
  useEffect(() => {
    applyFilters();
  }, [quotes, searchFilters]);

  // Apply URL parameters to filters on mount
  useEffect(() => {
    const filterParam = searchParams.get('filter');
    
    if (filterParam === 'expiring') {
      // Calculate 7 days from now for expiring quotes
      const today = new Date();
      const sevenDaysFromNow = new Date();
      sevenDaysFromNow.setDate(today.getDate() + 7);
      
      setSearchFilters(prev => ({
        ...prev,
        status: ['pending'],
        dateRange: {
          start: today,
          end: sevenDaysFromNow
        }
      }));
    }
  }, [searchParams]);

  // Real-time updates for quotes
  useEffect(() => {
    const channel = supabase
      .channel('quotes-changes')
      .on(
        'postgres_changes',
        {
          event: '*', // Listen to INSERT, UPDATE, DELETE
          schema: 'public',
          table: 'quotes'
        },
        (payload) => {
          console.log('Quote change detected:', payload);
          const newRecord = payload.new as { id?: string } | null | undefined;
          const oldRecord = payload.old as { id?: string } | null | undefined;
          const updatedQuoteId = newRecord?.id ?? oldRecord?.id;
          const isViewingThisQuote = updatedQuoteId && updatedQuoteId === currentViewedQuoteIdRef.current;
          // Silent refresh when we're viewing/editing the quote that changed (e.g. attachment upload) so the page doesn't reset to loader
          if (payload.eventType === 'UPDATE' && isViewingThisQuote) {
            fetchData({ silent: true });
          } else {
            fetchData();
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  // Real-time updates for contracts on the selected quote
  useEffect(() => {
    if (!selectedQuote?.id || view !== 'view') return;

    const channel = supabase
      .channel(`contracts-changes-${selectedQuote.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'contracts',
          filter: `quote_id=eq.${selectedQuote.id}`
        },
        () => {
          fetchQuoteContracts();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [selectedQuote?.id, view, fetchQuoteContracts]);

  // Auto-open quote creation form when navigating from project details.
  // Accepts ?projectId=X&estimateId=Y&returnUrl=Z on either /quotes or
  // /quotes/new. On /quotes, we forward to /quotes/new (preserving estimateId +
  // returnUrl) so the create form has a real URL. The returnUrl is stashed in
  // state so cancel/post-save can hop back to the originating project page.
  useEffect(() => {
    const projectIdParam = searchParams.get('projectId');
    const estimateIdParam = searchParams.get('estimateId');
    const returnUrlParam = searchParams.get('returnUrl');

    if (returnUrlParam) {
      setReturnUrl(decodeURIComponent(returnUrlParam));
    }

    if (projectIdParam && estimateIdParam && view === 'list') {
      const preSelectedEstimate = estimates.find((e) => e.id === estimateIdParam);
      if (preSelectedEstimate) {
        setPreSelectedEstimateId(estimateIdParam);
        navigate(`/quotes/new?estimateId=${estimateIdParam}${returnUrlParam ? `&returnUrl=${encodeURIComponent(returnUrlParam)}` : ''}`, { replace: true });
      } else if (estimates.length > 0) {
        toast.info("Estimate not found", { description: "Please select the estimate manually" });
        navigate('/quotes/new', { replace: true });
      }
    } else if (estimateIdParam && view === 'create' && !preSelectedEstimateId) {
      // Direct landing on /quotes/new?estimateId=... — seed the pre-selection.
      setPreSelectedEstimateId(estimateIdParam);
    }
  }, [searchParams, estimates, view, navigate, preSelectedEstimateId]);

  const loadClients = async () => {
    const { data, error } = await supabase
      .from('clients')
      .select('id, client_name')
      .eq('is_active', true)
      .order('client_name', { ascending: true });
    
    if (error) {
      console.error('Error loading clients:', error);
      return;
    }
    
    setClients(data || []);
  };

  const loadPayees = async () => {
    const { data, error } = await supabase
      .from('payees')
      .select('id, payee_name')
      .eq('is_active', true)
      .order('payee_name', { ascending: true });
    
    if (error) {
      console.error('Error loading payees:', error);
      return;
    }
    
    setPayees(data || []);
  };

  const applyFilters = () => {
    let filtered = [...quotes];

    // Text search
    if (searchFilters.searchText) {
      const searchText = searchFilters.searchText.toLowerCase();
      filtered = filtered.filter(quote => 
        quote.quoteNumber.toLowerCase().includes(searchText) ||
        quote.projectName?.toLowerCase().includes(searchText) ||
        quote.client?.toLowerCase().includes(searchText) ||
        quote.quotedBy?.toLowerCase().includes(searchText) ||
        quote.notes?.toLowerCase().includes(searchText)
      );
    }

    // Status filter
    if (searchFilters.status.length > 0) {
      filtered = filtered.filter(quote => 
        searchFilters.status.includes(quote.status)
      );
    }

    // Payee filter
    if (searchFilters.payeeName.length > 0) {
      filtered = filtered.filter(quote => {
        if (!quote.quotedBy) return false;
        return searchFilters.payeeName.some(payee =>
          quote.quotedBy!.toLowerCase().includes(payee.toLowerCase())
        );
      });
    }

    // Client filter
    if (searchFilters.clientName.length > 0) {
      filtered = filtered.filter(quote => {
        if (!quote.client) return false;
        return searchFilters.clientName.some(client =>
          quote.client!.toLowerCase().includes(client.toLowerCase())
        );
      });
    }

    // Date range filter
    if (searchFilters.dateRange.start) {
      filtered = filtered.filter(quote => 
        new Date(quote.dateReceived) >= searchFilters.dateRange.start!
      );
    }
    if (searchFilters.dateRange.end) {
      filtered = filtered.filter(quote => 
        new Date(quote.dateReceived) <= searchFilters.dateRange.end!
      );
    }

    // Amount range filter
    if (searchFilters.amountRange.min !== null) {
      filtered = filtered.filter(quote => 
        quote.total >= searchFilters.amountRange.min!
      );
    }
    if (searchFilters.amountRange.max !== null) {
      filtered = filtered.filter(quote => 
        quote.total <= searchFilters.amountRange.max!
      );
    }

    setFilteredQuotes(filtered);
  };

  const fetchData = async (options?: { silent?: boolean }) => {
    const silent = options?.silent === true;
    try {
      // Reloads (after a save, a status change, a realtime nudge) keep what is on
      // screen. The flag starts true, so the loader still shows on first load —
      // setting it back to true here swapped the whole page for the loader and
      // threw away scroll position, open forms and list state (Gotcha #84).

      // Quotes and estimates do not depend on each other: ask for both at once
      // instead of waiting for the first before starting the second.
      const [quotesResult, estimatesResult] = await Promise.all([
        supabase
          .from('quotes')
          .select(`
          *,
          payees(payee_name),
          projects(project_number, project_name, client_name),
          quote_line_items(*)
        `),
        supabase
          .from('estimates')
          .select(`
          *,
          projects(project_number, project_name, client_name),
          estimate_line_items(*)
        `),
      ]);
      const { data: quotesData, error: quotesError } = quotesResult;
      const { data: estimatesData, error: estimatesError } = estimatesResult;

      if (quotesError) {
        console.error('Error fetching quotes:', quotesError);
        throw new Error(`Failed to fetch quotes: ${quotesError.message}`);
      }

      if (estimatesError) {
        console.error('Error fetching estimates:', estimatesError);
        throw new Error(`Failed to fetch estimates: ${estimatesError.message}`);
      }

      // Transform quotes to match the expected Quote type with error handling
      const transformedQuotes: Quote[] = (quotesData || []).map(quote => {
        try {
          // Helper function to safely parse numbers
          const safeNumber = (value: any, defaultValue: number = 0): number => {
            const parsed = typeof value === 'string' ? parseFloat(value) : Number(value);
            return isNaN(parsed) || !isFinite(parsed) ? defaultValue : parsed;
          };

          // Helper function to safely parse dates
          const safeDate = (dateStr: any): Date => {
            if (!dateStr) return new Date();
            const date = new Date(dateStr);
            return isNaN(date.getTime()) ? new Date() : date;
          };

          // Handle nested Supabase response (could be object, array, or null)
          const projectData = Array.isArray(quote.projects) ? quote.projects[0] : quote.projects;
          const payeeData = Array.isArray(quote.payees) ? quote.payees[0] : quote.payees;

          return {
            id: quote.id || '',
            project_id: quote.project_id || '',
            estimate_id: quote.estimate_id || '',
            project_number: projectData?.project_number || '',
            projectName: projectData?.project_name || '',
            client: projectData?.client_name || '',
            payee_id: quote.payee_id || '',
            quotedBy: payeeData?.payee_name || '',
            dateReceived: safeDate(quote.date_received),
            quoteNumber: quote.quote_number || '',
            status: (quote.status as QuoteStatus) || QuoteStatus.PENDING,
            accepted_date: quote.accepted_date ? safeDate(quote.accepted_date) : undefined,
            valid_until: quote.valid_until ? safeDate(quote.valid_until) : undefined,
            rejection_reason: quote.rejection_reason || undefined,
            estimate_line_item_id: undefined, // Removed field - quote links via quote_line_items.estimate_line_item_id
            includes_materials: quote.includes_materials ?? true,
            includes_labor: quote.includes_labor ?? true,
            lineItems: (quote.quote_line_items || []).map((item: any) => ({
              id: item.id || '',
              estimateLineItemId: item.estimate_line_item_id || undefined,
              changeOrderLineItemId: item.change_order_line_item_id || undefined,
              category: item.category,
              description: item.description || '',
              quantity: safeNumber(item.quantity, 1),
              pricePerUnit: safeNumber(item.rate),
              total: safeNumber(item.total),
              costPerUnit: safeNumber(item.cost_per_unit),
              markupPercent: item.markup_percent ? safeNumber(item.markup_percent) : null,
              markupAmount: item.markup_amount ? safeNumber(item.markup_amount) : null,
              totalCost: safeNumber(item.total_cost) || (safeNumber(item.quantity, 1) * safeNumber(item.cost_per_unit)),
              totalMarkup: safeNumber(item.total_markup)
            })),
            subtotals: {
              labor: 0,
              subcontractors: 0,
              materials: 0,
              equipment: 0,
              other: 0
            },
            total: safeNumber(quote.total_amount),
            notes: quote.notes || undefined,
            attachment_url: quote.attachment_url || undefined,
            createdAt: safeDate(quote.created_at)
          };
        } catch (error) {
          console.error('Error transforming quote:', error, quote);
          // Return a minimal valid quote object to prevent crashes
          return {
            id: quote.id || Date.now().toString(),
            project_id: quote.project_id || '',
            estimate_id: quote.estimate_id || '',
            projectName: 'Unknown Project',
            client: 'Unknown Client',
            payee_id: quote.payee_id || '',
            quotedBy: 'Unknown Payee',
            dateReceived: new Date(),
            quoteNumber: 'INVALID',
            status: QuoteStatus.PENDING,
            includes_materials: true,
            includes_labor: true,
            lineItems: [],
            subtotals: { labor: 0, subcontractors: 0, materials: 0, equipment: 0, other: 0 },
            total: 0,
            createdAt: new Date()
          };
        }
      });

      // Transform estimates to match the expected Estimate type with error handling
      const transformedEstimates: Estimate[] = (estimatesData || []).map(estimate => {
        try {
          // Helper function to safely parse numbers
          const safeNumber = (value: any, defaultValue: number = 0): number => {
            const parsed = typeof value === 'string' ? parseFloat(value) : Number(value);
            return isNaN(parsed) || !isFinite(parsed) ? defaultValue : parsed;
          };

          // Helper function to safely parse dates
          const safeDate = (dateStr: any): Date => {
            if (!dateStr) return new Date();
            const date = new Date(dateStr);
            return isNaN(date.getTime()) ? new Date() : date;
          };

          // Handle nested Supabase response (could be object, array, or null)
          const projectData = Array.isArray(estimate.projects) ? estimate.projects[0] : estimate.projects;

          return {
            id: estimate.id || '',
            project_id: estimate.project_id || '',
            project_name: projectData?.project_name || '',
            client_name: projectData?.client_name || '',
            project_number: projectData?.project_number || undefined,
            estimate_number: estimate.estimate_number || '',
            revision_number: safeNumber(estimate.revision_number, 1),
            date: safeDate(estimate.date_created),
            date_created: safeDate(estimate.date_created),
            total_amount: safeNumber(estimate.total_amount),
            status: estimate.status || 'draft',
            notes: estimate.notes || undefined,
            contingency_percent: safeNumber(estimate.contingency_percent, 10.0),
            contingency_amount: safeNumber(estimate.contingency_amount),
            contingency_used: safeNumber(estimate.contingency_used),
            version_number: safeNumber(estimate.version_number, 1),
            parent_estimate_id: estimate.parent_estimate_id || undefined,
            is_current_version: estimate.is_current_version ?? true,
            valid_for_days: safeNumber(estimate.valid_for_days, 30),
            created_at: safeDate(estimate.created_at),
            updated_at: safeDate(estimate.updated_at),
            createdAt: safeDate(estimate.created_at),
            lineItems: (estimate.estimate_line_items || []).map((item: any) => ({
              id: item.id || '',
              category: item.category,
              description: item.description || '',
              quantity: safeNumber(item.quantity, 1),
              pricePerUnit: safeNumber(item.price_per_unit, 0),
              total: safeNumber(item.total),
              unit: item.unit || undefined,
              costPerUnit: safeNumber(item.cost_per_unit),
              markupPercent: item.markup_percent ? safeNumber(item.markup_percent) : null,
              markupAmount: item.markup_amount ? safeNumber(item.markup_amount) : null,
              totalCost: safeNumber(item.total_cost),
              totalMarkup: safeNumber(item.total_markup),
              sortOrder: safeNumber(item.sort_order)
            })),
            defaultMarkupPercent: 25,
            targetMarginPercent: 20
          };
        } catch (error) {
          console.error('Error transforming estimate:', error, estimate);
          // Return a minimal valid estimate object to prevent crashes
          return {
            id: estimate.id || Date.now().toString(),
            project_id: estimate.project_id || '',
            project_name: 'Unknown Project',
            client_name: 'Unknown Client',
            estimate_number: 'INVALID',
            revision_number: 1,
            date: new Date(),
            date_created: new Date(),
            total_amount: 0,
            status: 'draft',
            contingency_percent: 10.0,
            contingency_used: 0,
            version_number: 1,
            is_current_version: true,
            valid_for_days: 30,
            created_at: new Date(),
            updated_at: new Date(),
            createdAt: new Date(),
            lineItems: [],
            defaultMarkupPercent: 25,
            targetMarginPercent: 20
          };
        }
      });

      // Sort estimates by project number (lowest first)
      transformedEstimates.sort((a, b) => {
        const numA = a.project_number || '';
        const numB = b.project_number || '';
        return numA.localeCompare(numB, undefined, { numeric: true });
      });

      setQuotes(transformedQuotes);
      setEstimates(transformedEstimates);

      if (silent && currentViewedQuoteIdRef.current) {
        const updated = transformedQuotes.find((q) => q.id === currentViewedQuoteIdRef.current);
        if (updated) setSelectedQuote(updated);
      }
    } catch (error) {
      console.error('Error loading data:', error);
      toast.error("Failed to load quotes and estimates.");
    } finally {
      if (!silent) setLoading(false);
    }
  };

  const handleSaveQuote = async (quote: Quote) => {
    try {
      if (selectedQuote) {
        // Update existing quote
        // Extract sequence number from quote_number (e.g., "225-012-QTE-01-02" → 2)
        const sequenceNumber = parseInt(quote.quoteNumber.split('-').pop() || '1', 10);
        
        const { error } = await supabase
          .from('quotes')
          .update({
            project_id: quote.project_id,
            estimate_id: quote.estimate_id,
            payee_id: quote.payee_id,
            quote_number: quote.quoteNumber,
            sequence_number: sequenceNumber,
            date_received: quote.dateReceived.toISOString().split('T')[0],
            status: quote.status,
            accepted_date: quote.accepted_date ? quote.accepted_date.toISOString() : null,
            valid_until: quote.valid_until ? quote.valid_until.toISOString().split('T')[0] : null,
            rejection_reason: quote.rejection_reason,
            estimate_line_item_id: quote.estimate_line_item_id,
            includes_materials: quote.includes_materials,
            includes_labor: quote.includes_labor,
            total_amount: quote.total,
            notes: quote.notes,
            attachment_url: quote.attachment_url,
            discount_type: quote.discount_type ?? null,
            discount_value: quote.discount_value ?? 0,
            updated_at: new Date().toISOString()
          })
          .eq('id', quote.id);

        if (error) throw error;
        
        // Update line items - delete existing and insert new ones
        await supabase.from('quote_line_items').delete().eq('quote_id', quote.id);
        
        if (quote.lineItems.length > 0) {
          const { error: lineItemsError } = await supabase
            .from('quote_line_items')
            .insert(quote.lineItems.map(item => ({
              quote_id: quote.id,
              estimate_line_item_id: item.estimateLineItemId,
              change_order_line_item_id: item.changeOrderLineItemId || null,
              category: item.category,
              description: item.description,
              quantity: item.quantity,
              rate: item.pricePerUnit,
              cost_per_unit: item.costPerUnit || 0,
              markup_percent: item.markupPercent,
              markup_amount: item.markupAmount,
              sort_order: 0
            })));

          if (lineItemsError) throw lineItemsError;
        }
      } else {
        // Create new quote with retry logic for duplicate quote numbers
        let quoteData;
        let quoteError;
        let retryAttempt = 0;
        const maxRetries = 1;
        
        while (retryAttempt <= maxRetries) {
          // Extract sequence number from quote_number (e.g., "225-012-QTE-01-02" → 2)
          const sequenceNumber = parseInt(quote.quoteNumber.split('-').pop() || '1', 10);
          
          const insertResult = await supabase
            .from('quotes')
            .insert({
              project_id: quote.project_id,
              estimate_id: quote.estimate_id,
              payee_id: quote.payee_id,
              quote_number: quote.quoteNumber,
              sequence_number: sequenceNumber,
              date_received: quote.dateReceived.toISOString().split('T')[0],
              status: quote.status,
              accepted_date: quote.accepted_date ? quote.accepted_date.toISOString() : null,
              valid_until: quote.valid_until ? quote.valid_until.toISOString().split('T')[0] : null,
              rejection_reason: quote.rejection_reason,
              estimate_line_item_id: quote.estimate_line_item_id,
              includes_materials: quote.includes_materials,
              includes_labor: quote.includes_labor,
              total_amount: quote.total,
              notes: quote.notes,
              attachment_url: quote.attachment_url,
              discount_type: quote.discount_type ?? null,
              discount_value: quote.discount_value ?? 0
            })
            .select()
            .single();
          
          quoteData = insertResult.data;
          quoteError = insertResult.error;
          
          // Check if it's a duplicate key error (PostgreSQL code 23505)
          if (quoteError && quoteError.code === '23505' && retryAttempt < maxRetries) {
            // Regenerate quote number and retry
            const { data: newQuoteNumber, error: rpcError } = await supabase
              .rpc('generate_quote_number', {
                project_number_param: quote.project_number || '',
                project_id_param: quote.project_id,
                estimate_id_param: quote.estimate_id
              });
            
            if (rpcError || !newQuoteNumber) {
              toast.error("Failed to generate new quote number");
              throw quoteError;
            }
            
            quote.quoteNumber = newQuoteNumber;
            retryAttempt++;
            continue;
          }
          
          break;
        }

        if (quoteError) throw quoteError;

        // Insert line items
        if (quote.lineItems.length > 0) {
          const { error: lineItemsError } = await supabase
            .from('quote_line_items')
            .insert(quote.lineItems.map(item => ({
              quote_id: quoteData.id,
              estimate_line_item_id: item.estimateLineItemId,
              change_order_line_item_id: item.changeOrderLineItemId || null,
              category: item.category,
              description: item.description,
              quantity: item.quantity,
              rate: item.pricePerUnit,
              cost_per_unit: item.costPerUnit || 0,
              markup_percent: item.markupPercent,
              markup_amount: item.markupAmount,
              sort_order: 0
            })));

          if (lineItemsError) throw lineItemsError;
        }
      }

      await fetchData(); // Refresh the data

      toast.success(selectedQuote ? "Quote Updated" : "Quote Created", { description: `Quote ${quote.quoteNumber} has been ${selectedQuote ? 'updated' : 'created'} successfully.` });

      // Navigate back to originating page if returnUrl exists, otherwise
      // return to the quotes list.
      if (returnUrl) {
        setTimeout(() => {
          navigate(returnUrl);
          setReturnUrl(null);
        }, 500);
      } else {
        navigate('/quotes');
      }
    } catch (error) {
      console.error('Error saving quote:', error);
      console.error('Error details:', JSON.stringify(error, null, 2));
      toast.error(error?.message || "Failed to save quote. Please try again.");
    }
  };

  const handleDeleteQuote = async (quoteId: string) => {
    try {
      // Delete line items first
      await supabase.from('quote_line_items').delete().eq('quote_id', quoteId);
      
      // Delete the quote
      const { error } = await supabase.from('quotes').delete().eq('id', quoteId);
      
      if (error) throw error;
      
      await fetchData(); // Refresh the data
      
      toast.success("Quote Deleted", { description: "The quote has been successfully deleted." });
    } catch (error) {
      console.error('Error deleting quote:', error);
      toast.error("Failed to delete quote. Please try again.");
    }
  };

  const handleEditQuote = (quote: Quote) => {
    navigate(`/quotes/${quote.id}/edit`);
  };

  const handleViewQuote = (quote: Quote) => {
    navigate(`/quotes/${quote.id}`);
  };

  const handleCompareQuote = (quote: Quote) => {
    navigate(`/quotes/${quote.id}/compare`);
  };

  const handleAcceptQuote = async (updatedQuote: Quote) => {
    // Update the local state immediately for UI responsiveness
    setQuotes(prev => prev.map(q => q.id === updatedQuote.id ? updatedQuote : q));
    
    // Optionally refresh data to ensure consistency
    await fetchData();
  };

  const handleExpireQuotes = async (expiredQuoteIds: string[]) => {
    // Update the local state immediately for UI responsiveness
    setQuotes(prev => prev.map(q => 
      expiredQuoteIds.includes(q.id) 
        ? { ...q, status: QuoteStatus.EXPIRED }
        : q
    ));
    
    // Optionally refresh data to ensure consistency
    await fetchData();
  };

  const selectedEstimate = selectedQuote ? 
    estimates.find(est => est.project_id === selectedQuote.project_id) : undefined;

  if (loading) {
    return <BrandedLoader message="Loading quotes..." />;
  }

  return (
    <MobilePageWrapper>
      <PageHeader
        icon={FileText}
        title={view === 'list' ? 'Quotes' : 
               view === 'create' ? 'Create New Quote' :
               view === 'edit' ? 'Edit Quote' :
               view === 'view' ? 'View Quote' :
               'Compare Quote'}
        description={view === 'list' ? 'Manage customer quotes and proposals' :
               view === 'create' ? 'Enter quote details below' :
               view === 'edit' ? 'Update quote details' :
               view === 'view' ? 'Review quote details' :
               selectedQuote ? `Compare quote ${selectedQuote.quoteNumber} against estimate` : ''}
        actions={
          view === 'list' ? (
            <>
              <Button 
                variant="ghost" 
                size="sm"
                onClick={() => setShowExportModal(true)}
                className="hidden sm:flex"
              >
                <Download className="h-4 w-4 mr-2" />
                Export
              </Button>
              <Button onClick={() => navigate('/quotes/new')} size="sm" className="hidden sm:flex">
                <Plus className="h-4 w-4 mr-2" />
                New Quote
              </Button>
            </>
          ) : undefined
        }
      />

      {/* Content */}
      {view === 'list' && (
        <div>
          <QuoteFilters
            filters={searchFilters}
            onFiltersChange={setSearchFilters}
            resultCount={filteredQuotes.length}
            clients={clients}
            payees={payees}
          />
          <QuotesList
            quotes={filteredQuotes}
            estimates={estimates}
            onView={handleViewQuote}
            onEdit={handleEditQuote}
            onDelete={handleDeleteQuote}
            onCompare={handleCompareQuote}
            onExpire={handleExpireQuotes}
            onCreateNew={() => navigate('/quotes/new')}
            onRefresh={fetchData}
          />
        </div>
      )}

      {view === 'create' && (
        <>
          {returnUrl && (
            <div className="mb-3">
              <AppBreadcrumbs
                items={[
                  {
                    label: returnUrl.includes('/projects/') ? 'Project Estimates' : 'Estimates',
                    href: returnUrl,
                  },
                  { label: 'Create Quote' },
                ]}
              />
            </div>
          )}
          <QuoteForm
            estimates={estimates}
            preSelectedEstimateId={preSelectedEstimateId}
            onSave={handleSaveQuote}
            onCancel={() => {
              setPreSelectedEstimateId(undefined);
              if (returnUrl) {
                navigate(returnUrl);
                setReturnUrl(null);
              } else {
                navigate('/quotes');
              }
            }}
          />
        </>
      )}

      {view === 'edit' && selectedQuote && (
        <QuoteForm
          estimates={estimates}
          initialQuote={selectedQuote}
          onSave={handleSaveQuote}
          onCancel={() => navigate(`/quotes/${selectedQuote.id}`)}
        />
      )}

      {view === 'view' && selectedQuote && (
        <>
          <QuoteViewHero
            quote={selectedQuote}
            variance={getSignedCostVariance(selectedQuote, estimates)}
            margin={getMarginIfAccepted(selectedQuote, estimates)}
            currentStatus={viewedQuoteStatus}
            hasGeneratedContract={quoteContracts.length > 0}
            peerCount={countLineItemPeerQuotes(selectedQuote, quotes)}
            onStatusChange={(newStatus) => {
              setViewedQuoteStatus(newStatus);
              setSelectedQuote((prev) => (prev ? { ...prev, status: newStatus } : undefined));
              fetchData();
            }}
            onEdit={() => navigate(`/quotes/${selectedQuote.id}/edit`)}
            onGenerateContract={() => setShowContractModal(true)}
            onCompare={() => navigate(`/quotes/${selectedQuote.id}/compare`)}
          />
          <QuoteCoverageCard quote={selectedQuote} estimates={estimates} />
          <QuoteDocumentsCard
            quote={selectedQuote}
            contracts={quoteContracts}
            contractsLoading={false}
            onDeleteContract={handleDeleteContract}
            onAttachmentChange={() => fetchData()}
          />
          <QuoteNotesCard
            notes={selectedQuote.notes}
            rejectionReason={selectedQuote.rejection_reason}
          />
          <ContractGenerationModal
            open={showContractModal}
            onOpenChange={setShowContractModal}
            projectId={selectedQuote.project_id}
            estimateId={selectedQuote.estimate_id}
            quoteId={selectedQuote.id}
            payeeId={selectedQuote.payee_id}
            onSuccess={(result) => {
              toast.success("Contract generated", { description: result.docxUrl
                  ? "Download available from the project's Documents > Contracts tab."
                  : `Contract ${result.contractNumber} created.` });
              setShowContractModal(false);
              fetchData();
              // Refetch contracts to show the newly generated one
              if (selectedQuote?.id) {
                supabase
                  .from("contracts")
                  .select("*")
                  .eq("quote_id", selectedQuote.id)
                  .order("created_at", { ascending: false })
                  .then(({ data }) => {
                    if (data) setQuoteContracts(data as unknown as Contract[]);
                  });
              }
            }}
          />
        </>
      )}

      {view === 'compare' && selectedQuote && (
        <QuoteComparisonPeer
          quote={selectedQuote}
          quotes={quotes}
          estimates={estimates}
          onBack={() => navigate(`/quotes/${selectedQuote.id}`)}
          onOpenPeer={(peerId) => navigate(`/quotes/${peerId}`)}
        />
      )}

      <QuoteExportModal
        isOpen={showExportModal}
        onClose={() => setShowExportModal(false)}
        filters={searchFilters}
      />

      {/* Mobile FAB */}
      {isMobile && view === 'list' && (
        <>
          {/* In-flow room for the floating button, so at the end of the list it
              does not sit on top of the last row. */}
          <div className="h-20" aria-hidden="true" />
          <Button
          variant="default"
          onClick={() => navigate('/quotes/new')}
          size="icon"
          className="fixed bottom-6 right-6 h-14 w-14 rounded-full shadow-lg z-50"
        >
          <Plus className="h-6 w-6" />
        </Button>
        </>
      )}
    </MobilePageWrapper>
  );
};

export default Quotes;