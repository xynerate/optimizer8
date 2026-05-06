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
import { Progress } from "@/components/ui/progress";
import { Loader2, FileSpreadsheet, Download } from "lucide-react";
import {
  downloadPartsCsvTemplate,
  parseAndValidatePartsCsv,
  type CsvPartRowResult,
  type CsvPartRow,
} from "@/lib/partsCsv";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { PartMaterialOption } from "@/lib/part-materials";

export interface ImportProgress {
  percent: number;
  completed: number;
  total: number;
  estimatedSecondsRemaining: number;
}

interface ImportPartsCsvDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImport: (parts: CsvPartRow[], onProgress?: (p: ImportProgress) => void) => Promise<void>;
  isImporting: boolean;
  materialOptions: PartMaterialOption[];
  defaultMaterialId?: string | null;
}

export function ImportPartsCsvDialog({
  open,
  onOpenChange,
  onImport,
  isImporting,
  materialOptions,
  defaultMaterialId,
}: ImportPartsCsvDialogProps) {
  const [results, setResults] = useState<CsvPartRowResult[] | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [progress, setProgress] = useState<ImportProgress | null>(null);
  const [selectedMaterialId, setSelectedMaterialId] = useState<string>(defaultMaterialId ?? "__none__");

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

  const selectedMaterial = materialOptions.find((option) => option.id === selectedMaterialId);
  const validParts = results?.filter((r) => r.valid && r.part).map((r) => {
    if (!selectedMaterial || r.part?.material_definition_id || r.part?.material_name || r.part?.stone_type) {
      return r.part!;
    }
    return {
      ...r.part!,
      material_definition_id: selectedMaterial.id,
      material_name: selectedMaterial.materialName,
      stone_type: selectedMaterial.stoneType,
      thickness_mm: selectedMaterial.thicknessMm,
      allow_rotation: r.part!.allow_rotation || selectedMaterial.forcePartRotation,
    };
  });
  const validCount = validParts?.length ?? 0;
  const totalPieces = validParts?.reduce((sum, p) => sum + p.quantity, 0) ?? 0;
  const errorCount = (results?.length ?? 0) - validCount;

  const handleImport = async () => {
    if (!validParts?.length) return;
    setProgress({ percent: 0, completed: 0, total: totalPieces, estimatedSecondsRemaining: 0 });
    try {
      await onImport(validParts, setProgress);
    } finally {
      setProgress(null);
    }
    setResults(null);
    setFileName(null);
    onOpenChange(false);
  };

  const handleClose = (nextOpen: boolean) => {
    if (!nextOpen) {
      setResults(null);
      setFileName(null);
      setProgress(null);
      setSelectedMaterialId(defaultMaterialId ?? "__none__");
    }
    onOpenChange(nextOpen);
  };

  const formatEta = (seconds: number) => {
    if (seconds < 1) return "< 1 sec";
    if (seconds < 60) return `${Math.ceil(seconds)} sec`;
    const mins = Math.floor(seconds / 60);
    const secs = Math.ceil(seconds % 60);
    return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
  };

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="max-w-3xl max-h-[90vh] flex flex-col">
        <DialogHeader>
          <DialogTitle>Import parts from CSV</DialogTitle>
          <DialogDescription>
            Drag and drop a CSV file or click to browse. Required columns: name, width_mm,
            length_mm. Optional: quantity, shape_type, allow_rotation, stone_type, material_name,
            thickness_mm, material_definition_id, notes. For L-shape use l_shape_main_width_mm,
            l_shape_main_height_mm, l_shape_cutout_* and l_shape_cutout_position. The rectangle
            CSV produced by `scripts/import_parts_from_image.py` is also accepted and normalized
            into importable part rows. Download the standard template below.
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

          <div className="space-y-2">
            <span className="text-sm font-medium">Default material</span>
            <Select value={selectedMaterialId} onValueChange={setSelectedMaterialId}>
              <SelectTrigger className="max-w-xl">
                <SelectValue placeholder="Apply a material to imported parts" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">Do not apply a default material</SelectItem>
                {materialOptions.map((option) => (
                  <SelectItem key={option.id} value={option.id}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              CSV rows can carry their own material fields. The default only fills rows with no material set.
            </p>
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
                      <th className="text-left p-2 font-medium">material</th>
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
                          {r.valid && r.part
                            ? r.part.material_name || r.part.material_definition_id || selectedMaterial?.materialName || "-"
                            : r.raw.material_name ?? r.raw["material_name"] ?? r.raw.material_definition_id ?? r.raw["material_definition_id"] ?? "-"}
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

        {isImporting && progress && (
          <div className="space-y-2">
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">
                {progress.completed} / {progress.total} parts
              </span>
              <span className="text-muted-foreground">
                {progress.estimatedSecondsRemaining > 0
                  ? `~${formatEta(progress.estimatedSecondsRemaining)} remaining`
                  : "Finishing..."}
              </span>
            </div>
            <Progress value={progress.percent} className="h-2" />
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => handleClose(false)} disabled={isImporting}>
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
