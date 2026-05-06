import React, { useMemo, useState, useEffect, useCallback } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { AlertCircle, Lock, Unlock, Package } from "lucide-react";
import { NestingWorkspace } from "@/components/nesting/NestingWorkspace";
import { PartFormDialog } from "@/components/nesting/PartFormDialog";
import { SelectSlabsDialog } from "@/components/nesting/SelectSlabsDialog";
import { ImportPartsCsvDialog } from "@/components/nesting/ImportPartsCsvDialog";
import { useParts } from "@/hooks/useParts";
import type { BulkPartRow } from "@/state/parts";
import type { CsvPartRow } from "@/lib/partsCsv";
import { useSlabs } from "@/hooks/useSlabs";
import {
  useProjectLayoutSlabUnits,
  useProjectParts,
  useProjectSettings,
  useToggleProjectLocked,
} from "@/state";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { NestingResult } from "@/lib/nesting-types";
import { ArcData, CircleData, LShapeData, NestingPart, NestingSlab } from "@/lib/nesting-types";

type SlabSelectionMap = Map<string, number>;

export default function Nesting() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const projectId = searchParams.get("projectId");
  const initialSlabIdsParam = searchParams.get("slabs");

  const [parts, setParts] = useState<NestingPart[]>([]);
  const [kerfWidth, setKerfWidth] = useState(3);
  const [formOpen, setFormOpen] = useState(false);
  const [editingPart, setEditingPart] = useState<NestingPart | null>(null);
  const [selectSlabsDialogOpen, setSelectSlabsDialogOpen] = useState(false);
  const [importPartsCsvOpen, setImportPartsCsvOpen] = useState(false);
  const [sessionSelectedMap, setSessionSelectedMap] = useState<SlabSelectionMap>(new Map());
  const [optimizeTrigger, setOptimizeTrigger] = useState(0);

  const { createPart, bulkCreateParts } = useParts(projectId);
  const {
    slabs: allStockSlabs,
    isLoading: stockSlabsLoading,
    reserveSlabsForLayout,
    releaseSlabsFromLayout,
    releaseLayoutSlabUnits,
  } = useSlabs();
  const { data: projectParts, isLoading: partsLoading } = useProjectParts(projectId);
  const { data: projectSettings } = useProjectSettings(projectId);
  const toggleLockedMutation = useToggleProjectLocked();
  const isProjectLocked = projectSettings?.locked ?? false;
  const {
    data: layoutSlabUnits,
    isLoading: slabUnitsLoading,
    error: slabUnitsError,
  } = useProjectLayoutSlabUnits(projectId);

  useEffect(() => {
    if (!projectParts) return;
    const nestingParts: NestingPart[] = projectParts.map((p) => ({
      id: p.id,
      name: p.name,
      width: p.width_mm,
      height: p.length_mm,
      shapeType: p.shape_type,
      shapeData: p.shape_data as any,
      cutouts: p.cutout_data as any,
      edgeProfiles: p.edge_profiles as any,
      allowRotation: p.allow_rotation,
      isLocked: p.is_locked,
      lockedPosition: p.assigned_slab_id
        ? {
            slabId: p.assigned_slab_id,
            x: p.position_x ?? 0,
            y: p.position_y ?? 0,
            rotation: p.rotation_degrees ?? 0,
          }
        : undefined,
    }));
    setParts(nestingParts);
  }, [projectParts]);

  useEffect(() => {
    if (projectSettings?.kerf_width_mm) {
      setKerfWidth(projectSettings.kerf_width_mm);
    }
  }, [projectSettings]);

  const selectedSlabMap: SlabSelectionMap = useMemo(() => {
    if (!projectId) return sessionSelectedMap;
    const map = new Map<string, number>();
    (layoutSlabUnits || []).forEach((unit) => {
      map.set(unit.slab_id, (map.get(unit.slab_id) || 0) + 1);
    });
    return map;
  }, [layoutSlabUnits, projectId, sessionSelectedMap]);

  useEffect(() => {
    if (projectId || !initialSlabIdsParam || allStockSlabs.length === 0) return;
    const ids = initialSlabIdsParam
      .split(",")
      .map((id) => id.trim())
      .filter(Boolean);
    if (ids.length === 0) return;

    const nextMap = new Map<string, number>();
    ids.forEach((id) => {
      const slab = allStockSlabs.find((s) => s.id === id);
      if (!slab) return;
      const reserved = (slab as { reserved_quantity?: number }).reserved_quantity || 0;
      const available = Math.max(0, slab.quantity - reserved);
      if (available > 0) {
        nextMap.set(id, Math.max(1, Math.min(available, (nextMap.get(id) || 0) + 1)));
      }
    });
    if (nextMap.size > 0) {
      setSessionSelectedMap(nextMap);
    }
  }, [allStockSlabs, initialSlabIdsParam, projectId]);

  const selectedQuantitiesRecord = useMemo(() => {
    return Array.from(selectedSlabMap.entries()).reduce<Record<string, number>>((acc, [id, qty]) => {
      if (qty > 0) acc[id] = qty;
      return acc;
    }, {});
  }, [selectedSlabMap]);

  // Build one layout slab entry per reserved unit.
  const nestingSlabs: NestingSlab[] = useMemo(() => {
    if (!projectId) {
      const output: NestingSlab[] = [];
      Array.from(selectedSlabMap.entries()).forEach(([slabId, qty]) => {
        const slab = allStockSlabs.find((s) => s.id === slabId);
        if (!slab) return;
        for (let i = 0; i < qty; i += 1) {
          output.push({
            id: `${slab.id}::${i + 1}`,
            stockSlabId: slab.id,
            stockInstanceNumber: i + 1,
            name: `${slab.stone_name} #${i + 1}`,
            width: slab.width_mm,
            height: slab.length_mm,
            stoneType: slab.stone_type,
            stoneName: slab.stone_name,
            primaryColor: slab.primary_color || undefined,
            secondaryColor: slab.secondary_color || undefined,
          });
        }
      });
      return output;
    }

    const output: NestingSlab[] = [];
    (layoutSlabUnits || []).forEach((unit, index) => {
      const slab = unit.slab;
      output.push({
        id: unit.unit_id,
        stockSlabId: unit.slab_id,
        stockInstanceNumber: index + 1,
        name: `${slab.stone_name} #${index + 1}`,
        width: slab.width_mm,
        height: slab.length_mm,
        stoneType: slab.stone_type,
        stoneName: slab.stone_name,
        primaryColor: slab.primary_color || undefined,
        secondaryColor: slab.secondary_color || undefined,
      });
    });
    return output;
  }, [allStockSlabs, layoutSlabUnits, projectId, selectedSlabMap]);

  const handleConfirmSlabCart = async (nextQuantities: Record<string, number>) => {
    const reserveItems: Array<{ slab_id: string; qty: number }> = [];
    const releaseItems: Array<{ slab_id: string; qty: number }> = [];

    const allIds = new Set<string>([
      ...Object.keys(nextQuantities),
      ...Array.from(selectedSlabMap.keys()),
    ]);

    allIds.forEach((slabId) => {
      const currentQty = selectedSlabMap.get(slabId) || 0;
      const nextQty = nextQuantities[slabId] || 0;
      const delta = nextQty - currentQty;
      if (delta > 0) reserveItems.push({ slab_id: slabId, qty: delta });
      if (delta < 0) releaseItems.push({ slab_id: slabId, qty: Math.abs(delta) });
    });

    if (reserveItems.length === 0 && releaseItems.length === 0) return;

    try {
      if (projectId) {
        if (reserveItems.length > 0) {
          await reserveSlabsForLayout.mutateAsync({ projectId, items: reserveItems });
        }
        if (releaseItems.length > 0) {
          await releaseSlabsFromLayout.mutateAsync({ projectId, items: releaseItems });
        }
      } else {
        const nextMap = new Map<string, number>();
        Object.entries(nextQuantities).forEach(([slabId, qty]) => {
          if (qty > 0) nextMap.set(slabId, qty);
        });
        setSessionSelectedMap(nextMap);
      }

      const total = Object.values(nextQuantities).reduce((sum, qty) => sum + qty, 0);
      toast.success(`${total} slab(s) added to this layout.`);
    } catch (error) {
      console.error("Failed to update slab cart:", error);
      toast.error("Failed to update slab reservations");
      throw error;
    }
  };

  // Return one empty unit from a grouped slab reservation.
  const handleSendBackToStock = async (stockSlabId: string, unitId?: string) => {
    const reservedQty = selectedSlabMap.get(stockSlabId) || 0;
    if (reservedQty <= 0) {
      toast.error("No slabs in this layout to return.");
      return;
    }

    try {
      if (projectId) {
        if (!unitId) {
          toast.error("No empty slab unit was identified to return.");
          return;
        }
        await releaseLayoutSlabUnits.mutateAsync({ projectId, unitIds: [unitId] });
      } else {
        setSessionSelectedMap((prev) => {
          const next = new Map(prev);
          const current = next.get(stockSlabId) || 0;
          if (current <= 1) next.delete(stockSlabId);
          else next.set(stockSlabId, current - 1);
          return next;
        });
      }
      toast.success("One slab unit returned to stock");
    } catch (error) {
      console.error("Failed to return slab unit:", error);
      toast.error("Failed to return slab to stock");
    }
  };

  const handlePartsChange = (updatedParts: NestingPart[]) => {
    setParts(updatedParts);
  };

  /** Add one slab from stock when optimization leaves unplaced parts; return true if a slab was added so optimizer re-runs. Only runs when there is more than one slab in stock. */
  const handleRequestAddSlabsForUnplaced = useCallback(
    async (result: NestingResult): Promise<boolean> => {
      if (!result?.unplacedParts?.length) return false;
      if (nestingSlabs.length === 0) return false;
      const totalInStock = allStockSlabs.reduce((sum, s) => sum + (s.quantity ?? 0), 0);
      if (totalInStock <= 1) return false;

      type SlabWithMeta = { id: string; quantity: number; reserved_quantity: number };
      const inLayout = (id: string) => selectedSlabMap.get(id) || 0;
      const available = (s: SlabWithMeta) => Math.max(0, s.quantity - (s.reserved_quantity ?? 0));
      const canAddMore = (s: SlabWithMeta) => available(s) > inLayout(s.id);

      const candidate = allStockSlabs.find(
        (s) => canAddMore(s as SlabWithMeta)
      ) as SlabWithMeta | undefined;
      if (!candidate) return false;

      const slabId = candidate.id;
      const nextQuantities = { ...selectedQuantitiesRecord, [slabId]: inLayout(slabId) + 1 };
      try {
        await handleConfirmSlabCart(nextQuantities);
        toast.success("Added 1 slab from stock; re-running optimizer.");
        setOptimizeTrigger((t) => t + 1);
        return true;
      } catch {
        return false;
      }
    },
    [
      nestingSlabs.length,
      selectedSlabMap,
      selectedQuantitiesRecord,
      allStockSlabs,
      handleConfirmSlabCart,
    ]
  );

  const handleAddPart = () => {
    setEditingPart(null);
    setFormOpen(true);
  };

  const handleImportPartsCsv = async (
    parts: CsvPartRow[],
    onProgress?: (p: { percent: number; completed: number; total: number; estimatedSecondsRemaining: number }) => void
  ) => {
    const rows: BulkPartRow[] = parts.map((p) => ({
      name: p.name,
      width_mm: p.width_mm,
      length_mm: p.length_mm,
      quantity: p.quantity,
      shape_type: p.shape_type,
      allow_rotation: p.allow_rotation,
      notes: p.notes ?? null,
    }));
    if (projectId) {
      await bulkCreateParts.mutateAsync({ rows, onProgress });
      // Parts refetch via query invalidation in bulkCreateParts onSuccess
    } else {
      // Local session: build all parts at once (no DB, instant)
      const allNew: NestingPart[] = [];
      for (const p of parts) {
        const qty = Math.max(1, Math.floor(p.quantity));
        for (let i = 0; i < qty; i++) {
          allNew.push({
            id: `temp-${Date.now()}-${Math.random()}-${i}`,
            name: p.name,
            width: p.width_mm,
            height: p.length_mm,
            shapeType: p.shape_type,
            shapeData: p.shapeData,
            allowRotation: p.allow_rotation,
            isLocked: false,
          });
        }
      }
      setParts((prev) => [...allNew, ...prev]);
      onProgress?.({ percent: 100, completed: allNew.length, total: allNew.length, estimatedSecondsRemaining: 0 });
    }
  };

  const handleFormSubmit = async (data: any) => {
    try {
      let shapeData: LShapeData | CircleData | ArcData | undefined;

      if (data.shape_type === "l_shape") {
        shapeData = {
          mainWidth: data.l_shape_main_width!,
          mainHeight: data.l_shape_main_height!,
          cutoutWidth: data.l_shape_cutout_width!,
          cutoutHeight: data.l_shape_cutout_height!,
          cutoutPosition: data.l_shape_cutout_position!,
        };
      } else if (data.shape_type === "circle") {
        shapeData = { radius: data.circle_radius! };
      } else if (data.shape_type === "arc") {
        shapeData = {
          radius: data.arc_radius!,
          startAngle: data.arc_start_angle!,
          endAngle: data.arc_end_angle!,
        };
      }

      let width = data.width_mm;
      let height = data.length_mm;

      if (data.shape_type === "circle" && shapeData) {
        const circleData = shapeData as CircleData;
        width = height = circleData.radius * 2;
      } else if (data.shape_type === "arc" && shapeData) {
        const arcData = shapeData as ArcData;
        width = height = arcData.radius * 2;
      } else if (data.shape_type === "l_shape" && shapeData) {
        const lData = shapeData as LShapeData;
        width = Math.max(lData.mainWidth, lData.cutoutWidth);
        height = Math.max(lData.mainHeight, lData.cutoutHeight);
      }

      const newPart = await createPart.mutateAsync({
        name: data.name,
        quantity: data.qty,
        width_mm: width,
        length_mm: height,
        shape_type: data.shape_type,
        shape_data: shapeData || null,
        allow_rotation: data.allow_rotation,
        notes: data.notes || null,
      });

      setParts((prev) => [...prev, ...newPart]);
      setFormOpen(false);
      setEditingPart(null);
    } catch (error) {
      console.error("Failed to add part:", error);
    }
  };

  if (partsLoading || slabUnitsLoading || stockSlabsLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-8 w-48" />
        <div className="grid grid-cols-4 gap-6">
          <Skeleton className="h-[600px]" />
          <Skeleton className="h-[600px] col-span-2" />
          <Skeleton className="h-[600px]" />
        </div>
      </div>
    );
  }

  if (projectId && slabUnitsError) {
    return (
      <Alert variant="destructive">
        <AlertCircle className="h-4 w-4" />
        <AlertTitle>Error</AlertTitle>
        <AlertDescription>Failed to load layout slab units.</AlertDescription>
      </Alert>
    );
  }

  if (nestingSlabs.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] text-center">
        <Package className="w-16 h-16 text-muted-foreground/50 mb-4" />
        <h2 className="text-xl font-semibold mb-2">No slabs in this layout</h2>
        <p className="text-muted-foreground mb-4">
          Add slabs from stock to this layout to place parts and run the optimizer.
        </p>
        <div className="flex gap-2">
          <Button onClick={() => setSelectSlabsDialogOpen(true)}>Add slabs to layout</Button>
          <Button variant="outline" onClick={() => navigate("/inventory")}>
            Go to Inventory
          </Button>
        </div>
        <SelectSlabsDialog
          open={selectSlabsDialogOpen}
          onOpenChange={setSelectSlabsDialogOpen}
          selectedQuantities={selectedQuantitiesRecord}
          onConfirmQuantities={handleConfirmSlabCart}
        />
      </div>
    );
  }

  const handleToggleLocked = async () => {
    if (!projectId) return;
    const next = !isProjectLocked;
    try {
      await toggleLockedMutation.mutateAsync({ projectId, locked: next });
      toast.success(next ? "Project locked. Layout is frozen." : "Project unlocked.");
    } catch {
      toast.error("Failed to toggle project lock.");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Nesting Optimizer</h1>
          <p className="text-muted-foreground">
            {isProjectLocked
              ? "Project is locked. Unlock to make changes."
              : "Optimize part placement on slabs in this layout."}
          </p>
        </div>
        {projectId && (
          <Button
            variant={isProjectLocked ? "default" : "outline"}
            onClick={handleToggleLocked}
            disabled={toggleLockedMutation.isPending}
            className="gap-2"
          >
            {isProjectLocked ? (
              <>
                <Lock className="w-4 h-4" />
                Unlock Project
              </>
            ) : (
              <>
                <Unlock className="w-4 h-4" />
                Lock Project
              </>
            )}
          </Button>
        )}
      </div>

      <NestingWorkspace
        parts={parts}
        slabs={nestingSlabs}
        kerfWidth={kerfWidth}
        isLocked={isProjectLocked}
        onPartsChange={handlePartsChange}
        onKerfWidthChange={setKerfWidth}
        onAddPart={handleAddPart}
        onImportPartsCsv={() => setImportPartsCsvOpen(true)}
        onAddSlabs={() => setSelectSlabsDialogOpen(true)}
        onSendBackToStock={handleSendBackToStock}
        optimizeTrigger={optimizeTrigger}
        onOptimizeTriggerChange={setOptimizeTrigger}
        onRequestAddSlabsForUnplaced={handleRequestAddSlabsForUnplaced}
      />

      <ImportPartsCsvDialog
        open={importPartsCsvOpen}
        onOpenChange={setImportPartsCsvOpen}
        onImport={handleImportPartsCsv}
        isImporting={bulkCreateParts.isPending || createPart.isPending}
      />

      <PartFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        part={editingPart}
        onSubmit={handleFormSubmit}
        isSubmitting={createPart.isPending}
      />

      <SelectSlabsDialog
        open={selectSlabsDialogOpen}
        onOpenChange={setSelectSlabsDialogOpen}
        selectedQuantities={selectedQuantitiesRecord}
        onConfirmQuantities={handleConfirmSlabCart}
      />
    </div>
  );
}
