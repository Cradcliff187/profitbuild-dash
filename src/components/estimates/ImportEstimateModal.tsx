import React, { useState, useCallback } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Upload, FileSpreadsheet, AlertCircle, CheckCircle2, ArrowLeft, Info, ShieldAlert, ShieldCheck } from 'lucide-react';
import { BrandedLoader } from '@/components/ui/branded-loader';
import { useDropzone } from 'react-dropzone';
import { toast } from 'sonner';
import { formatCurrency } from '@/lib/utils';
import { importBudgetSheet, convertToEstimateLineItems } from '@/services/estimateImportService';
import { ImportMode, ImportResult, ImportStep, IMPORT_CATEGORY_DISPLAY, LineSection, calculateImportedItemCushion } from '@/types/importTypes';
import { useInternalLaborRates } from '@/hooks/useCompanySettings';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onImport: (items: any[]) => void;
  /**
   * 'estimate' (default) takes the estimate rows of the budget sheet.
   * 'change_order' takes the rows under the sheet's "Change Order" label when it has them.
   */
  mode?: ImportMode;
}

const SECTION_NOUN: Record<LineSection, string> = {
  base: 'Estimate rows',
  contingency: 'Contingency',
  change_order: 'Change-order rows',
  alternate: 'Alternates',
};

export function ImportEstimateModal({ isOpen, onClose, onImport, mode = 'estimate' }: Props) {
  const [step, setStep] = useState<ImportStep>('upload');
  const [file, setFile] = useState<File | null>(null);
  const [parseResult, setParseResult] = useState<ImportResult | null>(null);
  const [selectedIndices, setSelectedIndices] = useState<Set<number>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  // Guardrail: when what was read does not add up to the sheet's own Total Cost, the Import
  // button stays off until the reader says, in so many words, to import anyway.
  const [ackMismatch, setAckMismatch] = useState(false);

  const { data: laborRates, isLoading: ratesLoading } = useInternalLaborRates();
  const laborBillingRate = laborRates?.billing_rate_per_hour ?? 75;
  const laborActualRate = laborRates?.actual_cost_per_hour ?? 35;

  const runImport = useCallback(async (uploadedFile: File, sheetName: string | null = null) => {
    setFile(uploadedFile);
    setError(null);
    setAckMismatch(false);
    setIsLoading(true);

    try {
      setStep('processing');

      const result = await importBudgetSheet(uploadedFile, {
        useLLMEnrichment: false, // Deterministic by default
        laborBillingRate,
        laborActualRate,
        mode,
        sheetName,
      });

      if (!result.success) {
        throw new Error(result.warnings[0]?.message || 'Failed to parse file');
      }

      setParseResult(result);
      setSelectedIndices(new Set(result.items.map((_, i) => i)));
      setStep('review');

      const check = result.metadata.sheetCheck;
      if (check?.status === 'mismatch') {
        toast.warning("The rows read don't add up to the sheet's Total Cost", {
          description: 'Review before importing.',
        });
      } else {
        toast.success(`Found ${result.items.length} line items`, {
          description: `${result.metadata.compoundRowsSplit} compound rows split`,
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to parse file');
      setStep('upload');
      toast.error('Import failed');
    } finally {
      setIsLoading(false);
    }
  }, [laborBillingRate, laborActualRate, mode]);

  const onDrop = useCallback(async (acceptedFiles: File[]) => {
    if (!acceptedFiles.length) return;
    await runImport(acceptedFiles[0]);
  }, [runImport]);

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: {
      'text/csv': ['.csv'],
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
      'application/vnd.ms-excel': ['.xls']
    },
    maxFiles: 1,
    disabled: isLoading || ratesLoading
  });

  const toggleItem = (i: number) => setSelectedIndices(prev => {
    const next = new Set(prev);
    next.has(i) ? next.delete(i) : next.add(i);
    return next;
  });

  const toggleAll = () => {
    if (!parseResult) return;
    setSelectedIndices(prev => 
      prev.size === parseResult.items.length ? new Set() : new Set(parseResult.items.map((_, i) => i))
    );
  };

  const handleImport = () => {
    if (!parseResult) return;
    const items = parseResult.items.filter((_, i) => selectedIndices.has(i));
    onImport(convertToEstimateLineItems(items));
    toast.success(`Imported ${items.length} items`);
    handleClose();
  };

  const handleClose = () => {
    setStep('upload');
    setFile(null);
    setParseResult(null);
    setSelectedIndices(new Set());
    setError(null);
    setAckMismatch(false);
    onClose();
  };

  // Calculate totals for selected items
  const selectedItems = parseResult?.items.filter((_, i) => selectedIndices.has(i)) || [];
  const totalCost = selectedItems.reduce((s, i) => s + i.cost, 0);
  const totalPrice = selectedItems.reduce((s, i) => s + (i.price || 0), 0);
  const laborCushion = selectedItems.reduce((s, i) => s + calculateImportedItemCushion(i), 0);

  const sheetCheck = parseResult?.metadata.sheetCheck;
  const excluded = parseResult?.metadata.excluded ?? [];
  const sheetCandidates = parseResult?.metadata.sheetCandidates ?? [];
  const readSheetName = parseResult?.metadata.sheetName ?? null;
  const excludedBySection = (['contingency', 'change_order', 'alternate', 'base'] as LineSection[])
    .map(section => {
      const rows = excluded.filter(e => e.section === section);
      return { section, rows, cost: rows.reduce((a, r) => a + r.cost, 0) };
    })
    .filter(g => g.rows.length > 0);
  const blockedByMismatch = sheetCheck?.status === 'mismatch' && !ackMismatch;
  // The sheet check, the left-out rows and the routine gap/stop notes have their own lines above.
  const HANDLED_WARNINGS = ['SKIPPED_EMPTY_ROW', 'SHEET_TOTAL_MISMATCH', 'SHEET_TOTAL_NOT_FOUND', 'ROWS_LEFT_OUT', 'STOP_MARKER_FOUND', 'STOP_BY_STRUCTURE'];
  // Row-level differences are listed inside the mismatch alert; on any other status they stay in the warnings box.
  const otherWarnings = (parseResult?.warnings ?? []).filter(
    w => !HANDLED_WARNINGS.includes(w.code) && !(w.code === 'ROW_TOTAL_DIFFERS' && sheetCheck?.status === 'mismatch')
  );

  return (
    <Dialog open={isOpen} onOpenChange={handleClose}>
      <DialogContent className="max-w-4xl max-h-[90vh] overflow-hidden flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileSpreadsheet className="h-5 w-5" />
            {mode === 'change_order' ? 'Import Change Order from Budget Sheet' : 'Import Budget Sheet'}
          </DialogTitle>
          <DialogDescription>
            {mode === 'change_order'
              ? "Upload the project workbook or its budget sheet. The change-order rows are read and checked against the sheet's Total Cost."
              : "Upload the project workbook or its budget sheet. The lines are read and checked against the sheet's Total Cost."}
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 overflow-auto py-4">
          {/* UPLOAD STEP */}
          {step === 'upload' && (
            <div {...getRootProps()} className={`border-2 border-dashed rounded-lg p-12 text-center cursor-pointer transition-colors ${isDragActive ? 'border-primary bg-primary/5' : 'border-muted-foreground/25 hover:border-primary/50'}`}>
              <input {...getInputProps()} />
              <Upload className="h-12 w-12 mx-auto mb-4 text-muted-foreground" />
              <p className="text-lg font-medium">{isDragActive ? 'Drop file here' : 'Drag & drop or click to upload'}</p>
              <p className="text-sm text-muted-foreground mt-2">Supports .csv, .xlsx, .xls</p>
              {error && <Alert variant="destructive" className="mt-4"><AlertCircle className="h-4 w-4" /><AlertDescription>{error}</AlertDescription></Alert>}
            </div>
          )}

          {/* PROCESSING STEP */}
          {step === 'processing' && (
            <div className="text-center py-12">
              <BrandedLoader size="lg" message="Analyzing budget sheet..." />
              <p className="text-sm text-muted-foreground mt-2">Extracting line items deterministically</p>
              <Progress value={66} className="w-64 mx-auto mt-6" />
            </div>
          )}

          {/* REVIEW STEP */}
          {step === 'review' && parseResult && (
            <div className="space-y-4">
              {/* Extraction metadata */}
              <div className="bg-muted/50 rounded-lg p-2 text-sm">
                <div className="flex flex-wrap gap-4">
                  <Badge variant="outline" className="bg-green-50 text-green-700 border-green-300">
                    <CheckCircle2 className="h-3 w-3 mr-1" />
                    Deterministic Parser
                  </Badge>
                  <span>Header: Row {parseResult.metadata.headerRowIndex + 1}</span>
                  <span>Scanned: {parseResult.metadata.rowsScanned} rows</span>
                  <span>Extracted: {parseResult.metadata.rowsExtracted} items</span>
                  {parseResult.metadata.compoundRowsSplit > 0 && (
                    <span className="text-amber-600">
                      {parseResult.metadata.compoundRowsSplit} compound rows split
                    </span>
                  )}
                  {parseResult.metadata.stopReason && (
                    <span className="text-muted-foreground text-xs">
                      Stop: {parseResult.metadata.stopReason}
                    </span>
                  )}
                  <span className="text-muted-foreground text-xs">
                    Confidence: {(parseResult.metadata.mappingConfidence * 100).toFixed(0)}%
                  </span>
                </div>
              </div>

              {/* Which tab was read (workbooks) */}
              {readSheetName && (
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="text-muted-foreground">Read from tab:</span>
                  {sheetCandidates.length > 1 && file ? (
                    <select
                      aria-label="Workbook tab to read"
                      className="h-9 rounded-md border border-input bg-background px-2 text-sm"
                      value={readSheetName}
                      disabled={isLoading}
                      onChange={e => runImport(file, e.target.value)}
                    >
                      {sheetCandidates.map(name => (
                        <option key={name} value={name}>{name}</option>
                      ))}
                    </select>
                  ) : (
                    <span className="font-medium">{readSheetName}</span>
                  )}
                </div>
              )}

              {/* Guardrail: the read, proven against the sheet's own Total Cost */}
              {sheetCheck?.status === 'matched' && (
                <Alert className="bg-green-50 border-green-200">
                  <ShieldCheck className="h-4 w-4 text-green-700" />
                  <AlertDescription className="text-green-900">
                    <strong>Checks out against the sheet.</strong>{' '}
                    Every priced row is accounted for: {formatCurrency(sheetCheck.parsedTotalCost)} read,{' '}
                    {formatCurrency(sheetCheck.sheetTotalCost ?? 0)} Total Cost on the sheet.
                  </AlertDescription>
                </Alert>
              )}
              {sheetCheck?.status === 'mismatch' && (
                <Alert variant="destructive">
                  <ShieldAlert className="h-4 w-4" />
                  <AlertDescription>
                    <strong>This does not match the sheet.</strong>{' '}
                    The rows read add up to {formatCurrency(sheetCheck.parsedTotalCost)}, but the sheet's Total Cost is{' '}
                    {formatCurrency(sheetCheck.sheetTotalCost ?? 0)} ({formatCurrency(Math.abs(sheetCheck.difference ?? 0))}{' '}
                    {(sheetCheck.difference ?? 0) > 0 ? 'over' : 'short'}). Fix the sheet or check the tab before importing.
                    {(sheetCheck.rowIssues?.length ?? 0) > 0 && (
                      <div className="mt-2">
                        <div className="font-medium">Look at these rows first:</div>
                        <ul className="mt-1 list-disc pl-5 text-sm">
                          {sheetCheck.rowIssues!.slice(0, 8).map(issue => (
                            <li key={issue.rowIndex}>
                              Row {issue.rowIndex}, {issue.name}: the Total cell says {formatCurrency(issue.rowTotal)}, but
                              Labor + Material + Sub add to {formatCurrency(issue.partsCost)}.
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    <label className="mt-3 flex min-h-[44px] cursor-pointer items-center gap-2 text-sm">
                      <Checkbox checked={ackMismatch} onCheckedChange={v => setAckMismatch(v === true)} />
                      <span>Import anyway. I know the totals don't match the sheet.</span>
                    </label>
                  </AlertDescription>
                </Alert>
              )}
              {(!sheetCheck || sheetCheck.status === 'no_sheet_total') && (
                <Alert className="bg-amber-50 border-amber-200">
                  <AlertCircle className="h-4 w-4 text-amber-600" />
                  <AlertDescription className="text-amber-800">
                    <strong>Not checked.</strong> This sheet has no "Total Cost" to check the import against. Compare the
                    total below with your sheet before importing.
                  </AlertDescription>
                </Alert>
              )}

              {/* Rows on the sheet that are NOT part of this import */}
              {excludedBySection.length > 0 && (
                <Alert className="bg-slate-50 border-slate-200">
                  <Info className="h-4 w-4 text-slate-600" />
                  <AlertDescription className="text-slate-800">
                    <strong>On the sheet, not in this import:</strong>
                    <ul className="mt-1 list-disc list-inside text-sm">
                      {excludedBySection.map(g => (
                        <li key={g.section}>
                          {SECTION_NOUN[g.section]}: {g.rows.length} row{g.rows.length === 1 ? '' : 's'},{' '}
                          {formatCurrency(g.cost)}
                          {g.section === 'contingency' && " (set it in the estimate's contingency field)"}
                          {g.section === 'change_order' && mode === 'estimate' && ' (import these from the Change Order form)'}
                          {g.section === 'alternate' && ' (not part of the base price)'}
                          {g.section === 'base' && mode === 'change_order' && ' (already the estimate)'}
                        </li>
                      ))}
                    </ul>
                  </AlertDescription>
                </Alert>
              )}

              {otherWarnings.length > 0 && (
                <Alert className="bg-amber-50 border-amber-200">
                  <AlertCircle className="h-4 w-4 text-amber-600" />
                  <AlertDescription className="text-amber-800">
                    <strong>{otherWarnings.length} {otherWarnings.length === 1 ? 'warning' : 'warnings'}:</strong>
                    <ul className="list-disc list-inside mt-1 text-sm max-h-20 overflow-auto">
                      {otherWarnings.slice(0, 5).map((w, i) => (
                        <li key={i}>{w.message}</li>
                      ))}
                    </ul>
                  </AlertDescription>
                </Alert>
              )}

              <div className="flex items-center justify-between bg-muted/50 rounded-lg p-3">
                <div className="flex items-center gap-3">
                  <Checkbox checked={selectedIndices.size === parseResult.items.length} onCheckedChange={toggleAll} />
                  <span className="font-medium">{selectedIndices.size} of {parseResult.items.length} selected</span>
                </div>
                <span className="text-sm text-muted-foreground">{file?.name}</span>
              </div>

              {/* Single scroll zone — the outer DialogContent body owns the
                  scroll. A nested max-h-[50vh] overflow-auto here previously
                  created a competing scroll container: users on mobile or
                  with many line items could get stuck scrolling the table
                  without being able to reach the totals block or Import
                  button below. overflow-hidden retained for the rounded-corner
                  clip. Sticky TableHeader now sticks to the outer scroll
                  parent, which is what we want. */}
              <div className="border rounded-lg overflow-hidden">
                <Table>
                  <TableHeader className="sticky top-0 bg-background z-10">
                    <TableRow>
                      <TableHead className="w-12"></TableHead>
                      <TableHead>Name</TableHead>
                      <TableHead>Category</TableHead>
                      <TableHead>Vendor</TableHead>
                      <TableHead className="text-right">Cost</TableHead>
                      <TableHead className="text-right">Markup</TableHead>
                      <TableHead className="text-right">Price</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {parseResult.items.map((item, i) => {
                      const cat = IMPORT_CATEGORY_DISPLAY[item.category];
                      const cushion = calculateImportedItemCushion(item);
                      return (
                        <TableRow key={i} className={`cursor-pointer ${!selectedIndices.has(i) ? 'opacity-40' : ''}`} onClick={() => toggleItem(i)}>
                          <TableCell onClick={e => e.stopPropagation()}>
                            <Checkbox checked={selectedIndices.has(i)} onCheckedChange={() => toggleItem(i)} />
                          </TableCell>
                          <TableCell>
                            <div>
                              <span className="font-medium">{item.normalizedName}</span>
                              {item.wasSplit && <Badge variant="secondary" className="ml-2 text-xs">Split</Badge>}
                              {cushion > 0 && <div className="text-xs text-amber-600">+{formatCurrency(cushion)} cushion</div>}
                            </div>
                          </TableCell>
                          <TableCell><Badge className={`${cat.bgColor} ${cat.color} border-0`}>{cat.label}</Badge></TableCell>
                          <TableCell className="text-sm">{item.vendorName || '-'}</TableCell>
                          <TableCell className="text-right font-mono">{formatCurrency(item.cost)}</TableCell>
                          <TableCell className="text-right font-mono">{item.markupPct !== null ? `${(item.markupPct * 100).toFixed(0)}%` : '-'}</TableCell>
                          <TableCell className="text-right font-mono font-semibold">{item.price !== null ? formatCurrency(item.price) : '-'}</TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>

              <div className="bg-slate-50 border rounded-lg p-4 grid grid-cols-3 gap-4 text-sm">
                <div>
                  <div className="text-muted-foreground">Total Cost</div>
                  <div className="font-mono font-semibold text-lg">{formatCurrency(totalCost)}</div>
                </div>
                <div>
                  <div className="text-muted-foreground">Total Price</div>
                  <div className="font-mono font-semibold text-lg">{formatCurrency(totalPrice)}</div>
                </div>
                <div>
                  <div className="text-muted-foreground">Gross Margin</div>
                  <div className="font-mono font-semibold text-lg">{totalPrice > 0 ? ((totalPrice - totalCost) / totalPrice * 100).toFixed(1) : 0}%</div>
                </div>
              </div>
              {laborCushion > 0 && (
                <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 text-sm">
                  <div className="flex items-center gap-2">
                    <Info className="h-4 w-4 text-amber-600" />
                    <span className="text-amber-900">Estimated Labor Cushion: <strong>{formatCurrency(laborCushion)}</strong></span>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex justify-between pt-4 border-t">
          <Button variant="outline" onClick={step === 'review' ? () => { setStep('upload'); setFile(null); setParseResult(null); } : handleClose} disabled={isLoading}>
            {step === 'review' ? <><ArrowLeft className="h-4 w-4 mr-2" />Back</> : 'Cancel'}
          </Button>
          {step === 'review' && (
            <Button onClick={handleImport} disabled={!selectedIndices.size || blockedByMismatch}>
              <CheckCircle2 className="h-4 w-4 mr-2" />Import {selectedIndices.size} Items
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default ImportEstimateModal;
