import React, { useEffect, useMemo, useState } from "react";
import { useSlabs } from "@/hooks/useSlabs";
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
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Search, Package, Plus, Minus } from "lucide-react";
import type { Tables } from "@/types/supabase";
import { cn } from "@/lib/utils";

type StockSlab = Tables<"stock_slabs">;

interface SelectSlabsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  selectedQuantities: Record<string, number>;
  onConfirmQuantities: (quantities: Record<string, number>) => Promise<void>;
}

export function SelectSlabsDialog({
  open,
  onOpenChange,
  selectedQuantities,
  onConfirmQuantities,
}: SelectSlabsDialogProps) {
  const { slabs, isLoading } = useSlabs();
  const [searchQuery, setSearchQuery] = useState("");
  const [localQuantities, setLocalQuantities] = useState<Record<string, number>>({});
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setLocalQuantities(selectedQuantities);
      setSearchQuery("");
    }
  }, [open, selectedQuantities]);

  const filteredSlabs = useMemo(() => {
    if (!searchQuery) return slabs;
    const query = searchQuery.toLowerCase();
    return slabs.filter(
      (slab) =>
        slab.stone_name.toLowerCase().includes(query) ||
        slab.stone_type.toLowerCase().includes(query) ||
        slab.location?.toLowerCase().includes(query)
    );
  }, [slabs, searchQuery]);

  const getAvailableQuantity = (slab: StockSlab) => {
    const reserved = (slab as { reserved_quantity?: number }).reserved_quantity || 0;
    return Math.max(0, slab.quantity - reserved);
  };

  // Allow reducing quantities already in layout even when current available is zero.
  const getMaxSelectableQuantity = (slab: StockSlab) => {
    const inLayout = selectedQuantities[slab.id] || 0;
    return getAvailableQuantity(slab) + inLayout;
  };

  const getDraftQuantity = (slabId: string) => localQuantities[slabId] || 0;

  const setDraftQuantity = (slabId: string, quantity: number) => {
    setLocalQuantities((prev) => {
      if (quantity <= 0) {
        const next = { ...prev };
        delete next[slabId];
        return next;
      }
      return { ...prev, [slabId]: quantity };
    });
  };

  const handleIncrement = (slab: StockSlab) => {
    const current = getDraftQuantity(slab.id);
    const maxQty = getMaxSelectableQuantity(slab);
    if (current >= maxQty) return;
    setDraftQuantity(slab.id, current + 1);
  };

  const handleDecrement = (slabId: string) => {
    const current = getDraftQuantity(slabId);
    if (current <= 0) return;
    setDraftQuantity(slabId, current - 1);
  };

  const totalSelected = Object.values(localQuantities).reduce((sum, qty) => sum + qty, 0);

  const handleConfirm = async () => {
    setIsSaving(true);
    try {
      await onConfirmQuantities(localQuantities);
      onOpenChange(false);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[90vh] flex flex-col">
        <DialogHeader>
          <DialogTitle>Slab Cart</DialogTitle>
          <DialogDescription>
            Choose how many units to reserve in this layout. Counts always show Available | In
            Layout | Total.
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 flex flex-col space-y-4">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search slabs..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-10"
            />
          </div>

          {totalSelected > 0 && (
            <div className="flex items-center gap-2">
              <Badge variant="secondary">
                {totalSelected} slab unit{totalSelected !== 1 ? "s" : ""} in cart
              </Badge>
            </div>
          )}

          <ScrollArea className="flex-1">
            {isLoading ? (
              <div className="text-center py-8 text-muted-foreground">Loading slabs...</div>
            ) : filteredSlabs.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-8 text-center">
                <Package className="w-12 h-12 text-muted-foreground/50 mb-2" />
                <p className="text-muted-foreground">
                  {searchQuery ? "No slabs match your search" : "No slabs available"}
                </p>
              </div>
            ) : (
              <div className="space-y-2 p-1">
                {filteredSlabs.map((slab) => {
                  const available = getAvailableQuantity(slab);
                  const inLayout = selectedQuantities[slab.id] || 0;
                  const maxQty = getMaxSelectableQuantity(slab);
                  const draftQty = getDraftQuantity(slab.id);

                  return (
                    <div
                      key={slab.id}
                      className={cn(
                        "rounded-lg border p-3",
                        draftQty > 0 ? "border-green-500/50 bg-green-500/5" : "border-border"
                      )}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-medium truncate">{slab.stone_name}</p>
                          <p className="text-xs text-muted-foreground">
                            {slab.stone_type} | {slab.width_mm} x {slab.length_mm} mm
                          </p>
                        </div>

                        <div className="flex items-center gap-2">
                          <Button
                            type="button"
                            variant="outline"
                            size="icon"
                            className="h-8 w-8"
                            onClick={() => handleDecrement(slab.id)}
                            disabled={draftQty === 0}
                          >
                            <Minus className="h-3 w-3" />
                          </Button>
                          <div className="w-8 text-center text-sm font-semibold">{draftQty}</div>
                          <Button
                            type="button"
                            variant="outline"
                            size="icon"
                            className="h-8 w-8"
                            onClick={() => handleIncrement(slab)}
                            disabled={draftQty >= maxQty}
                          >
                            <Plus className="h-3 w-3" />
                          </Button>
                        </div>
                      </div>

                      <div className="mt-2 flex flex-wrap gap-2 text-xs">
                        <Badge variant="outline">Available {available}</Badge>
                        <Badge variant="outline">In Layout {inLayout}</Badge>
                        <Badge variant="outline">Total {slab.quantity}</Badge>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </ScrollArea>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={handleConfirm} disabled={isSaving}>
            {isSaving ? "Saving..." : "Apply Cart"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
