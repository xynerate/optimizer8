import React, { useMemo } from "react";
import { NestingSlab, PlacedPart } from "@/lib/nesting-types";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Layers, CheckCircle2, ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface SlabsListProps {
  slabs: NestingSlab[];
  placements: PlacedPart[];
  selectedSlabId: string | null;
  onSelectSlab: (slabId: string | null) => void;
  onSendBackToStock?: (stockSlabId: string, unitId?: string) => void;
}

interface GroupedLayoutSlab {
  stockSlabId: string;
  stoneName: string;
  width: number;
  height: number;
  primaryColor?: string;
  secondaryColor?: string;
  instanceIds: string[];
  emptyUnitIds: string[];
  reservedCount: number;
  usedCount: number;
  emptyCount: number;
}

export function SlabsList({
  slabs,
  placements,
  selectedSlabId,
  onSelectSlab,
  onSendBackToStock,
}: SlabsListProps) {
  const groupedSlabs = useMemo(() => {
    const groups = new Map<string, GroupedLayoutSlab>();

    slabs.forEach((slab) => {
      const stockSlabId = slab.stockSlabId || slab.id;
      const used = placements.some((p) => p.slabId === slab.id);

      const current = groups.get(stockSlabId);
      if (!current) {
        groups.set(stockSlabId, {
          stockSlabId,
          stoneName: slab.stoneName,
          width: slab.width,
          height: slab.height,
          primaryColor: slab.primaryColor,
          secondaryColor: slab.secondaryColor,
          instanceIds: [slab.id],
          emptyUnitIds: used ? [] : [slab.id],
          reservedCount: 1,
          usedCount: used ? 1 : 0,
          emptyCount: used ? 0 : 1,
        });
        return;
      }

      current.instanceIds.push(slab.id);
      if (!used) current.emptyUnitIds.push(slab.id);
      current.reservedCount += 1;
      if (used) current.usedCount += 1;
      if (!used) current.emptyCount += 1;
    });

    return Array.from(groups.values());
  }, [placements, slabs]);

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <CardTitle className="text-sm flex items-center gap-2">
            <Layers className="w-4 h-4" />
            Slabs in Layout ({slabs.length})
          </CardTitle>
        </div>
      </CardHeader>
      <CardContent className="p-0">
        <ScrollArea className="h-[400px]">
          <div className="space-y-1 p-4 pt-0">
            {groupedSlabs.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-8">No slabs in layout</p>
            ) : (
              groupedSlabs.map((group) => {
                const selectedInGroup =
                  selectedSlabId != null && group.instanceIds.includes(selectedSlabId);
                const firstInstance = group.instanceIds[0] || null;

                return (
                  <div
                    key={group.stockSlabId}
                    className={cn(
                      "flex items-center gap-3 p-3 rounded-lg cursor-pointer transition-colors border",
                      "hover:bg-muted/50",
                      selectedInGroup && "bg-muted ring-2 ring-primary",
                      group.usedCount > 0 && "border-green-500/50 bg-green-500/5"
                    )}
                    onClick={() => onSelectSlab(selectedInGroup ? null : firstInstance)}
                  >
                    <div
                      className="w-8 h-8 rounded-md flex-shrink-0 border border-border"
                      style={{
                        background: group.primaryColor
                          ? group.secondaryColor
                            ? `linear-gradient(135deg, ${group.primaryColor} 0%, ${group.secondaryColor} 100%)`
                            : group.primaryColor
                          : "hsl(var(--muted))",
                      }}
                    />

                    <div className="flex-1 min-w-0">
                      <p className="font-medium text-sm truncate">{group.stoneName}</p>
                      <p className="text-xs text-muted-foreground">
                        {group.width} x {group.height} mm
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {group.reservedCount} in layout ({group.usedCount} used, {group.emptyCount} empty)
                      </p>
                    </div>

                    <div className="flex items-center gap-2 flex-shrink-0">
                      {group.usedCount > 0 ? (
                        <>
                          <CheckCircle2 className="w-4 h-4 text-green-500" />
                          <Badge
                            variant="default"
                            className="bg-green-500/20 text-green-600 border-green-500/50"
                          >
                            {group.usedCount} used
                          </Badge>
                        </>
                      ) : (
                        <Badge variant="outline" className="text-muted-foreground">
                          Empty
                        </Badge>
                      )}
                      {onSendBackToStock && (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 px-2"
                          disabled={group.emptyCount <= 0}
                          onClick={(e) => {
                            e.stopPropagation();
                            onSendBackToStock(group.stockSlabId, group.emptyUnitIds[0]);
                          }}
                          title="Return one empty slab unit to stock"
                        >
                          <ArrowLeft className="w-3 h-3" />
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </ScrollArea>
      </CardContent>
    </Card>
  );
}
