import React, { useState, useRef, useCallback } from "react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  ChevronRight,
  ChevronDown,
  Plus,
  Package,
  Layers,
  AlertTriangle,
  Pencil,
  Trash2,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";
import { STONE_TYPES } from "@/lib/material-inventory-types";
import { calcEffectiveCost, shouldReorder } from "@/lib/material-inventory-types";
import type { StoneType } from "@/lib/material-inventory-types";
import type { Tables } from "@/types/supabase";

type MaterialBrand = Tables<"material_brands">;
type MaterialDefinition = Tables<"material_definitions">;

interface InventoryTreeViewProps {
  brands: MaterialBrand[];
  materials: MaterialDefinition[];
  onAddBrand: (stoneType: StoneType) => void;
  onAddMaterial: (brandId: string) => void;
  onEditMaterial: (material: MaterialDefinition) => void;
  onEditBrand: (brand: MaterialBrand) => void;
  onDeleteMaterial: (material: MaterialDefinition) => void;
  onDeleteBrand: (brand: MaterialBrand) => void;
  isDeleting?: boolean;
}

export function InventoryTreeView({
  brands,
  materials,
  onAddBrand,
  onAddMaterial,
  onEditMaterial,
  onEditBrand,
  onDeleteMaterial,
  onDeleteBrand,
  isDeleting = false,
}: InventoryTreeViewProps) {
  const treeRootRef = useRef<HTMLDivElement | null>(null);
  const [expandedTypes, setExpandedTypes] = useState<Set<StoneType>>(
    new Set(STONE_TYPES)
  );
  const [expandedBrands, setExpandedBrands] = useState<Set<string>>(new Set());
  const [deleteTarget, setDeleteTarget] = useState<
    { type: "brand"; brand: MaterialBrand } | { type: "material"; material: MaterialDefinition } | null
  >(null);

  const toggleType = (t: StoneType) => {
    setExpandedTypes((prev) => {
      const next = new Set(prev);
      if (next.has(t)) next.delete(t);
      else next.add(t);
      return next;
    });
  };

  const toggleBrand = (id: string) => {
    setExpandedBrands((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const brandsByType = brands.reduce(
    (acc, b) => {
      const t = b.stone_type as StoneType;
      if (!acc[t]) acc[t] = [];
      acc[t].push(b);
      return acc;
    },
    {} as Record<StoneType, MaterialBrand[]>
  );

  const materialsByBrand = materials.reduce(
    (acc, m) => {
      if (!acc[m.brand_id]) acc[m.brand_id] = [];
      acc[m.brand_id].push(m);
      return acc;
    },
    {} as Record<string, MaterialDefinition[]>
  );

  const handleDeleteConfirm = () => {
    if (!deleteTarget) return;
    if (deleteTarget.type === "brand") {
      onDeleteBrand(deleteTarget.brand);
    } else {
      onDeleteMaterial(deleteTarget.material);
    }
    setDeleteTarget(null);
  };

  const restoreFocusAfterDeleteDialog = useCallback(() => {
    requestAnimationFrame(() => {
      treeRootRef.current?.focus();
    });
  }, []);

  return (
    <div ref={treeRootRef} tabIndex={-1} className="space-y-1">
      {STONE_TYPES.map((stoneType) => {
        const typeBrands = brandsByType[stoneType] ?? [];
        const isTypeOpen = expandedTypes.has(stoneType);

        return (
          <Collapsible
            key={stoneType}
            open={isTypeOpen}
            onOpenChange={() => toggleType(stoneType)}
          >
            <div className="rounded-lg border border-border">
              <CollapsibleTrigger asChild>
                <button
                  type="button"
                  className={cn(
                    "flex w-full items-center gap-2 px-4 py-3 text-left hover:bg-muted/50 rounded-t-lg",
                    !isTypeOpen && "rounded-b-lg"
                  )}
                >
                  {isTypeOpen ? (
                    <ChevronDown className="h-4 w-4 shrink-0" />
                  ) : (
                    <ChevronRight className="h-4 w-4 shrink-0" />
                  )}
                  <Layers className="h-4 w-4 text-muted-foreground" />
                  <span className="font-semibold">{stoneType}</span>
                  <Badge variant="secondary" className="ml-auto">
                    {typeBrands.length} brand{typeBrands.length !== 1 ? "s" : ""}
                  </Badge>
                </button>
              </CollapsibleTrigger>
              <CollapsibleContent>
                <div className="border-t border-border pl-4">
                  {typeBrands.length === 0 ? (
                    <div className="flex items-center gap-2 py-3">
                      <Button
                        variant="ghost"
                        size="sm"
                        className="gap-2"
                        onClick={(e) => {
                          e.stopPropagation();
                          onAddBrand(stoneType);
                        }}
                      >
                        <Plus className="h-4 w-4" />
                        Add first brand
                      </Button>
                    </div>
                  ) : (
                    typeBrands.map((brand) => {
                      const brandMaterials = materialsByBrand[brand.id] ?? [];
                      const isBrandOpen = expandedBrands.has(brand.id);

                      return (
                        <Collapsible
                          key={brand.id}
                          open={isBrandOpen}
                          onOpenChange={() => toggleBrand(brand.id)}
                        >
                          <div className="border-l border-border ml-2">
                            <div className="flex items-center gap-2 py-2 group">
                              <button
                                type="button"
                                onClick={() => toggleBrand(brand.id)}
                                className="flex items-center gap-2 flex-1 min-w-0 text-left"
                              >
                                {isBrandOpen ? (
                                  <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
                                ) : (
                                  <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                                )}
                                <Package className="h-4 w-4 shrink-0 text-muted-foreground" />
                                <span className="font-medium truncate">
                                  {brand.name}
                                </span>
                                <Badge
                                  variant="outline"
                                  className="shrink-0 text-xs"
                                >
                                  {brandMaterials.length} material
                                  {brandMaterials.length !== 1 ? "s" : ""}
                                </Badge>
                              </button>
                              <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-8 w-8"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onAddMaterial(brand.id);
                                  }}
                                  title="Add material / slab size"
                                >
                                  <Plus className="h-4 w-4" />
                                </Button>
                                <DropdownMenu>
                                  <DropdownMenuTrigger asChild>
                                    <Button
                                      variant="ghost"
                                      size="icon"
                                      className="h-8 w-8"
                                      onClick={(e) => e.stopPropagation()}
                                    >
                                      <span className="sr-only">Actions</span>
                                      <ChevronDown className="h-4 w-4" />
                                    </Button>
                                  </DropdownMenuTrigger>
                                  <DropdownMenuContent align="end">
                                    <DropdownMenuItem
                                      onClick={() => onEditBrand(brand)}
                                    >
                                      <Pencil className="h-4 w-4 mr-2" />
                                      Edit brand
                                    </DropdownMenuItem>
                                    <DropdownMenuItem
                                      className="text-destructive focus:text-destructive"
                                      onClick={() =>
                                        setDeleteTarget({
                                          type: "brand",
                                          brand,
                                        })
                                      }
                                    >
                                      <Trash2 className="h-4 w-4 mr-2" />
                                      Delete brand
                                    </DropdownMenuItem>
                                  </DropdownMenuContent>
                                </DropdownMenu>
                              </div>
                            </div>
                            <CollapsibleContent>
                              <div className="pl-6 pb-2 space-y-1">
                                {brandMaterials.length === 0 ? (
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className="gap-2 text-muted-foreground"
                                    onClick={() => onAddMaterial(brand.id)}
                                    title="Add a material with its own slab size (dimensions)"
                                  >
                                    <Plus className="h-4 w-4" />
                                    Add material / slab size
                                  </Button>
                                ) : (
                                  brandMaterials.map((mat) => {
                                    const needsReorder = shouldReorder(mat);
                                    const effectiveCost = calcEffectiveCost(
                                      mat as Parameters<typeof calcEffectiveCost>[0]
                                    );

                                    return (
                                      <div
                                        key={mat.id}
                                        className={cn(
                                          "flex items-center justify-between gap-2 py-2 px-3 rounded-md hover:bg-muted/50 group",
                                          needsReorder &&
                                            "border-l-2 border-amber-500 pl-2"
                                        )}
                                      >
                                        <div className="flex items-center gap-2 min-w-0 flex-1 flex-wrap">
                                          {needsReorder && (
                                            <AlertTriangle
                                              className="h-4 w-4 shrink-0 text-amber-500"
                                              title="Reorder alert"
                                            />
                                          )}
                                          <span className="truncate font-medium">
                                            {mat.material_name}
                                          </span>
                                          <span className="text-xs text-muted-foreground shrink-0" title="Slab size">
                                            {mat.width_mm}×{mat.length_mm}×{mat.thickness_mm}mm
                                          </span>
                                          <Badge
                                            variant={
                                              mat.inventory_count === 0
                                                ? "destructive"
                                                : "secondary"
                                            }
                                            className="shrink-0"
                                          >
                                            {mat.inventory_count} in stock
                                          </Badge>
                                          <span className="text-sm text-muted-foreground shrink-0">
                                            ${effectiveCost.toFixed(2)}/unit
                                          </span>
                                        </div>
                                        <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                          <Button
                                            variant="ghost"
                                            size="sm"
                                            onClick={() =>
                                              onEditMaterial(mat)
                                            }
                                          >
                                            <Pencil className="h-4 w-4" />
                                          </Button>
                                          <Button
                                            variant="ghost"
                                            size="sm"
                                            className="text-destructive hover:text-destructive"
                                            onClick={() =>
                                              setDeleteTarget({
                                                type: "material",
                                                material: mat,
                                              })
                                            }
                                          >
                                            <Trash2 className="h-4 w-4" />
                                          </Button>
                                        </div>
                                      </div>
                                    );
                                  })
                                )}
                              </div>
                            </CollapsibleContent>
                          </div>
                        </Collapsible>
                      );
                    })
                  )}
                  {typeBrands.length > 0 && (
                    <div className="py-2">
                      <Button
                        variant="ghost"
                        size="sm"
                        className="gap-2 text-muted-foreground"
                        onClick={() => onAddBrand(stoneType)}
                      >
                        <Plus className="h-4 w-4" />
                        Add brand under {stoneType}
                      </Button>
                    </div>
                  )}
                </div>
              </CollapsibleContent>
            </div>
          </Collapsible>
        );
      })}

      <AlertDialog
        open={!!deleteTarget}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
      >
        <AlertDialogContent
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            restoreFocusAfterDeleteDialog();
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>Confirm delete</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteTarget?.type === "brand"
                ? `Delete brand "${deleteTarget.brand.name}"? All materials under this brand will also be deleted.`
                : `Delete material "${deleteTarget?.material.material_name}"?`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteConfirm}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={isDeleting}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
