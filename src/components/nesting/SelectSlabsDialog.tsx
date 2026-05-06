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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Label } from "@/components/ui/label";
import { Search, Package, Plus, Minus, Filter } from "lucide-react";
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
  const [stoneTypeFilter, setStoneTypeFilter] = useState<string>("all");
  const [mainColourFilter, setMainColourFilter] = useState<string>("all");
  const [secondaryColourFilter, setSecondaryColourFilter] = useState<string>("all");
  const [priceRange, setPriceRange] = useState<[number, number]>([0, 50000]);
  const [localQuantities, setLocalQuantities] = useState<Record<string, number>>({});
  const [isSaving, setIsSaving] = useState(false);

  // Derive filter options and price bounds from slabs
  const { stoneTypes, mainColours, secondaryColours, priceMin, priceMax } = useMemo(() => {
    const types = Array.from(new Set(slabs.map((s) => s.stone_type).filter(Boolean))).sort();
    const primary = Array.from(
      new Set(slabs.map((s) => s.primary_color).filter((c): c is string => Boolean(c?.trim())))
    ).sort();
    const secondary = Array.from(
      new Set(slabs.map((s) => s.secondary_color).filter((c): c is string => Boolean(c?.trim())))
    ).sort();
    const prices = slabs
      .map((s) => s.charge_per_unit ?? s.cost_per_unit ?? 0)
      .filter((p) => p > 0);
    const min = prices.length ? Math.min(...prices) : 0;
    const max = prices.length ? Math.max(...prices) : 50000;
    return {
      stoneTypes: types,
      mainColours: primary,
      secondaryColours: secondary,
      priceMin: min,
      priceMax: Math.max(max, min + 1),
    };
  }, [slabs]);

  // Keep price range in sync with data when dialog opens
  useEffect(() => {
    if (open) {
      setLocalQuantities(selectedQuantities);
      setSearchQuery("");
      setStoneTypeFilter("all");
      setMainColourFilter("all");
      setSecondaryColourFilter("all");
      setPriceRange([priceMin, priceMax]);
    }
  }, [open, selectedQuantities, priceMin, priceMax]);

  const filteredSlabs = useMemo(() => {
    let result = slabs;

    if (searchQuery) {
      const query = searchQuery.toLowerCase();
      result = result.filter(
        (slab) =>
          slab.stone_name.toLowerCase().includes(query) ||
          slab.stone_type.toLowerCase().includes(query) ||
          slab.location?.toLowerCase().includes(query)
      );
    }
    if (stoneTypeFilter !== "all") {
      result = result.filter((slab) => slab.stone_type === stoneTypeFilter);
    }
    if (mainColourFilter !== "all") {
      result = result.filter(
        (slab) => (slab.primary_color ?? "").trim().toLowerCase() === mainColourFilter.toLowerCase()
      );
    }
    if (secondaryColourFilter !== "all") {
      result = result.filter(
        (slab) =>
          (slab.secondary_color ?? "").trim().toLowerCase() ===
          secondaryColourFilter.toLowerCase()
      );
    }
    const [minP, maxP] = priceRange;
    result = result.filter((slab) => {
      const price = slab.charge_per_unit ?? slab.cost_per_unit ?? 0;
      return price >= minP && price <= maxP;
    });

    return result;
  }, [
    slabs,
    searchQuery,
    stoneTypeFilter,
    mainColourFilter,
    secondaryColourFilter,
    priceRange,
  ]);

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
      <DialogContent className="max-w-4xl h-[90vh] max-h-[90vh] flex flex-col overflow-hidden p-0 gap-0">
        <DialogHeader className="px-6 pt-6 pb-4 shrink-0">
          <DialogTitle>Slab Cart</DialogTitle>
          <DialogDescription>
            Choose how many units to add to this layout. Counts show Available | In this layout |
            Total.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col flex-1 min-h-0 overflow-hidden px-6 pb-4 space-y-3">
          <div className="relative shrink-0">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search slabs..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-10"
            />
          </div>

          {/* Filters */}
          <div className="shrink-0 rounded-lg border bg-muted/30 p-3 space-y-3">
            <div className="flex items-center gap-2 text-sm font-medium">
              <Filter className="h-4 w-4 text-muted-foreground" />
              Filters
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs">Stone type</Label>
                <Select value={stoneTypeFilter} onValueChange={setStoneTypeFilter}>
                  <SelectTrigger className="h-9">
                    <SelectValue placeholder="All types" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All types</SelectItem>
                    {stoneTypes.map((t) => (
                      <SelectItem key={t} value={t}>
                        {t}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Main colour</Label>
                <Select value={mainColourFilter} onValueChange={setMainColourFilter}>
                  <SelectTrigger className="h-9">
                    <SelectValue placeholder="All" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All colours</SelectItem>
                    {mainColours.map((c) => (
                      <SelectItem key={c} value={c}>
                        {c}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Secondary colour</Label>
                <Select value={secondaryColourFilter} onValueChange={setSecondaryColourFilter}>
                  <SelectTrigger className="h-9">
                    <SelectValue placeholder="All" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All colours</SelectItem>
                    {secondaryColours.map((c) => (
                      <SelectItem key={c} value={c}>
                        {c}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5 lg:col-span-1">
                <Label className="text-xs">
                  Price (per unit): {priceRange[0].toLocaleString()} – {priceRange[1].toLocaleString()}
                </Label>
                <Slider
                  min={priceMin}
                  max={priceMax}
                  step={Math.max(1, Math.floor((priceMax - priceMin) / 100))}
                  value={priceRange}
                  onValueChange={(v) => setPriceRange(v as [number, number])}
                  className="py-2"
                />
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0 flex-wrap">
            {totalSelected > 0 && (
              <Badge variant="secondary">
                {totalSelected} slab unit{totalSelected !== 1 ? "s" : ""} in cart
              </Badge>
            )}
            <span className="text-xs text-muted-foreground">
              {filteredSlabs.length} slab type{filteredSlabs.length !== 1 ? "s" : ""} shown
            </span>
          </div>

          <ScrollArea className="flex-1 min-h-0 rounded-md border">
            {isLoading ? (
              <div className="text-center py-8 text-muted-foreground">Loading slabs...</div>
            ) : filteredSlabs.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-8 text-center">
                <Package className="w-12 h-12 text-muted-foreground/50 mb-2" />
                <p className="text-muted-foreground">
                  {searchQuery ||
                  stoneTypeFilter !== "all" ||
                  mainColourFilter !== "all" ||
                  secondaryColourFilter !== "all"
                    ? "No slabs match your search or filters"
                    : "No slabs available"}
                </p>
              </div>
            ) : (
              <div className="space-y-2 p-3">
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

                        <div className="flex items-center gap-2 shrink-0">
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

        <DialogFooter className="px-6 py-4 border-t shrink-0">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={handleConfirm} disabled={isSaving}>
            {isSaving ? "Saving..." : "Add to layout"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
