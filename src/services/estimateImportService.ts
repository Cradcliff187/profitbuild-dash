import { supabase } from '@/integrations/supabase/client';
import {
  Grid,
  ExtractionResult,
  ImportResult,
  EnrichedLineItem,
  ExtractedLineItem,
  ImportMode,
  ItemCategory,
} from '@/types/importTypes';
import { extractBudgetSheet, findHeaderRow, mapColumns } from '@/lib/budgetSheetParser';

// =============================================================================
// FILE PARSING
// =============================================================================

export async function parseUploadedFile(file: File): Promise<Grid> {
  const sheets = await parseUploadedSheets(file);
  return pickBudgetSheet(sheets, 'estimate').grid;
}

/** Every tab of the uploaded file as a grid (a CSV is one unnamed tab). */
export async function parseUploadedSheets(file: File): Promise<Grid[]> {
  const fileName = file.name.toLowerCase();

  if (fileName.endsWith('.csv')) {
    return [await parseCSVFile(file)];
  } else if (fileName.endsWith('.xlsx') || fileName.endsWith('.xls')) {
    return parseExcelFile(file);
  }

  throw new Error('Unsupported file type. Use .csv, .xlsx, or .xls');
}

/** True when a tab has a budget-sheet header row with an item column and at least one cost column. */
export function isBudgetSheet(grid: Grid): boolean {
  const header = findHeaderRow(grid);
  if (!header) return false;
  const { columns } = mapColumns(grid, header.rowIndex);
  return columns.itemCol !== -1 && (columns.laborCol !== null || columns.materialCol !== null || columns.subCol !== null);
}

/**
 * Choose the tab to read from a workbook.
 *
 * RCG project workbooks put the Proposal on tab 1 and the budget sheet on a later tab, so
 * "first tab" (the old behavior) imported nothing. Every tab is checked for a budget-sheet
 * header; among those, a tab named like a budget sheet wins, and for a change order a tab
 * named like a change-order budget wins. `preferred` is the reader's own pick from the modal.
 */
export function pickBudgetSheet(
  sheets: Grid[],
  mode: ImportMode,
  preferred?: string | null
): { grid: Grid; candidates: string[] } {
  if (sheets.length === 0) throw new Error('The file has no sheets');
  // A CSV (or a one-tab workbook) is read as-is: the parser reports a missing header itself.
  if (sheets.length === 1) return { grid: sheets[0], candidates: [] };

  const candidates = sheets.filter(isBudgetSheet);
  if (candidates.length === 0) {
    throw new Error(
      'No budget sheet tab found in this workbook. The import needs a tab with Item, Labor, Material, Sub and Markup columns.'
    );
  }
  const names = candidates.map(g => g.sheetName || '');

  if (preferred) {
    const hit = candidates.find(g => g.sheetName === preferred);
    if (hit) return { grid: hit, candidates: names };
  }

  const score = (g: Grid): number => {
    const name = (g.sheetName || '').toLowerCase();
    const isBudget = name.includes('budget');
    const isChange = name.includes('change');
    if (mode === 'change_order') {
      if (isBudget && isChange) return 4;
      if (isBudget) return 2;
      return isChange ? 1 : 0;
    }
    if (isBudget && !isChange) return 4;
    if (isBudget) return 2;
    return isChange ? 0 : 1;
  };
  // Highest score wins; ties go to the earlier tab (sort is stable).
  const ranked = candidates.slice().sort((a, b) => score(b) - score(a));
  return { grid: ranked[0], candidates: names };
}

async function parseCSVFile(file: File): Promise<Grid> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const text = e.target?.result as string;
      const rows: string[][] = [];
      
      for (const line of text.split(/\r?\n/)) {
        const row: string[] = [];
        let current = '';
        let inQuotes = false;
        
        for (const char of line) {
          if (char === '"') {
            inQuotes = !inQuotes;
          } else if (char === ',' && !inQuotes) {
            row.push(current.trim());
            current = '';
          } else {
            current += char;
          }
        }
        row.push(current.trim());
        rows.push(row);
      }
      
      const colCount = Math.max(...rows.map(r => r.length));
      resolve({ rows, rowCount: rows.length, colCount });
    };
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsText(file);
  });
}

async function parseExcelFile(file: File): Promise<Grid[]> {
  const XLSX = await import('xlsx');

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const data = new Uint8Array(e.target?.result as ArrayBuffer);
        const workbook = XLSX.read(data, { type: 'array' });
        const grids: Grid[] = workbook.SheetNames.map((sheetName) => {
          const rows: string[][] = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], {
            header: 1,
            raw: false,
            defval: '',
          });
          const colCount = rows.length > 0 ? Math.max(...rows.map(r => r.length)) : 0;
          return { rows, rowCount: rows.length, colCount, sheetName };
        });
        resolve(grids);
      } catch {
        reject(new Error('Failed to parse Excel file'));
      }
    };
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsArrayBuffer(file);
  });
}

// =============================================================================
// DETERMINISTIC CATEGORY ASSIGNMENT (No LLM needed)
// =============================================================================

function assignCategoryDeterministic(item: ExtractedLineItem): ItemCategory {
  const nameLower = item.name.toLowerCase();
  const vendorLower = (item.vendorName || '').toLowerCase();
  const isInternal = vendorLower === 'rcg' || vendorLower === '';

  // Management: internal + 0% markup OR contains management keywords
  if (isInternal && item.markupPct === 0) {
    return 'management';
  }
  if (nameLower.includes('supervision') || 
      nameLower.includes('management') || 
      nameLower.includes('pm') ||
      nameLower.includes('project manager')) {
    return 'management';
  }

  // By component type
  switch (item.component) {
    case 'labor':
      return 'labor_internal';
    case 'material':
      return 'materials';
    case 'sub':
      return 'subcontractors';
    default:
      return 'subcontractors';
  }
}

// =============================================================================
// MAIN IMPORT FUNCTION
// =============================================================================

export interface ImportOptions {
  useLLMEnrichment?: boolean;
  laborBillingRate?: number;
  laborActualRate?: number;
  /** 'estimate' (default) or 'change_order' - which rows of the sheet this import takes. */
  mode?: ImportMode;
  /** Workbook tab to read; when omitted the budget tab is found by its header. */
  sheetName?: string | null;
}

/**
 * Dollars → hours at the billing rate, rounded to the 5 decimals the DB stores
 * (estimate_line_items.quantity / labor_hours are numeric(15,5)).
 *
 * Rounding here — not letting Postgres coerce — keeps preview math identical to
 * persisted math. quantity used to be numeric(10,2), which silently rounded
 * 26.6667 hr to 26.67 and drifted every dollar-derived labor line by ~$0.25
 * (estimate 225-136 totaled $32,501.24 instead of $32,500.00).
 */
export function deriveLaborHours(cost: number, billingRatePerHour: number): number {
  if (billingRatePerHour <= 0) return 0;
  return Math.round((cost / billingRatePerHour) * 100000) / 100000;
}

export async function importBudgetSheet(
  file: File,
  options: ImportOptions = {}
): Promise<ImportResult> {
  const {
    useLLMEnrichment = false,
    laborBillingRate = 75,
    laborActualRate = 35,
    mode = 'estimate',
    sheetName = null,
  } = options;

  // Step 1: Parse every tab and find the budget sheet (not "whatever tab is first")
  const sheets = await parseUploadedSheets(file);
  const { grid, candidates } = pickBudgetSheet(sheets, mode, sheetName);

  // Step 2: Deterministic extraction, checked against the sheet's own Total Cost
  const raw = extractBudgetSheet(grid, { mode });
  const extraction: ExtractionResult = {
    ...raw,
    metadata: { ...raw.metadata, sheetName: grid.sheetName ?? null, sheetCandidates: candidates },
  };

  if (!extraction.success) {
    return {
      success: false,
      items: [],
      warnings: extraction.warnings,
      metadata: {
        ...extraction.metadata,
        enrichmentUsed: false,
      },
    };
  }

  // Step 3: Category assignment (deterministic or LLM)
  let enrichedItems: EnrichedLineItem[];

  if (useLLMEnrichment) {
    // Optional: call edge function for LLM-assisted category/naming
    enrichedItems = await enrichWithLLM(extraction.items, laborBillingRate, laborActualRate);
  } else {
    // Deterministic assignment
    enrichedItems = extraction.items.map(item => ({
      ...item,
      category: assignCategoryDeterministic(item),
      normalizedName: item.name,
      categoryConfidence: 1.0, // Deterministic = full confidence
    }));
  }

  // Step 4: Apply labor rates for labor_internal items
  enrichedItems = enrichedItems.map(item => {
    if (item.category === 'labor_internal' && item.component === 'labor') {
      const laborHours = deriveLaborHours(item.cost, laborBillingRate);
      return {
        ...item,
        laborHours,
        billingRatePerHour: laborBillingRate,
        actualCostRatePerHour: laborActualRate,
        laborCushionAmount: laborHours * (laborBillingRate - laborActualRate),
      } as EnrichedLineItem;
    }
    return item;
  });

  return {
    success: true,
    items: enrichedItems,
    warnings: extraction.warnings,
    metadata: {
      ...extraction.metadata,
      enrichmentUsed: useLLMEnrichment,
    },
  };
}

// =============================================================================
// OPTIONAL LLM ENRICHMENT
// =============================================================================

async function enrichWithLLM(
  items: ExtractedLineItem[],
  laborBillingRate: number,
  laborActualRate: number
): Promise<EnrichedLineItem[]> {
  try {
    const { data, error } = await supabase.functions.invoke('enrich-estimate-items', {
      body: {
        items: items.map(item => ({
          name: item.name,
          component: item.component,
          vendorName: item.vendorName,
          cost: item.cost,
          markupPct: item.markupPct,
        })),
        laborBillingRate,
        laborActualRate,
      },
    });

    if (error || !data?.items) {
      console.warn('[enrichWithLLM] Failed, falling back to deterministic:', error);
      return items.map(item => ({
        ...item,
        category: assignCategoryDeterministic(item),
        normalizedName: item.name,
        categoryConfidence: 1.0,
      }));
    }

    // Merge LLM results with extracted items
    return items.map((item, i) => ({
      ...item,
      category: data.items[i]?.category || assignCategoryDeterministic(item),
      normalizedName: data.items[i]?.normalizedName || item.name,
      categoryConfidence: data.items[i]?.confidence || 1.0,
    }));
  } catch (err) {
    console.warn('[enrichWithLLM] Error, falling back to deterministic:', err);
    return items.map(item => ({
      ...item,
      category: assignCategoryDeterministic(item),
      normalizedName: item.name,
      categoryConfidence: 1.0,
    }));
  }
}

// =============================================================================
// CONVERT TO ESTIMATE LINE ITEMS
// =============================================================================

export function convertToEstimateLineItems(items: EnrichedLineItem[]): any[] {
  return items.map((item, i) => {
    // Determine if this is an hourly labor item
    const isHourlyLabor = item.component === 'labor' && item.laborHours != null && item.laborHours > 0;

    const quantity = isHourlyLabor ? item.laborHours! : 1;
    const unit = isHourlyLabor ? 'HR' : 'LS';
    // For labor items, use billing rate (not actual cost) so the cushion is baked into the cost structure
    const costPerUnit = isHourlyLabor && item.billingRatePerHour
      ? item.billingRatePerHour
      : (quantity > 0 ? item.cost / quantity : item.cost);
    const pricePerUnit = quantity > 0 ? (item.price || item.cost) / quantity : (item.price || item.cost);
    
    const totalCost = quantity * costPerUnit;
    const total = quantity * pricePerUnit;
    const totalMarkup = total - totalCost;
    
    return {
      id: `imported-${Date.now()}-${i}`,
      description: item.normalizedName || item.name,
      category: item.category === 'subcontractors' ? 'subcontractors' : item.category,
      quantity,
      unit,
      costPerUnit,
      pricePerUnit,
      markupPercent: item.markupPct !== null ? item.markupPct * 100 : 0,
      markupAmount: null,
      total,
      totalCost,
      totalMarkup,
      laborHours: isHourlyLabor ? item.laborHours : null,
      billingRatePerHour: isHourlyLabor ? item.billingRatePerHour : null,
      actualCostRatePerHour: isHourlyLabor ? item.actualCostRatePerHour : null,
      laborCushionAmount: isHourlyLabor ? item.laborCushionAmount : null,
      notes: item.wasSplit ? `Split from: ${item.splitFromName}` : undefined,
      vendorId: null,
      subcontractorId: null,
      phaseId: null,
    };
  });
}
