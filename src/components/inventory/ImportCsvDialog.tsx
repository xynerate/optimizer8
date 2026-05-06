import React, { useCallback, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Loader2, FileSpreadsheet, Download } from "lucide-react";
import type { TablesInsert } from "@/types/supabase";
import {
  downloadInventoryCsvTemplate,
  parseAndValidateInventoryCsv,
  type CsvRowResult,
} from "@/lib/inventoryCsv";

type SlabInsert = TablesInsert<"stock_slabs">;

interface ImportCsvDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImport: (slabs: Array<Omit<SlabInsert, "id" | "created_at" | "updated_at">>) => Promise<void>;
  isImporting: boolean;
}

export function ImportCsvDialog({
  open,
  onOpenChange,
  onImport,
  isImporting,
}: ImportCsvDialogProps) {
  const [results, setResults] = useState<CsvRowResult[] | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);

  const processFile = useCallback((file: File) => {
    setFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result ?? "");
      setResults(parseAndValidateInventoryCsv(text));
    };
    reader.readAsText(file, "UTF-8");
  }, []);

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file && (file.name.endsWith(".csv") || file.type === "text/csv")) {
      processFile(file);
    } else {
      setResults([{ rowIndex: 0, raw: {}, valid: false, error: "Please drop a .csv file." }]);
    }
  };

  const handleFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) processFile(file);
    e.target.value = "";
  };

  const validSlabs = results?.filter((r) => r.valid && r.slab).map((r) => r.slab!);
  const validCount = validSlabs?.length ?? 0;
  const errorCount = (results?.length ?? 0) - validCount;

  const handleImport = async () => {
    if (!validSlabs?.length) return;
    await onImport(validSlabs);
    setResults(null);
    setFileName(null);
    onOpenChange(false);
  };

  const handleClose = (nextOpen: boolean) => {
    if (!nextOpen) {
      setResults(null);
      setFileName(null);
    }
    onOpenChange(nextOpen);
  };

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="max-w-3xl max-h-[90vh] flex flex-col">
        <DialogHeader>
          <DialogTitle>Import slabs from CSV</DialogTitle>
          <DialogDescription>
            Drag and drop a CSV file or click to browse. Required columns: stone_type, stone_name, width_mm, length_mm.
            All Add New Slab fields are supported: thickness_mm, quantity, primary_color, secondary_color, cost_per_unit,
            charge_per_unit, location, notes. Download the template for the correct format with sample data.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4 flex-1 min-h-0">
          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" size="sm" onClick={downloadInventoryCsvTemplate} className="gap-2">
              <Download className="h-4 w-4" />
              Download template
            </Button>
            {fileName && (
              <span className="text-sm text-muted-foreground truncate" title={fileName}>
                File: {fileName}
              </span>
            )}
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={handleDrop}
            className={`
              border-2 border-dashed rounded-lg p-8 flex flex-col items-center justify-center gap-2
              transition-colors
              ${dragOver ? "border-primary bg-primary/5" : "border-muted-foreground/25"}
            `}
          >
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={handleFileInput}
              className="hidden"
              id="csv-import-input"
            />
            <label htmlFor="csv-import-input" className="cursor-pointer flex flex-col items-center gap-2">
              <FileSpreadsheet className="h-10 w-10 text-muted-foreground" />
              <span className="text-sm text-muted-foreground">Drag and drop your CSV here, or click to browse</span>
              <Button type="button" variant="secondary" size="sm" asChild>
                <span>Select file</span>
              </Button>
            </label>
          </div>

          {results && results.length > 0 && (
            <>
              <div className="text-sm text-muted-foreground">
                {validCount} row(s) valid, {errorCount} row(s) with errors
              </div>
              <ScrollArea className="flex-1 border rounded-md min-h-[200px] max-h-[280px]">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 bg-muted">
                    <tr>
                      <th className="text-left p-2 font-medium">#</th>
                      <th className="text-left p-2 font-medium">stone_name</th>
                      <th className="text-left p-2 font-medium">stone_type</th>
                      <th className="text-left p-2 font-medium">width_mm</th>
                      <th className="text-left p-2 font-medium">length_mm</th>
                      <th className="text-left p-2 font-medium">Status</th>
                      <th className="text-left p-2 font-medium">Error</th>
                    </tr>
                  </thead>
                  <tbody>
                    {results.map((r) => (
                      <tr key={r.rowIndex} className={r.valid ? "bg-background" : "bg-destructive/10"}>
                        <td className="p-2">{r.rowIndex}</td>
                        <td className="p-2 truncate max-w-[120px]" title={r.raw.stone_name ?? r.raw["stone_name"] ?? ""}>
                          {r.raw.stone_name ?? r.raw["stone_name"] ?? "-"}
                        </td>
                        <td className="p-2 truncate max-w-[80px]">{r.raw.stone_type ?? r.raw["stone_type"] ?? "-"}</td>
                        <td className="p-2">{r.raw.width_mm ?? r.raw["width_mm"] ?? "-"}</td>
                        <td className="p-2">{r.raw.length_mm ?? r.raw["length_mm"] ?? "-"}</td>
                        <td className="p-2">{r.valid ? "Valid" : "Error"}</td>
                        <td className="p-2 text-destructive text-xs max-w-[200px]" title={r.error}>
                          {r.error ?? "-"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </ScrollArea>
            </>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => handleClose(false)}>
            Cancel
          </Button>
          <Button onClick={handleImport} disabled={!validCount || isImporting} className="gap-2">
            {isImporting && <Loader2 className="h-4 w-4 animate-spin" />}
            {isImporting ? "Importing..." : `Import ${validCount} slab(s)`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
