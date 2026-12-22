import {
  Grid,
  BudgetColumns,
  ColumnMappingResult,
  ExtractedLineItem,
  ExtractionResult,
  ImportWarning,
  CostComponent,
  ExcludedRow,
  RowIssue,
  ImportMode,
  LineSection,
  SheetCheck,
} from '@/types/importTypes';

// =============================================================================
// CONSTANTS
// =============================================================================

const INTERNAL_VENDOR = 'RCG';

// Header synonyms for fuzzy matching
const HEADER_SYNONYMS: Record<string, string[]> = {
  item: ['item', 'items', 'scope', 'description', 'desc', 'line item', 'task', 'work item'],
  subcontractor: ['subcontractor', 'sub contractor', 'vendor', 'trade', 'company', 'contractor'],
  labor: ['labor', 'labour', 'labor cost', 'labor $', 'labor amt', 'labor amount', 'labor total'],
  material: ['material', 'materials', 'mat', 'material cost', 'material $', 'mat cost'],
  sub: ['sub', 'subs', 'sub cost', 'sub $', 'sub amount', 'subcontract', 'subcontract cost', 'sub total'],
  markup: ['markup', 'mark up', 'mu', 'margin %', 'markup %', 'mark-up'],
  total: ['total', 'cost total', 'total cost', 'ext', 'extended'],
  totalWithMarkup: ['total with mark up', 'total w markup', 'total w/ mark up', 'sell', 'price', 'sell price', 'total price'],
  profit: ['profit', 'margin $', 'gross profit', 'gp'],
};

// Stop markers - if any cell contains these, stop scanning
const STOP_MARKERS = [
  'expenses',
  'expense tracking',
  'expense log',
  'rcg labor',
  'labor tracking',
  'timecard',
  'payroll',
  'subcontractor expenses',
  'sub expenses',
  'reconciliation',
  'total cost',
  'total contract',
  'total job proposal',
  'construction contract',
  'terms and conditions',
  'signature',
  'hereby',
  'contingency',
];

// Summary row indicators - skip these rows
const SUMMARY_INDICATORS = ['total', 'subtotal', 'summary', 'grand total'];

// =============================================================================
// UTILITIES
// =============================================================================

function normalize(str: string): string {
  return str
    .toLowerCase()
    .trim()
    .replace(/[:\-_]/g, ' ')
    .replace(/\s+/g, ' ');
}

function parseCurrency(value: string): number | null {
  if (!value || typeof value !== 'string') return null;
  
  // Remove currency symbols, spaces, and handle parentheses for negatives
  let cleaned = value.trim();
  const isNegative = cleaned.startsWith('(') && cleaned.endsWith(')');
  cleaned = cleaned.replace(/[$,\s()]/g, '');
  
  if (cleaned === '' || cleaned === '-') return 0;
  
  const num = parseFloat(cleaned);
  if (isNaN(num)) return null;
  
  return isNegative ? -Math.abs(num) : Math.abs(num); // Always positive for costs
}

function parsePercent(value: string): number | null {
  if (!value || typeof value !== 'string') return null;
  
  const cleaned = value.trim().replace('%', '').replace(/\s/g, '');
  if (cleaned === '') return null;
  
  const num = parseFloat(cleaned);
  if (isNaN(num)) return null;
  
  // Normalize: if > 1, assume it's a percentage (25 -> 0.25)
  return num > 1 ? num / 100 : num;
}

function round2(num: number): number {
  return Math.round(num * 100) / 100;
}

// Simple Levenshtein distance for typo tolerance
function levenshtein(a: string, b: string): number {
  const matrix: number[][] = [];
  for (let i = 0; i <= b.length; i++) matrix[i] = [i];
  for (let j = 0; j <= a.length; j++) matrix[0][j] = j;
  for (let i = 1; i <= b.length; i++) {
    for (let j = 1; j <= a.length; j++) {
      matrix[i][j] = b[i - 1] === a[j - 1]
        ? matrix[i - 1][j - 1]
        : Math.min(matrix[i - 1][j - 1] + 1, matrix[i][j - 1] + 1, matrix[i - 1][j] + 1);
    }
  }
  return matrix[b.length][a.length];
}

// =============================================================================
// A1: FIND HEADER ROW (Scoring Algorithm)
// =============================================================================

interface HeaderRowCandidate {
  rowIndex: number;
  score: number;
  matchedHeaders: string[];
}

export function findHeaderRow(grid: Grid, maxRowsToScan = 60): HeaderRowCandidate | null {
  const candidates: HeaderRowCandidate[] = [];

  for (let i = 0; i < Math.min(grid.rowCount, maxRowsToScan); i++) {
    const row = grid.rows[i];
    let score = 0;
    const matchedHeaders: string[] = [];

    for (const cell of row) {
      const normalized = normalize(cell);
      if (!normalized) continue;

      // Check against synonyms
      for (const [canonical, synonyms] of Object.entries(HEADER_SYNONYMS)) {
        for (const synonym of synonyms) {
          if (normalized === synonym || normalized.includes(synonym)) {
            // Weight different header types
            if (canonical === 'item') score += 5;
            else if (['labor', 'material', 'sub', 'markup', 'total'].includes(canonical)) score += 3;
            else if (canonical === 'subcontractor') score += 2;
            else score += 1;
            
            matchedHeaders.push(canonical);
            break;
          }
          // Typo tolerance: allow edit distance <= 2 for longer words
          if (synonym.length >= 5 && levenshtein(normalized, synonym) <= 2) {
            score += 2;
            matchedHeaders.push(canonical + '(fuzzy)');
            break;
          }
        }
      }
    }

    // Penalize rows that look like data (lots of currency values)
    const currencyCount = row.filter(c => parseCurrency(c) !== null && parseCurrency(c)! > 0).length;
    if (currencyCount > 3) score -= 3;

    if (score >= 8) { // Minimum threshold
      candidates.push({ rowIndex: i, score, matchedHeaders });
    }
  }

  if (candidates.length === 0) return null;

  // Return highest scoring candidate
  candidates.sort((a, b) => b.score - a.score);
  return candidates[0];
}

// =============================================================================
// A2: MAP COLUMNS (Fuzzy + Synonyms)
// =============================================================================

export function mapColumns(grid: Grid, headerRowIndex: number): ColumnMappingResult {
  const headerRow = grid.rows[headerRowIndex];
  const warnings: ImportWarning[] = [];
  const unmappedHeaders: string[] = [];

  const columns: BudgetColumns = {
    itemCol: -1,
    subcontractorCol: null,
    laborCol: null,
    materialCol: null,
    subCol: null,
    totalCol: null,
    markupCol: null,
    totalWithMarkupCol: null,
  };

  const mappedIndices = new Set<number>();

  // Map each header cell to canonical column
  for (let colIdx = 0; colIdx < headerRow.length; colIdx++) {
    const cell = headerRow[colIdx];
    const normalized = normalize(cell);
    if (!normalized) continue;

    let bestMatch: { canonical: string; confidence: number } | null = null;

    for (const [canonical, synonyms] of Object.entries(HEADER_SYNONYMS)) {
      for (const synonym of synonyms) {
        // Exact match
        if (normalized === synonym) {
          bestMatch = { canonical, confidence: 1.0 };
          break;
        }
        // Contains match
        if (normalized.includes(synonym) || synonym.includes(normalized)) {
          const conf = Math.min(normalized.length, synonym.length) / Math.max(normalized.length, synonym.length);
          if (!bestMatch || conf > bestMatch.confidence) {
            bestMatch = { canonical, confidence: conf * 0.9 };
          }
        }
        // Fuzzy match for typos
        if (synonym.length >= 5) {
          const dist = levenshtein(normalized, synonym);
          if (dist <= 2) {
            const conf = 1 - (dist / synonym.length);
            if (!bestMatch || conf > bestMatch.confidence) {
              bestMatch = { canonical, confidence: conf * 0.8 };
            }
          }
        }
      }
      if (bestMatch?.confidence === 1.0) break;
    }

    if (bestMatch && bestMatch.confidence >= 0.6) {
      const key = bestMatch.canonical + 'Col';
      if (key in columns && !mappedIndices.has(colIdx)) {
        (columns as any)[key] = colIdx;
        mappedIndices.add(colIdx);
      }
    } else if (normalized) {
      unmappedHeaders.push(cell);
    }
  }

  // Validate required columns
  if (columns.itemCol === -1) {
    warnings.push({ code: 'COLUMN_MISSING', message: 'Item column not found' });
  }

  const hasCostColumn = columns.laborCol !== null || columns.materialCol !== null || columns.subCol !== null;
  if (!hasCostColumn) {
    warnings.push({ code: 'COLUMN_MISSING', message: 'No cost columns (Labor/Material/Sub) found' });
  }

  // Calculate confidence
  let confidence = 1.0;
  if (columns.itemCol === -1) confidence -= 0.4;
  if (!hasCostColumn) confidence -= 0.4;
  if (columns.markupCol === null) confidence -= 0.1;
  if (unmappedHeaders.length > 3) confidence -= 0.1;

  return {
    columns,
    headerRowIndex,
    confidence: Math.max(0, confidence),
    unmappedHeaders,
    warnings,
  };
}

// =============================================================================
// A3: DETECT TABLE REGION (Stop Markers + Structural)
// =============================================================================

interface TableRegion {
  startRow: number;
  endRow: number;
  stopReason: string | null;
  warnings: ImportWarning[];
}

export function detectTableRegion(
  grid: Grid,
  headerRowIndex: number,
  columns: BudgetColumns
): TableRegion {
  const warnings: ImportWarning[] = [];
  const startRow = headerRowIndex + 1;
  let endRow = grid.rowCount;
  let stopReason: string | null = null;
  let consecutiveEmptyRows = 0;

  for (let i = startRow; i < grid.rowCount; i++) {
    const row = grid.rows[i];
    const rowText = row.join(' ').toLowerCase();

    // Check stop markers
    for (const marker of STOP_MARKERS) {
      if (rowText.includes(marker)) {
        endRow = i;
        stopReason = `Stop marker found: "${marker}"`;
        warnings.push({
          code: 'STOP_MARKER_FOUND',
          message: stopReason,
          rowIndex: i,
        });
        return { startRow, endRow, stopReason, warnings };
      }
    }

    // Check for empty/zero row pattern
    const itemCell = columns.itemCol >= 0 ? row[columns.itemCol] : '';
    const laborVal = columns.laborCol !== null ? parseCurrency(row[columns.laborCol]) : 0;
    const materialVal = columns.materialCol !== null ? parseCurrency(row[columns.materialCol]) : 0;
    const subVal = columns.subCol !== null ? parseCurrency(row[columns.subCol]) : 0;

    const isEmptyRow = !itemCell?.trim() && 
      (laborVal === 0 || laborVal === null) && 
      (materialVal === 0 || materialVal === null) && 
      (subVal === 0 || subVal === null);

    if (isEmptyRow) {
      consecutiveEmptyRows++;
      if (consecutiveEmptyRows >= 3) {
        endRow = i - 2;
        stopReason = 'Stopped after 3 consecutive empty rows';
        warnings.push({
          code: 'STOP_BY_STRUCTURE',
          message: stopReason,
          rowIndex: i,
        });
        return { startRow, endRow, stopReason, warnings };
      }
    } else {
      consecutiveEmptyRows = 0;
    }
  }

  return { startRow, endRow, stopReason, warnings };
}

// =============================================================================
// A4-A6: EXTRACT LINE ITEMS + SPLIT COMPOUNDS
// =============================================================================

export function extractLineItems(
  grid: Grid,
  columns: BudgetColumns,
  startRow: number,
  endRow: number
): { items: ExtractedLineItem[]; warnings: ImportWarning[]; compoundRowsSplit: number } {
  const items: ExtractedLineItem[] = [];
  const warnings: ImportWarning[] = [];
  let compoundRowsSplit = 0;

  for (let i = startRow; i < endRow; i++) {
    const row = grid.rows[i];
    
    // Get item name
    const itemCell = columns.itemCol >= 0 ? (row[columns.itemCol] || '').trim() : '';
    
    // Skip empty item rows
    if (!itemCell) {
      continue;
    }

    // Skip summary rows
    const itemLower = itemCell.toLowerCase();
    if (SUMMARY_INDICATORS.some(ind => itemLower.includes(ind))) {
      warnings.push({
        code: 'SKIPPED_SUMMARY_ROW',
        message: `Skipped summary row: "${itemCell}"`,
        rowIndex: i,
      });
      continue;
    }

    // Parse values
    const subcontractorCell = columns.subcontractorCol !== null ? row[columns.subcontractorCol] : null;
    const laborCell = columns.laborCol !== null ? row[columns.laborCol] : null;
    const materialCell = columns.materialCol !== null ? row[columns.materialCol] : null;
    const subCell = columns.subCol !== null ? row[columns.subCol] : null;
    const markupCell = columns.markupCol !== null ? row[columns.markupCol] : null;
    const totalWithMarkupCell = columns.totalWithMarkupCol !== null ? row[columns.totalWithMarkupCol] : null;

    const laborCost = parseCurrency(laborCell || '') || 0;
    const materialCost = parseCurrency(materialCell || '') || 0;
    const subCost = parseCurrency(subCell || '') || 0;
    const markupPct = parsePercent(markupCell || '');

    // Skip if all costs are zero
    if (laborCost === 0 && materialCost === 0 && subCost === 0) {
      warnings.push({
        code: 'SKIPPED_EMPTY_ROW',
        message: `Skipped row with no costs: "${itemCell}"`,
        rowIndex: i,
      });
      continue;
    }

    // Warn if markup missing
    if (markupPct === null) {
      warnings.push({
        code: 'MARKUP_MISSING',
        message: `Markup missing for "${itemCell}"`,
        rowIndex: i,
      });
    }

    // Determine which components are non-zero
    const components: { type: CostComponent; cost: number }[] = [];
    if (laborCost > 0.005) components.push({ type: 'labor', cost: laborCost });
    if (materialCost > 0.005) components.push({ type: 'material', cost: materialCost });
    if (subCost > 0.005) components.push({ type: 'sub', cost: subCost });

    const needsSplit = components.length > 1;
    if (needsSplit) compoundRowsSplit++;

    // Create line items
    const rawValues = {
      subcontractorCell: subcontractorCell?.trim() || null,
      laborCell: laborCell?.trim() || null,
      materialCell: materialCell?.trim() || null,
      subCell: subCell?.trim() || null,
      markupCell: markupCell?.trim() || null,
      totalWithMarkupCell: totalWithMarkupCell?.trim() || null,
    };

    for (const comp of components) {
      const baseName = itemCell;
      
      // Naming rules (deterministic)
      let name: string;
      if (comp.type === 'labor') {
        name = baseName;
      } else if (comp.type === 'material') {
        name = needsSplit ? `${baseName} - Materials` : baseName;
      } else {
        name = baseName;
      }

      // Vendor assignment rules (deterministic)
      let vendorName: string | null;
      if (comp.type === 'sub') {
        vendorName = subcontractorCell?.trim() || null;
      } else {
        // Labor and Material components - check if subcontractor is RCG or internal
        const subContractor = (subcontractorCell || '').trim().toUpperCase();
        vendorName = subContractor === INTERNAL_VENDOR || subContractor === '' ? INTERNAL_VENDOR : subContractor;
      }

      // Price calculation
      const price = markupPct !== null ? round2(comp.cost * (1 + markupPct)) : null;

      items.push({
        sourceRowIndex: i + 1, // 1-indexed for user display
        sourceItemNameRaw: itemCell,
        name,
        component: comp.type,
        vendorName,
        cost: round2(comp.cost),
        markupPct,
        price,
        wasSplit: needsSplit,
        splitFromName: needsSplit ? itemCell : null,
        raw: rawValues,
      });
    }
  }

  return { items, warnings, compoundRowsSplit };
}

// =============================================================================
// A7: VALIDATE TOTALS
// =============================================================================

export function validateTotals(
  items: ExtractedLineItem[],
  grid: Grid,
  columns: BudgetColumns
): ImportWarning[] {
  const warnings: ImportWarning[] = [];

  const computedTotalCost = items.reduce((sum, item) => sum + item.cost, 0);
  const computedTotalPrice = items.reduce((sum, item) => sum + (item.price || 0), 0);

  // TODO: If sheet has summary row with totals, compare against computed
  // This would require finding the summary row and parsing its values

  // Basic sanity check
  if (computedTotalPrice < computedTotalCost * 0.9 && computedTotalPrice > 0) {
    warnings.push({
      code: 'TOTAL_MISMATCH',
      message: `Total price ($${computedTotalPrice.toFixed(2)}) is less than total cost ($${computedTotalCost.toFixed(2)})`,
      details: { computedTotalCost, computedTotalPrice },
    });
  }

  return warnings;
}

// =============================================================================
// BLOCK SCAN: SECTIONS + SHEET-TOTAL CHECK (Dec 2026)
// =============================================================================
//
// The legacy region detector (detectTableRegion) stops at the first gap or at a
// "Contingency" row. On real RCG budget sheets that silently dropped everything
// below it: change-order rows added lower in the same block, and every line
// after a contingency row. Nothing compared the result with the sheet's own
// "Total Cost", so a short import looked exactly like a good one.
//
// The block scan reads the WHOLE budget block (header row down to the row that
// carries "Total Cost"), puts every priced row in a section, and then proves the
// read against the sheet's own total. Rows are never dropped silently: anything
// not imported is returned in metadata.excluded.

/** Markers that end the budget block. "contingency" is NOT one: it is a row inside the block. */
const BLOCK_END_MARKERS = STOP_MARKERS.filter(m => m !== 'contingency');

const SECTION_LABEL_CHANGE_ORDER = /^\s*(change\s*orders?|c\.?\s*o\.?)\s*(#?\s*\d+)?\s*:?\s*$/i;
const SECTION_LABEL_ALTERNATE = /^\s*(add\s+)?alt(ernate)?s?\.?\s*:?\s*$/i;
const NAME_CHANGE_ORDER = /^\s*(change\s*order|c\.?o\.?\s*#?\d|c\.o\.)/i;
const NAME_ALTERNATE = /^\s*(add\s+)?alt(ernate)?\b\.?/i;
const NAME_CONTINGENCY = /contingenc/i;

const SECTIONS: LineSection[] = ['base', 'contingency', 'change_order', 'alternate'];
const MATCH_TOLERANCE = 1; // dollars: sheets round, we don't fail an import over cents
const MAX_BLOCK_ROWS = 300;

interface BlockRow {
  rowIndex: number;      // 0-indexed grid row
  name: string;
  section: LineSection;
  cost: number;
  unnamed: boolean;
}

function rowParts(row: string[], columns: BudgetColumns): [number, number, number] {
  const v = (c: number | null) => (c !== null ? parseCurrency(row[c] || '') || 0 : 0);
  return [v(columns.laborCol), v(columns.materialCol), v(columns.subCol)];
}

function rowCosts(row: string[], columns: BudgetColumns): number {
  const [labor, material, sub] = rowParts(row, columns);
  return labor + material + sub;
}

/**
 * First row after the header that ends the budget block, or null when the sheet
 * has no such marker (then the legacy gap-based detector is used).
 * A marker word inside the ITEM cell of a priced row ("Misc expenses  $500") is a
 * line item, not the end of the block.
 */
export function findBlockEnd(grid: Grid, headerRowIndex: number, columns: BudgetColumns): number | null {
  const last = Math.min(grid.rowCount, headerRowIndex + 1 + MAX_BLOCK_ROWS);
  for (let i = headerRowIndex + 1; i < last; i++) {
    const row = grid.rows[i] || [];
    const rowText = row.join(' ').toLowerCase();
    const marker = BLOCK_END_MARKERS.find(m => rowText.includes(m));
    if (!marker) continue;
    const itemCell = (columns.itemCol >= 0 ? row[columns.itemCol] || '' : '').toLowerCase();
    if (itemCell.includes(marker) && rowCosts(row, columns) > 0.005) continue;
    return i;
  }
  return null;
}

/** The sheet's own "Total Cost": the number under that label (same column, next row or two). */
export function readSheetTotalCost(grid: Grid, blockEndRow: number): { total: number | null; col: number | null } {
  const row = grid.rows[blockEndRow] || [];
  const col = row.findIndex(c => normalize(c || '') === 'total cost');
  if (col === -1) return { total: null, col: null };
  for (let r = blockEndRow + 1; r <= blockEndRow + 2 && r < grid.rowCount; r++) {
    const value = parseCurrency((grid.rows[r] || [])[col] || '');
    if (value !== null && value > 0) return { total: round2(value), col };
  }
  return { total: null, col };
}

/** Amounts the totals block lists as "Alternate N" (same column as Total Cost). */
function readAlternateAmounts(grid: Grid, blockEndRow: number, totalCol: number | null): number[] {
  if (totalCol === null) return [];
  const amounts: number[] = [];
  for (let r = blockEndRow + 1; r <= blockEndRow + 14 && r < grid.rowCount; r++) {
    const row = grid.rows[r] || [];
    if (!row.some(c => NAME_ALTERNATE.test(c || ''))) continue;
    const value = parseCurrency(row[totalCol] || '');
    if (value !== null && value > 0) amounts.push(round2(value));
  }
  return amounts;
}

/** Put every priced row between the header and the block end into a section. */
export function classifyBlockRows(
  grid: Grid,
  columns: BudgetColumns,
  startRow: number,
  blockEndRow: number,
  totalCol: number | null
): BlockRow[] {
  const rows: BlockRow[] = [];
  let current: LineSection = 'base';
  // Column sums of the priced rows so far: all of them, and since the last sums row. A row with
  // no description whose labor / material / sub cells equal either set is the sheet's own
  // column-totals row (every RCG budget sheet has one above "Total Cost"), not a line item.
  const running: [number, number, number] = [0, 0, 0];
  const sinceSums: [number, number, number] = [0, 0, 0];
  // Some sheets total only the Labor column, so a blank cell in the sums row is allowed; every
  // cell that IS filled must equal that column's sum. (If this ever skips a real line, the
  // sheet-total check below reports the mismatch - it cannot pass silently.)
  const sameParts = (a: [number, number, number], b: [number, number, number]) =>
    a.some(value => value > 0.005) && a.every((value, k) => value <= 0.005 || Math.abs(value - b[k]) <= 0.5);

  for (let i = startRow; i < blockEndRow; i++) {
    const row = grid.rows[i] || [];
    const itemCell = (columns.itemCol >= 0 ? row[columns.itemCol] || '' : '').trim();
    const parts = rowParts(row, columns);
    const cost = parts[0] + parts[1] + parts[2];

    if (cost <= 0.005) {
      // An unpriced label row switches the section for the rows under it.
      if (SECTION_LABEL_CHANGE_ORDER.test(itemCell)) current = 'change_order';
      else if (SECTION_LABEL_ALTERNATE.test(itemCell)) current = 'alternate';
      continue;
    }

    if (itemCell && SUMMARY_INDICATORS.some(ind => itemCell.toLowerCase().includes(ind))) continue;

    if (!itemCell && rows.length > 0 && (sameParts(parts, running) || sameParts(parts, sinceSums))) {
      sinceSums[0] = sinceSums[1] = sinceSums[2] = 0;
      continue;
    }
    for (let k = 0; k < 3; k++) {
      running[k] += parts[k];
      sinceSums[k] += parts[k];
    }

    let section: LineSection = current;
    if (NAME_CONTINGENCY.test(itemCell)) section = 'contingency';
    else if (NAME_CHANGE_ORDER.test(itemCell)) section = 'change_order';
    else if (NAME_ALTERNATE.test(itemCell)) section = 'alternate';

    const vendor = (columns.subcontractorCol !== null ? row[columns.subcontractorCol] || '' : '').trim();
    rows.push({
      rowIndex: i,
      name: itemCell || vendor || `Row ${i + 1} (no description)`,
      section,
      cost: round2(cost),
      unnamed: !itemCell,
    });
  }

  // Alternates the sheet lists by amount but does not name "Alt ...": match from the bottom up,
  // each listed amount used once.
  const amounts = readAlternateAmounts(grid, blockEndRow, totalCol);
  for (const r of rows) {
    if (r.section !== 'alternate') continue;
    const k = amounts.findIndex(a => Math.abs(a - r.cost) <= 0.5);
    if (k !== -1) amounts.splice(k, 1);
  }
  for (let k = rows.length - 1; k >= 0 && amounts.length > 0; k--) {
    const r = rows[k];
    if (r.section !== 'base') continue;
    const hit = amounts.findIndex(a => Math.abs(a - r.cost) <= 0.5);
    if (hit !== -1) {
      r.section = 'alternate';
      amounts.splice(hit, 1);
    }
  }

  return rows;
}

/**
 * Rows whose own Total cell does not equal Labor + Material + Sub. Reported so a mismatch against
 * the sheet total names the exact row instead of leaving the reviewer to hunt for it.
 */
export function findRowIssues(
  grid: Grid,
  columns: BudgetColumns,
  startRow: number,
  blockEndRow: number
): RowIssue[] {
  if (columns.totalCol === null) return [];
  const issues: RowIssue[] = [];
  for (let i = startRow; i < blockEndRow; i++) {
    const row = grid.rows[i] || [];
    const itemCell = (columns.itemCol >= 0 ? row[columns.itemCol] || '' : '').trim();
    const rowTotal = parseCurrency(row[columns.totalCol] || '') || 0;
    if (rowTotal <= 0.005) continue; // sums rows and label rows carry no Total
    if (itemCell && SUMMARY_INDICATORS.some(ind => itemCell.toLowerCase().includes(ind))) continue;
    const parts = rowParts(row, columns);
    const partsCost = parts[0] + parts[1] + parts[2];
    if (Math.abs(rowTotal - partsCost) <= 1) continue;
    const vendor = (columns.subcontractorCol !== null ? row[columns.subcontractorCol] || '' : '').trim();
    issues.push({
      rowIndex: i + 1,
      name: itemCell || vendor || '(no description)',
      partsCost: round2(partsCost),
      rowTotal: round2(rowTotal),
    });
  }
  return issues;
}

/** Prove the rows read against the sheet's own Total Cost. */
export function checkAgainstSheetTotal(rows: BlockRow[], sheetTotalCost: number | null): SheetCheck {
  const sectionTotals = Object.fromEntries(
    SECTIONS.map(sec => {
      const inSection = rows.filter(r => r.section === sec);
      return [sec, { cost: round2(inSection.reduce((a, r) => a + r.cost, 0)), rows: inSection.length }];
    })
  ) as SheetCheck['sectionTotals'];
  const all = round2(SECTIONS.reduce((a, sec) => a + sectionTotals[sec].cost, 0));

  if (sheetTotalCost === null) {
    return {
      status: 'no_sheet_total',
      sheetTotalCost: null,
      parsedTotalCost: all,
      includedSections: SECTIONS.filter(sec => sectionTotals[sec].rows > 0),
      difference: null,
      sectionTotals,
    };
  }

  // The base rows always count. Which of the other sections the sheet's total includes varies
  // by sheet (alternates usually sit outside it), so find the combination that adds up.
  const optional = (['contingency', 'change_order', 'alternate'] as LineSection[]).filter(
    sec => sectionTotals[sec].rows > 0
  );
  let best: LineSection[] | null = null;
  for (let mask = (1 << optional.length) - 1; mask >= 0; mask--) {
    const picked = optional.filter((_, bit) => mask & (1 << bit));
    const sum = sectionTotals.base.cost + picked.reduce((a, sec) => a + sectionTotals[sec].cost, 0);
    if (Math.abs(sum - sheetTotalCost) <= MATCH_TOLERANCE) {
      // Prefer the reading that leaves alternates out when two readings add up.
      if (!best || (best.includes('alternate') && !picked.includes('alternate'))) best = ['base', ...picked];
    }
  }

  if (best) {
    const parsed = round2(best.reduce((a, sec) => a + sectionTotals[sec].cost, 0));
    return {
      status: 'matched',
      sheetTotalCost,
      parsedTotalCost: parsed,
      includedSections: best,
      difference: round2(parsed - sheetTotalCost),
      sectionTotals,
    };
  }
  return {
    status: 'mismatch',
    sheetTotalCost,
    parsedTotalCost: all,
    includedSections: SECTIONS.filter(sec => sectionTotals[sec].rows > 0),
    difference: round2(all - sheetTotalCost),
    sectionTotals,
  };
}

const SECTION_LABEL: Record<LineSection, string> = {
  base: 'estimate',
  contingency: 'contingency',
  change_order: 'change-order',
  alternate: 'alternate',
};

/**
 * Whole-block extraction. Returns null when the sheet has no block-end marker
 * (the caller then falls back to the legacy gap-based path).
 */
function extractBlock(
  grid: Grid,
  columns: BudgetColumns,
  headerRowIndex: number,
  mode: ImportMode
): {
  items: ExtractedLineItem[];
  warnings: ImportWarning[];
  compoundRowsSplit: number;
  blockEndRow: number;
  sheetCheck: SheetCheck;
  excluded: ExcludedRow[];
} | null {
  const blockEndRow = findBlockEnd(grid, headerRowIndex, columns);
  if (blockEndRow === null) return null;

  const warnings: ImportWarning[] = [];
  const { total: sheetTotalCost, col: totalCol } = readSheetTotalCost(grid, blockEndRow);
  const rows = classifyBlockRows(grid, columns, headerRowIndex + 1, blockEndRow, totalCol);
  const sheetCheck = checkAgainstSheetTotal(rows, sheetTotalCost);
  const rowIssues = findRowIssues(grid, columns, headerRowIndex + 1, blockEndRow);
  if (rowIssues.length > 0) {
    sheetCheck.rowIssues = rowIssues;
    for (const issue of rowIssues.slice(0, 12)) {
      warnings.push({
        code: 'ROW_TOTAL_DIFFERS',
        message: `Row ${issue.rowIndex} "${issue.name}": the Total cell says $${issue.rowTotal.toFixed(2)} but Labor + Material + Sub add to $${issue.partsCost.toFixed(2)}.`,
        rowIndex: issue.rowIndex - 1,
        details: { ...issue },
      });
    }
  }

  // What this import takes: the estimate rows, or - on a change order - the change-order rows
  // when the sheet has them (a change-order budget tab of its own has only base rows).
  const hasChangeOrderRows = sheetCheck.sectionTotals.change_order.rows > 0;
  const wanted: LineSection = mode === 'change_order' && hasChangeOrderRows ? 'change_order' : 'base';

  const items: ExtractedLineItem[] = [];
  const excluded: ExcludedRow[] = [];
  let compoundRowsSplit = 0;

  for (const r of rows) {
    if (r.section !== wanted) {
      excluded.push({ section: r.section, name: r.name, cost: r.cost, rowIndex: r.rowIndex + 1 });
      continue;
    }
    let source = grid;
    if (r.unnamed) {
      // Keep the dollars: a priced row with no description is imported under its vendor / row
      // number so the total stays honest, and is flagged for the reviewer to name.
      const patched = grid.rows.slice();
      const copy = (grid.rows[r.rowIndex] || []).slice();
      copy[columns.itemCol] = r.name;
      patched[r.rowIndex] = copy;
      source = { ...grid, rows: patched };
      warnings.push({
        code: 'UNNAMED_PRICED_ROW',
        message: `Row ${r.rowIndex + 1} has a cost (${r.cost.toFixed(2)}) but no description. Imported as "${r.name}".`,
        rowIndex: r.rowIndex,
      });
    }
    const one = extractLineItems(source, columns, r.rowIndex, r.rowIndex + 1);
    compoundRowsSplit += one.compoundRowsSplit;
    warnings.push(...one.warnings);
    items.push(...one.items.map(it => ({ ...it, section: r.section })));
  }

  for (const sec of SECTIONS) {
    const left = excluded.filter(e => e.section === sec);
    if (left.length === 0) continue;
    const sum = round2(left.reduce((a, e) => a + e.cost, 0));
    warnings.push({
      code: 'ROWS_LEFT_OUT',
      message: `${left.length} ${SECTION_LABEL[sec]} row${left.length === 1 ? '' : 's'} ($${sum.toFixed(2)}) on the sheet ${left.length === 1 ? 'was' : 'were'} not imported.`,
      details: { section: sec, rows: left.length, cost: sum },
    });
  }

  if (sheetCheck.status === 'mismatch') {
    warnings.push({
      code: 'SHEET_TOTAL_MISMATCH',
      message: `The rows read add up to $${sheetCheck.parsedTotalCost.toFixed(2)} but the sheet's Total Cost is $${(sheetCheck.sheetTotalCost ?? 0).toFixed(2)}.`,
      details: { ...sheetCheck },
    });
  } else if (sheetCheck.status === 'no_sheet_total') {
    warnings.push({
      code: 'SHEET_TOTAL_NOT_FOUND',
      message: 'This sheet has no "Total Cost" to check the import against.',
    });
  }

  return { items, warnings, compoundRowsSplit, blockEndRow, sheetCheck, excluded };
}

// =============================================================================
// MAIN EXTRACTION FUNCTION
// =============================================================================

export interface ExtractBudgetSheetOptions {
  /** 'estimate' (default) takes the estimate rows; 'change_order' takes the change-order rows when the sheet has them. */
  mode?: ImportMode;
}

export function extractBudgetSheet(grid: Grid, options: ExtractBudgetSheetOptions = {}): ExtractionResult {
  const mode: ImportMode = options.mode ?? 'estimate';
  const allWarnings: ImportWarning[] = [];

  // Step 1: Find header row
  const headerCandidate = findHeaderRow(grid);
  if (!headerCandidate) {
    return {
      success: false,
      items: [],
      warnings: [{ code: 'HEADER_NOT_FOUND', message: 'Could not detect header row' }],
      metadata: {
        headerRowIndex: -1,
        stopRowIndex: null,
        stopReason: 'Header not found',
        rowsScanned: 0,
        rowsExtracted: 0,
        compoundRowsSplit: 0,
        mappingConfidence: 0,
        computedTotals: { totalCost: 0, totalPrice: 0 },
      },
    };
  }

  // Step 2: Map columns
  const mapping = mapColumns(grid, headerCandidate.rowIndex);
  allWarnings.push(...mapping.warnings);

  if (mapping.columns.itemCol === -1) {
    return {
      success: false,
      items: [],
      warnings: allWarnings,
      metadata: {
        headerRowIndex: headerCandidate.rowIndex,
        stopRowIndex: null,
        stopReason: 'Required columns missing',
        rowsScanned: 0,
        rowsExtracted: 0,
        compoundRowsSplit: 0,
        mappingConfidence: mapping.confidence,
        computedTotals: { totalCost: 0, totalPrice: 0 },
      },
    };
  }

  // Step 3: Whole-block scan with a check against the sheet's own Total Cost.
  // Falls back to the legacy gap-based detector when the sheet has no block-end marker.
  const block = extractBlock(grid, mapping.columns, headerCandidate.rowIndex, mode);
  if (block) {
    allWarnings.push(...block.warnings);
    allWarnings.push(...validateTotals(block.items, grid, mapping.columns));
    const blockCost = block.items.reduce((sum, item) => sum + item.cost, 0);
    const blockPrice = block.items.reduce((sum, item) => sum + (item.price || 0), 0);
    return {
      success: block.items.length > 0,
      items: block.items,
      warnings: allWarnings,
      metadata: {
        headerRowIndex: headerCandidate.rowIndex,
        stopRowIndex: block.blockEndRow,
        stopReason: 'End of budget block',
        rowsScanned: block.blockEndRow - (headerCandidate.rowIndex + 1),
        rowsExtracted: block.items.length,
        compoundRowsSplit: block.compoundRowsSplit,
        mappingConfidence: mapping.confidence,
        computedTotals: { totalCost: round2(blockCost), totalPrice: round2(blockPrice) },
        sheetName: grid.sheetName ?? null,
        mode,
        sheetCheck: block.sheetCheck,
        excluded: block.excluded,
      },
    };
  }

  // Legacy path: no block-end marker on the sheet.
  const region = detectTableRegion(grid, headerCandidate.rowIndex, mapping.columns);
  allWarnings.push(...region.warnings);

  // Step 4: Extract line items
  const extraction = extractLineItems(grid, mapping.columns, region.startRow, region.endRow);
  allWarnings.push(...extraction.warnings);

  // Step 5: Validate totals
  const totalWarnings = validateTotals(extraction.items, grid, mapping.columns);
  allWarnings.push(...totalWarnings);
  allWarnings.push({
    code: 'SHEET_TOTAL_NOT_FOUND',
    message: 'This sheet has no "Total Cost" to check the import against.',
  });

  const totalCost = extraction.items.reduce((sum, item) => sum + item.cost, 0);
  const totalPrice = extraction.items.reduce((sum, item) => sum + (item.price || 0), 0);

  return {
    success: extraction.items.length > 0,
    items: extraction.items,
    warnings: allWarnings,
    metadata: {
      headerRowIndex: headerCandidate.rowIndex,
      stopRowIndex: region.endRow,
      stopReason: region.stopReason,
      rowsScanned: region.endRow - region.startRow,
      rowsExtracted: extraction.items.length,
      compoundRowsSplit: extraction.compoundRowsSplit,
      mappingConfidence: mapping.confidence,
      computedTotals: { totalCost: round2(totalCost), totalPrice: round2(totalPrice) },
      sheetName: grid.sheetName ?? null,
      mode,
    },
  };
}
