// Type definitions for deterministic budget sheet import

// =============================================================================
// GRID & PARSING TYPES
// =============================================================================

export type Grid = {
  rows: string[][];
  rowCount: number;
  colCount: number;
  /** Workbook tab this grid was read from (null/undefined for CSV). */
  sheetName?: string | null;
};

/**
 * Which part of a budget sheet a priced row belongs to.
 *  - base:         the estimate itself
 *  - contingency:  a "Contingency" row (never imported as a line; the estimate has its own contingency field)
 *  - change_order: rows under a "Change Order" label, or named "Change order ..."
 *  - alternate:    rows named "Alt ..." or matching an "Alternate N" amount in the totals block
 */
export type LineSection = 'base' | 'contingency' | 'change_order' | 'alternate';

/** What the import is feeding: a new estimate, or a change order on an existing job. */
export type ImportMode = 'estimate' | 'change_order';

export type CostComponent = 'labor' | 'material' | 'sub';

// =============================================================================
// COLUMN MAPPING
// =============================================================================

export interface BudgetColumns {
  itemCol: number;
  subcontractorCol: number | null;
  laborCol: number | null;
  materialCol: number | null;
  subCol: number | null;
  totalCol: number | null;
  markupCol: number | null;
  totalWithMarkupCol: number | null;
}

export interface ColumnMappingResult {
  columns: BudgetColumns;
  headerRowIndex: number;
  confidence: number;  // 0-1
  unmappedHeaders: string[];
  warnings: ImportWarning[];
}

// =============================================================================
// EXTRACTED LINE ITEMS (Deterministic Truth)
// =============================================================================

export interface ExtractedLineItem {
  sourceRowIndex: number;
  sourceItemNameRaw: string;
  name: string;
  component: CostComponent;
  vendorName: string | null;
  cost: number;
  markupPct: number | null;
  price: number | null;
  wasSplit: boolean;
  splitFromName: string | null;
  /** Set by the block scan (see extractBudgetSheet). Undefined on the legacy path. */
  section?: LineSection;
  raw: {
    subcontractorCell: string | null;
    laborCell: string | null;
    materialCell: string | null;
    subCell: string | null;
    markupCell: string | null;
    totalWithMarkupCell: string | null;
  };
}

// =============================================================================
// ENRICHED LINE ITEMS (After optional LLM pass)
// =============================================================================

export type ItemCategory = 'labor_internal' | 'materials' | 'subcontractors' | 'management';

export interface EnrichedLineItem extends ExtractedLineItem {
  category: ItemCategory;
  normalizedName: string;
  categoryConfidence: number;
  laborHours?: number;
  billingRatePerHour?: number;
  actualCostRatePerHour?: number;
  laborCushionAmount?: number;
}

// =============================================================================
// WARNINGS
// =============================================================================

export type WarningCode =
  | 'HEADER_NOT_FOUND'
  | 'COLUMN_MISSING'
  | 'COLUMN_AMBIGUOUS'
  | 'STOP_MARKER_FOUND'
  | 'STOP_BY_STRUCTURE'
  | 'SKIPPED_SUMMARY_ROW'
  | 'SKIPPED_EMPTY_ROW'
  | 'MARKUP_MISSING'
  | 'TOTAL_MISMATCH'
  | 'UNPARSEABLE_CURRENCY'
  | 'UNPARSEABLE_PERCENT'
  | 'LOW_CONFIDENCE_MAPPING'
  | 'NEGATIVE_VALUE'
  | 'SHEET_TOTAL_MISMATCH'
  | 'SHEET_TOTAL_NOT_FOUND'
  | 'ROWS_LEFT_OUT'
  | 'UNNAMED_PRICED_ROW'
  | 'ROW_TOTAL_DIFFERS'
  | 'BUDGET_TAB_NOT_FOUND';

export interface ImportWarning {
  code: WarningCode;
  message: string;
  rowIndex?: number;
  details?: Record<string, unknown>;
}

// =============================================================================
// EXTRACTION RESULT
// =============================================================================

export interface ExtractionResult {
  success: boolean;
  items: ExtractedLineItem[];
  warnings: ImportWarning[];
  metadata: {
    headerRowIndex: number;
    stopRowIndex: number | null;
    stopReason: string | null;
    rowsScanned: number;
    rowsExtracted: number;
    compoundRowsSplit: number;
    mappingConfidence: number;
    computedTotals: {
      totalCost: number;
      totalPrice: number;
    };
    /** Tab the lines were read from (workbooks only). */
    sheetName?: string | null;
    /** Every tab in the workbook that looks like a budget sheet (for the tab picker). */
    sheetCandidates?: string[];
    /** What the import was asked to feed. */
    mode?: ImportMode;
    /** The check of what was read against the sheet's own "Total Cost". */
    sheetCheck?: SheetCheck;
    /** Priced rows on the sheet that were NOT imported, and why. Never dropped silently. */
    excluded?: ExcludedRow[];
  };
}

export interface SheetCheck {
  /**
   * matched        - every priced row is accounted for and adds up to the sheet's Total Cost
   * mismatch       - the rows read do not add up to the sheet's Total Cost: do not trust the import
   * no_sheet_total - the sheet has no "Total Cost" to check against
   */
  status: 'matched' | 'mismatch' | 'no_sheet_total';
  sheetTotalCost: number | null;
  /** Sum of the sections that make up the sheet total (all sections on a mismatch). */
  parsedTotalCost: number;
  /** Sections whose rows add up to the sheet total. */
  includedSections: LineSection[];
  /** parsedTotalCost - sheetTotalCost (null when there is no sheet total). */
  difference: number | null;
  sectionTotals: Record<LineSection, { cost: number; rows: number }>;
  /**
   * Rows whose own Total cell does not equal Labor + Material + Sub (a total typed over the
   * formula, a cost entered only in the Total column, or a quantity column the import does not
   * read). These are the first place to look when the import does not match the sheet.
   */
  rowIssues?: RowIssue[];
}

/** A row whose Total cell disagrees with its Labor + Material + Sub cells. rowIndex is 1-indexed. */
export interface RowIssue {
  rowIndex: number;
  name: string;
  partsCost: number;
  rowTotal: number;
}

export interface ExcludedRow {
  section: LineSection;
  name: string;
  cost: number;
  /** 1-indexed sheet row, for the reader. */
  rowIndex: number;
}

// =============================================================================
// FINAL IMPORT RESULT
// =============================================================================

export interface ImportResult {
  success: boolean;
  items: EnrichedLineItem[];
  warnings: ImportWarning[];
  metadata: ExtractionResult['metadata'] & {
    enrichmentUsed: boolean;
  };
}


// =============================================================================
// UI STATE & DISPLAY
// =============================================================================

export type ImportStep = 'upload' | 'mapping' | 'processing' | 'review';

export interface ImportState {
  step: ImportStep;
  file: File | null;
  grid: Grid | null;
  columnMapping: ColumnMappingResult | null;
  extractionResult: ExtractionResult | null;
  finalResult: ImportResult | null;
  selectedIndices: Set<number>;
  error: string | null;
}

export const IMPORT_CATEGORY_DISPLAY: Record<ItemCategory, {
  label: string;
  color: string;
  bgColor: string;
}> = {
  labor_internal: { label: 'Labor (Internal)', color: 'text-blue-700', bgColor: 'bg-blue-50' },
  subcontractors: { label: 'Subcontractor', color: 'text-green-700', bgColor: 'bg-green-50' },
  materials: { label: 'Materials', color: 'text-orange-700', bgColor: 'bg-orange-50' },
  management: { label: 'Management', color: 'text-purple-700', bgColor: 'bg-purple-50' }
};

export function calculateImportedItemCushion(item: EnrichedLineItem): number {
  if (item.category !== 'labor_internal') return 0;
  const laborHours = item.component === 'labor' ? item.cost / 75 : 0; // Default billing rate
  const billingRate = 75;
  const actualRate = 35;
  return laborHours * (billingRate - actualRate);
}

// =============================================================================
// SUMMARY (For UI display)
// =============================================================================

export interface ImportSummary {
  totalLineItems: number;
  totalCost: number;
  totalPrice: number;
  laborItemsCount: number;
  subcontractorItemsCount: number;
  materialsItemsCount: number;
  managementItemsCount: number;
  totalLaborHours: number;
  estimatedLaborCushion: number;
}
