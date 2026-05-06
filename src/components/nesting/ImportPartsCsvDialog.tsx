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
import { Loader2, FileSpreadsheet, Download } from "lucide-react";
import {
  downloadPartsCsvTemplate,
  parseAndValidatePartsCsv,
  type CsvPartRowResult,
  type CsvPartRow,
} from "@/lib/partsCsv";

interface ImportPartsCsvDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImport: (parts: CsvPartRow[]) => Promise<void>;
  isImporting: boolean;
}

export function ImportPartsCsvDialog({
  open,
  onOpenChange,
  onImport,
  isImporting,
}: ImportPartsCsvDialogProps) {
  const [results, setResults] = useState<CsvPartRowResult[] | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);

  const processFile = useCallback((file: File) => {
    setFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      setResults(parseAndValidatePartsCsv(String(reader.result ?? "")));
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

  const validParts = results?.filter((r) => r.valid && r.part).map((r) => r.part!);
  const validCount = validParts?.length ?? 0;
  const totalPieces = validParts?.reduce((sum, p) => sum + p.quantity, 0) ?? 0;
  const errorCount = (results?.length ?? 0) - validCount;

  const handleImport = async () => {
    if (!validParts?.length) return;
    await onImport(validParts);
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
          <DialogTitle>Import parts from CSV</DialogTitle>
          <DialogDescription>
            Drag and drop a CSV file or click to browse. Required columns: name, width_mm,
            length_mm. Optional: quantity, shape_type, allow_rotation, notes. For L-shape use
            l_shape_main_width_mm, l_shape_main_height_mm, l_shape_cutout_* and l_shape_cutout_position.
            Download the template below.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4 flex-1 min-h-0">
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={downloadPartsCsvTemplate}
              className="gap-2"
            >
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
              id="parts-csv-import-input"
            />
            <label
              htmlFor="parts-csv-import-input"
              className="cursor-pointer flex flex-col items-center gap-2"
            >
              <FileSpreadsheet className="h-10 w-10 text-muted-foreground" />
              <span className="text-sm text-muted-foreground">
                Drag and drop your CSV here, or click to browse
              </span>
              <Button type="button" variant="secondary" size="sm" asChild>
                <span>Select file</span>
              </Button>
            </label>
          </div>

          {results && results.length > 0 && (
            <>
              <div className="text-sm text-muted-foreground">
                {validCount} row(s) valid ({totalPieces} part(s)), {errorCount} row(s) with errors
              </div>
              <div className="border rounded-md h-[280px] overflow-auto flex flex-col min-h-0">
                <table className="w-full text-sm border-collapse">
                  <thead className="sticky top-0 bg-muted z-10 shadow-[0_1px_0_0_hsl(var(--border))]">
                    <tr>
                      <th className="text-left p-2 font-medium">#</th>
                      <th className="text-left p-2 font-medium">name</th>
                      <th className="text-left p-2 font-medium">width_mm</th>
                      <th className="text-left p-2 font-medium">length_mm</th>
                      <th className="text-left p-2 font-medium">qty</th>
                      <th className="text-left p-2 font-medium">shape_type</th>
                      <th className="text-left p-2 font-medium">L-shape (main/cutout/pos)</th>
                      <th className="text-left p-2 font-medium">Status</th>
                      <th className="text-left p-2 font-medium">Error</th>
                    </tr>
                  </thead>
                  <tbody className="[&_tr]:outline-none [&_td]:outline-none [&_td]:focus:outline-none [&_td]:focus:ring-0">
                    {results.map((r) => (
                      <tr
                        key={r.rowIndex}
                        className={r.valid ? "bg-background" : "bg-destructive/10"}
                      >
                        <td className="p-2">{r.rowIndex}</td>
                        <td className="p-2 truncate max-w-[120px]">
                          {r.raw.name ?? r.raw["name"] ?? "-"}
                        </td>
                        <td className="p-2">{r.raw.width_mm ?? r.raw["width_mm"] ?? "-"}</td>
                        <td className="p-2">{r.raw.length_mm ?? r.raw["length_mm"] ?? "-"}</td>
                        <td className="p-2">{r.raw.quantity ?? r.raw["quantity"] ?? "1"}</td>
                        <td className="p-2">
                          {r.valid && r.part ? r.part.shape_type : (r.raw.shape_type ?? r.raw["shape_type"] ?? "-")}
                        </td>
                        <td className="p-2 text-xs">
                          {r.valid && r.part?.shapeData
                            ? `${r.part.shapeData.mainWidth}×${r.part.shapeData.mainHeight} / ${r.part.shapeData.cutoutWidth}×${r.part.shapeData.cutoutHeight} ${r.part.shapeData.cutoutPosition}`
                            : r.raw.l_shape_main_width_mm
                              ? [r.raw.l_shape_main_width_mm, r.raw.l_shape_main_height_mm, r.raw.l_shape_cutout_width_mm, r.raw.l_shape_cutout_height_mm, r.raw.l_shape_cutout_position].filter(Boolean).join(" ") || "-"
                              : "-"}
                        </td>
                        <td className="p-2">{r.valid ? "Valid" : "Error"}</td>
                        <td
                          className="p-2 text-destructive text-xs max-w-[200px]"
                          title={r.error}
                        >
                          {r.error ?? "-"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => handleClose(false)}>
            Cancel
          </Button>
          <Button onClick={handleImport} disabled={!validCount || isImporting} className="gap-2">
            {isImporting && <Loader2 className="h-4 w-4 animate-spin" />}
            {isImporting ? "Importing..." : `Import ${totalPieces} part(s)`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
