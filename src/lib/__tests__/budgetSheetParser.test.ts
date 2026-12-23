import { describe, it, expect } from 'vitest';
import {
  findHeaderRow,
  mapColumns,
  detectTableRegion,
  extractLineItems,
  validateTotals,
  extractBudgetSheet,
} from '../budgetSheetParser';
import { Grid, BudgetColumns } from '@/types/importTypes';

describe('budgetSheetParser', () => {
  describe('findHeaderRow', () => {
    it('finds Budget Sheet header with exact columns', () => {
      const grid: Grid = {
        rows: [
          ['Item', 'Subcontractor', 'Labor ', 'Material', 'Sub', 'Total', 'Markup', 'Total with Mark Up'],
          ['Ceilings', 'Cincinnati Interiors', '', '$0.00', '$24,970.00', '$24,970.00', '25.00%', '$31,212.50'],
        ],
        rowCount: 2,
        colCount: 8,
      };

      const result = findHeaderRow(grid);
      expect(result).not.toBeNull();
      expect(result?.rowIndex).toBe(0);
      expect(result?.score).toBeGreaterThan(10);
    });

    it('handles extra whitespace in headers', () => {
      const grid: Grid = {
        rows: [
          ['  Item  ', ' Subcontractor ', ' Labor', 'Material ', 'Sub ', ' Total', 'Markup ', ' Total with Mark Up '],
          ['Test', 'RCG', '$100', '$200', '$0', '$300', '25%', '$375'],
        ],
        rowCount: 2,
        colCount: 8,
      };

      const result = findHeaderRow(grid);
      expect(result).not.toBeNull();
      expect(result?.rowIndex).toBe(0);
    });

    it('returns null for file with no header', () => {
      const grid: Grid = {
        rows: [
          ['Just', 'some', 'random', 'text'],
          ['with', 'no', 'budget', 'columns'],
        ],
        rowCount: 2,
        colCount: 4,
      };

      const result = findHeaderRow(grid);
      expect(result).toBeNull();
    });
  });

  describe('mapColumns', () => {
    it('maps standard Budget Sheet columns', () => {
      const grid: Grid = {
        rows: [
          ['Item', 'Subcontractor', 'Labor', 'Material', 'Sub', 'Total', 'Markup', 'Total with Mark Up'],
        ],
        rowCount: 1,
        colCount: 8,
      };

      const result = mapColumns(grid, 0);
      
      expect(result.columns.itemCol).toBe(0);
      expect(result.columns.subcontractorCol).toBe(1);
      expect(result.columns.laborCol).toBe(2);
      expect(result.columns.materialCol).toBe(3);
      expect(result.columns.subCol).toBe(4);
      expect(result.columns.totalCol).toBe(5);
      expect(result.columns.markupCol).toBe(6);
      expect(result.columns.totalWithMarkupCol).toBe(7);
      expect(result.confidence).toBeGreaterThan(0.9);
    });

    it('warns when required columns are missing', () => {
      const grid: Grid = {
        rows: [
          ['Name', 'Price', 'Quantity'], // Missing cost columns
        ],
        rowCount: 1,
        colCount: 3,
      };

      const result = mapColumns(grid, 0);
      
      expect(result.warnings).toHaveLength(2); // Item col missing + cost columns missing
      expect(result.confidence).toBeLessThan(0.5);
    });
  });

  describe('detectTableRegion', () => {
    it('stops at "Total Cost" marker', () => {
      const grid: Grid = {
        rows: [
          ['Item', 'Sub', 'Total'],
          ['Demo', '$15,000', '$15,000'],
          ['Framing', '$27,000', '$27,000'],
          ['', '', 'Total Cost'], // Stop marker
          ['Summary', 'data', 'here'],
        ],
        rowCount: 5,
        colCount: 3,
      };

      const columns: BudgetColumns = {
        itemCol: 0,
        subcontractorCol: null,
        laborCol: null,
        materialCol: null,
        subCol: 1,
        totalCol: 2,
        markupCol: null,
        totalWithMarkupCol: null,
      };

      const result = detectTableRegion(grid, 0, columns);
      
      expect(result.endRow).toBe(3);
      expect(result.stopReason).toContain('total cost');
      expect(result.warnings).toHaveLength(1);
    });

    it('stops at "Expenses" marker', () => {
      const grid: Grid = {
        rows: [
          ['Item', 'Sub'],
          ['Paint', '$9,800'],
          ['Expenses', ''], // Stop marker
        ],
        rowCount: 3,
        colCount: 2,
      };

      const columns: BudgetColumns = {
        itemCol: 0,
        subcontractorCol: null,
        laborCol: null,
        materialCol: null,
        subCol: 1,
        totalCol: null,
        markupCol: null,
        totalWithMarkupCol: null,
      };

      const result = detectTableRegion(grid, 0, columns);
      
      expect(result.endRow).toBe(2);
      expect(result.stopReason).toContain('expenses');
    });

    it('stops after 3 consecutive empty rows', () => {
      const grid: Grid = {
        rows: [
          ['Item', 'Sub'],
          ['HVAC', '$68,000'],
          ['', ''],
          ['', ''],
          ['', ''],
          ['Footer', 'text'],
        ],
        rowCount: 6,
        colCount: 2,
      };

      const columns: BudgetColumns = {
        itemCol: 0,
        subcontractorCol: null,
        laborCol: null,
        materialCol: null,
        subCol: 1,
        totalCol: null,
        markupCol: null,
        totalWithMarkupCol: null,
      };

      const result = detectTableRegion(grid, 0, columns);
      
      expect(result.endRow).toBe(2); // Stops at row 4 (0-based), backs up 2 to row 2
      expect(result.stopReason).toContain('consecutive empty');
    });
  });

  describe('extractLineItems', () => {
    it('extracts simple subcontractor item', () => {
      const grid: Grid = {
        rows: [
          ['Item', 'Subcontractor', 'Labor', 'Material', 'Sub', 'Markup'],
          ['Ceilings', 'Cincinnati Interiors', '', '$0.00', '$24,970.00', '25.00%'],
        ],
        rowCount: 2,
        colCount: 6,
      };

      const columns: BudgetColumns = {
        itemCol: 0,
        subcontractorCol: 1,
        laborCol: 2,
        materialCol: 3,
        subCol: 4,
        totalCol: null,
        markupCol: 5,
        totalWithMarkupCol: null,
      };

      const result = extractLineItems(grid, columns, 1, 2);
      
      expect(result.items).toHaveLength(1);
      expect(result.items[0].name).toBe('Ceilings');
      expect(result.items[0].component).toBe('sub');
      expect(result.items[0].cost).toBe(24970);
      expect(result.items[0].markupPct).toBe(0.25);
      expect(result.items[0].wasSplit).toBe(false);
    });

    it('splits compound row (Labor + Material)', () => {
      const grid: Grid = {
        rows: [
          ['Item', 'Subcontractor', 'Labor', 'Material', 'Sub', 'Markup'],
          ['Demo', 'RCG', '$15,000.00', '$6,000.00', '$0.00', '25.00%'],
        ],
        rowCount: 2,
        colCount: 6,
      };

      const columns: BudgetColumns = {
        itemCol: 0,
        subcontractorCol: 1,
        laborCol: 2,
        materialCol: 3,
        subCol: 4,
        totalCol: null,
        markupCol: 5,
        totalWithMarkupCol: null,
      };

      const result = extractLineItems(grid, columns, 1, 2);
      
      expect(result.items).toHaveLength(2);
      expect(result.compoundRowsSplit).toBe(1);
      
      // Labor item
      expect(result.items[0].name).toBe('Demo');
      expect(result.items[0].component).toBe('labor');
      expect(result.items[0].cost).toBe(15000);
      expect(result.items[0].wasSplit).toBe(true);
      expect(result.items[0].splitFromName).toBe('Demo');
      
      // Material item
      expect(result.items[1].name).toBe('Demo - Materials');
      expect(result.items[1].component).toBe('material');
      expect(result.items[1].cost).toBe(6000);
      expect(result.items[1].wasSplit).toBe(true);
    });

    it('splits compound row (Material + Sub)', () => {
      const grid: Grid = {
        rows: [
          ['Item', 'Subcontractor', 'Labor', 'Material', 'Sub', 'Markup'],
          ['Framing', 'Ron Mullekin', '', '$10,000.00', '$27,000.00', '25.00%'],
        ],
        rowCount: 2,
        colCount: 6,
      };

      const columns: BudgetColumns = {
        itemCol: 0,
        subcontractorCol: 1,
        laborCol: 2,
        materialCol: 3,
        subCol: 4,
        totalCol: null,
        markupCol: 5,
        totalWithMarkupCol: null,
      };

      const result = extractLineItems(grid, columns, 1, 2);
      
      expect(result.items).toHaveLength(2);
      expect(result.compoundRowsSplit).toBe(1);
      
      // Material item
      expect(result.items[0].name).toBe('Framing - Materials');
      expect(result.items[0].component).toBe('material');
      expect(result.items[0].cost).toBe(10000);
      
      // Sub item
      expect(result.items[1].name).toBe('Framing');
      expect(result.items[1].component).toBe('sub');
      expect(result.items[1].cost).toBe(27000);
      expect(result.items[1].vendorName).toBe('Ron Mullekin');
    });

    it('identifies management (RCG + 0% markup)', () => {
      const grid: Grid = {
        rows: [
          ['Item', 'Subcontractor', 'Labor', 'Material', 'Sub', 'Markup'],
          ['Supervision', 'RCG', '$45,093.00', '$0.00', '$0.00', '0.00%'],
        ],
        rowCount: 2,
        colCount: 6,
      };

      const columns: BudgetColumns = {
        itemCol: 0,
        subcontractorCol: 1,
        laborCol: 2,
        materialCol: 3,
        subCol: 4,
        totalCol: null,
        markupCol: 5,
        totalWithMarkupCol: null,
      };

      const result = extractLineItems(grid, columns, 1, 2);
      
      expect(result.items).toHaveLength(1);
      expect(result.items[0].name).toBe('Supervision');
      expect(result.items[0].component).toBe('labor');
      expect(result.items[0].vendorName).toBe('RCG');
      expect(result.items[0].markupPct).toBe(0);
    });

    it('skips empty rows', () => {
      const grid: Grid = {
        rows: [
          ['Item', 'Sub'],
          ['', ''],
          ['Paint', '$9,800'],
          ['', '$0.00'],
        ],
        rowCount: 4,
        colCount: 2,
      };

      const columns: BudgetColumns = {
        itemCol: 0,
        subcontractorCol: null,
        laborCol: null,
        materialCol: null,
        subCol: 1,
        totalCol: null,
        markupCol: null,
        totalWithMarkupCol: null,
      };

      const result = extractLineItems(grid, columns, 1, 4);
      
      expect(result.items).toHaveLength(1);
      expect(result.items[0].name).toBe('Paint');
      // Empty rows are silently skipped, no warning needed
    });

    it('skips summary rows', () => {
      const grid: Grid = {
        rows: [
          ['Item', 'Sub'],
          ['HVAC', '$68,000'],
          ['Total', '$68,000'],
        ],
        rowCount: 3,
        colCount: 2,
      };

      const columns: BudgetColumns = {
        itemCol: 0,
        subcontractorCol: null,
        laborCol: null,
        materialCol: null,
        subCol: 1,
        totalCol: null,
        markupCol: null,
        totalWithMarkupCol: null,
      };

      const result = extractLineItems(grid, columns, 1, 3);
      
      expect(result.items).toHaveLength(1);
      expect(result.items[0].name).toBe('HVAC');
      expect(result.warnings.some(w => w.code === 'SKIPPED_SUMMARY_ROW')).toBe(true);
    });
  });

  describe('extractBudgetSheet (integration)', () => {
    it('extracts UC Neuro Budget Sheet pattern', () => {
      // Simplified version of UC Neuro Budget Sheet
      const grid: Grid = {
        rows: [
          ['Item', 'Subcontractor', 'Labor ', 'Material', 'Sub', 'Total', 'Markup', 'Total with Mark Up'],
          ['', '', '', '', '$0.00', '30.00%', '$0.00', '$0.00'],
          ['Ceilings', 'Cincinnati Interiors', '', '$0.00', '$24,970.00', '$24,970.00', '25.00%', '$31,212.50'],
          ['Demo', 'RCG', '$15,000.00', '$6,000.00', '$0.00', '$21,000.00', '25.00%', '$26,250.00'],
          ['Framing', 'Ron Mullekin', '', '$10,000.00', '$27,000.00', '$37,000.00', '25.00%', '$46,250.00'],
          ['Supervision', 'RCG', '$45,093.00', '$0.00', '$0.00', '$45,093.00', '0.00%', '$45,093.00'],
          ['', '', '', '', '', '', '', ''],
          ['', '', '$60,093.00', '$16,000.00', '$51,970.00', '$128,063.00', '', '$148,805.50'],
          ['', '', '', '', '', '', 'Total Cost', ''],
        ],
        rowCount: 9,
        colCount: 8,
      };

      const result = extractBudgetSheet(grid);
      
      expect(result.success).toBe(true);
      expect(result.items.length).toBeGreaterThanOrEqual(5); // Should extract at least 5 items
      
      // Check compound row splitting
      expect(result.metadata.compoundRowsSplit).toBe(2); // Demo and Framing
      
      // Check specific items
      const ceilings = result.items.find(i => i.name === 'Ceilings');
      expect(ceilings).toBeDefined();
      expect(ceilings?.component).toBe('sub');
      expect(ceilings?.cost).toBe(24970);
      
      const demoLabor = result.items.find(i => i.name === 'Demo' && i.component === 'labor');
      expect(demoLabor).toBeDefined();
      expect(demoLabor?.cost).toBe(15000);
      
      const demoMaterials = result.items.find(i => i.name === 'Demo - Materials');
      expect(demoMaterials).toBeDefined();
      expect(demoMaterials?.cost).toBe(6000);
      
      const supervision = result.items.find(i => i.name === 'Supervision');
      expect(supervision).toBeDefined();
      expect(supervision?.markupPct).toBe(0);
      
      // Check metadata
      expect(result.metadata.headerRowIndex).toBe(0);
      expect(result.metadata.mappingConfidence).toBeGreaterThan(0.9);
      expect(result.metadata.stopReason).toBeTruthy(); // Should have stopped at "Total Cost"
    });
  });

  // ===========================================================================
  // Block scan + sheet-total check (Dec 2026). Fixtures mirror real RCG budget
  // sheets; the comment on each names the job whose layout it copies.
  // ===========================================================================
  describe('extractBudgetSheet — sections and the sheet-total check', () => {
    const HEADER = ['Item', 'Subcontractor', 'Labor ', 'Material', 'Sub', 'Total', 'Markup', 'Total with Mark Up', 'Margin'];
    const grid = (rows: string[][]): Grid => ({
      rows,
      rowCount: rows.length,
      colCount: Math.max(...rows.map(r => r.length)),
    });
    const totals = (totalCost: string, extra: string[][] = []): string[][] => [
      ['', '', '', '', '', 'Total Cost', '', 'Total Contract ', 'Total Margin'],
      ['', '', '', '', '', totalCost, '', '0', '0'],
      ...extra,
    ];

    // 225-078 Port Room: estimate rows, a Contingency row, a gap, then rows under a
    // "Change Order" label. The old parser stopped at Contingency: $17,177 of $36,077.
    const portRoom = grid([
      HEADER,
      ['Demo ', 'RCG', '1200', '', '', '1200', '30%', '1560', '360'],
      ['Framing ', 'RCG', '3600', '500', '0', '4100', '30%', '5330', '1230'],
      ['Electric', 'Gerke', '', '', '1500', '1500', '30%', '1950', '450'],
      ['', '', '', '', '', '0', '30%', '0', '0'],
      ['Furniture', 'RCF Group', '', '', '6327', '6327', '15%', '7276.05', '949.05'],
      ['Contingency', 'RCG', '4400', '', '', '4400', '0%', '4400', '0'],
      ['', '', '', '', '', '', '30%', '0', '0'],
      ['Change Order', '', '', '', '', '', '', '', '0'],
      ['', '', '', '0', '0', '0', '35%', '0', '0'],
      ['Curtains', 'Standard Textile', '', '', '4980', '4980', '20%', '5976', '996'],
      ['Wall hung sink', 'RCG', '1000', '', '', '1000', '30%', '1300', '300'],
      ['', '', '', '', '', '', '', '', ''],
      ['', '', '0', '0', '0', '0', '35%', '0', '0'],
      ['', '', '', '', '', '', '', '', ''],
      ...totals('23507'),
    ]);

    it('reads past a gap and a Contingency row instead of stopping at them', () => {
      const result = extractBudgetSheet(portRoom);
      expect(result.success).toBe(true);
      // Demo + Framing labor + Framing materials + Electric + Furniture
      expect(result.items.map(i => i.name)).toEqual(['Demo', 'Framing', 'Framing - Materials', 'Electric', 'Furniture']);
      expect(result.metadata.computedTotals.totalCost).toBe(13127);
    });

    it('accounts for every priced row and matches the sheet Total Cost', () => {
      const check = extractBudgetSheet(portRoom).metadata.sheetCheck!;
      expect(check.status).toBe('matched');
      expect(check.sheetTotalCost).toBe(23507);
      expect(check.sectionTotals.base.cost).toBe(13127);
      expect(check.sectionTotals.contingency.cost).toBe(4400);
      expect(check.sectionTotals.change_order.cost).toBe(5980);
      expect(check.includedSections).toEqual(['base', 'contingency', 'change_order']);
    });

    it('never drops a priced row silently: left-out rows are listed', () => {
      const result = extractBudgetSheet(portRoom);
      const left = result.metadata.excluded!;
      expect(left.map(e => [e.section, e.name, e.cost])).toEqual([
        ['contingency', 'Contingency', 4400],
        ['change_order', 'Curtains', 4980],
        ['change_order', 'Wall hung sink', 1000],
      ]);
      expect(result.warnings.filter(w => w.code === 'ROWS_LEFT_OUT')).toHaveLength(2);
    });

    it('change-order mode takes the change-order rows, not the estimate again', () => {
      const result = extractBudgetSheet(portRoom, { mode: 'change_order' });
      expect(result.items.map(i => i.name)).toEqual(['Curtains', 'Wall hung sink']);
      expect(result.items.every(i => i.section === 'change_order')).toBe(true);
      expect(result.metadata.computedTotals.totalCost).toBe(5980);
      expect(result.metadata.excluded!.some(e => e.section === 'base')).toBe(true);
    });

    it('change-order mode on a change-order budget tab of its own takes its rows', () => {
      const ownTab = grid([
        HEADER,
        ['Added outlets', 'Gerke', '', '', '2500', '2500', '30%', '3250', '750'],
        ['Patch and paint', 'RCG', '800', '150', '', '950', '30%', '1235', '285'],
        ...totals('3450'),
      ]);
      const result = extractBudgetSheet(ownTab, { mode: 'change_order' });
      expect(result.metadata.computedTotals.totalCost).toBe(3450);
      expect(result.metadata.sheetCheck!.status).toBe('matched');
    });

    // 225-007 Mercy: a change order written as a NAMED row, with no label row above it.
    it('a row named "Change order ..." is a change-order row', () => {
      const mercy = grid([
        ['Item', 'Labor ', 'Material', 'Sub', 'Total', 'Markup', 'Total with Mark Up', 'Profit'],
        ['Flooring (A&B Flooring)', '', '0', '13500', '13500', '25%', '16875', '3375'],
        ['Flooring Contingency', '', '0', '2600', '2600', '25%', '3250', '650'],
        ['Paint (PPD Painting)', '', '0', '7839', '7839', '25%', '9798.75', '1959.75'],
        ['', '', '0', '0', '0', '25%', '0', '0'],
        ['', '', '0', '0', '0', '25%', '0', '0'],
        ['', '', '0', '0', '0', '10%', '0', '0'],
        ['Change order Flooring', '', '0', '8240', '8240', '30%', '10712', '2472'],
        ['', '', '0', '0', '0', '8%', '0', '0'],
        ['', '', '', '', 'Total Cost', '', 'Total Contract ', 'Margin'],
        ['', '', '', '', '32179', 'Proposal', '29923.75', '8456.75'],
      ]);
      const result = extractBudgetSheet(mercy);
      expect(result.metadata.computedTotals.totalCost).toBe(21339); // flooring + paint
      expect(result.metadata.sheetCheck!.status).toBe('matched');
      expect(result.metadata.sheetCheck!.sectionTotals.change_order.cost).toBe(8240);
      expect(result.metadata.sheetCheck!.sectionTotals.contingency.cost).toBe(2600);
    });

    // 225-055 University Dr: alternates sit in the same block. Three are named "Alt ...";
    // two are only identifiable by the "Alternate N" amounts in the totals block.
    it('keeps alternates out of the base price (by name and by listed amount)', () => {
      const university = grid([
        HEADER,
        ['Plumbing', 'Markco', '', '', '19000', '19000', '25%', '23750', '4750'],
        ['Framing ', 'RCG', '16800', '3000', '0', '19800', '25%', '24750', '4950'],
        ['Fire alarm alteration', '', '', '0', '38161', '38161', '25%', '47701.25', '9540.25'],
        ['fire alarm suite upgrade', '', '', '0', '16737', '16737', '25%', '20921.25', '4184.25'],
        ['Alt LED Lights', '', '', '0', '12100', '12100', '25%', '15125', '3025'],
        ['Alternate 5 Casework', '', '', '', '14000', '14000', '25%', '17500', '3500'],
        ['', '', '', '', '', '', '', '', ''],
        ['SQ Ft ', '3660', '', '', '', 'Total Cost', '', 'Total Contract ', 'Total Margin'],
        ['', '53.46', '', '', 'Proposal ', '38800', '', '48500', '9700'],
        ['', '', '', '', 'Alternate 1', '38161', '', '47701.25', '9540.25'],
        ['', '', '', '', 'Alternate 2', '16737', '', '20921.25', '4184.25'],
        ['', '', '', '', 'Alternate 3', '12100', '', '15125', '3025'],
      ]);
      const result = extractBudgetSheet(university);
      expect(result.items.map(i => i.name)).toEqual(['Plumbing', 'Framing', 'Framing - Materials']);
      expect(result.metadata.computedTotals.totalCost).toBe(38800);
      const check = result.metadata.sheetCheck!;
      expect(check.status).toBe('matched');
      expect(check.includedSections).toEqual(['base']);
      expect(check.sectionTotals.alternate).toEqual({ cost: 80998, rows: 4 });
    });

    it('flags a mismatch when the rows do not add up to the sheet Total Cost', () => {
      const off = grid([
        HEADER,
        ['Plumbing', 'Markco', '', '', '22000', '22000', '30%', '28600', '6600'],
        ['Demo ', '', '6000', '800', '0', '6800', '30%', '8840', '2040'],
        ...totals('31000'), // someone typed over the formula
      ]);
      const result = extractBudgetSheet(off);
      const check = result.metadata.sheetCheck!;
      expect(check.status).toBe('mismatch');
      expect(check.parsedTotalCost).toBe(28800);
      expect(check.difference).toBe(-2200);
      expect(result.warnings.some(w => w.code === 'SHEET_TOTAL_MISMATCH')).toBe(true);
    });

    it('keeps the dollars of a priced row that has no description', () => {
      const unnamed = grid([
        HEADER,
        ['Plumbing', 'Markco', '', '', '22000', '22000', '30%', '28600', '6600'],
        ['', 'Gerke', '', '', '2200', '2200', '30%', '2860', '660'],
        ...totals('24200'),
      ]);
      const result = extractBudgetSheet(unnamed);
      expect(result.metadata.computedTotals.totalCost).toBe(24200);
      expect(result.items[1].name).toBe('Gerke');
      expect(result.metadata.sheetCheck!.status).toBe('matched');
      expect(result.warnings.some(w => w.code === 'UNNAMED_PRICED_ROW')).toBe(true);
    });

    // 225-112 Walton: the row above "Total Cost" carries the column sums and has no description.
    it('does not import the sheet column-totals row as a line', () => {
      const walton = grid([
        HEADER,
        ['Plumbing', 'Markco', '', '', '22000', '22000', '30%', '28600', '6600'],
        ['Demo ', '', '6000', '800', '0', '6800', '30%', '8840', '2040'],
        ['Framing ', '', '7500', '2400', '0', '9900', '30%', '12870', '2970'],
        ['', '', '', '0', '0', '0', '35%', '0', '0'],
        ['', '', '13500', '3200', '22000'],
        ...totals('38700'),
      ]);
      const result = extractBudgetSheet(walton);
      expect(result.items).toHaveLength(5);
      expect(result.metadata.computedTotals.totalCost).toBe(38700);
      expect(result.metadata.sheetCheck!.status).toBe('matched');
      expect(result.warnings.some(w => w.code === 'UNNAMED_PRICED_ROW')).toBe(false);
    });

    // 225-062 Evendale: the sums row totals the Labor column only.
    it('recognises a sums row that totals only one column', () => {
      const evendale = grid([
        HEADER,
        ['Demo', 'RCG', '2500', '', '', '2500', '30%', '3250', '750'],
        ['Framing', 'RCG', '7500', '2500', '0', '10000', '30%', '13000', '3000'],
        ['Electric', 'gerke', '', '0', '15000', '15000', '30%', '19500', '4500'],
        ['Change Order', '', '', '0', '0', '0', '30%', '0', '0'],
        ['UC Data', 'Team Fishel', '', '0', '5406', '5406', '10%', '5946.6', '540.6'],
        ['', '', '0', '0', '0', '0', '35%', '0', '0'],
        ['', '', '10000'],
        ...totals('32906'),
      ]);
      const result = extractBudgetSheet(evendale);
      expect(result.metadata.computedTotals.totalCost).toBe(27500);
      const check = result.metadata.sheetCheck!;
      expect(check.status).toBe('matched');
      expect(check.includedSections).toEqual(['base', 'change_order']);
      expect(check.sectionTotals.change_order.cost).toBe(5406);
    });

    // 225-189: a cost typed straight into the Total column, with nothing under Labor / Material / Sub.
    it('names the row when a cost sits only in the Total column', () => {
      const gutters = grid([
        HEADER,
        ['Gutter Guards', '', '', '', '5250', '5250', '30%', '6825', '1575'],
        ['Painting soffits', '', '', '0', '0', '9000', '30%', '11700', '2700'],
        ...totals('14250'),
      ]);
      const result = extractBudgetSheet(gutters);
      const check = result.metadata.sheetCheck!;
      expect(check.status).toBe('mismatch');
      expect(check.difference).toBe(-9000);
      expect(check.rowIssues).toEqual([{ rowIndex: 3, name: 'Painting soffits', partsCost: 0, rowTotal: 9000 }]);
      expect(result.warnings.some(w => w.code === 'ROW_TOTAL_DIFFERS')).toBe(true);
    });

    it('a priced item whose name contains a stop word is a line, not the end of the sheet', () => {
      const sheet = grid([
        HEADER,
        ['Misc expenses', 'RCG', '', '500', '', '500', '30%', '650', '150'],
        ['Signature wall', 'Apex', '', '', '4000', '4000', '30%', '5200', '1200'],
        ...totals('4500'),
      ]);
      const result = extractBudgetSheet(sheet);
      expect(result.metadata.computedTotals.totalCost).toBe(4500);
      expect(result.metadata.sheetCheck!.status).toBe('matched');
    });

    it('says so when the sheet has no Total Cost to check against (legacy path)', () => {
      const noTotal = grid([
        HEADER,
        ['Plumbing', 'Markco', '', '', '22000', '22000', '30%', '28600', '6600'],
      ]);
      const result = extractBudgetSheet(noTotal);
      expect(result.success).toBe(true);
      expect(result.metadata.sheetCheck).toBeUndefined();
      expect(result.warnings.some(w => w.code === 'SHEET_TOTAL_NOT_FOUND')).toBe(true);
    });
  });
});
