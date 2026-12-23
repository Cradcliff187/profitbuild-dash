import { useState, useEffect, useMemo, useRef } from "react";
import { keepTypedQuoteLines } from "@/utils/quoteLineSelection";
import { useBusyAction } from "@/hooks/useBusyAction";
import { Save, Plus, TrendingUp, TrendingDown, FileText, Download, Eye, Printer, MoreHorizontal, Trash2, Check, ChevronsUpDown, AlertTriangle } from "lucide-react";
import { format } from "date-fns";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { DatePickerPopover } from "@/components/ui/date-picker-popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { cn, formatCurrency } from "@/lib/utils";
import { ProjectSelector } from "./ProjectSelector";
import { PayeeSelector } from "./PayeeSelector";
import { EstimateSelector } from "./EstimateSelector";
import { QuoteAttachmentUpload } from "./QuoteAttachmentUpload";
import { Info } from "lucide-react";
import { Estimate, LineItem, LineItemCategory, CATEGORY_DISPLAY_MAP } from "@/types/estimate";
import { Quote, QuoteLineItem, QuoteStatus } from "@/types/quote";
import { Payee, PayeeType } from "@/types/payee";
import { toast } from "sonner";
import { useIsMobile } from "@/hooks/use-mobile";
import { supabase } from "@/integrations/supabase/client";
import { calculateQuoteFinancials, calculateQuoteTotalProfit, calculateQuoteProfitMargin, getProfitStatus } from "@/utils/quoteFinancials";
import { calculateEstimateFinancials } from "@/utils/estimateFinancials";
import { DiscountInput, computeDiscountAmount } from "@/components/forms/DiscountInput";
import { OfficeDocumentPreviewModal } from "@/components/OfficeDocumentPreviewModal";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger, DropdownMenuLabel } from "@/components/ui/dropdown-menu";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

interface QuoteValidationResult {
  isValid: boolean;
  error?: string;
  severity?: 'critical' | 'warning';
}

const validateQuoteAmount = (costPerUnit: number, quantity: number, estimateLineItem?: LineItem): QuoteValidationResult => {
  if (!estimateLineItem) return { isValid: true };
  
  const quoteAmount = costPerUnit * quantity;
  const clientPrice = estimateLineItem.pricePerUnit * quantity;
  const estimatedCost = estimateLineItem.costPerUnit * quantity;
  
  // Quote cost >= client price: this line would lose money. That's a legitimate
  // (if unwelcome) situation — the vendor came in over what we're billing the
  // client — so the quote MUST stay savable. Surface it as a WARNING, not a hard
  // block, so it still flags possible price/cost confusion without contradicting
  // the "quotes can exceed the estimate and still save" design (see the
  // Variance vs. Estimate row + its "the quote will still save" tooltip).
  if (quoteAmount >= clientPrice) {
    return {
      isValid: false,
      error: `Vendor cost (${formatCurrency(quoteAmount)}) equals/exceeds client price (${formatCurrency(clientPrice)}) — this quote loses money on this line. Confirm you entered the vendor COST, not the client price.`,
      severity: 'warning'
    };
  }
  
  // Warning: Quote cost >20% higher than estimate
  if (quoteAmount > estimatedCost * 1.2) {
    return {
      isValid: false,
      error: `Vendor cost (${formatCurrency(quoteAmount)}) is 20% higher than estimated cost (${formatCurrency(estimatedCost)}). Please verify this is the vendor cost, not client price.`,
      severity: 'warning'
    };
  }
  
  return { isValid: true };
};

/** Minimal contract shape for showing generated contracts in the Quote Document section */
export interface GeneratedContractForQuote {
  id: string;
  contract_number: string | null;
  internal_reference: string | null;
  docx_url: string | null;
  pdf_url: string | null;
  agreement_date?: string;
  /** When present (e.g. full Contract from API), show amount and status badge to match Documents area */
  subcontract_price?: number;
  status?: string;
}

interface QuoteFormProps {
  estimates: Estimate[];
  initialQuote?: Quote;
  preSelectedEstimateId?: string;
  /** May return a promise; the Save button stays busy until it settles. */
  onSave: (quote: Quote) => void | Promise<void>;
  onCancel: () => void;
  mode?: 'edit' | 'view';
  /** When provided, generated contract(s) for this quote are shown in the Quote Document section */
  generatedContractsForQuote?: GeneratedContractForQuote[];
  /** Project number for generated contract labels (e.g. "Contract • 225-001 • Payee") */
  projectNumber?: string;
  /** Payee name for generated contract labels */
  payeeName?: string;
  /** Called when user confirms delete of a generated contract; parent should delete contract and refetch */
  onDeleteContract?: (contractId: string) => void | Promise<void>;
  /** When creating a quote from an existing imported document: the document's public URL, pre-attached without re-upload */
  initialAttachmentUrl?: string;
  /** Display name for the pre-attached document */
  initialAttachmentName?: string;
  /** The source project_documents id to relink to the new quote on save (Phase 1: create-quote-from-document) */
  sourceDocumentId?: string;
}

export const QuoteForm = ({ estimates, initialQuote, preSelectedEstimateId, onSave, onCancel, mode = 'edit', generatedContractsForQuote, projectNumber, payeeName, onDeleteContract, initialAttachmentUrl, initialAttachmentName, sourceDocumentId }: QuoteFormProps) => {
  const isMobile = useIsMobile();
  const isEdit = !!initialQuote;
  const isViewMode = mode === 'view';
  // Making a NEW quote: the phone layout lists every line so they can be ticked.
  // Editing or viewing keeps listing only the quote's own lines.
  const pickingLines = !isViewMode && !initialQuote;
  
  // Initialize selectedEstimate synchronously when editing
  const [selectedEstimate, setSelectedEstimate] = useState<Estimate | undefined>(() => {
    if (!initialQuote) return undefined;
    // Try to resolve immediately from provided estimates
    return estimates.find(e => e.id === initialQuote.estimate_id) || undefined;
  });
  const [selectedProjectId, setSelectedProjectId] = useState<string | undefined>();
  const [projectComboOpen, setProjectComboOpen] = useState(false);
  const [selectedLineItemIds, setSelectedLineItemIds] = useState<string[]>([]);
  const [selectedPayee, setSelectedPayee] = useState<Payee>();
  const [dateReceived, setDateReceived] = useState<Date>(new Date());
  const [status, setStatus] = useState<QuoteStatus>(QuoteStatus.PENDING);
  const [validUntil, setValidUntil] = useState<Date>();
  const [notes, setNotes] = useState("");
  const [attachmentUrl, setAttachmentUrl] = useState<string>(initialAttachmentUrl || "");
  const [lineItems, setLineItems] = useState<QuoteLineItem[]>([]);
  const [validationErrors, setValidationErrors] = useState<Record<string, QuoteValidationResult>>({});
  const [changeOrderLineItems, setChangeOrderLineItems] = useState<any[]>([]);
  const [existingQuotesCoverage, setExistingQuotesCoverage] = useState<Record<string, {
    count: number;
    lowestCost: number | null;
    hasAccepted: boolean;
  }>>({});
  const [previewContractOpen, setPreviewContractOpen] = useState(false);
  const [previewContractUrl, setPreviewContractUrl] = useState<string | null>(null);
  const [previewContractFileName, setPreviewContractFileName] = useState<string>('');
  const [deleteContractDialogOpen, setDeleteContractDialogOpen] = useState(false);
  const [contractToDeleteId, setContractToDeleteId] = useState<string | null>(null);
  const [discountType, setDiscountType] = useState<'percent' | 'fixed' | null>(
    initialQuote?.discount_type ?? null
  );
  const [discountValue, setDiscountValue] = useState<number>(
    initialQuote?.discount_value ?? 0
  );
  const handleDiscountChange = (type: 'percent' | 'fixed' | null, value: number) => {
    setDiscountType(type);
    setDiscountValue(value);
  };

  // Auto-select estimate when navigating from project details
  useEffect(() => {
    if (preSelectedEstimateId && !selectedEstimate && !initialQuote) {
      const estimate = estimates.find(e => e.id === preSelectedEstimateId);
      if (estimate) {
        setSelectedProjectId(estimate.project_id); // Auto-select project
        setSelectedEstimate(estimate); // Auto-select estimate
      }
    }
  }, [preSelectedEstimateId, estimates, selectedEstimate, initialQuote]);

  // Creating a quote from an imported document: the attachment URL arrives
  // asynchronously (QuoteNewRoute fetches the doc after mount), so the useState
  // initializer above captured `undefined`. Sync it in once it's available.
  // New-quote only, and only when there's no current attachment — so clearing
  // it via Remove (sets attachmentUrl="") sticks instead of being re-seeded.
  useEffect(() => {
    if (!initialQuote && initialAttachmentUrl && !attachmentUrl) {
      setAttachmentUrl(initialAttachmentUrl);
    }
  }, [initialAttachmentUrl, initialQuote]); // eslint-disable-line react-hooks/exhaustive-deps

  // Create unique project list from estimates
  const uniqueProjects = useMemo(() => {
    const projectMap = new Map();
    estimates.forEach(est => {
      if (est.project_id && !projectMap.has(est.project_id)) {
        projectMap.set(est.project_id, {
          id: est.project_id,
          project_number: est.project_number,
          project_name: est.project_name,
          client_name: est.client_name
        });
      }
    });
    return Array.from(projectMap.values()).sort((a, b) => 
      (a.project_number || '').localeCompare(b.project_number || '', undefined, { numeric: true })
    );
  }, [estimates]);

  // Filter estimates by selected project
  const projectEstimates = useMemo(() => {
    if (!selectedProjectId) return [];
    return estimates.filter(est => est.project_id === selectedProjectId);
  }, [estimates, selectedProjectId]);

  const generateQuoteNumber = async (projectId: string, projectNumber: string, estimateId: string) => {
    try {
      const { data, error } = await supabase.rpc('generate_quote_number', {
        project_number_param: projectNumber,
        project_id_param: projectId,
        estimate_id_param: estimateId
      });
      
      if (error) {
        console.error('Error generating quote number:', error);
        // Fallback to timestamp-based number
        return `QTE-${Date.now().toString().slice(-6)}`;
      }
      
      return data;
    } catch (error) {
      console.error('Error generating quote number:', error);
      // Fallback to timestamp-based number  
      return `QTE-${Date.now().toString().slice(-6)}`;
    }
  };

  const createQuoteLineItemFromSource = (item: any, source: 'estimate' | 'change_order'): QuoteLineItem => ({
    id: Date.now().toString() + Math.random(),
    estimateLineItemId: source === 'estimate' ? item.id : undefined,
    changeOrderLineItemId: source === 'change_order' ? item.id : undefined,
    changeOrderNumber: source === 'change_order' ? item.change_order_number : undefined,
    category: item.category,
    description: source === 'change_order' 
      ? `[${item.change_order_number}] ${item.description}`
      : item.description,
    quantity: item.quantity,
    pricePerUnit: source === 'change_order' ? item.pricePerUnit : item.pricePerUnit,
    total: source === 'change_order' ? item.total : item.total,
    costPerUnit: source === 'change_order' ? item.costPerUnit : item.costPerUnit,
    markupPercent: null,
    markupAmount: null,
    totalCost: source === 'change_order' ? item.totalCost : item.totalCost,
    totalMarkup: 0
  });

  const createNewQuoteLineItem = (): QuoteLineItem => ({
    id: Date.now().toString() + Math.random(),
    category: LineItemCategory.LABOR,
    description: '',
    quantity: 0,
    pricePerUnit: 0,
    total: 0,
    costPerUnit: 0,
    markupPercent: null,
    markupAmount: null,
    totalCost: 0,
    totalMarkup: 0
  });

  // Fallback effect to resolve estimate if not found synchronously
  useEffect(() => {
    if (!isEdit) return;
    
    // Skip estimate resolution for change order quotes (they don't have an estimate)
    if (initialQuote && !initialQuote.estimate_id) return;
    
    if (!selectedEstimate && estimates.length) {
      const match = initialQuote?.estimate_id
        ? estimates.find(e => e.id === initialQuote.estimate_id)
        : undefined;
      const fallback =
        match ||
        estimates.find(e => e.is_current_version) ||
        [...estimates].sort((a, b) => b.version_number - a.version_number)[0] ||
        estimates[0];

      if (fallback) {
        setSelectedEstimate(fallback);
      }
    }
  }, [isEdit, initialQuote?.estimate_id, estimates, selectedEstimate]);

  // Seed the form from the quote ONCE per quote, not every time the quote
  // object gets a new identity. The parent's data refetches when the app comes
  // back to the front (and on any realtime nudge) and hands down fresh — but
  // identical — objects; re-seeding on those wiped whatever had been typed.
  const seededQuoteIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (initialQuote) {
      // The estimate list can arrive after the quote; pick it up without
      // touching typed values (same estimate id = no change).
      const estimate = estimates.find(e => e.id === initialQuote.estimate_id);
      if (estimate) setSelectedEstimate(prev => (prev?.id === estimate.id ? prev : estimate));
      if (seededQuoteIdRef.current === initialQuote.id) return;
      seededQuoteIdRef.current = initialQuote.id;
      setDateReceived(initialQuote.dateReceived);
      setStatus(initialQuote.status);
      setValidUntil(initialQuote.valid_until);
      setNotes(initialQuote.notes || "");
      setLineItems(initialQuote.lineItems);
      setAttachmentUrl(initialQuote.attachment_url || "");
      
      // Set selected line item IDs from existing quote line items
      const selectedIds: string[] = [];
      initialQuote.lineItems.forEach(item => {
        if (item.estimateLineItemId) {
          selectedIds.push(item.estimateLineItemId);
        }
        if (item.changeOrderLineItemId) {
          selectedIds.push(item.changeOrderLineItemId);
        }
      });
      setSelectedLineItemIds(selectedIds);
    }
  }, [initialQuote, estimates]);

  // Fetch and set payee in edit mode
  useEffect(() => {
    const loadPayee = async () => {
      if (!initialQuote?.payee_id) return;
      const { data, error } = await supabase
        .from('payees')
        .select('*')
        .eq('id', initialQuote.payee_id)
        .maybeSingle();
      if (!error && data) {
        setSelectedPayee(data as Payee);
      }
    };
    if (isEdit) loadPayee();
  }, [isEdit, initialQuote?.payee_id]);

  useEffect(() => {
    if (selectedEstimate) {
      // Fetch approved change orders for the same project (both for new and edit modes)
      const fetchChangeOrders = async () => {
        const { data, error } = await supabase
          .from('change_orders')
          .select(`
            id,
            change_order_number,
            description,
            change_order_line_items (
              id,
              category,
              description,
              quantity,
              cost_per_unit,
              price_per_unit,
              total_cost,
              total_price,
              payee_id,
              unit
            )
          `)
          .eq('project_id', selectedEstimate.project_id)
          .eq('status', 'approved');
        
        if (!error && data) {
          const allCOLineItems = data.flatMap(co => 
            co.change_order_line_items.map(item => ({
              ...item,
              source: 'change_order',
              change_order_number: co.change_order_number,
              change_order_id: co.id,
              // Map to estimate line item structure
              pricePerUnit: item.price_per_unit,
              costPerUnit: item.cost_per_unit,
              totalCost: item.total_cost,
              total: item.total_price,
            }))
          );
          setChangeOrderLineItems(allCOLineItems);
        }
      };
      
      fetchChangeOrders();
      
      // Set default valid until date only for new quotes
      if (!initialQuote) {
        const defaultValidUntil = new Date();
        defaultValidUntil.setDate(defaultValidUntil.getDate() + 30);
        setValidUntil(defaultValidUntil);
      }
    }
  }, [selectedEstimate, initialQuote]);

  // Default to no line items selected - user must manually select
  useEffect(() => {
    if (selectedEstimate && !initialQuote) {
      // Default to no line items selected
      setSelectedLineItemIds([]);
      setLineItems([]);
    }
  }, [selectedEstimate?.id, initialQuote]);

  // Fetch existing quotes coverage when estimate is selected
  useEffect(() => {
    const fetchExistingQuotes = async () => {
      if (!selectedEstimate) {
        setExistingQuotesCoverage({});
        return;
      }

      try {
        let query = supabase
          .from('quotes')
          .select(`
            id,
            status,
            quote_line_items (
              estimate_line_item_id,
              cost_per_unit,
              total_cost
            )
          `)
          .eq('estimate_id', selectedEstimate.id);

        // Only exclude current quote if editing an existing quote
        if (initialQuote?.id) {
          query = query.neq('id', initialQuote.id);
        }

        const { data: quotes, error } = await query;

        if (error) {
          console.error('Error fetching existing quotes:', error);
          return;
        }

        // Calculate coverage per line item
        const coverage: Record<string, {
          count: number;
          lowestCost: number | null;
          hasAccepted: boolean;
        }> = {};

        quotes?.forEach((quote: any) => {
          const quoteLineItems = quote.quote_line_items || [];
          quoteLineItems.forEach((qli: any) => {
            if (qli.estimate_line_item_id) {
              const lineItemId = qli.estimate_line_item_id;
              if (!coverage[lineItemId]) {
                coverage[lineItemId] = {
                  count: 0,
                  lowestCost: null,
                  hasAccepted: false
                };
              }
              coverage[lineItemId].count++;
              const cost = qli.total_cost || (qli.cost_per_unit || 0);
              if (coverage[lineItemId].lowestCost === null || cost < coverage[lineItemId].lowestCost!) {
                coverage[lineItemId].lowestCost = cost;
              }
              if (quote.status === QuoteStatus.ACCEPTED) {
                coverage[lineItemId].hasAccepted = true;
              }
            }
          });
        });

        setExistingQuotesCoverage(coverage);
      } catch (error) {
        console.error('Error processing existing quotes:', error);
      }
    };

    fetchExistingQuotes();
  }, [selectedEstimate?.id, initialQuote?.id]);

  // Update line items when selection changes
  useEffect(() => {
    if (selectedEstimate && !initialQuote && selectedLineItemIds.length > 0) {
      // Combine all sources
      const allItems = [
        ...selectedEstimate.lineItems.map(item => ({ ...item, source: 'estimate' as const })),
        ...changeOrderLineItems
      ];
      
      const selectedItems = allItems.filter(item => 
        selectedLineItemIds.includes(item.id)
      );

      // Filter out internal labor items
      const validItems = selectedItems.filter(item => 
        !(item.source === 'estimate' && (
          item.category === LineItemCategory.LABOR || 
          item.category === LineItemCategory.MANAGEMENT
        ))
      );

      // Lines that are still ticked keep what was typed on them; only a newly
      // ticked line is built from the estimate. Rebuilding them all here reset
      // the costs already entered whenever another line was ticked.
      setLineItems(prev =>
        keepTypedQuoteLines(prev, validItems, item => createQuoteLineItemFromSource(item, item.source))
      );
    } else if (selectedEstimate && !initialQuote && selectedLineItemIds.length === 0) {
      setLineItems([]);
    }
  }, [selectedLineItemIds, selectedEstimate, changeOrderLineItems, initialQuote]);

  const toggleLineItemSelection = (lineItemId: string) => {
    setSelectedLineItemIds(prev => 
      prev.includes(lineItemId) 
        ? prev.filter(id => id !== lineItemId)
        : [...prev, lineItemId]
    );
  };

  const selectAllLineItems = () => {
    // Only select eligible items (exclude internal labor/management)
    const eligibleEstimateIds = selectedEstimate?.lineItems
      .filter(item => item.category !== LineItemCategory.LABOR && item.category !== LineItemCategory.MANAGEMENT)
      .map(item => item.id) || [];
    const allIds = [
      ...eligibleEstimateIds,
      ...changeOrderLineItems.map(item => item.id)
    ];
    setSelectedLineItemIds(allIds);
  };

  const clearAllLineItems = () => {
    setSelectedLineItemIds([]);
  };

  const updateLineItem = (id: string, field: keyof QuoteLineItem, value: any) => {
    setLineItems(prev =>
      prev.map(item => {
        if (item.id === id) {
          const updated = { ...item, [field]: value };
          
          // Safely parse and validate numeric values
          const parseNumber = (val: any): number => {
            const parsed = typeof val === 'string' ? parseFloat(val) : Number(val);
            return isNaN(parsed) || !isFinite(parsed) ? 0 : parsed;
          };
          
          // For quotes, price per unit is locked to estimate price
          // Only quantity affects the total revenue
          if (field === 'quantity') {
            const quantity = parseNumber(updated.quantity);
            updated.quantity = quantity;
            updated.total = quantity * updated.pricePerUnit; // Keep estimate price
          }
          
          if (field === 'quantity' || field === 'costPerUnit') {
            const quantity = parseNumber(updated.quantity);
            const costPerUnit = parseNumber(updated.costPerUnit);
            updated.quantity = quantity;
            updated.costPerUnit = costPerUnit;
            updated.totalCost = quantity * costPerUnit;
            
            // Validate quote amount when cost changes (only if we have an estimate to compare against)
            if ((field === 'costPerUnit' || field === 'quantity') && selectedEstimate) {
              const estimateLineItem = selectedEstimate.lineItems.find(est => est.id === updated.estimateLineItemId);
              const validation = validateQuoteAmount(costPerUnit, quantity, estimateLineItem);
              setValidationErrors(prev => ({
                ...prev,
                [id]: validation
              }));
            }
          }
          
          // Ensure all numeric fields are valid numbers
          if (field === 'quantity') updated.quantity = parseNumber(value);
          if (field === 'costPerUnit') updated.costPerUnit = parseNumber(value);
          // pricePerUnit is locked to estimate value
          
          return updated;
        }
        return item;
      })
    );
  };

  const removeLineItem = (id: string) => {
    setLineItems(prev => prev.filter(item => item.id !== id));
  };

  const addLineItem = () => {
    setLineItems(prev => [...prev, createNewQuoteLineItem()]);
  };

  const getProfitColor = (profit: number) => {
    if (profit > 0) return "text-green-600";
    if (profit < 0) return "text-destructive";
    return "text-muted-foreground";
  };

  const getProfitIcon = (profit: number) => {
    if (profit > 0) return <TrendingUp className="h-3 w-3" />;
    if (profit < 0) return <TrendingDown className="h-3 w-3" />;
    return null;
  };

  const formatProfit = (estimatePrice: number, vendorCost: number, quantity: number = 1) => {
    const profitPerUnit = estimatePrice - vendorCost;
    const totalProfit = profitPerUnit * quantity;
    const marginPercent = estimatePrice > 0 ? (profitPerUnit / estimatePrice) * 100 : 0;
    
    return `${formatCurrency(totalProfit)} (${marginPercent.toFixed(1)}%)`;
  };

  const determineQuoteIncludes = (lineItems: QuoteLineItem[]) => {
    const includes_materials = lineItems.some(item => 
      item.category === LineItemCategory.MATERIALS
    );
    
    const includes_labor = lineItems.some(item => 
      item.category === LineItemCategory.LABOR
    );
    
    return { includes_materials, includes_labor };
  };

  const handleSave = async () => {
    if (!selectedEstimate && !initialQuote) {
      toast.error("Please select a project estimate.");
      return;
    }

    if (!selectedPayee) {
      toast.error("Please select a payee/vendor.");
      return;
    }

    // Only validate line item selection if we have an estimate (not for change order quotes)
    if (selectedEstimate && selectedLineItemIds.length === 0) {
      toast.error("Please select at least one line item to quote.");
      return;
    }

    if (lineItems.every(item => !item.description.trim())) {
      toast.error("Please add at least one line item.");
      return;
    }

    // Validate all line items before saving
    const validLineItems = lineItems.filter(item => item.description.trim());
    let hasErrors = false;
    let hasWarnings = false;
    
    validLineItems.forEach(item => {
      const estimateLineItem = selectedEstimate?.lineItems.find(est => est.id === item.estimateLineItemId);
      const validation = validateQuoteAmount(item.costPerUnit, item.quantity, estimateLineItem);
      
      if (!validation.isValid) {
        if (validation.severity === 'critical') {
          hasErrors = true;
        } else {
          hasWarnings = true;
        }
        setValidationErrors(prev => ({
          ...prev,
          [item.id]: validation
        }));
      }
    });

    // Prevent save if critical errors exist
    if (hasErrors) {
      toast.error("Please fix the critical validation errors before saving.");
      return;
    }

    // Show warning confirmation if warnings exist
    if (hasWarnings) {
      const proceed = window.confirm(
        "One or more lines have a negative margin (vendor cost meets/exceeds the client price) or a cost well above the estimate. This can be correct when a vendor comes in over budget — just verify the amounts are vendor COSTS, not client prices. Save this quote anyway?"
      );
      if (!proceed) return;
    }

    const financials = calculateQuoteFinancials(lineItems);
    const { includes_materials, includes_labor } = determineQuoteIncludes(lineItems.filter(item => item.description.trim()));

    let quoteNumber = initialQuote?.quoteNumber;
    if (!quoteNumber) {
      if (selectedEstimate) {
        const { data: projectData, error: projectError } = await supabase
          .from('projects')
          .select('project_number')
          .eq('id', selectedEstimate.project_id)
          .single();

        if (projectError) {
          console.error('Error fetching project:', projectError);
          // Fallback to old format if project fetch fails
          quoteNumber = `QTE-${Date.now().toString().slice(-6)}`;
        } else {
          quoteNumber = await generateQuoteNumber(
            selectedEstimate.project_id, 
            projectData.project_number, 
            selectedEstimate.id
          );
        }
      } else {
        // No estimate (e.g., change order quote) - fallback number
        quoteNumber = `QTE-${Date.now().toString().slice(-6)}`;
      }
    }

    const quote: Quote = {
      id: initialQuote?.id || Date.now().toString(),
      project_id: selectedEstimate?.project_id || initialQuote!.project_id,
      estimate_id: selectedEstimate?.id || initialQuote?.estimate_id,
      projectName: selectedEstimate?.project_name || initialQuote?.projectName || '',
      client: selectedEstimate?.client_name || initialQuote?.client || '',
      payee_id: selectedPayee.id,
      quotedBy: selectedPayee.payee_name,
      dateReceived,
      status,
      valid_until: validUntil,
      accepted_date: status === QuoteStatus.ACCEPTED ? new Date() : undefined,
      quoteNumber,
      includes_materials,
      includes_labor,
      lineItems: lineItems.filter(item => item.description.trim()),
      subtotals: {
        labor: 0,
        subcontractors: 0,
        materials: 0,
        equipment: 0,
        other: 0
      },
      total: financials.totalCost,
      notes: notes.trim() || undefined,
      attachment_url: attachmentUrl || undefined,
      createdAt: initialQuote?.createdAt || new Date(),
      discount_type: discountType,
      discount_value: discountValue,
      // Relink the imported document to this quote on save (only when seeded from one and still carrying its file)
      sourceDocumentId: sourceDocumentId && attachmentUrl ? sourceDocumentId : undefined,
    };

    // "Saving" state — shown only AFTER all validation + warning confirmation has
    // passed, so it can never appear alongside a "fix validation errors" toast
    // (the old placement fired it before validation, producing contradictory toasts).
    toast.info("Saving Quote", { description: "Processing quote details..." });
    // Awaited so the button stays busy until the save has finished (the parent's
    // handler is async and navigates away on success).
    await onSave(quote);
    // Success toast moved to Quotes.tsx handleSaveQuote (shown after DB confirms save)
  };

  // The save button never disabled itself. On /quotes/new a duplicate-number
  // error is retried with a fresh number, so a double tap made two quotes; two
  // overlapping updates could double the line items. One save at a time.
  const [saveOnce, saving] = useBusyAction(handleSave);

  // Change order quotes don't need an estimate - show loading only if we're expecting an estimate
  if (!selectedEstimate) {
    const isChangeOrderQuote = isEdit && initialQuote && !initialQuote.estimate_id;
    
    if (isEdit && !isChangeOrderQuote) {
      return (
        <Card className="compact-card">
          <CardHeader className="p-compact">
            <CardTitle className="text-interface">Loading Quote…</CardTitle>
          </CardHeader>
          <CardContent className="p-compact text-label text-muted-foreground">
            Preparing quote for editing
          </CardContent>
        </Card>
      );
    }
  }

  // Filter estimate line items to only include those that correspond to quote line items
  const relevantEstimateLineItems = (selectedEstimate?.lineItems || []).filter(item => 
    lineItems.some(quoteItem => quoteItem.estimateLineItemId === item.id)
  );
  const estimateFinancials = calculateEstimateFinancials(relevantEstimateLineItems);
  const quoteFinancials = calculateQuoteFinancials(lineItems);
  
  // Calculate profit metrics
  const totalProfit = calculateQuoteTotalProfit(lineItems, relevantEstimateLineItems);
  const profitMargin = calculateQuoteProfitMargin(totalProfit, estimateFinancials.totalAmount);
  const profitStatus = getProfitStatus(profitMargin);

  return (
    <div className="space-y-4">
      {/* Main Form Card */}
      <Card>
        <CardHeader className="pb-4">
          <div className="flex items-center justify-between">
            <div>
              <CardTitle>
                {isViewMode ? 'Quote Details' : (initialQuote ? 'Edit Quote' : 'New Quote')}
              </CardTitle>
              {selectedEstimate && (
                <p className="text-sm text-muted-foreground mt-1">
                  {selectedEstimate.project_name} • {selectedEstimate.client_name}
                </p>
              )}
            </div>
            {initialQuote && (
              <Badge variant="outline">{initialQuote.quoteNumber}</Badge>
            )}
          </div>
        </CardHeader>
        
        <CardContent className="space-y-6">
          {/* Row 1: Project Selection → Estimate Selection */}
          {!initialQuote && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Project Dropdown */}
              <div className="space-y-2">
                <Label className="text-sm font-medium">
                  Project <span className="text-destructive">*</span>
                </Label>
                <Popover open={projectComboOpen} onOpenChange={setProjectComboOpen}>
                  <PopoverTrigger asChild>
                    <Button
                      type="button"
                      variant="outline"
                      role="combobox"
                      aria-expanded={projectComboOpen}
                      className="w-full justify-between font-normal"
                      disabled={isViewMode}
                    >
                      {selectedProjectId
                        ? (() => {
                            const p = uniqueProjects.find(pr => pr.id === selectedProjectId);
                            return p ? `${p.project_number} - ${p.project_name}` : "Select project...";
                          })()
                        : "Select project..."}
                      <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
                    <Command>
                      <CommandInput placeholder="Search project number, name, or client..." />
                      <CommandList>
                        <CommandEmpty>No projects match.</CommandEmpty>
                        <CommandGroup>
                          {uniqueProjects.map(project => (
                            <CommandItem
                              key={project.id}
                              value={`${project.project_number} ${project.project_name}`}
                              onSelect={() => {
                                setSelectedProjectId(project.id);
                                setSelectedEstimate(undefined); // Reset estimate when project changes
                                setProjectComboOpen(false);
                              }}
                            >
                              <Check
                                className={cn(
                                  "mr-2 h-4 w-4",
                                  selectedProjectId === project.id ? "opacity-100" : "opacity-0"
                                )}
                              />
                              {project.project_number} - {project.project_name}
                            </CommandItem>
                          ))}
                        </CommandGroup>
                      </CommandList>
                    </Command>
                  </PopoverContent>
                </Popover>
              </div>
              
              {/* Estimate Dropdown (only enabled after project selected) */}
              <div className="space-y-2">
                <Label className="text-sm font-medium">
                  Estimate <span className="text-destructive">*</span>
                </Label>
                <Select 
                  value={selectedEstimate?.id ?? ""} 
                  onValueChange={(value) => {
                    const estimate = estimates.find(e => e.id === value);
                    if (estimate) setSelectedEstimate(estimate);
                  }}
                  disabled={!selectedProjectId || isViewMode}
                >
                  <SelectTrigger>
                    <SelectValue placeholder={selectedProjectId ? "Select estimate..." : "Select project first"} />
                  </SelectTrigger>
                  <SelectContent>
                    {projectEstimates.map(estimate => (
                      <SelectItem key={estimate.id} value={estimate.id}>
                        {estimate.estimate_number} (v{estimate.version_number})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          )}

          {/* Row 2: Vendor, Date, Status - 3 column grid */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="space-y-2">
              <Label className="text-sm font-medium">
                Vendor <span className="text-destructive">*</span>
              </Label>
              <PayeeSelector
                value={selectedPayee?.id || ''}
                onValueChange={(payeeId, payeeName, payee) => {
                  if (payee && !isViewMode) setSelectedPayee(payee);
                }}
                placeholder="Select vendor..."
                filterInternal={false}
                defaultPayeeType={PayeeType.SUBCONTRACTOR}
                defaultIsInternal={false}
              />
            </div>
            
            <div className="space-y-2">
              <Label className="text-sm font-medium">Date Received</Label>
              <DatePickerPopover
                value={dateReceived}
                onSelect={(d) => d && setDateReceived(d)}
                placeholder="Select date"
                disabled={isViewMode}
                align="center"
              />
            </div>

            <div className="space-y-2">
              <Label className="text-sm font-medium">Status</Label>
              <Select 
                value={status} 
                onValueChange={(value: QuoteStatus) => setStatus(value)} 
                disabled={isViewMode}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={QuoteStatus.PENDING}>Pending</SelectItem>
                  <SelectItem value={QuoteStatus.ACCEPTED}>Accepted</SelectItem>
                  <SelectItem value={QuoteStatus.REJECTED}>Rejected</SelectItem>
                  <SelectItem value={QuoteStatus.EXPIRED}>Expired</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Vendor Context Banner */}
          {selectedPayee && !isViewMode && (
            <div className="bg-primary/5 border border-primary/20 rounded-lg p-4 flex items-start gap-3">
              <Info className="h-5 w-5 text-primary flex-shrink-0 mt-0.5" />
              <div className="flex-1">
                <p className="text-sm font-medium">
                  Quote from {selectedPayee.payee_name}
                </p>
                <p className="text-xs text-muted-foreground mt-1">
                  Select only the line items this vendor is bidding on. Other vendors can submit separate quotes.
                </p>
              </div>
            </div>
          )}

          {/* Line Items Section - Only show when estimate is selected */}
          {selectedEstimate && (
            <>
              <Separator />
              
              {/* Line Items Header - desktop: full selection UI; mobile: minimal label only */}
              {isMobile ? (
                pickingLines ? (
                  // New quote on a phone: every line is listed so there is
                  // something to tick (the list used to show ticked lines only,
                  // which on a new quote is none).
                  <div className="mb-2 flex items-end justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="font-medium text-sm">Line items</h3>
                      <p className="text-xs text-muted-foreground">
                        {!selectedPayee ? (
                          <span className="text-orange-600">Select a vendor first to choose line items</span>
                        ) : (
                          `${selectedLineItemIds.length} of ${selectedEstimate.lineItems.length + changeOrderLineItems.length} selected`
                        )}
                      </p>
                    </div>
                    {selectedPayee && (
                      <div className="flex shrink-0 gap-2">
                        <Button variant="outline" size="sm" onClick={selectAllLineItems}>
                          Select All
                        </Button>
                        <Button variant="outline" size="sm" onClick={clearAllLineItems}>
                          Clear
                        </Button>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="mb-2">
                    <h3 className="font-medium text-sm">Items in this quote</h3>
                    <p className="text-xs text-muted-foreground">
                      {selectedLineItemIds.length} {selectedLineItemIds.length === 1 ? "item" : "items"}
                    </p>
                  </div>
                )
              ) : (
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="font-medium">
                      {selectedPayee ? 'Select line items this vendor is bidding on' : 'Line Items'}
                    </h3>
                    <p className="text-sm text-muted-foreground">
                      {!selectedPayee ? (
                        <span className="text-orange-600">Select a vendor first to choose line items</span>
                      ) : (
                        `${selectedLineItemIds.length} of ${selectedEstimate.lineItems.length + changeOrderLineItems.length} items selected`
                      )}
                    </p>
                  </div>
                  {selectedPayee && (
                    <div className="flex gap-2">
                      <Button 
                        variant="outline" 
                        size="sm"
                        onClick={selectAllLineItems}
                        disabled={isViewMode || !selectedPayee}
                      >
                        Select All
                      </Button>
                      <Button 
                        variant="outline" 
                        size="sm"
                        onClick={clearAllLineItems}
                        disabled={isViewMode || !selectedPayee}
                      >
                        Clear
                      </Button>
                    </div>
                  )}
                </div>
              )}

              {/* Line Items - Mobile Card View / Desktop Table */}
              {isMobile ? (
                <div className="space-y-2">
                  {selectedEstimate.lineItems
                    .filter((item) => pickingLines || selectedLineItemIds.includes(item.id))
                    .map((item) => {
                    const isInternal = item.category === LineItemCategory.LABOR ||
                                      item.category === LineItemCategory.MANAGEMENT;
                    const isSelected = selectedLineItemIds.includes(item.id);
                    const quoteItem = lineItems.find(li => li.estimateLineItemId === item.id);
                    const estimateCost = item.totalCost || 0;
                    const quotedCost = quoteItem
                      ? (quoteItem.totalCost ?? quoteItem.quantity * quoteItem.costPerUnit)
                      : 0;
                    const variancePct = estimateCost > 0
                      ? ((quotedCost - estimateCost) / estimateCost) * 100
                      : 0;
                    const coverage = existingQuotesCoverage[item.id] || { count: 0, lowestCost: null, hasAccepted: false };

                    return (
                      <Card
                        key={item.id}
                        className={cn(
                          "border",
                          isInternal && "opacity-50",
                          isSelected && "border-primary bg-primary/5"
                        )}
                      >
                        <CardContent className="p-3 space-y-2">
                          {/* A label, so a tap anywhere on the row ticks the box. */}
                          <label className={cn("flex items-start gap-2", !isViewMode && !isInternal && selectedPayee && "cursor-pointer")}>
                            {!isViewMode && (
                              <Checkbox
                                checked={isSelected}
                                onCheckedChange={() => selectedPayee && toggleLineItemSelection(item.id)}
                                disabled={isInternal || !selectedPayee}
                                className="mt-0.5"
                              />
                            )}
                            <div className="flex-1 min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <Badge variant="outline" className="text-[10px] px-1.5 py-0 h-4">
                                  {CATEGORY_DISPLAY_MAP[item.category]}
                                </Badge>
                                {coverage.hasAccepted && (
                                  <Badge variant="default" className="bg-green-600 text-white text-[10px] px-1.5 py-0 h-4 gap-0.5">
                                    <Check className="h-2.5 w-2.5" />
                                    Accepted
                                  </Badge>
                                )}
                                {isInternal && (
                                  <span className="text-[10px] text-muted-foreground">(Internal)</span>
                                )}
                              </div>
                              <p className="text-sm font-medium mt-1 break-words">
                                {item.description}
                              </p>
                            </div>
                          </label>

                          <div className="grid grid-cols-2 gap-2 pt-2 border-t text-xs">
                            <div>
                              <p className="text-muted-foreground">Est. Cost</p>
                              <p className="font-medium">{formatCurrency(estimateCost)}</p>
                            </div>
                            <div>
                              <p className="text-muted-foreground">Existing Quotes</p>
                              <p className="font-medium">
                                {coverage.count > 0 ? (
                                  <span className="text-green-600">
                                    {coverage.count}
                                    {coverage.lowestCost != null ? ` (${formatCurrency(coverage.lowestCost)} low)` : ""}
                                  </span>
                                ) : (
                                  <span className="text-muted-foreground">None</span>
                                )}
                              </p>
                            </div>
                          </div>

                          {isSelected && !isViewMode && quoteItem && (
                            <div className="pt-2 border-t">
                              <Label className="text-xs">Quote Cost</Label>
                              <Input
                                type="number"
                                value={quotedCost > 0 ? quotedCost : ""}
                                onChange={(e) => {
                                  const total = parseFloat(e.target.value) || 0;
                                  const qty = quoteItem.quantity || 1;
                                  updateLineItem(quoteItem.id, "costPerUnit", qty > 0 ? total / qty : 0);
                                }}
                                className="h-8 text-sm mt-1"
                                placeholder="Enter vendor cost"
                              />
                              {variancePct !== 0 && (
                                <p className={cn(
                                  "text-xs mt-1",
                                  variancePct > 0 ? "text-red-600" : "text-green-600"
                                )}>
                                  {variancePct > 0 ? "+" : ""}{variancePct.toFixed(1)}% vs estimate
                                </p>
                              )}
                            </div>
                          )}

                          {isSelected && isViewMode && quoteItem && (
                            <div className="grid grid-cols-2 gap-2 pt-2 border-t text-xs">
                              <div>
                                <p className="text-muted-foreground">Quoted Cost</p>
                                <p className="font-medium">{formatCurrency(quotedCost)}</p>
                              </div>
                              <div>
                                <p className="text-muted-foreground">Variance</p>
                                <p className={cn(
                                  "font-medium",
                                  variancePct > 0 ? "text-red-600" : variancePct < 0 ? "text-green-600" : ""
                                )}>
                                  {variancePct > 0 ? "+" : ""}{variancePct.toFixed(1)}%
                                </p>
                              </div>
                            </div>
                          )}
                        </CardContent>
                      </Card>
                    );
                  })}

                  {changeOrderLineItems.length > 0 && (
                    <>
                      <div className="text-xs font-medium text-muted-foreground pt-2">
                        Change Order Items
                      </div>
                      {changeOrderLineItems
                        .filter((item) => pickingLines || selectedLineItemIds.includes(item.id))
                        .map((item) => {
                        const isSelected = selectedLineItemIds.includes(item.id);
                        const quoteItem = lineItems.find(li => li.changeOrderLineItemId === item.id);
                        const estimateCost = item.totalCost || 0;
                        const quotedCost = quoteItem
                          ? (quoteItem.totalCost ?? quoteItem.quantity * quoteItem.costPerUnit)
                          : 0;
                        const variancePct = estimateCost > 0
                          ? ((quotedCost - estimateCost) / estimateCost) * 100
                          : 0;

                        return (
                          <Card
                            key={item.id}
                            className={cn(
                              "border border-amber-200",
                              isSelected && "border-primary bg-primary/5"
                            )}
                          >
                            <CardContent className="p-3 space-y-2">
                              <label className={cn("flex items-start gap-2", !isViewMode && selectedPayee && "cursor-pointer")}>
                                {!isViewMode && (
                                  <Checkbox
                                    checked={isSelected}
                                    onCheckedChange={() => selectedPayee && toggleLineItemSelection(item.id)}
                                    disabled={!selectedPayee}
                                    className="mt-0.5"
                                  />
                                )}
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center gap-1.5">
                                    <Badge variant="outline" className="text-[10px] px-1.5 py-0 h-4 border-amber-300 text-amber-700">
                                      CO: {item.change_order_number ?? CATEGORY_DISPLAY_MAP[item.category]}
                                    </Badge>
                                  </div>
                                  <p className="text-sm font-medium mt-1 break-words">
                                    {item.description}
                                  </p>
                                </div>
                              </label>

                              <div className="grid grid-cols-2 gap-2 pt-2 border-t text-xs">
                                <div>
                                  <p className="text-muted-foreground">Est. Cost</p>
                                  <p className="font-medium">{formatCurrency(estimateCost)}</p>
                                </div>
                                <div>
                                  <p className="text-muted-foreground">Quoted Cost</p>
                                  {isViewMode ? (
                                    <p className="font-medium">{formatCurrency(quotedCost)}</p>
                                  ) : isSelected && quoteItem ? (
                                    <Input
                                      type="number"
                                      value={quotedCost > 0 ? quotedCost : ""}
                                      onChange={(e) => {
                                        const total = parseFloat(e.target.value) || 0;
                                        const qty = quoteItem.quantity || 1;
                                        updateLineItem(quoteItem.id, "costPerUnit", qty > 0 ? total / qty : 0);
                                      }}
                                      className="h-6 text-xs w-24"
                                      placeholder="Cost"
                                    />
                                  ) : (
                                    <span className="text-muted-foreground">—</span>
                                  )}
                                </div>
                              </div>
                            </CardContent>
                          </Card>
                        );
                      })}
                    </>
                  )}
                </div>
              ) : (
                <div className={cn(
                  "border rounded-lg overflow-hidden",
                  !selectedPayee && "opacity-50"
                )}>
                  <table className="w-full text-sm">
                    <thead className="bg-muted/50">
                      <tr>
                        <th className="w-10 p-3 text-left"></th>
                        <th className="p-3 text-left font-medium">Description</th>
                        <th className="p-3 text-left font-medium">Category</th>
                        <th className="p-3 text-right font-medium">Est. Cost</th>
                        <th className="p-3 text-right font-medium">Existing Quotes</th>
                        <th className="p-3 text-right font-medium">Quote Cost</th>
                        <th className="p-3 text-right font-medium">Variance</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {selectedEstimate.lineItems.map((item) => {
                        const isInternal = item.category === LineItemCategory.LABOR ||
                                          item.category === LineItemCategory.MANAGEMENT;
                        const isSelected = selectedLineItemIds.includes(item.id);
                        const quoteItem = lineItems.find(li => li.estimateLineItemId === item.id);
                        const variance = quoteItem
                          ? (item.totalCost || 0) - (quoteItem.totalCost || 0)
                          : 0;
                        const coverage = existingQuotesCoverage[item.id] || { count: 0, lowestCost: null, hasAccepted: false };

                        return (
                          <tr
                            key={item.id}
                            className={cn(
                              "transition-colors",
                              isInternal && "bg-muted/30 text-muted-foreground",
                              isSelected && !isInternal && "bg-primary/5",
                              !selectedPayee && "cursor-not-allowed"
                            )}
                          >
                            <td className="p-3">
                              <Checkbox
                                checked={isSelected}
                                onCheckedChange={() => selectedPayee && toggleLineItemSelection(item.id)}
                                disabled={isInternal || isViewMode || !selectedPayee}
                              />
                            </td>
                            <td className="p-3">
                              <div className="font-medium">{item.description}</div>
                              {isInternal && (
                                <div className="text-xs text-orange-600">
                                  Internal labor - use time entries
                                </div>
                              )}
                            </td>
                            <td className="p-3">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <Badge variant="outline" className="text-xs">
                                  {CATEGORY_DISPLAY_MAP[item.category]}
                                </Badge>
                                {coverage.hasAccepted && (
                                  <Badge variant="default" className="bg-green-600 text-white text-xs gap-1">
                                    <Check className="h-3 w-3" />
                                    Accepted
                                  </Badge>
                                )}
                              </div>
                            </td>
                            <td className="p-3 text-right font-mono">
                              {formatCurrency(item.totalCost || 0)}
                            </td>
                            <td className="p-3 text-right">
                              {coverage.count > 0 ? (
                                <div className="space-y-1">
                                  <div className="text-xs text-muted-foreground">
                                    {coverage.count} quote{coverage.count !== 1 ? "s" : ""}
                                  </div>
                                  {coverage.lowestCost !== null && (
                                    <div className="text-xs font-mono">
                                      Lowest: {formatCurrency(coverage.lowestCost)}
                                    </div>
                                  )}
                                  {coverage.hasAccepted && (
                                    <Badge variant="default" className="bg-green-600 text-white text-xs">
                                      Accepted
                                    </Badge>
                                  )}
                                </div>
                              ) : (
                                <span className="text-muted-foreground text-xs">No quotes yet</span>
                              )}
                            </td>
                            <td className="p-3 text-right">
                              {isSelected && quoteItem ? (
                                <Input
                                  type="number"
                                  value={quoteItem.costPerUnit}
                                  onChange={(e) => updateLineItem(quoteItem.id, "costPerUnit", e.target.value)}
                                  className="w-24 h-8 text-right font-mono ml-auto"
                                  disabled={isViewMode || !selectedPayee}
                                />
                              ) : (
                                <span className="text-muted-foreground">—</span>
                              )}
                            </td>
                            <td className={cn(
                              "p-3 text-right font-mono",
                              variance > 0 && "text-green-600",
                              variance < 0 && "text-destructive"
                            )}>
                              {isSelected && quoteItem ? formatCurrency(variance) : "—"}
                            </td>
                          </tr>
                        );
                      })}
                      {changeOrderLineItems.map((item) => {
                        const isSelected = selectedLineItemIds.includes(item.id);
                        const quoteItem = lineItems.find(li => li.changeOrderLineItemId === item.id);
                        const variance = quoteItem
                          ? (item.totalCost || 0) - (quoteItem.totalCost || 0)
                          : 0;

                        return (
                          <tr
                            key={item.id}
                            className={cn(
                              "transition-colors",
                              isSelected && "bg-primary/5",
                              !selectedPayee && "cursor-not-allowed",
                              "bg-blue-50/30"
                            )}
                          >
                            <td className="p-3">
                              <Checkbox
                                checked={isSelected}
                                onCheckedChange={() => selectedPayee && toggleLineItemSelection(item.id)}
                                disabled={isViewMode || !selectedPayee}
                              />
                            </td>
                            <td className="p-3">
                              <div className="font-medium">
                                <Badge variant="outline" className="mr-2 text-xs bg-blue-100">
                                  {item.change_order_number}
                                </Badge>
                                {item.description}
                              </div>
                            </td>
                            <td className="p-3">
                              <Badge variant="outline" className="text-xs">
                                {CATEGORY_DISPLAY_MAP[item.category]}
                              </Badge>
                            </td>
                            <td className="p-3 text-right font-mono">
                              {formatCurrency(item.totalCost || 0)}
                            </td>
                            <td className="p-3 text-right">
                              <span className="text-muted-foreground text-xs">—</span>
                            </td>
                            <td className="p-3 text-right">
                              {isSelected && quoteItem ? (
                                <Input
                                  type="number"
                                  value={quoteItem.costPerUnit}
                                  onChange={(e) => updateLineItem(quoteItem.id, "costPerUnit", e.target.value)}
                                  className="w-24 h-8 text-right font-mono ml-auto"
                                  disabled={isViewMode || !selectedPayee}
                                />
                              ) : (
                                <span className="text-muted-foreground">—</span>
                              )}
                            </td>
                            <td className={cn(
                              "p-3 text-right font-mono",
                              variance > 0 && "text-green-600",
                              variance < 0 && "text-destructive"
                            )}>
                              {isSelected && quoteItem ? formatCurrency(variance) : "—"}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Totals Summary */}
              <div className="flex justify-end">
                <div className="w-72 space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Estimated Cost:</span>
                    <span className="font-mono">{formatCurrency(estimateFinancials.totalCost)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Subtotal:</span>
                    <span className="font-mono">{formatCurrency(quoteFinancials.totalCost)}</span>
                  </div>
                  {!isViewMode && (
                    <DiscountInput
                      type={discountType}
                      value={discountValue}
                      subtotal={quoteFinancials.totalCost}
                      onChange={handleDiscountChange}
                      className="border-b border-muted"
                    />
                  )}
                  {isViewMode && (
                    <DiscountInput
                      type={discountType}
                      value={discountValue}
                      subtotal={quoteFinancials.totalCost}
                      onChange={() => {}}
                      readOnly
                      className="border-b border-muted"
                    />
                  )}
                  <div className="flex justify-between font-semibold">
                    <span>Quote Total:</span>
                    <span className="font-mono">{formatCurrency(Math.max(0, quoteFinancials.totalCost - computeDiscountAmount(discountType, discountValue, quoteFinancials.totalCost)))}</span>
                  </div>
                  {(() => {
                    // Variance convention matches per-line rows above: estimate - quote.
                    // Positive = under estimate (good). Negative = quote exceeds estimate (warning).
                    const variance = estimateFinancials.totalCost - quoteFinancials.totalCost;
                    const isOverEstimate = variance < 0;
                    return (
                      <div className={cn(
                        "flex justify-between items-center",
                        variance > 0 && "text-green-600",
                        isOverEstimate && "text-destructive"
                      )}>
                        <span className="flex items-center gap-1.5">
                          {isOverEstimate && (
                            <TooltipProvider>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <AlertTriangle className="h-3.5 w-3.5" />
                                </TooltipTrigger>
                                <TooltipContent side="left" className="max-w-xs">
                                  This quote exceeds the estimate by{" "}
                                  {formatCurrency(Math.abs(variance))}. The quote will still save —
                                  review pricing before accepting.
                                </TooltipContent>
                              </Tooltip>
                            </TooltipProvider>
                          )}
                          <span>Variance vs. Estimate:</span>
                        </span>
                        <span className="font-mono">{formatCurrency(variance)}</span>
                      </div>
                    );
                  })()}
                  <Separator />
                  <div className={cn(
                    "flex justify-between font-medium",
                    totalProfit > 0 && "text-green-600",
                    totalProfit < 0 && "text-destructive"
                  )}>
                    <span>Profit:</span>
                    <span className="font-mono">{formatCurrency(totalProfit)} ({profitMargin.toFixed(1)}%)</span>
                  </div>
                </div>
              </div>
            </>
          )}

          {/* Notes */}
          <div className="space-y-2">
            <Label className="text-sm font-medium">Notes</Label>
            <Textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional notes about this quote..."
              rows={2}
              disabled={isViewMode}
            />
          </div>

          {/* Quote Document: generated contract(s) + payee upload — show when we have an estimate (create) or when viewing/editing a quote so payee docs can be uploaded */}
          {(selectedEstimate || initialQuote) && (
            <div className="space-y-3">
              <Label className="text-sm font-medium">Quote Document</Label>
              {generatedContractsForQuote && generatedContractsForQuote.length > 0 && (
                <div className="space-y-3">
                  <p className="text-xs font-medium text-muted-foreground">
                    Generated contract{generatedContractsForQuote.length > 1 ? "s" : ""}
                  </p>
                  {generatedContractsForQuote.map((c) => {
                    const primaryLabel = projectNumber && payeeName
                      ? `Contract • ${projectNumber} • ${payeeName}`
                      : (c.internal_reference || c.contract_number || '—');
                    const contractRef = c.internal_reference || c.contract_number || '—';
                    return (
                    <div
                      key={c.id}
                      className="rounded-2xl border border-border bg-card p-4 shadow-sm"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 flex-1 items-center gap-3">
                          <FileText className="h-5 w-5 shrink-0 text-muted-foreground" />
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-semibold text-foreground truncate" title={primaryLabel}>{primaryLabel}</p>
                            <p className="text-xs text-muted-foreground truncate mt-0.5" title={contractRef}>{contractRef}</p>
                            {(c.subcontract_price != null || c.status) && (
                              <div className="mt-1 flex items-center gap-2">
                                {c.subcontract_price != null && (
                                  <p className="text-sm font-medium">{formatCurrency(c.subcontract_price)}</p>
                                )}
                                {c.status && (
                                  <Badge variant="secondary" className="text-xs">{c.status}</Badge>
                                )}
                              </div>
                            )}
                            <p className="text-xs text-muted-foreground mt-0.5">
                              {c.agreement_date ? format(new Date(c.agreement_date), "MMM d, yyyy") : "—"}
                            </p>
                          </div>
                        </div>
                        <div className="shrink-0">
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button type="button" variant="ghost" size="sm" className="h-8 w-8 p-0">
                                <MoreHorizontal className="h-4 w-4" />
                                <span className="sr-only">Open menu</span>
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">
                                {contractRef}
                              </DropdownMenuLabel>
                              <DropdownMenuSeparator />
                              {c.docx_url && (
                                <>
                                  <DropdownMenuItem
                                    onClick={() => {
                                      setPreviewContractUrl(c.docx_url!);
                                      setPreviewContractFileName(`${c.internal_reference || c.contract_number || 'Contract'}.docx`);
                                      setPreviewContractOpen(true);
                                    }}
                                  >
                                    <Eye className="h-4 w-4 mr-2" />
                                    View
                                  </DropdownMenuItem>
                                  {!isMobile && (
                                    <DropdownMenuItem
                                      onClick={() => {
                                        const printUrl = `https://docs.google.com/gview?url=${encodeURIComponent(c.docx_url!)}`;
                                        window.open(printUrl, '_blank');
                                      }}
                                    >
                                      <Printer className="h-4 w-4 mr-2" />
                                      Print
                                    </DropdownMenuItem>
                                  )}
                                  <DropdownMenuItem onClick={() => window.open(c.docx_url!, "_blank")}>
                                    <Download className="h-4 w-4 mr-2" />
                                    Download DOCX
                                  </DropdownMenuItem>
                                </>
                              )}
                              {c.pdf_url && (
                                <DropdownMenuItem onClick={() => window.open(c.pdf_url!, "_blank")}>
                                  <FileText className="h-4 w-4 mr-2" />
                                  Download PDF
                                </DropdownMenuItem>
                              )}
                              {onDeleteContract && (
                                <>
                                  <DropdownMenuSeparator />
                                  <DropdownMenuItem
                                    onClick={() => {
                                      setContractToDeleteId(c.id);
                                      setDeleteContractDialogOpen(true);
                                    }}
                                    className="text-destructive focus:text-destructive"
                                  >
                                    <Trash2 className="h-4 w-4 mr-2" />
                                    Delete
                                  </DropdownMenuItem>
                                </>
                              )}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                      </div>
                    </div>
                    );
                  })}
                </div>
              )}
              <QuoteAttachmentUpload
                projectId={selectedEstimate?.project_id ?? initialQuote!.project_id}
                onUploadSuccess={(url) => {
                  setAttachmentUrl(url);
                }}
                onRemove={async () => {
                  if (initialQuote?.id) {
                    try {
                      // Delete project_documents row(s) for this quote attachment
                      const { error: docError } = await supabase
                        .from('project_documents')
                        .delete()
                        .eq('related_quote_id', initialQuote.id);
                      
                      if (docError) {
                        console.error('Failed to delete project_documents for quote:', docError);
                        // Continue anyway to clear attachment_url
                      }
                      
                      // Clear quote's attachment_url
                      const { error: quoteError } = await supabase
                        .from('quotes')
                        .update({ attachment_url: null })
                        .eq('id', initialQuote.id);
                      
                      if (quoteError) {
                        toast.error(quoteError.message);
                        return;
                      }
                      
                      toast.success('Quote attachment removed successfully');
                    } catch (err) {
                      toast.error(err instanceof Error ? err.message : 'An error occurred');
                      return;
                    }
                  }
                  setAttachmentUrl("");
                }}
                onViewDocument={(url, fileName) => {
                  setPreviewContractUrl(url);
                  setPreviewContractFileName(fileName);
                  setPreviewContractOpen(true);
                }}
                existingFile={attachmentUrl ? { url: attachmentUrl, name: initialAttachmentName || "Quote Attachment" } : undefined}
                disabled={isViewMode && !initialQuote}
                relatedQuoteId={initialQuote?.id}
              />
            </div>
          )}
        </CardContent>

        {/* Footer Actions */}
        <div className="flex justify-between items-center px-6 py-4 border-t bg-muted/30">
          <div className="flex flex-col">
            <Button variant="outline" onClick={onCancel}>
              Cancel
            </Button>
            {!isViewMode && !initialQuote && (
              <p className="text-xs text-muted-foreground mt-2">
                To add quotes from other vendors, save this quote first
              </p>
            )}
          </div>
          {!isViewMode && (
            <Button 
              onClick={saveOnce}
              disabled={saving || (!selectedEstimate && !initialQuote) || !selectedPayee || (selectedEstimate && selectedLineItemIds.length === 0)}
            >
              {saving ? 'Saving...' : initialQuote ? 'Update Quote' : 'Create Quote'}
            </Button>
          )}
        </div>
      </Card>

      <OfficeDocumentPreviewModal
        open={previewContractOpen}
        onOpenChange={setPreviewContractOpen}
        fileUrl={previewContractUrl || ''}
        fileName={previewContractFileName}
        fileType="word"
      />

      <AlertDialog open={deleteContractDialogOpen} onOpenChange={setDeleteContractDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Contract</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete this contract? Related document records will be removed. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={async () => {
                if (contractToDeleteId && onDeleteContract) {
                  await onDeleteContract(contractToDeleteId);
                  setContractToDeleteId(null);
                }
                setDeleteContractDialogOpen(false);
              }}
              className="bg-destructive text-destructive-foreground"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};