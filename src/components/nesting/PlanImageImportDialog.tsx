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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Loader2, ImagePlus, Plus, Trash2, Terminal, Copy, FileSpreadsheet } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  extractPartsFromPlanImage,
  getPlanImageAcceptTypes,
  readPlanImageAsDataUrl,
} from "@/lib/planImageExtraction";
import type { PlanExtractionOptions, PlanExtractionResult } from "@/lib/planImageExtraction";
import type { CsvPartRow } from "@/lib/partsCsv";
import type { ImportProgress } from "./ImportPartsCsvDialog";
import type { PartMaterialOption } from "@/lib/part-materials";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";

interface PlanImageImportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImport: (parts: CsvPartRow[], onProgress?: (p: ImportProgress) => void) => Promise<void>;
  isImporting: boolean;
  materialOptions: PartMaterialOption[];
  defaultMaterialId?: string | null;
  /** When set, used instead of local extraction (e.g. Supabase Edge Function). */
  onExtract?: (file: File, options?: PlanExtractionOptions) => Promise<PlanExtractionResult>;
  onOpenCsvImport?: () => void;
}

interface EditablePartRow {
  id: string;
  name: string;
  width_mm: string;
  length_mm: string;
  quantity: string;
  allow_rotation: boolean;
}

function toCsvPartRow(row: EditablePartRow): CsvPartRow | null {
  const name = row.name.trim();
  const width_mm = Number(row.width_mm);
  const length_mm = Number(row.length_mm);
  const quantity = Math.max(1, Math.floor(Number(row.quantity) || 1));
  if (!name || Number.isNaN(width_mm) || width_mm <= 0 || Number.isNaN(length_mm) || length_mm <= 0)
    return null;
  return {
    name,
    width_mm,
    length_mm,
    quantity,
    shape_type: "rectangle",
    allow_rotation: row.allow_rotation,
    notes: null,
  };
}

export function PlanImageImportDialog({
  open,
  onOpenChange,
  onImport,
  isImporting,
  materialOptions,
  defaultMaterialId,
  onExtract,
  onOpenCsvImport,
}: PlanImageImportDialogProps) {
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [extracting, setExtracting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [rows, setRows] = useState<EditablePartRow[]>([]);
  const [progress, setProgress] = useState<ImportProgress | null>(null);
  const [scaleMmPerUnitInput, setScaleMmPerUnitInput] = useState("");
  const [selectedMaterialId, setSelectedMaterialId] = useState<string>(defaultMaterialId ?? "__none__");
  const [showPythonPipeline, setShowPythonPipeline] = useState(false);
  const [localImagePathInput, setLocalImagePathInput] = useState(".\\scripts\\plan.jpg");

  const acceptTypes = getPlanImageAcceptTypes();

  const processFile = useCallback((f: File) => {
    if (!f.type.startsWith("image/")) return;
    setFile(f);
    setMessage(null);
    readPlanImageAsDataUrl(f).then(setPreviewUrl).catch(() => setPreviewUrl(null));
    setRows([]);
    setShowPythonPipeline(false);
    setLocalImagePathInput(`.\\scripts\\${f.name}`);
  }, []);

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const f = e.dataTransfer.files?.[0];
    if (f && f.type.startsWith("image/")) processFile(f);
  };

  const handleFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (f) processFile(f);
    e.target.value = "";
  };

  const handleExtract = async () => {
    if (!file) return;
    setExtracting(true);
    setMessage(null);
    try {
      const scaleMmPerUnit = scaleMmPerUnitInput.trim()
        ? Number(scaleMmPerUnitInput.trim())
        : undefined;
      const options =
        scaleMmPerUnit != null && Number.isFinite(scaleMmPerUnit) && scaleMmPerUnit > 0
          ? { scaleMmPerUnit }
          : undefined;
      const extract = onExtract ?? extractPartsFromPlanImage;
      const result = await extract(file, options);
      setMessage(result.message ?? null);
      if (result.parts.length > 0) {
        setRows(
          result.parts.map((p, i) => ({
            id: `row-${Date.now()}-${i}`,
            name: p.name,
            width_mm: String(p.width_mm),
            length_mm: String(p.length_mm),
            quantity: String(p.quantity),
            allow_rotation: p.allow_rotation,
          }))
        );
      }
    } finally {
      setExtracting(false);
    }
  };

  const addRow = () => {
    setRows((prev) => [
      ...prev,
      {
        id: `row-${Date.now()}-${Math.random().toString(36).slice(2)}`,
        name: "",
        width_mm: "",
        length_mm: "",
        quantity: "1",
        allow_rotation: true,
      },
    ]);
  };

  const removeRow = (id: string) => {
    setRows((prev) => prev.filter((r) => r.id !== id));
  };

  const updateRow = (id: string, updates: Partial<EditablePartRow>) => {
    setRows((prev) =>
      prev.map((r) => (r.id === id ? { ...r, ...updates } : r))
    );
  };

  const validParts = rows
    .map(toCsvPartRow)
    .filter((p): p is CsvPartRow => p != null)
    .map((part) => {
      const selectedMaterial = materialOptions.find((option) => option.id === selectedMaterialId);
      if (!selectedMaterial) return part;
      return {
        ...part,
        material_definition_id: selectedMaterial.id,
        material_name: selectedMaterial.materialName,
        stone_type: selectedMaterial.stoneType,
        thickness_mm: selectedMaterial.thicknessMm,
        allow_rotation: part.allow_rotation || selectedMaterial.forcePartRotation,
      };
    });
  const totalPieces = validParts.reduce((sum, p) => sum + p.quantity, 0);

  const handleAddToLayout = async () => {
    if (validParts.length === 0) return;
    setProgress({ percent: 0, completed: 0, total: totalPieces, estimatedSecondsRemaining: 0 });
    try {
      await onImport(validParts, setProgress);
    } finally {
      setProgress(null);
    }
    handleClose(false);
  };

  const pythonPipelineCommand =
    `.\\.venv\\Scripts\\python.exe .\\scripts\\import_parts_from_image.py ` +
    `"${localImagePathInput.trim() || ".\\scripts\\plan.jpg"}" ` +
    `--output .\\scripts\\parts-from-image.csv ` +
    `--debug-image .\\scripts\\parts-debug.png ` +
    `--tesseract-cmd "C:\\Program Files\\Tesseract-OCR\\tesseract.exe"`;

  const handleCopyPythonPipelineCommand = async () => {
    try {
      await navigator.clipboard.writeText(pythonPipelineCommand);
      toast.success("Local Python OCR command copied.");
    } catch (error) {
      console.error("Failed to copy Python OCR command:", error);
      toast.error("Could not copy the command to the clipboard.");
    }
  };

  const handleOpenCsvImport = () => {
    handleClose(false);
    onOpenCsvImport?.();
  };

  const handleClose = (nextOpen: boolean) => {
    if (!nextOpen) {
      setFile(null);
      setPreviewUrl(null);
      setMessage(null);
      setRows([]);
      setProgress(null);
      setScaleMmPerUnitInput("");
      setSelectedMaterialId(defaultMaterialId ?? "__none__");
      setShowPythonPipeline(false);
      setLocalImagePathInput(".\\scripts\\plan.jpg");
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
          <DialogTitle className="flex items-center gap-2">
            <ImagePlus className="h-5 w-5" />
            Import from plan image
          </DialogTitle>
          <DialogDescription>
            Upload a photo or scan of a 2D plan. If OCR is configured, dimensions are extracted
            automatically; otherwise add part dimensions manually in the table below.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4 flex-1 min-h-0">
          <p className="text-xs text-muted-foreground">
            Works best with clear dimension labels like 600 x 400 mm or 24&quot; x 48&quot;.
          </p>
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={handleDrop}
            className="border-2 border-dashed rounded-lg p-4 flex flex-col sm:flex-row gap-4 items-center transition-colors border-muted-foreground/25"
          >
            <input
              type="file"
              accept={acceptTypes}
              onChange={handleFileInput}
              className="hidden"
              id="plan-image-import-input"
            />
            <label
              htmlFor="plan-image-import-input"
              className="cursor-pointer flex flex-col items-center gap-2 shrink-0"
            >
              <ImagePlus className="h-10 w-10 text-muted-foreground" />
              <span className="text-sm text-muted-foreground text-center">
                Drop image here or click to browse
              </span>
              <Button type="button" variant="secondary" size="sm" asChild>
                <span>Select image</span>
              </Button>
            </label>
            {previewUrl && (
              <div className="shrink-0 rounded border overflow-hidden bg-muted/30 max-h-[140px]">
                <img
                  src={previewUrl}
                  alt="Plan preview"
                  className="max-h-[140px] max-w-[200px] object-contain"
                />
              </div>
            )}
          </div>

          {file && (
            <div className="flex flex-wrap items-end gap-3">
              <div className="space-y-1">
                <Label htmlFor="plan-scale-mm" className="text-xs text-muted-foreground">
                  Scale (optional)
                </Label>
                <Input
                  id="plan-scale-mm"
                  type="number"
                  min={0}
                  step={1}
                  placeholder="e.g. 100 (1 unit = 100 mm)"
                  value={scaleMmPerUnitInput}
                  onChange={(e) => setScaleMmPerUnitInput(e.target.value)}
                  className="w-48 h-8 text-sm"
                />
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleExtract}
                disabled={extracting}
                className="gap-2"
              >
                {extracting && <Loader2 className="h-4 w-4 animate-spin" />}
                {extracting ? "Extracting…" : "Extract parts from image"}
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setShowPythonPipeline((prev) => !prev)}
                className="gap-2"
              >
                <Terminal className="h-4 w-4" />
                {showPythonPipeline ? "Hide local Python OCR" : "Local Python OCR"}
              </Button>
            </div>
          )}

          {file && showPythonPipeline && (
            <div className="space-y-3 rounded-md border bg-muted/20 p-3">
              <div className="space-y-1">
                <Label htmlFor="local-image-path" className="text-sm font-medium">
                  Local image path for PowerShell
                </Label>
                <Input
                  id="local-image-path"
                  value={localImagePathInput}
                  onChange={(e) => setLocalImagePathInput(e.target.value)}
                  placeholder=".\scripts\plan.jpg"
                  className="h-8 text-sm"
                />
                <p className="text-xs text-muted-foreground">
                  The web app cannot execute Python directly. Run this command in a local PowerShell
                  window, then import the generated CSV.
                </p>
              </div>

              <div className="space-y-2">
                <Label className="text-sm font-medium">Command</Label>
                <Textarea
                  value={pythonPipelineCommand}
                  readOnly
                  className="min-h-[100px] font-mono text-xs"
                />
              </div>

              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" size="sm" onClick={handleCopyPythonPipelineCommand} className="gap-2">
                  <Copy className="h-4 w-4" />
                  Copy command
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={handleOpenCsvImport} className="gap-2">
                  <FileSpreadsheet className="h-4 w-4" />
                  Import generated CSV
                </Button>
              </div>
            </div>
          )}

          {message && (
            <p className="text-sm text-muted-foreground border rounded-md p-3 bg-muted/30">
              {message}
            </p>
          )}

          <div className="flex items-center justify-between">
            <Label className="text-sm font-medium">Parts from plan</Label>
            <Button type="button" variant="outline" size="sm" onClick={addRow} className="gap-1">
              <Plus className="h-4 w-4" />
              Add part
            </Button>
          </div>

          <div className="space-y-2">
            <Label className="text-sm font-medium">Assign material to imported parts</Label>
            <Select value={selectedMaterialId} onValueChange={setSelectedMaterialId}>
              <SelectTrigger className="max-w-xl">
                <SelectValue placeholder="Select a material for these parts" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">Leave material unassigned</SelectItem>
                {materialOptions.map((option) => (
                  <SelectItem key={option.id} value={option.id}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="border rounded-md overflow-auto flex flex-col min-h-0 max-h-[280px]">
            <table className="w-full text-sm border-collapse">
              <thead className="sticky top-0 bg-muted z-10 shadow-[0_1px_0_0_hsl(var(--border))]">
                <tr>
                  <th className="text-left p-2 font-medium">Name</th>
                  <th className="text-left p-2 font-medium">Width (mm)</th>
                  <th className="text-left p-2 font-medium">Length (mm)</th>
                  <th className="text-left p-2 font-medium">Qty</th>
                  <th className="text-left p-2 font-medium w-8" />
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="p-4 text-center text-muted-foreground text-sm">
                      No parts yet. Click “Add part” or run “Extract parts from image”.
                    </td>
                  </tr>
                ) : (
                  rows.map((row) => (
                    <tr key={row.id} className="border-t border-border">
                      <td className="p-1">
                        <Input
                          placeholder="e.g. Worktop A"
                          value={row.name}
                          onChange={(e) => updateRow(row.id, { name: e.target.value })}
                          className="h-8 text-sm"
                        />
                      </td>
                      <td className="p-1">
                        <Input
                          type="number"
                          min={1}
                          placeholder="600"
                          value={row.width_mm}
                          onChange={(e) => updateRow(row.id, { width_mm: e.target.value })}
                          className="h-8 text-sm w-20"
                        />
                      </td>
                      <td className="p-1">
                        <Input
                          type="number"
                          min={1}
                          placeholder="1200"
                          value={row.length_mm}
                          onChange={(e) => updateRow(row.id, { length_mm: e.target.value })}
                          className="h-8 text-sm w-20"
                        />
                      </td>
                      <td className="p-1">
                        <Input
                          type="number"
                          min={1}
                          value={row.quantity}
                          onChange={(e) => updateRow(row.id, { quantity: e.target.value })}
                          className="h-8 text-sm w-14"
                        />
                      </td>
                      <td className="p-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 text-muted-foreground hover:text-destructive"
                          onClick={() => removeRow(row.id)}
                          aria-label="Remove row"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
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
                  : "Finishing…"}
              </span>
            </div>
            <Progress value={progress.percent} className="h-2" />
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => handleClose(false)} disabled={isImporting}>
            Cancel
          </Button>
          <Button
            onClick={handleAddToLayout}
            disabled={validParts.length === 0 || isImporting}
            className="gap-2"
          >
            {isImporting && <Loader2 className="h-4 w-4 animate-spin" />}
            {isImporting ? "Importing…" : `Add ${totalPieces} part(s) to layout`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
