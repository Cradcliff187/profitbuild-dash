import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { LineItem, LineItemCategory } from '@/types/estimate';
import { Expense, ExpenseCategory } from '@/types/expense';
import { Project } from '@/types/project';
import { getExpenseSplits, calculateProjectExpenses } from '@/utils/expenseSplits';

export interface QuoteData {
  id: string;
  quoteNumber: string;
  quotedBy: string;
  total: number;
  status: string;
  includes_labor: boolean;
  includes_materials: boolean;
}

export interface LineItemControlData {
  id: string;
  category: string;
  description: string;
  // Pricing (client-facing)
  estimatedPrice: number; // from estimate line total/price_per_unit * qty
  quotedPrice: number; // sum of matching accepted quote line item totals (rate * qty)
  // Costs (vendor/internal)
  estimatedCost: number; // cost_per_unit * qty
  quotedCost: number; // sum of matching accepted quote line item costs (cost_per_unit * qty)
  marginImpact: number; // estimatedCost - quotedCost (positive = improves margin)
  // Actuals
  actualAmount: number; // actual expenses recorded (by category)
  // Expense Allocation (explicitly matched expenses)
  correlatedExpenses: any[]; // expenses explicitly matched via expense_line_item_correlations
  allocatedAmount: number; // sum of correlated expense amounts
  allocationStatus: 'full' | 'partial' | 'none' | 'internal' | 'not_quoted';
  remainingToAllocate: number; // quotedCost - allocatedAmount
  // Variances
  costVariance: number; // quotedCost - estimatedCost (positive = worse)
  costVariancePercent: number;
  variance: number; // legacy: actualAmount - estimatedPrice
  variancePercent: number; // legacy percent
  // Quotes/Expenses
  quoteStatus: 'none' | 'partial' | 'full' | 'over' | 'internal';
  quotes: QuoteData[];
  expenses: Expense[];
  estimateLineItemId?: string;
  // Legacy fields for backward compatibility
  estimatedAmount: number; // alias of estimatedPrice
  quotedAmount: number; // alias of quotedPrice
  // Change Order tracking
  source?: 'estimate' | 'change_order';
  change_order_number?: string;
  change_order_id?: string;
}

export interface LineItemControlSummary {
  totalContractValue: number;      // from project.contracted_amount
  totalQuotedWithInternal: number; // quoted costs + internal labor costs
  totalEstimatedCost: number;      // all estimated costs
  totalActual: number;             // actual expenses (all category-matched)
  totalAllocated: number;          // explicitly allocated expenses only
  totalUnallocated: number;        // assigned but not allocated
  totalVariance: number;           // totalQuotedWithInternal - totalEstimatedCost
  lineItemsWithQuotes: number;
  lineItemsOverBudget: number;
  lineItemsUnderBudget: number;
  completionPercentage: number;
}

interface UseLineItemControlReturn {
  lineItems: LineItemControlData[];
  summary: LineItemControlSummary;
  isLoading: boolean;
  error: string | null;
  refetch: () => void;
}

export function useLineItemControl(projectId: string, project: Project): UseLineItemControlReturn {
  const [lineItems, setLineItems] = useState<LineItemControlData[]>([]);
  const [summary, setSummary] = useState<LineItemControlSummary>({
    totalContractValue: 0,
    totalQuotedWithInternal: 0,
    totalEstimatedCost: 0,
    totalActual: 0,
    totalAllocated: 0,
    totalUnallocated: 0,
    totalVariance: 0,
    lineItemsWithQuotes: 0,
    lineItemsOverBudget: 0,
    lineItemsUnderBudget: 0,
    completionPercentage: 0
  });
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // The project whose data is currently on screen. A refetch for the SAME
  // project (after Allocate, Recategorize, Mark final) keeps the page up; only
  // a different project shows the loader again. Loading flag only — no
  // calculation is touched.
  const loadedProjectRef = useRef<string | null>(null);

  const fetchData = useCallback(async () => {
    if (!projectId) return;

    try {
      if (loadedProjectRef.current !== projectId) setIsLoading(true);
      setError(null);

      // Fetch estimate with line items - prioritize approved, then current version, then latest
      let estimates: any = null;
      
      // 1. Try approved estimate first (latest by date)
      const { data: approvedEstimate, error: approvedError } = await supabase
        .from('estimates')
        .select(`
          id,
          estimate_line_items (
            id,
            category,
            description,
            quantity,
            price_per_unit,
            total,
            cost_per_unit,
            markup_percent,
            markup_amount
          )
        `)
        .eq('project_id', projectId)
        .eq('status', 'approved')
        .order('date_created', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (approvedError && import.meta.env.DEV) {
        console.warn('[CostTracking] Error fetching approved estimate:', approvedError);
      }

      if (approvedEstimate) {
        estimates = approvedEstimate;
        if (import.meta.env.DEV) {
          console.debug('[CostTracking] Using approved estimate', estimates.id, 'items:', estimates.estimate_line_items?.length ?? 0);
        }
      }

      // 2. Fallback to current version if no approved estimate
      if (!estimates) {
        const { data: currentEstimate, error: currentError } = await supabase
          .from('estimates')
          .select(`
            id,
            estimate_line_items (
              id,
              category,
              description,
              quantity,
              price_per_unit,
              total,
              cost_per_unit,
              markup_percent,
              markup_amount
            )
          `)
          .eq('project_id', projectId)
          .eq('is_current_version', true)
          .order('date_created', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (currentError && import.meta.env.DEV) {
          console.warn('[CostTracking] Error fetching current estimate:', currentError);
        }

        if (currentEstimate) {
          estimates = currentEstimate;
          if (import.meta.env.DEV) {
            console.debug('[CostTracking] Using current version estimate', estimates.id, 'items:', estimates.estimate_line_items?.length ?? 0);
          }
        }
      }

      // 3. Final fallback to latest estimate by date
      if (!estimates) {
        const { data: latestEstimate, error: latestError } = await supabase
          .from('estimates')
          .select(`
            id,
            estimate_line_items (
              id,
              category,
              description,
              quantity,
              price_per_unit,
              total,
              cost_per_unit,
              markup_percent,
              markup_amount
            )
          `)
          .eq('project_id', projectId)
          .order('date_created', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (latestError && import.meta.env.DEV) {
          console.warn('[CostTracking] Error fetching latest estimate:', latestError);
        }

        if (latestEstimate) {
          estimates = latestEstimate;
          if (import.meta.env.DEV) {
            console.debug('[CostTracking] Using latest estimate', estimates.id, 'items:', estimates.estimate_line_items?.length ?? 0);
          }
        }
      }

      if (!estimates && import.meta.env.DEV) {
        console.debug('[CostTracking] No estimate found for project', projectId);
      }

      // Fetch ALL quotes with line items and payee info
      const { data: quotes, error: quotesError } = await supabase
        .from('quotes')
        .select(`
          id,
          payee_id,
          quote_number,
          status,
          total_amount,
          includes_labor,
          includes_materials,
          quote_line_items (
            id,
            category,
            description,
            quantity,
            rate,
            total,
            estimate_line_item_id,
            change_order_line_item_id,
            cost_per_unit,
            total_cost
          ),
          payees (
            payee_name
          )
        `)
        .eq('project_id', projectId);

      if (quotesError) throw quotesError;

      // Fetch approved change orders with line items
      const { data: changeOrders, error: changeOrdersError } = await supabase
        .from('change_orders')
        .select(`
          id,
          change_order_number,
          description,
          status,
          client_amount,
          cost_impact,
          change_order_line_items (
            id,
            category,
            description,
            quantity,
            cost_per_unit,
            price_per_unit,
            total_cost,
            total_price,
            payee_id
          )
        `)
        .eq('project_id', projectId)
        .eq('status', 'approved');

      if (changeOrdersError && import.meta.env.DEV) {
        console.warn('[CostTracking] Error fetching change orders:', changeOrdersError);
      }

      // Fetch expenses scoped to THIS project. The previous version fetched all
      // expenses and filtered client-side by exp.project_id === projectId at L288;
      // that quietly lost rows past the PostgREST 1000-row cap (see the All Expenses
      // fix in useExpensesQuery). Server-side filter gives identical downstream data.
      const { data: expenses, error: expensesError } = await supabase
        .from('expenses')
        .select(`
          *,
          payees (
            payee_name
          )
        `)
        .eq('project_id', projectId);

      if (expensesError) throw expensesError;

      // Fetch expense correlations for ALL types (estimate, quote, change order)
      // Get only this project's expense IDs for correlation queries (scoped to avoid URL overflow)
      const projectExpenseIds = (expenses || [])
        .filter((exp: any) => exp.project_id === projectId)
        .map((exp: any) => exp.id);
      
      // Also get expense split IDs for this project (for split expense allocations)
      const { data: projectSplits } = await supabase
        .from('expense_splits')
        .select('id')
        .eq('project_id', projectId);

      const splitIds = (projectSplits || []).map((split: any) => split.id);

      if (import.meta.env.DEV) {
        console.log(`[CostTracking] Project ${projectId}: ${projectExpenseIds.length} direct expenses, ${splitIds.length} expense splits`);
      }

      let correlationData: any[] = [];

      // Fetch correlations for both direct expenses AND expense splits
      if (projectExpenseIds.length > 0 || splitIds.length > 0) {
        const queries = [];
        const BATCH_SIZE = 100;

        // Query 1: Direct expense correlations (batched to avoid URL length limits)
        if (projectExpenseIds.length > 0) {
          for (let i = 0; i < projectExpenseIds.length; i += BATCH_SIZE) {
            const batch = projectExpenseIds.slice(i, i + BATCH_SIZE);
            queries.push(
              supabase
                .from('expense_line_item_correlations')
                .select(`
                  *,
                  expenses (
                    id,
                    amount,
                    hours,
                    description,
                    expense_date,
                    category,
                    is_time_entry,
                    is_split,
                    payees (payee_name)
                  ),
                  expense_splits (
                    id,
                    split_amount,
                    project_id,
                    projects (
                      project_name,
                      project_number
                    )
                  )
                `)
                .in('expense_id', batch)
            );
          }
        }

        // Query 2: Split expense correlations (batched, join through expense_splits to get parent expense)
        if (splitIds.length > 0) {
          for (let i = 0; i < splitIds.length; i += BATCH_SIZE) {
            const batch = splitIds.slice(i, i + BATCH_SIZE);
            queries.push(
              supabase
                .from('expense_line_item_correlations')
                .select(`
                  *,
                  expense_splits!inner (
                    id,
                    split_amount,
                    project_id,
                    expense_id,
                    projects (
                      project_name,
                      project_number
                    ),
                    expenses!inner (
                      id,
                      amount,
                      hours,
                      description,
                      expense_date,
                      category,
                      is_time_entry,
                      is_split,
                      payees (payee_name)
                    )
                  )
                `)
                .in('expense_split_id', batch)
            );
          }
        }

        const results = await Promise.all(queries);
        correlationData = results.flatMap((r, index) => {
          if (r.error) {
            console.error(`[CostTracking] Correlation query batch ${index} failed:`, r.error);
            return [];
          }
          return r.data || [];
        });

        if (import.meta.env.DEV) {
          console.log(`[CostTracking] Total correlations loaded: ${correlationData.length}`);
          console.log(`[CostTracking] Correlations by type:`, {
            direct: correlationData.filter(c => c.expense_id && !c.expense_split_id).length,
            split: correlationData.filter(c => c.expense_split_id).length,
            estimate: correlationData.filter(c => c.estimate_line_item_id).length,
            quote: correlationData.filter(c => c.quote_id).length,
            changeOrder: correlationData.filter(c => c.change_order_line_item_id).length
          });
        }
      }

      // Build quote-to-estimate mapping from quotes
      const quoteToEstimate = new Map<string, Array<{ estimate_line_item_id: string, total_cost: number }>>();
      for (const quote of (quotes || [])) {
        const { data: qliData } = await supabase
          .from('quote_line_items')
          .select('estimate_line_item_id, total_cost')
          .eq('quote_id', quote.id)
          .not('estimate_line_item_id', 'is', null);
        
        if (qliData && qliData.length > 0) {
          quoteToEstimate.set(quote.id, qliData as any[]);
        }
      }

      // Build quote-to-change-order mapping from quotes
      const quoteToChangeOrder = new Map<string, Array<{ change_order_line_item_id: string, total_cost: number }>>();
      for (const quote of (quotes || [])) {
        const { data: qliData } = await supabase
          .from('quote_line_items')
          .select('change_order_line_item_id, total_cost')
          .eq('quote_id', quote.id)
          .not('change_order_line_item_id', 'is', null);
        
        if (qliData && qliData.length > 0) {
          quoteToChangeOrder.set(quote.id, qliData as any[]);
        }
      }

      // Build correlation map by line item (supporting estimate, quote, and change order allocations)
      const correlationsByLineItem = new Map<string, any[]>();
      const seenExpenses = new Map<string, Set<string>>(); // Track expense_id or split_id per line_item to avoid dupes
      
      if (correlationData) {
        for (const corr of correlationData) {
          const targetLineItemIds: string[] = [];
          
          // Direct estimate line item allocation
          if (corr.estimate_line_item_id) {
            targetLineItemIds.push(corr.estimate_line_item_id);
          }
          
          // Direct change order line item allocation
          if (corr.change_order_line_item_id) {
            targetLineItemIds.push(corr.change_order_line_item_id);
          }
          
          // Quote allocation - map to BOTH estimate AND change order line items
          if (corr.quote_id) {
            // Check estimate mapping first
            if (quoteToEstimate.has(corr.quote_id)) {
              const candidates = quoteToEstimate.get(corr.quote_id)!;
              
              if (candidates.length === 1) {
                // Single candidate - straightforward mapping
                targetLineItemIds.push(candidates[0].estimate_line_item_id);
              } else if (candidates.length > 1) {
                // Multiple candidates - use heuristic
                const expenseAmount = corr.expenses?.amount || 0;
                
                if (expenseAmount > 0) {
                  // Find closest match by cost
                  let closestCandidate = candidates[0];
                  let smallestDiff = Math.abs(candidates[0].total_cost - expenseAmount);
                  
                  for (let i = 1; i < candidates.length; i++) {
                    const diff = Math.abs(candidates[i].total_cost - expenseAmount);
                    if (diff < smallestDiff) {
                      smallestDiff = diff;
                      closestCandidate = candidates[i];
                    }
                  }
                  
                  targetLineItemIds.push(closestCandidate.estimate_line_item_id);
                  if (import.meta.env.DEV) {
                    console.warn(`[CostTracking] Quote ${corr.quote_id} has ${candidates.length} estimate line items. Mapped expense $${expenseAmount} to closest match (cost diff: $${smallestDiff.toFixed(2)})`);
                  }
                } else {
                  // No expense amount - use first candidate
                  targetLineItemIds.push(candidates[0].estimate_line_item_id);
                  if (import.meta.env.DEV) {
                    console.warn(`[CostTracking] Quote ${corr.quote_id} has ${candidates.length} estimate line items. Using first candidate (no expense amount available).`);
                  }
                }
              }
            }
            
            // ALSO check change order mapping
            if (quoteToChangeOrder.has(corr.quote_id)) {
              const candidates = quoteToChangeOrder.get(corr.quote_id)!;
              
              if (candidates.length === 1) {
                // Single candidate - straightforward mapping
                targetLineItemIds.push(candidates[0].change_order_line_item_id);
              } else if (candidates.length > 1) {
                // Multiple candidates - use heuristic
                const expenseAmount = corr.expenses?.amount || 0;
                
                if (expenseAmount > 0) {
                  // Find closest match by cost
                  let closestCandidate = candidates[0];
                  let smallestDiff = Math.abs(candidates[0].total_cost - expenseAmount);
                  
                  for (let i = 1; i < candidates.length; i++) {
                    const diff = Math.abs(candidates[i].total_cost - expenseAmount);
                    if (diff < smallestDiff) {
                      smallestDiff = diff;
                      closestCandidate = candidates[i];
                    }
                  }
                  
                  targetLineItemIds.push(closestCandidate.change_order_line_item_id);
                  if (import.meta.env.DEV) {
                    console.warn(`[CostTracking] Quote ${corr.quote_id} has ${candidates.length} change order line items. Mapped expense $${expenseAmount} to closest match (cost diff: $${smallestDiff.toFixed(2)})`);
                  }
                } else {
                  // No expense amount - use first candidate
                  targetLineItemIds.push(candidates[0].change_order_line_item_id);
                  if (import.meta.env.DEV) {
                    console.warn(`[CostTracking] Quote ${corr.quote_id} has ${candidates.length} change order line items. Using first candidate (no expense amount available).`);
                  }
                }
              }
            }
          }
          
          // Determine which expense data to use (split or parent)
          let expenseDataToUse: any;
          let trackingId: string;
          
          if (corr.expense_split_id && corr.expense_splits) {
            // Split allocation - use split data and access parent expense through nested join
            const parentExpense = corr.expense_splits?.expenses;
            // Prorate the parent's hours by this split's share of the parent amount
            // (labor amount = hours × rate, so the amount fraction is the hours fraction).
            const splitAmount = Number(corr.expense_splits.split_amount ?? 0);
            const parentAmount = Number(parentExpense?.amount ?? 0);
            const parentHours = Number(parentExpense?.hours ?? 0);
            const proratedHours = parentAmount > 0 ? parentHours * (splitAmount / parentAmount) : 0;
            expenseDataToUse = {
              id: corr.expense_splits.id,
              amount: corr.expense_splits.split_amount,  // Use split amount!
              hours: proratedHours,
              description: `${parentExpense?.description || 'Split'} (${corr.expense_splits.projects?.project_name || 'Unknown'})`,
              expense_date: parentExpense?.expense_date,
              category: parentExpense?.category,
              is_time_entry: parentExpense?.is_time_entry ?? false,
              payees: parentExpense?.payees,
              is_split: true,
              split_id: corr.expense_split_id,
              parent_expense_id: parentExpense?.id
            };
            trackingId = corr.expense_split_id;
          } else if (corr.expenses) {
            // Non-split allocation - use parent expense data
            expenseDataToUse = corr.expenses;
            trackingId = corr.expense_id;
          }
          
          // Add to map with deduplication
          for (const lineItemId of targetLineItemIds) {
            if (!seenExpenses.has(lineItemId)) {
              seenExpenses.set(lineItemId, new Set());
            }
            
            if (expenseDataToUse && !seenExpenses.get(lineItemId)!.has(trackingId)) {
              const existing = correlationsByLineItem.get(lineItemId) || [];
              correlationsByLineItem.set(lineItemId, [...existing, expenseDataToUse]);
              seenExpenses.get(lineItemId)!.add(trackingId);
            }
          }
        }
      }
      
      if (import.meta.env.DEV) {
        console.log(`[CostTracking] Loaded ${correlationData?.length || 0} correlations, mapped to ${correlationsByLineItem.size} line items`);
      }

      // Process and match data
      const processedLineItems = processLineItemData(
        estimates?.estimate_line_items || [],
        quotes || [],
        expenses || [],
        correlationsByLineItem,
        changeOrders || []
      );

      setLineItems(processedLineItems);
      setSummary(await calculateSummary(processedLineItems, project, expenses || []));

    } catch (err) {
      console.error('Error fetching line item control data:', err);
      setError(err instanceof Error ? err.message : 'An error occurred');
    } finally {
      loadedProjectRef.current = projectId;
      setIsLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const refetch = useCallback(() => {
    fetchData();
  }, [fetchData]);

  return {
    lineItems,
    summary,
    isLoading,
    error,
    refetch
  };
}

// Categories that are internal and should never have quotes
const INTERNAL_CATEGORIES = [LineItemCategory.LABOR, LineItemCategory.MANAGEMENT];

function isInternalCategory(category: string): boolean {
  return INTERNAL_CATEGORIES.includes(category as LineItemCategory);
}

function processLineItemData(
  estimateLineItems: any[],
  quotes: any[],
  expenses: any[],
  correlationsByLineItem: Map<string, any[]>,
  changeOrders: any[]
): LineItemControlData[] {
  // Combine estimate line items with change order line items
  const allLineItems = [
    ...estimateLineItems.map(item => ({ ...item, source: 'estimate' as const })),
    ...changeOrders.flatMap(co =>
      (co.change_order_line_items || []).map((item: any) => ({
        ...item,
        source: 'change_order' as const,
        change_order_number: co.change_order_number,
        change_order_id: co.id,
        // Normalize change_order_line_items shape onto the estimate_line_items shape:
        // both surfaces now expose price_per_unit + total + cost_per_unit.
        price_per_unit: item.price_per_unit ?? 0,
        total: item.total_price ?? 0,
        cost_per_unit: item.cost_per_unit ?? 0,
      }))
    )
  ];

  return allLineItems.map(lineItem => {
    const qty = Number(lineItem.quantity ?? 0);
    const pricePerUnit = Number(lineItem.price_per_unit ?? 0);
    const total = Number(lineItem.total ?? 0);
    const costPerUnit = Number(lineItem.cost_per_unit ?? 0);

    // Pricing (client-facing). Post-Phase-1 schema, total is generated from
    // qty * price_per_unit so it's always authoritative; the (qty * pricePerUnit)
    // fallback only fires for legacy rows where total is unset.
    const estimatedPrice = total || (qty * pricePerUnit) || 0;
    // Cost (internal)
    const estimatedCost = qty * costPerUnit;

    // Quotes strictly linked to this estimate or change order line item
    const relatedQuotes = (quotes || []).filter((q: any) => {
      return (q.quote_line_items || []).some((qli: any) => {
        if (lineItem.source === 'change_order') {
          return qli.change_order_line_item_id === lineItem.id;
        } else {
          return qli.estimate_line_item_id === lineItem.id;
        }
      });
    });

    // Build per-quote data limited to this line item only
    const quoteRowsForUi: QuoteData[] = relatedQuotes.map((q: any) => {
      const itemsForLine = (q.quote_line_items || []).filter((qli: any) => {
        if (lineItem.source === 'change_order') {
          return qli.change_order_line_item_id === lineItem.id;
        } else {
          return qli.estimate_line_item_id === lineItem.id;
        }
      });
      const quoteTotalForThisLine = itemsForLine.reduce((s: number, li: any) => {
        const linePrice = Number(li.total ?? (Number(li.rate ?? 0) * Number(li.quantity ?? 0)));
        return s + linePrice;
      }, 0);
      return {
        id: q.id,
        quoteNumber: q.quote_number,
        quotedBy: q.payees?.payee_name || 'Unknown Vendor',
        total: quoteTotalForThisLine,
        status: q.status,
        includes_labor: q.includes_labor,
        includes_materials: q.includes_materials,
      } as QuoteData;
    });

    const acceptedQuotes = relatedQuotes.filter((q: any) => q.status === 'accepted');

    // Quoted costs and prices for this specific line item only
    const quotedCost = acceptedQuotes.reduce((sum: number, q: any) => {
      const itemsForLine = (q.quote_line_items || []).filter((qli: any) => {
        if (lineItem.source === 'change_order') {
          return qli.change_order_line_item_id === lineItem.id;
        } else {
          return qli.estimate_line_item_id === lineItem.id;
        }
      });
      const cost = itemsForLine.reduce((s: number, li: any) => s + (Number(li.cost_per_unit ?? 0) * Number(li.quantity ?? 0)), 0);
      return sum + cost;
    }, 0);

    const quotedPrice = acceptedQuotes.reduce((sum: number, q: any) => {
      const itemsForLine = (q.quote_line_items || []).filter((qli: any) => {
        if (lineItem.source === 'change_order') {
          return qli.change_order_line_item_id === lineItem.id;
        } else {
          return qli.estimate_line_item_id === lineItem.id;
        }
      });
      const price = itemsForLine.reduce((s: number, li: any) => s + Number(li.total ?? (Number(li.rate ?? 0) * Number(li.quantity ?? 0))), 0);
      return sum + price;
    }, 0);

    // Calculate expense allocation status (explicit correlations only)
    const correlatedExpenses = correlationsByLineItem.get(lineItem.id) || [];
    const allocatedAmount = correlatedExpenses.reduce(
      (sum: number, exp: any) => sum + Number(exp.amount ?? 0), 
      0
    );

    // Actual amount = explicitly allocated expenses only (no category matching)
    const actualAmount = allocatedAmount;

    // Legacy variance (price-based actual vs estimate)
    const variance = actualAmount - estimatedPrice;
    const variancePercent = estimatedPrice > 0 ? (variance / estimatedPrice) * 100 : 0;

    // Cost variance (quoted vs estimated cost) - only calculate if quote exists
    const costVariance = quotedCost > 0 ? (quotedCost - estimatedCost) : 0;
    const costVariancePercent = (estimatedCost > 0 && quotedCost > 0) 
      ? (costVariance / estimatedCost) * 100 
      : 0;
    
    // Margin impact (positive = improves margin)
    const marginImpact = estimatedCost - quotedCost;

    // Determine quote status based on category and accepted quotes
    let quoteStatus: 'none' | 'partial' | 'full' | 'over' | 'internal' = 'none';
    
    // Internal categories should never have quotes
    if (isInternalCategory(lineItem.category)) {
      quoteStatus = 'internal';
    } else {
      const acceptedQuoteCount = acceptedQuotes.length;
      
      if (acceptedQuoteCount === 0) {
        quoteStatus = 'none';
      } else if (acceptedQuoteCount === 1) {
        // One accepted quote = fully quoted (work is covered)
        quoteStatus = 'full';
      } else if (acceptedQuoteCount > 1) {
        // Multiple accepted quotes = over-quoted (might be split work)
        quoteStatus = 'over';
      }
    }

    let allocationStatus: 'full' | 'partial' | 'none' | 'internal' | 'not_quoted' = 'none';
    let remainingToAllocate = 0;

    if (isInternalCategory(lineItem.category)) {
      // Internal work: track allocation against ESTIMATED COST (no quotes needed)
      remainingToAllocate = estimatedCost - allocatedAmount;
      
      if (allocatedAmount >= estimatedCost * 0.95) { // 95% threshold for "full"
        allocationStatus = 'full';
      } else if (allocatedAmount > 0) {
        allocationStatus = 'partial';
      } else {
        allocationStatus = 'none';
      }
    } else if (acceptedQuotes.length === 0) {
      // External work without quotes yet
      allocationStatus = 'not_quoted';
    } else {
      // External work with accepted quotes: track allocation against QUOTED COST
      remainingToAllocate = quotedCost - allocatedAmount;
      
      if (allocatedAmount >= quotedCost * 0.95) { // 95% threshold for "full"
        allocationStatus = 'full';
      } else if (allocatedAmount > 0) {
        allocationStatus = 'partial';
      } else {
        allocationStatus = 'none';
      }
    }

    return {
      id: lineItem.id,
      category: lineItem.category,
      description: lineItem.description,
      // New fields
      estimatedPrice,
      quotedPrice,
      estimatedCost,
      quotedCost,
      marginImpact,
      actualAmount,
      costVariance,
      costVariancePercent,
      // Expense allocation
      correlatedExpenses,
      allocatedAmount,
      allocationStatus,
      remainingToAllocate,
      // Legacy fields/aliases
      estimatedAmount: estimatedPrice,
      quotedAmount: quotedPrice,
      variance,
      variancePercent,
      // References
      quoteStatus,
      quotes: quoteRowsForUi,
      expenses: correlatedExpenses,
      estimateLineItemId: lineItem.id,
      // Change order tracking
      source: lineItem.source,
      change_order_number: lineItem.change_order_number,
      change_order_id: lineItem.change_order_id,
    } as LineItemControlData;
  });
}

async function calculateSummary(lineItems: LineItemControlData[], project: Project, allProjectExpenses: any[]): Promise<LineItemControlSummary> {
  // Total Estimated Cost: sum of all estimated costs (internal + external)
  const totalEstimatedCost = lineItems.reduce((sum, item) => sum + item.estimatedCost, 0);
  
  // Total Quoted + Internal Labor: 
  // - For internal categories: use estimated cost
  // - For external categories: ONLY use quoted cost if quote exists
  const totalQuotedWithInternal = lineItems.reduce((sum, item) => {
    if (isInternalCategory(item.category)) {
      return sum + item.estimatedCost; // Use estimate for internal
    } else {
      // Only include if there's an accepted quote (quotedCost > 0)
      return sum + item.quotedCost; // Will be 0 if no quote
    }
  }, 0);
  
  // Calculate total project expenses (split-aware)
  const totalProjectExpenses = await calculateProjectExpenses(
    project.id!,
    allProjectExpenses
  );
  
  // Total Actual = ALL expenses assigned to this project (allocated + unallocated)
  const totalActual = totalProjectExpenses;
  
  // Total Allocated = same as totalActual (explicitly correlated expenses)
  const totalAllocated = lineItems.reduce((sum, item) => sum + item.allocatedAmount, 0);
  
  // Unallocated = project expenses not yet matched to any line item
  const totalUnallocated = Math.max(0, totalProjectExpenses - totalAllocated);
  
  // Total Estimated Cost for items that have quotes (for variance calc)
  const totalEstimatedCostWithQuotes = lineItems.reduce((sum, item) => {
    if (isInternalCategory(item.category)) {
      return sum + item.estimatedCost; // Include internal (always "quoted")
    } else if (item.quotedCost > 0) {
      return sum + item.estimatedCost; // Only include if quote exists
    }
    return sum;
  }, 0);
  
  // Total Variance: Only compare items that have quotes
  // Positive = over budget (quotes came in higher than estimated)
  // Negative = under budget (quotes came in lower than estimated)
  const totalVariance = totalQuotedWithInternal - totalEstimatedCostWithQuotes;
  
  // Contract Value: from project table
  const totalContractValue = project.contracted_amount || 0;
  
  const lineItemsWithQuotes = lineItems.filter(item => 
    item.quotes.filter(q => q.status === 'accepted').length > 0
  ).length;
  
  // Items over budget: where quoted cost > estimated cost (ONLY for items with quotes)
  const lineItemsOverBudget = lineItems.filter(item => 
    !isInternalCategory(item.category) && 
    item.quotedCost > 0 &&  // Must have a quote
    item.costVariance > 0
  ).length;
  
  // Items under budget: where quoted cost < estimated cost (ONLY for items with quotes)
  const lineItemsUnderBudget = lineItems.filter(item => 
    !isInternalCategory(item.category) && 
    item.quotedCost > 0 &&  // Must have a quote
    item.costVariance < 0
  ).length;
  
  // Completion %: actual vs quoted+internal (more meaningful baseline)
  const completionPercentage = totalQuotedWithInternal > 0 
    ? Math.min((totalActual / totalQuotedWithInternal) * 100, 100) 
    : 0;

  if (import.meta.env.DEV) {
    console.log('[CostTracking] Summary:', {
      totalEstimatedCost,
      totalQuotedWithInternal,
      totalProjectExpenses,
      totalAllocated,
      totalUnallocated
    });

    // Debug first 3 line items
    if (lineItems.length > 0) {
      console.log('[CostTracking] First 3 line items allocated/actual:',
        lineItems.slice(0, 3).map(li => ({
          desc: li.description.substring(0, 30),
          allocated: li.allocatedAmount,
          actual: li.actualAmount
        }))
      );
    }
  }

  return {
    totalContractValue,
    totalQuotedWithInternal,
    totalEstimatedCost,
    totalActual,
    totalAllocated,
    totalUnallocated,
    totalVariance,
    lineItemsWithQuotes,
    lineItemsOverBudget,
    lineItemsUnderBudget,
    completionPercentage
  };
}