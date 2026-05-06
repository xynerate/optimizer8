import React, { useState, useCallback, useRef } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Progress } from '@/components/ui/progress';
import { Upload, FileText, AlertTriangle, CheckCircle2, Download, Loader2, X } from 'lucide-react';
import { cn } from '@/lib/utils';

interface ParsedRow {
  stone_type: string;
  stone_name: string;
  width_mm: number;
  length_mm: number;
  thickness_mm: number;
  quantity: number;
  primary_color?: string;
  secondary_color?: string;
  cost_per_unit?: number;
  charge_per_unit?: number;
  location?: string;
  notes?: string;
}

interface RowResult {
  row: number;
  data: ParsedRow | null;
  errors: string[];
}

interface CsvImportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImport: (slabs: Omit<ParsedRow, never>[]) => Promise<void>;
  isImporting: boolean;
}

const REQUIRED_HEADERS = ['stone_type', 'stone_name', 'width_mm', 'length_mm'];
const ALL_HEADERS = [
  'stone_type', 'stone_name', 'width_mm', 'length_mm', 'thickness_mm',
  'quantity', 'primary_color', 'secondary_color', 'cost_per_unit',
  'charge_per_unit', 'location', 'notes',
];

function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (inQuotes) {
      if (char === '"' && line[i + 1] === '"') {
        current += '"';
        i++;
      } else if (char === '"') {
        inQuotes = false;
      } else {
        current += char;
      }
    } else {
      if (char === '"') {
        inQuotes = true;
      } else if (char === ',') {
        result.push(current.trim());
        current = '';
      } else {
        current += char;
      }
    }
  }
  result.push(current.trim());
  return result;
}

function validateRow(values: string[], headers: string[], rowNum: number): RowResult {
  const errors: string[] = [];
  const obj: Record<string, string> = {};

  headers.forEach((h, i) => {
    obj[h] = values[i] || '';
  });

  // Required fields
  if (!obj.stone_type) errors.push('stone_type is required');
  if (!obj.stone_name) errors.push('stone_name is required');

  const width = Number(obj.width_mm);
  const length = Number(obj.length_mm);
  const thickness = obj.thickness_mm ? Number(obj.thickness_mm) : 20;
  const quantity = obj.quantity ? Number(obj.quantity) : 1;

  if (!obj.width_mm || isNaN(width) || width <= 0) errors.push('width_mm must be a positive number');
  if (!obj.length_mm || isNaN(length) || length <= 0) errors.push('length_mm must be a positive number');
  if (obj.thickness_mm && (isNaN(thickness) || thickness <= 0)) errors.push('thickness_mm must be positive');
  if (obj.quantity && (isNaN(quantity) || quantity < 0)) errors.push('quantity must be non-negative');

  const costPerUnit = obj.cost_per_unit ? Number(obj.cost_per_unit) : undefined;
  const chargePerUnit = obj.charge_per_unit ? Number(obj.charge_per_unit) : undefined;

  if (obj.cost_per_unit && isNaN(costPerUnit!)) errors.push('cost_per_unit must be a number');
  if (obj.charge_per_unit && isNaN(chargePerUnit!)) errors.push('charge_per_unit must be a number');

  if (errors.length > 0) {
    return { row: rowNum, data: null, errors };
  }

  return {
    row: rowNum,
    data: {
      stone_type: obj.stone_type,
      stone_name: obj.stone_name,
      width_mm: width,
      length_mm: length,
      thickness_mm: thickness,
      quantity: quantity,
      primary_color: obj.primary_color || undefined,
      secondary_color: obj.secondary_color || undefined,
      cost_per_unit: costPerUnit,
      charge_per_unit: chargePerUnit,
      location: obj.location || undefined,
      notes: obj.notes || undefined,
    },
    errors: [],
  };
}

function generateTemplate(): string {
  const header = ALL_HEADERS.join(',');
  const example = 'Granite,Black Galaxy,3000,1400,20,5,#1a1a1a,#333333,150.00,250.00,Rack A,"Premium quality"';
  return `${header}\n${example}`;
}

export function CsvImportDialog({ open, onOpenChange, onImport, isImporting }: CsvImportDialogProps) {
  const [file, setFile] = useState<File | null>(null);
  const [results, setResults] = useState<RowResult[]>([]);
  const [headerError, setHeaderError] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const validRows = results.filter(r => r.data !== null);
  const errorRows = results.filter(r => r.errors.length > 0);

  const reset = useCallback(() => {
    setFile(null);
    setResults([]);
    setHeaderError(null);
  }, []);

  const processFile = useCallback((f: File) => {
    setHeaderError(null);
    setResults([]);
    setFile(f);

    const reader = new FileReader();
    reader.onload = (e) => {
      const text = e.target?.result as string;
      const lines = text.split(/\r?\n/).filter(l => l.trim());

      if (lines.length < 2) {
        setHeaderError('CSV must have a header row and at least one data row.');
        return;
      }

      const headers = parseCsvLine(lines[0]).map(h => h.toLowerCase().trim());
      const missing = REQUIRED_HEADERS.filter(rh => !headers.includes(rh));

      if (missing.length > 0) {
        setHeaderError(`Missing required columns: ${missing.join(', ')}`);
        return;
      }

      const parsed: RowResult[] = [];
      for (let i = 1; i < lines.length; i++) {
        const values = parseCsvLine(lines[i]);
        if (values.every(v => !v)) continue; // skip empty rows
        parsed.push(validateRow(values, headers, i + 1));
      }
      setResults(parsed);
    };
    reader.readAsText(f);
  }, []);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (f) processFile(f);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    const f = e.dataTransfer.files?.[0];
    if (f && (f.name.endsWith('.csv') || f.type === 'text/csv')) {
      processFile(f);
    } else {
      setHeaderError('Please upload a .csv file');
    }
  };

  const handleDownloadTemplate = () => {
    const csv = generateTemplate();
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'slab_import_template.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImport = async () => {
    const slabs = validRows.map(r => r.data!);
    await onImport(slabs);
    reset();
  };

  const handleClose = (isOpen: boolean) => {
    if (!isOpen) reset();
    onOpenChange(isOpen);
  };

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Import Slabs from CSV</DialogTitle>
          <DialogDescription>
            Upload a CSV file to bulk import slabs into your inventory.
          </DialogDescription>
        </DialogHeader>

        {/* Template download */}
        <Button variant="outline" size="sm" className="w-fit gap-2" onClick={handleDownloadTemplate}>
          <Download className="h-4 w-4" />
          Download Template
        </Button>

        {/* Drop zone */}
        {!file && (
          <div
            className={cn(
              "border-2 border-dashed rounded-lg p-8 text-center cursor-pointer transition-colors",
              isDragOver ? "border-primary bg-primary/5" : "border-border hover:border-primary/50"
            )}
            onClick={() => fileInputRef.current?.click()}
            onDragOver={(e) => { e.preventDefault(); setIsDragOver(true); }}
            onDragLeave={() => setIsDragOver(false)}
            onDrop={handleDrop}
          >
            <Upload className="h-10 w-10 mx-auto mb-3 text-muted-foreground" />
            <p className="text-sm font-medium">Drop CSV file here or click to browse</p>
            <p className="text-xs text-muted-foreground mt-1">
              Required columns: stone_type, stone_name, width_mm, length_mm
            </p>
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={handleFileChange}
            />
          </div>
        )}

        {/* File selected */}
        {file && (
          <div className="flex items-center gap-3 p-3 rounded-lg bg-muted/50 border border-border">
            <FileText className="h-5 w-5 text-muted-foreground shrink-0" />
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium truncate">{file.name}</p>
              <p className="text-xs text-muted-foreground">{(file.size / 1024).toFixed(1)} KB</p>
            </div>
            <Button variant="ghost" size="icon" className="h-8 w-8" onClick={reset}>
              <X className="h-4 w-4" />
            </Button>
          </div>
        )}

        {/* Header error */}
        {headerError && (
          <Alert variant="destructive">
            <AlertTriangle className="h-4 w-4" />
            <AlertDescription>{headerError}</AlertDescription>
          </Alert>
        )}

        {/* Results summary */}
        {results.length > 0 && (
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <Badge variant="default" className="gap-1">
                <CheckCircle2 className="h-3 w-3" />
                {validRows.length} valid
              </Badge>
              {errorRows.length > 0 && (
                <Badge variant="destructive" className="gap-1">
                  <AlertTriangle className="h-3 w-3" />
                  {errorRows.length} errors
                </Badge>
              )}
              <span className="text-xs text-muted-foreground">
                {results.length} total rows
              </span>
            </div>

            {/* Progress bar */}
            <Progress value={(validRows.length / results.length) * 100} className="h-2" />

            {/* Error details */}
            {errorRows.length > 0 && (
              <div className="max-h-32 overflow-y-auto rounded-lg border border-destructive/30 bg-destructive/5 p-3 space-y-1">
                {errorRows.slice(0, 10).map(r => (
                  <p key={r.row} className="text-xs text-destructive">
                    Row {r.row}: {r.errors.join(', ')}
                  </p>
                ))}
                {errorRows.length > 10 && (
                  <p className="text-xs text-muted-foreground">
                    ...and {errorRows.length - 10} more errors
                  </p>
                )}
              </div>
            )}

            {/* Preview table */}
            {validRows.length > 0 && (
              <div className="border border-border rounded-lg overflow-hidden max-h-48 overflow-y-auto">
                <table className="w-full text-xs">
                  <thead className="bg-muted/50 sticky top-0">
                    <tr>
                      <th className="text-left p-2 font-medium">Name</th>
                      <th className="text-left p-2 font-medium">Type</th>
                      <th className="text-left p-2 font-medium">Dimensions</th>
                      <th className="text-left p-2 font-medium">Qty</th>
                    </tr>
                  </thead>
                  <tbody>
                    {validRows.slice(0, 20).map(r => (
                      <tr key={r.row} className="border-t border-border">
                        <td className="p-2">{r.data!.stone_name}</td>
                        <td className="p-2 text-muted-foreground">{r.data!.stone_type}</td>
                        <td className="p-2 text-muted-foreground">
                          {r.data!.width_mm}×{r.data!.length_mm}×{r.data!.thickness_mm}
                        </td>
                        <td className="p-2">{r.data!.quantity}</td>
                      </tr>
                    ))}
                    {validRows.length > 20 && (
                      <tr className="border-t border-border">
                        <td colSpan={4} className="p-2 text-center text-muted-foreground">
                          ...and {validRows.length - 20} more
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => handleClose(false)} disabled={isImporting}>
            Cancel
          </Button>
          <Button
            onClick={handleImport}
            disabled={validRows.length === 0 || isImporting}
            className="gap-2"
          >
            {isImporting && <Loader2 className="h-4 w-4 animate-spin" />}
            Import {validRows.length} Slab{validRows.length !== 1 ? 's' : ''}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
