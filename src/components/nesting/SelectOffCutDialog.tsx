import React, { useMemo, useState } from "react";
import { useOffCuts } from "@/hooks/useOffCuts";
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
import { Search, Scissors } from "lucide-react";
import type { Tables } from "@/types/supabase";
import type { LShapeData, NestingSlab } from "@/lib/nesting-types";
import { cn } from "@/lib/utils";

type OffCut = Tables<"off_cuts">;

interface SelectOffCutDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (slab: NestingSlab) => void;
}

function offCutToNestingSlab(offCut: OffCut): NestingSlab {
  const uniqueId = `${offCut.id}::${Date.now()}`;
  const slab: NestingSlab = {
    id: `offcut:${uniqueId}`,
    stockSlabId: `offcut:${offCut.id}`,
    name: offCut.stone_name,
    width: Number(offCut.width_mm) || 0,
    height: Number(offCut.length_mm) || 0,
    stoneType: offCut.stone_type || "",
    stoneName: offCut.stone_name || "Off-cut",
    primaryColor: offCut.primary_color ?? undefined,
    secondaryColor: offCut.secondary_color ?? undefined,
    thicknessMm: offCut.thickness_mm,
  };
  if (offCut.shape_type === "l_shape" && offCut.shape_data) {
    const sd = offCut.shape_data as { mainWidth?: number; mainHeight?: number; cutoutWidth?: number; cutoutHeight?: number; cutoutPosition?: string };
    if (sd.mainWidth != null && sd.mainHeight != null && sd.cutoutWidth != null && sd.cutoutHeight != null && sd.cutoutPosition) {
      slab.shapeData = {
        mainWidth: sd.mainWidth,
        mainHeight: sd.mainHeight,
        cutoutWidth: sd.cutoutWidth,
        cutoutHeight: sd.cutoutHeight,
        cutoutPosition: sd.cutoutPosition as LShapeData["cutoutPosition"],
      };
    }
  }
  return slab;
}

export function SelectOffCutDialog({
  open,
  onOpenChange,
  onSelect,
}: SelectOffCutDialogProps) {
  const { offCuts, isLoading } = useOffCuts();
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedOffCutId, setSelectedOffCutId] = useState<string | null>(null);

  const filteredOffCuts = useMemo(() => {
    if (!searchQuery.trim()) return offCuts;
    const q = searchQuery.toLowerCase();
    return offCuts.filter(
      (oc) =>
        oc.stone_name.toLowerCase().includes(q) ||
        (oc.stone_type?.toLowerCase() ?? "").includes(q)
    );
  }, [offCuts, searchQuery]);

  const handleApply = () => {
    if (!selectedOffCutId) return;
    const offCut = offCuts.find((oc) => oc.id === selectedOffCutId);
    if (!offCut) return;
    const slab = offCutToNestingSlab(offCut);
    onSelect(slab);
    onOpenChange(false);
    setSelectedOffCutId(null);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] flex flex-col p-0 gap-0">
        <DialogHeader className="px-6 pt-6 pb-4 shrink-0">
          <DialogTitle className="flex items-center gap-2">
            <Scissors className="w-5 h-5" />
            Add Off-Cut to Layout
          </DialogTitle>
          <DialogDescription>
            Select an off-cut to add as a slab in the optimizer layout.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col flex-1 min-h-0 px-6 pb-6 space-y-3">
          <div className="relative shrink-0">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search off-cuts..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-10"
            />
          </div>

          <div className="flex-1 min-h-0 overflow-auto rounded-lg border">
            {isLoading ? (
              <div className="p-8 text-center text-muted-foreground">Loading off-cuts...</div>
            ) : filteredOffCuts.length === 0 ? (
              <div className="p-8 text-center text-muted-foreground">
                {offCuts.length === 0
                  ? "No off-cuts in inventory. Create off-cuts after optimizing a layout."
                  : "No matching off-cuts."}
              </div>
            ) : (
              <div className="divide-y">
                {filteredOffCuts.map((oc) => (
                  <button
                    key={oc.id}
                    type="button"
                    onClick={() => setSelectedOffCutId(oc.id)}
                    className={cn(
                      "w-full flex items-center gap-4 p-3 text-left transition-colors hover:bg-muted/50",
                      selectedOffCutId === oc.id && "bg-primary/10 ring-1 ring-primary"
                    )}
                  >
                    <div
                      className="w-10 h-10 rounded shrink-0"
                      style={{
                        background: oc.primary_color
                          ? oc.secondary_color
                            ? `linear-gradient(135deg, ${oc.primary_color} 0%, ${oc.secondary_color} 100%)`
                            : oc.primary_color
                          : "hsl(var(--muted))",
                      }}
                    />
                    <div className="flex-1 min-w-0">
                      <p className="font-medium truncate">{oc.stone_name}</p>
                      <p className="text-xs text-muted-foreground">
                        {oc.width_mm} × {oc.length_mm} mm · {oc.stone_type}
                      </p>
                    </div>
                    <span className="text-xs text-muted-foreground shrink-0">
                      ×{oc.quantity}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <DialogFooter className="shrink-0 pt-4">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              onClick={handleApply}
              disabled={!selectedOffCutId}
            >
              Add to Layout
            </Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}
