import React from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { MoreVertical, Edit, Trash2, Copy, PackageOpen } from "lucide-react";
import type { Tables } from "@/types/supabase";
import { cn } from "@/lib/utils";

type StockSlab = Tables<"stock_slabs">;

interface SlabCardProps {
  slab: StockSlab;
  onEdit: (slab: StockSlab) => void;
  onDelete: (slab: StockSlab) => void;
  onDuplicate: (slab: StockSlab) => void;
  isSelected?: boolean;
  onSelect?: (slab: StockSlab) => void;
  /** When set, show "Return to stock" (releases all layout reservations for this slab). */
  onReturnToStock?: (slab: StockSlab) => void;
  isReturningToStock?: boolean;
}

export function SlabCard({ slab, onEdit, onDelete, onDuplicate, isSelected, onSelect, onReturnToStock, isReturningToStock }: SlabCardProps) {
  const reserved = (slab as { reserved_quantity?: number }).reserved_quantity || 0;
  const available = Math.max(0, slab.quantity - reserved);

  const getStockBadgeVariant = (qty: number) => {
    if (qty === 0) return "destructive";
    if (qty <= 2) return "secondary";
    return "default";
  };

  return (
    <Card
      className={cn(
        "group transition-all cursor-pointer",
        isSelected
          ? "ring-2 ring-green-500 border-green-500"
          : "hover:ring-1 hover:ring-orange-500/50 border-orange-500/30"
      )}
      onClick={() => onSelect?.(slab)}
    >
      <CardContent className="p-4">
        <div
          className="h-24 rounded-lg mb-3 relative overflow-hidden"
          style={{
            background: slab.primary_color
              ? slab.secondary_color
                ? `linear-gradient(135deg, ${slab.primary_color} 0%, ${slab.secondary_color} 100%)`
                : slab.primary_color
              : "hsl(var(--muted))",
          }}
        >
          <div
            className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity"
            onClick={(e) => e.stopPropagation()}
          >
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="secondary" size="icon" className="h-7 w-7">
                  <MoreVertical className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
                <DropdownMenuItem onSelect={() => onEdit(slab)}>
                  <Edit className="h-4 w-4 mr-2" />
                  Edit
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => onDuplicate(slab)}>
                  <Copy className="h-4 w-4 mr-2" />
                  Duplicate
                </DropdownMenuItem>
                {onReturnToStock && (
                  <DropdownMenuItem
                    onSelect={() => onReturnToStock(slab)}
                    disabled={isReturningToStock}
                  >
                    <PackageOpen className="h-4 w-4 mr-2" />
                    Return to stock
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem
                  onSelect={() => onDelete(slab)}
                  className="text-destructive focus:text-destructive"
                >
                  <Trash2 className="h-4 w-4 mr-2" />
                  Delete
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          <Badge variant={getStockBadgeVariant(available)} className="absolute bottom-2 right-2">
            Available {available}
          </Badge>
        </div>

        <div className="space-y-2">
          <div>
            <h3 className="font-semibold text-sm truncate">{slab.stone_name}</h3>
            <p className="text-xs text-muted-foreground">{slab.stone_type}</p>
          </div>

          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>
              {slab.width_mm} x {slab.length_mm} mm
            </span>
            <span>{slab.thickness_mm}mm thick</span>
          </div>

          <div className="flex flex-wrap gap-1">
            <Badge variant="outline" className="text-[10px]">
              Available {available}
            </Badge>
            <Badge variant="outline" className="text-[10px]">
              In Layout {reserved}
            </Badge>
            <Badge variant="outline" className="text-[10px]">
              Total {slab.quantity}
            </Badge>
          </div>

          {(slab.cost_per_unit || slab.charge_per_unit) && (
            <div className="flex items-center justify-between text-xs pt-1 border-t border-border">
              {slab.cost_per_unit && <span className="text-muted-foreground">Cost: ${slab.cost_per_unit}</span>}
              {slab.charge_per_unit && (
                <span className="text-primary font-medium">Charge: ${slab.charge_per_unit}</span>
              )}
            </div>
          )}

          {slab.location && <p className="text-xs text-muted-foreground truncate">Location: {slab.location}</p>}
        </div>
      </CardContent>
    </Card>
  );
}
