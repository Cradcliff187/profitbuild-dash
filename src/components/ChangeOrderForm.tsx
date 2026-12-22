import { useState, useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { AlertTriangle, Upload } from "lucide-react";
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Form, FormField, FormItem, FormLabel, FormControl, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { ChangeOrderLineItemTable } from "@/components/ChangeOrderLineItemTable";
import { ImportEstimateModal } from "@/components/estimates/ImportEstimateModal";
import { ChangeOrderLineItemInput, CHANGE_ORDER_LINE_ITEM_TEMPLATE } from "@/types/changeOrder";

import { Database } from "@/integrations/supabase/types";
import { formatCurrency } from "@/lib/utils";
import { DiscountInput, computeDiscountAmount } from "@/components/forms/DiscountInput";
import { useInternalLaborRates } from "@/hooks/useCompanySettings";
import { createLaborLineItemDefaults } from "@/utils/laborCalculations";

const LABOR_CATEGORY = 'labor_internal';

type ChangeOrder = Database['public']['Tables']['change_orders']['Row'];

// Shape emitted by convertToEstimateLineItems (the estimate import modal's output).
interface ImportedLineItem {
  category: string;
  description: string;
  quantity?: number;
  unit?: string;
  costPerUnit?: number;
  pricePerUnit?: number;
  laborHours?: number | null;
  billingRatePerHour?: number | null;
  actualCostRatePerHour?: number | null;
}

// Updated schema - removed client_amount and cost_impact (auto-calculated from line items)
const changeOrderSchema = z.object({
  description: z.string().min(1, "Description is required"),
  reason_for_change: z.string().min(1, "Reason for change is required"),
});

type ChangeOrderFormData = z.infer<typeof changeOrderSchema>;

interface ChangeOrderFormProps {
  projectId: string;
  changeOrder?: ChangeOrder;
  onSuccess: () => void;
  onCancel: () => void;
}

export const ChangeOrderForm = ({ projectId, changeOrder, onSuccess, onCancel }: ChangeOrderFormProps) => {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [changeOrderNumber, setChangeOrderNumber] = useState("");
  const [contingencyRemaining, setContingencyRemaining] = useState<number>(0);
  const [lineItems, setLineItems] = useState<ChangeOrderLineItemInput[]>([]);
  const [showImportModal, setShowImportModal] = useState(false);
  const { data: laborRates } = useInternalLaborRates();
  const queryClient = useQueryClient();
  const [discountType, setDiscountType] = useState<'percent' | 'fixed' | null>(
    (changeOrder?.discount_type as 'percent' | 'fixed' | null | undefined) ?? null
  );
  const [discountValue, setDiscountValue] = useState<number>(
    changeOrder?.discount_value ?? 0
  );
  const handleDiscountChange = (type: 'percent' | 'fixed' | null, value: number) => {
    setDiscountType(type);
    setDiscountValue(value);
  };

  const form = useForm<ChangeOrderFormData>({
    resolver: zodResolver(changeOrderSchema),
    defaultValues: {
      description: changeOrder?.description || "",
      reason_for_change: changeOrder?.reason_for_change || "",
    },
  });

  const generateChangeOrderNumber = async (projectId: string): Promise<string> => {
    try {
      const { data, error } = await supabase
        .from('change_orders')
        .select('change_order_number')
        .eq('project_id', projectId)
        .order('change_order_number', { ascending: false })
        .limit(1);

      if (error) throw error;

      if (!data || data.length === 0) {
        return 'CO-001';
      }

      const lastNumber = data[0].change_order_number;
      const match = lastNumber.match(/CO-(\d+)/);
      if (match) {
        const nextNum = parseInt(match[1]) + 1;
        return `CO-${nextNum.toString().padStart(3, '0')}`;
      }

      return 'CO-001';
    } catch (error) {
      console.error('Error generating change order number:', error);
      return 'CO-001';
    }
  };

  useEffect(() => {
    const initializeData = async () => {
      if (changeOrder) {
        setChangeOrderNumber(changeOrder.change_order_number);
        
        // Load existing line items if editing
        const { data: existingLineItems } = await supabase
          .from('change_order_line_items')
          .select(`
            *,
            payees (
              id,
              payee_name
            )
          `)
          .eq('change_order_id', changeOrder.id)
          .order('sort_order', { ascending: true });
        
        if (existingLineItems && existingLineItems.length > 0) {
          setLineItems(existingLineItems.map(item => ({
            id: item.id,
            category: item.category,
            description: item.description,
            quantity: Number(item.quantity),
            unit: item.unit || undefined,
            cost_per_unit: Number(item.cost_per_unit),
            price_per_unit: Number(item.price_per_unit),
            sort_order: item.sort_order,
            payee_id: item.payee_id,
            payee_name: item.payees?.payee_name,
            funded_by_contingency: item.funded_by_contingency ?? false,
            labor_hours: item.labor_hours != null ? Number(item.labor_hours) : null,
            billing_rate_per_hour: item.billing_rate_per_hour != null ? Number(item.billing_rate_per_hour) : null,
            actual_cost_rate_per_hour: item.actual_cost_rate_per_hour != null ? Number(item.actual_cost_rate_per_hour) : null,
          })));
        } else {
          // If editing but no line items, add one to get started
          setLineItems([{ ...CHANGE_ORDER_LINE_ITEM_TEMPLATE }]);
        }
      } else {
        const newNumber = await generateChangeOrderNumber(projectId);
        setChangeOrderNumber(newNumber);
        // Start with one line item for new change orders
        setLineItems([{ ...CHANGE_ORDER_LINE_ITEM_TEMPLATE }]);
      }

      // Fetch contingency remaining
      const { data, error } = await supabase
        .from("projects")
        .select("contingency_remaining")
        .eq("id", projectId)
        .single();

      if (error) { console.error('Failed to load contingency:', error); return; }
      if (data) {
        setContingencyRemaining(data.contingency_remaining || 0);
      }
    };

    initializeData();
  }, [projectId, changeOrder]);

  // Calculate totals from line items.
  // Contingency-funded lines bill $0 to the client (excluded from additivePrice)
  // and draw their COST from the reserve (contingencyDraw). Additive lines bill
  // their price as normal. See the contingency draw-down model.
  const calculateTotals = () => {
    let totalCost = 0;
    let additivePrice = 0;
    let contingencyDraw = 0;
    for (const item of lineItems) {
      const cost = item.quantity * item.cost_per_unit;
      const price = item.quantity * item.price_per_unit;
      totalCost += cost;
      if (item.funded_by_contingency) contingencyDraw += cost;
      else additivePrice += price;
    }
    return { totalCost, additivePrice, contingencyDraw };
  };

  const handleUpdateLineItem = (index: number, field: keyof ChangeOrderLineItemInput, value: any) => {
    const updated = [...lineItems];
    const item = { ...updated[index], [field]: value };

    // Labor-cushion handling — mirrors EstimateForm.updateLineItem so a CO's labor
    // lines carry the same hours/billing-rate/actual-cost-rate the estimate does.
    // The DB generates labor_cushion_amount from these on save.
    if (field === 'category') {
      if (value === LABOR_CATEGORY && laborRates) {
        const defaults = createLaborLineItemDefaults(laborRates, item.quantity || 1, 25);
        item.unit = 'HR';
        item.cost_per_unit = defaults.costPerUnit;        // billing rate (includes cushion)
        item.price_per_unit = defaults.pricePerUnit;       // billing rate + markup
        item.labor_hours = defaults.laborHours;
        item.billing_rate_per_hour = defaults.billingRatePerHour;
        item.actual_cost_rate_per_hour = defaults.actualCostRatePerHour;
      } else if (value !== LABOR_CATEGORY) {
        // Leaving labor — clear labor inputs so no stale cushion lingers.
        item.labor_hours = null;
        item.billing_rate_per_hour = null;
        item.actual_cost_rate_per_hour = null;
      }
    }

    if (item.category === LABOR_CATEGORY) {
      // Hours track quantity; billing rate tracks cost/unit (cost = billing rate for labor).
      if (field === 'quantity') item.labor_hours = item.quantity;
      if (field === 'cost_per_unit') item.billing_rate_per_hour = item.cost_per_unit;
    }

    updated[index] = item;
    setLineItems(updated);
  };

  const handleRemoveLineItem = (index: number) => {
    setLineItems(lineItems.filter((_, i) => i !== index));
  };

  const handleAddLineItem = () => {
    setLineItems([...lineItems, { ...CHANGE_ORDER_LINE_ITEM_TEMPLATE }]);
  };

  // Reuses the estimate import modal. The modal emits estimate-shaped (camelCase)
  // line items; translate them to the change-order snake_case shape. Drop any
  // blank starter rows first so the imported set isn't blocked by the
  // empty-description validation on save.
  const handleImportItems = (items: ImportedLineItem[]) => {
    const mapped: ChangeOrderLineItemInput[] = items.map((item, i) => {
      const isLabor = item.category === LABOR_CATEGORY;
      return {
        category: item.category,
        description: item.description,
        quantity: item.quantity ?? 1,
        unit: item.unit ?? 'EA',
        cost_per_unit: item.costPerUnit ?? 0,
        price_per_unit: item.pricePerUnit ?? 0,
        sort_order: lineItems.length + i,
        payee_id: null,
        labor_hours: isLabor ? (item.laborHours ?? null) : null,
        billing_rate_per_hour: isLabor ? (item.billingRatePerHour ?? null) : null,
        actual_cost_rate_per_hour: isLabor ? (item.actualCostRatePerHour ?? null) : null,
      };
    });
    setLineItems(prev => [
      ...prev.filter(li => li.description && li.description.trim() !== ''),
      ...mapped,
    ]);
    toast.success("Items Imported", { description: `Added ${mapped.length} line items to change order` });
  };

  const validateLineItems = (): boolean => {
    if (lineItems.length === 0) {
      toast.error("Line Items Required", { description: "Add at least one line item to document the work being performed" });
      return false;
    }

    // Check for empty descriptions
    const hasEmptyDescriptions = lineItems.some(item => !item.description || item.description.trim() === '');
    if (hasEmptyDescriptions) {
      toast.error("Incomplete Line Items", { description: "All line items must have a description" });
      return false;
    }

    return true;
  };

  /**
   * Clean up downstream records that reference this CO's line items.
   * Must be called BEFORE deleting old line items on an approved CO,
   * so FK constraints don't block the delete.
   */
  const cleanupApprovedCOReferences = async (coId: string) => {
    // 1. Delete auto-generated quotes that reference this CO's line items
    const { data: coLineItems } = await supabase
      .from('change_order_line_items')
      .select('id')
      .eq('change_order_id', coId);

    if (coLineItems?.length) {
      const lineItemIds = coLineItems.map(i => i.id);
      const { data: quoteLineItems } = await supabase
        .from('quote_line_items')
        .select('quote_id')
        .in('change_order_line_item_id', lineItemIds);

      if (quoteLineItems?.length) {
        const quoteIds = [...new Set(quoteLineItems.map(q => q.quote_id))];
        const { error: quoteDelError } = await supabase
          .from('quotes')
          .delete()
          .in('id', quoteIds);
        if (quoteDelError) throw quoteDelError;
      }
    }

    // 2. Remove SOV line items sourced from this CO and adjust contract sum
    const { data: sovLineItems } = await supabase
      .from('sov_line_items')
      .select('id, scheduled_value, sov_id')
      .eq('source_change_order_id', coId);

    if (sovLineItems?.length) {
      const totalScheduledValue = sovLineItems.reduce(
        (sum, item) => sum + Number(item.scheduled_value || 0), 0
      );
      const sovId = sovLineItems[0].sov_id;

      const { error: sovLineDelError } = await supabase
        .from('sov_line_items')
        .delete()
        .eq('source_change_order_id', coId);
      if (sovLineDelError) throw sovLineDelError;

      // Reduce SOV contract sum by the removed amount
      const { data: sov } = await supabase
        .from('schedule_of_values')
        .select('original_contract_sum')
        .eq('id', sovId)
        .single();

      if (sov) {
        await supabase
          .from('schedule_of_values')
          .update({
            original_contract_sum: Number(sov.original_contract_sum || 0) - totalScheduledValue,
          })
          .eq('id', sovId);
      }
    }
  };

  /**
   * Regenerate the auto-quote and SOV entries for an approved CO after editing.
   */
  const regenerateApprovedCOReferences = async (coId: string, newTotalPrice: number) => {
    // 1. Fetch the newly inserted line items
    const { data: newLineItems, error: fetchError } = await supabase
      .from('change_order_line_items')
      .select('*')
      .eq('change_order_id', coId)
      .order('sort_order');

    if (fetchError) throw fetchError;
    if (!newLineItems?.length) return;

    // Contingency-funded lines are not client-billable: they don't get a quote
    // (no client commitment to track) and don't appear on the SOV. Only additive
    // lines flow into the auto-quote and Schedule of Values.
    const additiveLineItems = newLineItems.filter((li) => !li.funded_by_contingency);

    // 2. Regenerate auto-quote — only when a payee is assigned to an additive line.
    // quotes.payee_id is NOT NULL, so a payee-less CO cannot have an auto-quote;
    // the CO cost still reaches cost tracking via the line-item plan tier and the
    // SOV entries below, so we skip the quote here and let it be created on a later
    // edit once a payee is set.
    const autoQuotePayeeId = additiveLineItems.find((li) => li.payee_id)?.payee_id ?? null;
    const { data: project } = await supabase
      .from('projects')
      .select('project_number')
      .eq('id', projectId)
      .single();

    if (project && autoQuotePayeeId) {
      const { data: existingQuotes } = await supabase
        .from('quotes')
        .select('quote_number')
        .eq('project_id', projectId)
        .like('quote_number', `${project.project_number}-QTE-00-%`);

      const nextSequence = (existingQuotes?.length || 0) + 1;
      const quoteNumber = `${project.project_number}-QTE-00-${String(nextSequence).padStart(2, '0')}`;

      const { data: newQuote, error: quoteError } = await supabase
        .from('quotes')
        .insert({
          project_id: projectId,
          estimate_id: null,
          payee_id: autoQuotePayeeId,
          quote_number: quoteNumber,
          status: 'accepted',
          date_received: new Date().toISOString().split('T')[0],
          accepted_date: new Date().toISOString(),
          total_amount: newTotalPrice,
          notes: `Auto-generated quote for ${changeOrderNumber}`,
          includes_labor: true,
          includes_materials: true,
        })
        .select()
        .single();

      if (quoteError) throw quoteError;

      if (newQuote) {
        const quoteLineItems = additiveLineItems.map((item, index) => ({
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

        const { error: qliError } = await supabase
          .from('quote_line_items')
          .insert(quoteLineItems);
        if (qliError) throw qliError;
      }
    }

    // 3. Re-add SOV entries if an SOV exists for this project
    const { data: sov } = await supabase
      .from('schedule_of_values')
      .select('id')
      .eq('project_id', projectId)
      .maybeSingle();

    if (sov) {
      const { data: maxSortData } = await supabase
        .from('sov_line_items')
        .select('sort_order')
        .eq('sov_id', sov.id)
        .order('sort_order', { ascending: false })
        .limit(1);

      let currentSort = maxSortData?.[0]?.sort_order ?? 0;

      const { data: itemCountData } = await supabase
        .from('sov_line_items')
        .select('id', { count: 'exact', head: true })
        .eq('sov_id', sov.id);

      let itemNum = itemCountData ? (itemCountData as unknown[]).length || 0 : 0;

      const sovEntries = additiveLineItems.map((item) => {
        currentSort++;
        itemNum++;
        return {
          sov_id: sov.id,
          item_number: `CO-${itemNum}`,
          description: item.description,
          scheduled_value: Number(item.total_price || 0),
          sort_order: currentSort,
          category: item.category,
          source_change_order_id: coId,
        };
      });

      if (sovEntries.length > 0) {
        const { error: sovInsertError } = await supabase
          .from('sov_line_items')
          .insert(sovEntries);
        if (sovInsertError) throw sovInsertError;
      }

      // Increase SOV contract sum by the new CO total
      const { data: currentSov } = await supabase
        .from('schedule_of_values')
        .select('original_contract_sum')
        .eq('id', sov.id)
        .single();

      if (currentSov) {
        await supabase
          .from('schedule_of_values')
          .update({
            original_contract_sum: Number(currentSov.original_contract_sum || 0) + newTotalPrice,
          })
          .eq('id', sov.id);
      }
    }
  };

  const onSubmit = async (data: ChangeOrderFormData) => {
    if (!validateLineItems()) return;

    const { totalCost, additivePrice, contingencyDraw } = calculateTotals();
    const discountAmt = computeDiscountAmount(discountType, discountValue, additivePrice);
    const clientAmount = Math.max(0, additivePrice - discountAmt);
    const margin = clientAmount - totalCost;

    // Over-draw guard. For an approved CO being edited, add back its own current
    // draw (already netted out of contingencyRemaining) to get true availability.
    const availableForThisCO =
      contingencyRemaining +
      (changeOrder?.status === 'approved' ? (changeOrder.contingency_drawdown || 0) : 0);
    if (contingencyDraw > availableForThisCO + 0.005) {
      toast.error("Exceeds available contingency", {
        description: `This change order draws ${formatCurrency(contingencyDraw)} from contingency, but only ${formatCurrency(availableForThisCO)} is available.`,
      });
      return;
    }

    try {
      setIsSubmitting(true);

      if (changeOrder) {
        const isApproved = changeOrder.status === 'approved';

        // For approved COs: clean up quotes and SOV entries before modifying line items
        if (isApproved) {
          await cleanupApprovedCOReferences(changeOrder.id);
        }

        // Update existing change order
        const { error: coError } = await supabase
          .from('change_orders')
          .update({
            description: data.description,
            reason_for_change: data.reason_for_change,
            cost_impact: totalCost,
            client_amount: clientAmount,
            margin_impact: margin,
            contingency_drawdown: contingencyDraw,
            discount_type: discountType,
            discount_value: discountValue,
          })
          .eq('id', changeOrder.id);

        if (coError) throw coError;

        // Delete old line items (with error handling)
        const { error: deleteError } = await supabase
          .from('change_order_line_items')
          .delete()
          .eq('change_order_id', changeOrder.id);

        if (deleteError) throw deleteError;

        // Insert new line items
        const lineItemsToInsert = lineItems.map((item, index) => ({
          change_order_id: changeOrder.id,
          category: item.category as Database['public']['Enums']['expense_category'],
          description: item.description,
          quantity: item.quantity,
          unit: item.unit,
          cost_per_unit: item.cost_per_unit,
          price_per_unit: item.price_per_unit,
          sort_order: index,
          payee_id: item.payee_id,
          funded_by_contingency: item.funded_by_contingency ?? false,
          labor_hours: item.category === LABOR_CATEGORY ? (item.labor_hours ?? item.quantity ?? null) : null,
          billing_rate_per_hour: item.category === LABOR_CATEGORY ? (item.billing_rate_per_hour ?? item.cost_per_unit ?? null) : null,
          actual_cost_rate_per_hour: item.category === LABOR_CATEGORY ? (item.actual_cost_rate_per_hour ?? null) : null,
        }));

        const { error: liError } = await supabase
          .from('change_order_line_items')
          .insert(lineItemsToInsert);

        if (liError) throw liError;

        // For approved COs: regenerate the auto-quote and SOV entries
        if (isApproved) {
          await regenerateApprovedCOReferences(changeOrder.id, clientAmount);
          toast.success("Approved change order updated", {
            description: "Line items, associated quote, and SOV entries have been refreshed.",
          });
        } else {
          toast.success("Change order updated successfully");
        }
      } else {
        // Create new change order
        const { data: changeOrderData, error: coError } = await supabase
          .from('change_orders')
          .insert({
            project_id: projectId,
            change_order_number: changeOrderNumber,
            description: data.description,
            reason_for_change: data.reason_for_change,
            cost_impact: totalCost,
            client_amount: clientAmount,
            margin_impact: margin,
            contingency_drawdown: contingencyDraw,
            discount_type: discountType,
            discount_value: discountValue,
            status: 'pending',
            requested_date: new Date().toISOString().split('T')[0],
          })
          .select()
          .single();

        if (coError) throw coError;

        // Insert line items
        const lineItemsToInsert = lineItems.map((item, index) => ({
          change_order_id: changeOrderData.id,
          category: item.category as Database['public']['Enums']['expense_category'],
          description: item.description,
          quantity: item.quantity,
          unit: item.unit,
          cost_per_unit: item.cost_per_unit,
          price_per_unit: item.price_per_unit,
          sort_order: index,
          payee_id: item.payee_id,
          funded_by_contingency: item.funded_by_contingency ?? false,
          labor_hours: item.category === LABOR_CATEGORY ? (item.labor_hours ?? item.quantity ?? null) : null,
          billing_rate_per_hour: item.category === LABOR_CATEGORY ? (item.billing_rate_per_hour ?? item.cost_per_unit ?? null) : null,
          actual_cost_rate_per_hour: item.category === LABOR_CATEGORY ? (item.actual_cost_rate_per_hour ?? null) : null,
        }));

        const { error: liError } = await supabase
          .from('change_order_line_items')
          .insert(lineItemsToInsert);

        if (liError) throw liError;

        toast.success("Change order created successfully");
      }

      // Refresh the labor cushion + cost buckets so CO labor flows into the
      // project cushion immediately (Gotcha #27 — cost-buckets is a separate key
      // from project-data).
      queryClient.invalidateQueries({ queryKey: ['project-cost-buckets'] });

      onSuccess();
    } catch (error) {
      console.error('Error saving change order:', error);
      toast.error("Failed to save change order. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const regenerateNumber = async () => {
    if (!changeOrder) {
      const newNumber = await generateChangeOrderNumber(projectId);
      setChangeOrderNumber(newNumber);
    }
  };

  const totals = calculateTotals();
  const renderDiscountAmt = computeDiscountAmount(discountType, discountValue, totals.additivePrice);
  const renderClientAmount = Math.max(0, totals.additivePrice - renderDiscountAmt);
  // Editing an approved CO: add back its own current draw (already netted out of
  // contingencyRemaining) to show true availability for this CO.
  const availableForThisCO =
    contingencyRemaining +
    (changeOrder?.status === 'approved' ? (changeOrder.contingency_drawdown || 0) : 0);
  const overDraw = totals.contingencyDraw > availableForThisCO + 0.005;

  return (
    <div className="flex flex-col h-full">
      <div className="flex-1 space-y-3">
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-3" id="change-order-form">
            {changeOrder?.status === 'approved' && (
              <Alert className="border-orange-300 bg-orange-50 dark:bg-orange-950/20 dark:border-orange-800">
                <AlertTriangle className="h-4 w-4 text-orange-600" />
                <AlertTitle className="text-xs font-semibold text-orange-800 dark:text-orange-300">
                  Editing Approved Change Order
                </AlertTitle>
                <AlertDescription className="text-xs text-orange-700 dark:text-orange-400">
                  Saving will update the associated auto-generated quote and Schedule of Values entries to reflect your changes.
                </AlertDescription>
              </Alert>
            )}

            <div className="flex items-center gap-2">
              <FormLabel className="text-sm">Change Order Number:</FormLabel>
              <span className="font-mono font-medium text-sm">{changeOrderNumber}</span>
              {!changeOrder && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={regenerateNumber}
                  className="h-7 text-xs"
                >
                  Regenerate
                </Button>
              )}
            </div>

            <FormField
              control={form.control}
              name="description"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-xs font-medium">
                    Description <span className="text-destructive">*</span>
                  </FormLabel>
                  <FormControl>
                    <Input
                      placeholder="Enter change order description"
                      className="h-8 text-xs"
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="reason_for_change"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-xs font-medium">
                    Reason for Change <span className="text-destructive">*</span>
                  </FormLabel>
                  <FormControl>
                    <Textarea
                      placeholder="Explain the reason for this change order"
                      className="min-h-[60px] text-xs"
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            {/* Line Items Section */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <FormLabel className="text-xs font-semibold">Line Items <span className="text-destructive">*</span></FormLabel>
                <Button
                  type="button"
                  onClick={() => setShowImportModal(true)}
                  variant="outline"
                  size="sm"
                  className="h-8 gap-2 text-xs"
                >
                  <Upload className="h-3.5 w-3.5" />
                  Import File
                </Button>
              </div>
              <ChangeOrderLineItemTable
                lineItems={lineItems}
                onUpdateLineItem={handleUpdateLineItem}
                onRemoveLineItem={handleRemoveLineItem}
                onAddLineItem={handleAddLineItem}
              />
            </div>

            {/* Auto-calculated Totals Display */}
            <Card className="p-2 bg-muted/30">
              <h4 className="text-xs font-medium mb-1.5">Change Order Totals</h4>
              {(() => {
                const clientAmountAfterDiscount = renderClientAmount;
                const marginAfterDiscount = clientAmountAfterDiscount - totals.totalCost;
                const marginPctAfterDiscount = clientAmountAfterDiscount > 0
                  ? (marginAfterDiscount / clientAmountAfterDiscount) * 100
                  : 0;
                return (
                  <div className="grid grid-cols-2 gap-1.5 text-xs">
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Total Cost:</span>
                      <span className="font-mono font-semibold">{formatCurrency(totals.totalCost)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Billable subtotal:</span>
                      <span className="font-mono font-semibold">{formatCurrency(totals.additivePrice)}</span>
                    </div>
                    <div className="col-span-2">
                      <DiscountInput
                        type={discountType}
                        value={discountValue}
                        subtotal={totals.additivePrice}
                        onChange={handleDiscountChange}
                      />
                    </div>
                    {totals.contingencyDraw > 0 && (
                      <div className="col-span-2 flex justify-between text-blue-700 dark:text-blue-300">
                        <span>Drawn from contingency (cost):</span>
                        <span className="font-mono font-semibold">{formatCurrency(totals.contingencyDraw)}</span>
                      </div>
                    )}
                    <div className="flex justify-between font-medium">
                      <span>Client Amount:</span>
                      <span className="font-mono font-semibold">{formatCurrency(clientAmountAfterDiscount)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Margin:</span>
                      <span className={`font-mono font-semibold ${marginAfterDiscount >= 0 ? 'text-green-600' : 'text-destructive'}`}>
                        {formatCurrency(marginAfterDiscount)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Margin %:</span>
                      <span className="font-mono font-semibold">{marginPctAfterDiscount.toFixed(1)}%</span>
                    </div>
                  </div>
                );
              })()}
            </Card>

            {/* Contingency Reserve Summary */}
            {(availableForThisCO > 0 || totals.contingencyDraw > 0) && (
              <div className="space-y-1.5 border rounded-lg p-2 bg-blue-50 dark:bg-blue-950/20">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold">Contingency Reserve</span>
                  <span className="text-[11px] text-muted-foreground">
                    Available: {formatCurrency(availableForThisCO)}
                  </span>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Toggle <strong>"Fund from contingency"</strong> on a line item to draw its cost from
                  the reserve instead of billing the client. Those lines do not increase the contract.
                </p>
                {totals.contingencyDraw > 0 && (
                  <div className={`text-[11px] space-y-0.5 p-1.5 rounded ${overDraw ? 'bg-destructive/10 text-destructive' : 'bg-blue-100 dark:bg-blue-900/30'}`}>
                    <p>• This change order draws {formatCurrency(totals.contingencyDraw)} from contingency (at cost)</p>
                    <p>• Reserve after approval: {formatCurrency(Math.max(availableForThisCO - totals.contingencyDraw, 0))}</p>
                    <p>• Client billing (additive): {formatCurrency(renderClientAmount)}</p>
                    {overDraw && (
                      <p className="font-semibold">⚠️ Draw exceeds available contingency — reduce it before saving.</p>
                    )}
                  </div>
                )}
              </div>
            )}

          </form>
        </Form>
      </div>
      
      {/* Sticky Footer with Action Buttons */}
      <div className="sticky bottom-0 bg-background border-t pt-2 pb-2 -mx-6 px-6 mt-2 flex-shrink-0">
        <div className="flex justify-end gap-1.5">
          <Button type="button" variant="outline" onClick={onCancel} size="sm" className="h-8 text-xs">
            Cancel
          </Button>
          <Button 
            form="change-order-form"
            type="submit" 
            disabled={isSubmitting} 
            size="sm"
            className="h-8 text-xs"
          >
            {isSubmitting
              ? "Saving..."
              : changeOrder
              ? "Update Change Order"
              : "Create Change Order"}
          </Button>
        </div>
      </div>

      {/* Import Modal — reuses the estimate import flow */}
      <ImportEstimateModal
        isOpen={showImportModal}
        onClose={() => setShowImportModal(false)}
        onImport={handleImportItems}
        mode="change_order"
      />
    </div>
  );
};
