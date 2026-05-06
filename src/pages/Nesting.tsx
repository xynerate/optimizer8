import React, { useMemo, useState, useEffect, useCallback, useRef } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { AlertCircle, Lock, Unlock, Package } from "lucide-react";
import { useActiveProject } from "@/contexts/ActiveProjectContext";
import { NestingWorkspace, type SuggestedOffCutOption } from "@/components/nesting/NestingWorkspace";
import { PartFormDialog } from "@/components/nesting/PartFormDialog";
import { SelectSlabsDialog } from "@/components/nesting/SelectSlabsDialog";
import { SelectOffCutDialog } from "@/components/nesting/SelectOffCutDialog";
import { ImportPartsCsvDialog } from "@/components/nesting/ImportPartsCsvDialog";
import { PlanImageImportDialog } from "@/components/nesting/PlanImageImportDialog";
import { useParts } from "@/hooks/useParts";
import type { BulkPartRow } from "@/state/parts";
import type { CsvPartRow } from "@/lib/partsCsv";
import {
  extractPartsFromPlanImage,
  readFileAsBase64,
  type PlanExtractionResult,
} from "@/lib/planImageExtraction";
import { invokeAnalyzePlanImage } from "@/state/planImage";
import { useSlabs } from "@/hooks/useSlabs";
import {
  useProjectLayoutSlabUnits,
  useProjectParts,
  useProject,
  useProjectSettings,
  useToggleProjectLocked,
  useOffCuts,
  useMaterialBrands,
  useMaterialDefinitions,
} from "@/state";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ArcData, CircleData, LShapeData, NestingPart, NestingSlab } from "@/lib/nesting-types";
import { buildPartMaterialOptions, resolvePartMaterialOption } from "@/lib/part-materials";

type SlabSelectionMap = Map<string, number>;
type SlabOrientation = {
  originalWidth: number;
  originalHeight: number;
  rotatedToLandscape: boolean;
};
type AutoAssignedSlabMaterial = {
  materialDefinitionId: string | null;
  materialName: string;
  stoneType: string;
  thicknessMm: number;
  forcePartRotation: boolean;
};

function toLandscapeDimensions(width: number, height: number): { width: number; height: number } {
  const w = Number(width) || 0;
  const h = Number(height) || 0;
  if (w >= h) {
    return { width: w, height: h };
  }
  return { width: h, height: w };
}

function getPartFootprint(width: number, height: number, rotation: number): { width: number; height: number } {
  const normalizedRotation = ((Number(rotation) % 360) + 360) % 360;
  const swapsAxes = normalizedRotation === 90 || normalizedRotation === 270;
  if (swapsAxes) {
    return { width: height, height: width };
  }
  return { width, height };
}

function rotateLockedPositionToLandscape(
  x: number,
  y: number,
  rotation: number,
  partWidth: number,
  partHeight: number,
  slabOriginalHeight: number
): { x: number; y: number; rotation: number } {
  const footprint = getPartFootprint(partWidth, partHeight, rotation);
  const rotatedX = slabOriginalHeight - (y + footprint.height);
  const rotatedY = x;
  return {
    x: Number.isFinite(rotatedX) ? Math.max(0, rotatedX) : 0,
    y: Number.isFinite(rotatedY) ? Math.max(0, rotatedY) : 0,
    rotation: (((Number(rotation) || 0) + 90) % 360 + 360) % 360,
  };
}

function offCutToNestingSlab(oc: {
  id: string;
  stone_name: string;
  stone_type: string;
  width_mm: number;
  length_mm: number;
  primary_color: string | null;
  secondary_color: string | null;
  thickness_mm: number;
  shape_type?: string;
  shape_data?: unknown;
}): NestingSlab {
  const uniqueId = `${oc.id}::${Date.now()}`;
  const slab: NestingSlab = {
    id: `offcut:${uniqueId}`,
    stockSlabId: `offcut:${oc.id}`,
    name: oc.stone_name,
    width: Number(oc.width_mm) || 0,
    height: Number(oc.length_mm) || 0,
    stoneType: oc.stone_type || "",
    stoneName: oc.stone_name || "Off-cut",
    primaryColor: oc.primary_color ?? undefined,
    secondaryColor: oc.secondary_color ?? undefined,
    thicknessMm: oc.thickness_mm,
  };
  if (oc.shape_type === "l_shape" && oc.shape_data) {
    const sd = oc.shape_data as { mainWidth?: number; mainHeight?: number; cutoutWidth?: number; cutoutHeight?: number; cutoutPosition?: string };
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

function getOffCutSourceKeyFromLayoutSlab(slab: Pick<NestingSlab, "id" | "stockSlabId">): string | null {
  const rawKey = slab.stockSlabId || slab.id;
  if (!rawKey.startsWith("offcut:")) return null;
  const sourceId = rawKey.slice("offcut:".length).split("::")[0];
  return sourceId ? `offcut:${sourceId}` : null;
}

export default function Nesting() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const routeProjectId = searchParams.get("projectId");
  const { activeProjectId } = useActiveProject();
  const projectId = routeProjectId ?? activeProjectId;
  const initialSlabIdsParam = searchParams.get("slabs");
  const addOffCutsParam = searchParams.get("addOffCuts");

  useEffect(() => {
    if (routeProjectId || !activeProjectId) return;
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set("projectId", activeProjectId);
      return next;
    }, { replace: true });
  }, [routeProjectId, activeProjectId, setSearchParams]);

  const [parts, setParts] = useState<NestingPart[]>([]);
  const [kerfWidth, setKerfWidth] = useState(3);
  const [formOpen, setFormOpen] = useState(false);
  const [editingPart, setEditingPart] = useState<NestingPart | null>(null);
  const [selectSlabsDialogOpen, setSelectSlabsDialogOpen] = useState(false);
  const [selectOffCutDialogOpen, setSelectOffCutDialogOpen] = useState(false);
  const [importPartsCsvOpen, setImportPartsCsvOpen] = useState(false);
  const [planImageImportOpen, setPlanImageImportOpen] = useState(false);
  const [offCutSlabsInLayout, setOffCutSlabsInLayout] = useState<NestingSlab[]>([]);
  const [sessionSelectedMap, setSessionSelectedMap] = useState<SlabSelectionMap>(new Map());
  const [optimizeTrigger, setOptimizeTrigger] = useState(0);
  const [selectedLayoutSlabId, setSelectedLayoutSlabId] = useState<string | null>(null);

  const consumeSearchFlag = useCallback((key: string) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.delete(key);
      return next;
    }, { replace: true });
  }, [setSearchParams]);

  const { createPart, updatePart, bulkCreateParts } = useParts(projectId);
  const { offCuts } = useOffCuts();
  const { data: materialBrands = [] } = useMaterialBrands();
  const { data: materialDefinitions = [] } = useMaterialDefinitions();
  const addOffCutsProcessedRef = useRef(false);
  const {
    slabs: allStockSlabs,
    isLoading: stockSlabsLoading,
    reserveSlabsForLayout,
    releaseSlabsFromLayout,
    releaseLayoutSlabUnits,
  } = useSlabs();
  const { data: projectParts, isLoading: partsLoading } = useProjectParts(projectId);
  const { data: project } = useProject(projectId);
  const { data: projectSettings } = useProjectSettings(projectId);
  const toggleLockedMutation = useToggleProjectLocked();
  const isProjectLocked = projectSettings?.locked ?? false;
  const {
    data: layoutSlabUnits,
    isLoading: slabUnitsLoading,
    error: slabUnitsError,
  } = useProjectLayoutSlabUnits(projectId);

  const stockSlabOrientationMap = useMemo(() => {
    const map = new Map<string, SlabOrientation>();
    allStockSlabs.forEach((slab) => {
      const originalWidth = Number(slab.width_mm) || 0;
      const originalHeight = Number(slab.length_mm) || 0;
      map.set(slab.id, {
        originalWidth,
        originalHeight,
        rotatedToLandscape: originalWidth < originalHeight,
      });
    });
    return map;
  }, [allStockSlabs]);

  const materialOptions = useMemo(
    () => buildPartMaterialOptions(materialBrands, materialDefinitions),
    [materialBrands, materialDefinitions]
  );

  const firstLayoutUnitByStockSlabId = useMemo(() => {
    const map = new Map<string, string>();
    (layoutSlabUnits || []).forEach((unit) => {
      if (!map.has(unit.slab_id)) {
        map.set(unit.slab_id, unit.unit_id);
      }
    });
    return map;
  }, [layoutSlabUnits]);

  useEffect(() => {
    if (searchParams.get("openSlabSelector") !== "1") return;
    setSelectSlabsDialogOpen(true);
    consumeSearchFlag("openSlabSelector");
  }, [searchParams, consumeSearchFlag]);

  useEffect(() => {
    if (searchParams.get("openPartForm") !== "1") return;
    setEditingPart(null);
    setFormOpen(true);
    consumeSearchFlag("openPartForm");
  }, [searchParams, consumeSearchFlag]);

  useEffect(() => {
    if (!projectParts) return;
    const nestingParts: NestingPart[] = projectParts.map((p) => ({
      ...((
        inferredMaterial => ({
          materialDefinitionId: inferredMaterial?.id ?? (p as any).material_definition_id ?? undefined,
          stoneType: inferredMaterial?.stoneType ?? (p as any).stone_type ?? undefined,
          materialName: inferredMaterial?.materialName ?? (p as any).material_name ?? undefined,
          thicknessMm:
            inferredMaterial?.thicknessMm ??
            ((p as any).thickness_mm == null ? undefined : Number((p as any).thickness_mm)),
        })
      )(
        resolvePartMaterialOption(
          {
            materialDefinitionId: (p as any).material_definition_id ?? null,
            stoneType: (p as any).stone_type ?? null,
            materialName: (p as any).material_name ?? null,
            thicknessMm: (p as any).thickness_mm == null ? null : Number((p as any).thickness_mm),
          },
          materialOptions
        )
      )),
      id: p.id,
      name: p.name,
      width: (p as any).width_mm ?? (p as any).width ?? 0,
      height: (p as any).length_mm ?? (p as any).length ?? 0,
      shapeType: (p as any).shape_type ?? "rectangle",
      shapeData: (p as any).shape_data as any,
      cutouts: (p as any).cutout_data as any,
      edgeProfiles: (p as any).edge_profiles as any,
      allowRotation: (p as any).allow_rotation ?? true,
      isLocked: (p as any).is_locked ?? (p as any).locked ?? false,
      lockedPosition: (() => {
        const assignedStockSlabId = (p as any).assigned_slab_id as string | undefined;
        if (!assignedStockSlabId) return undefined;

        const partWidth = Number((p as any).width_mm ?? (p as any).width ?? 0);
        const partHeight = Number((p as any).length_mm ?? (p as any).length ?? 0);
        const rawX = Number((p as any).position_x ?? 0);
        const rawY = Number((p as any).position_y ?? 0);
        const rawRotation = Number((p as any).rotation_degrees ?? 0);
        const orientation = stockSlabOrientationMap.get(assignedStockSlabId);

        const normalized =
          orientation?.rotatedToLandscape
            ? rotateLockedPositionToLandscape(
                rawX,
                rawY,
                rawRotation,
                partWidth,
                partHeight,
                orientation.originalHeight
              )
            : { x: rawX, y: rawY, rotation: rawRotation };

        const mappedLayoutSlabId =
          firstLayoutUnitByStockSlabId.get(assignedStockSlabId) ?? assignedStockSlabId;

        return {
          slabId: mappedLayoutSlabId,
          x: normalized.x,
          y: normalized.y,
          rotation: normalized.rotation,
        };
      })(),
    }));
    setParts(nestingParts);
  }, [firstLayoutUnitByStockSlabId, materialOptions, projectParts, stockSlabOrientationMap]);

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

  // When arriving with addOffCuts param (from Off-Cuts page), add those off-cuts to layout
  useEffect(() => {
    if (!addOffCutsParam) {
      addOffCutsProcessedRef.current = false;
      return;
    }
    if (addOffCutsProcessedRef.current || offCuts.length === 0) return;
    const ids = addOffCutsParam.split(",").map((s) => s.trim()).filter(Boolean);
    if (ids.length === 0) return;
    addOffCutsProcessedRef.current = true;
    const toAdd = offCuts.filter((oc) => ids.includes(oc.id));
    if (toAdd.length > 0) {
      setOffCutSlabsInLayout((prev) => [
        ...prev,
        ...toAdd.map((oc) => offCutToNestingSlab(oc)),
      ]);
      toast.success(`${toAdd.length} off-cut(s) added to layout.`);
    }
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.delete("addOffCuts");
      return next;
    }, { replace: true });
  }, [addOffCutsParam, offCuts, setSearchParams]);

  // Build one layout slab entry per reserved unit, plus off-cuts added to layout.
  const nestingSlabs: NestingSlab[] = useMemo(() => {
    const output: NestingSlab[] = [];
    if (!projectId) {
      Array.from(selectedSlabMap.entries()).forEach(([slabId, qty]) => {
        const slab = allStockSlabs.find((s) => s.id === slabId);
        if (!slab) return;
        for (let i = 0; i < qty; i += 1) {
          const dimensions = toLandscapeDimensions(slab.width_mm, slab.length_mm);
          output.push({
            id: `${slab.id}::${i + 1}`,
            stockSlabId: slab.id,
            stockInstanceNumber: i + 1,
            name: `${slab.stone_name} #${i + 1}`,
            width: dimensions.width,
            height: dimensions.height,
            stoneType: slab.stone_type,
            stoneName: slab.stone_name,
            primaryColor: slab.primary_color || undefined,
            secondaryColor: slab.secondary_color || undefined,
            thicknessMm: slab.thickness_mm,
          });
        }
      });
    } else {
      (layoutSlabUnits || []).forEach((unit, index) => {
        const slab = unit.slab;
        const dimensions = toLandscapeDimensions(slab.width_mm, slab.length_mm);
        output.push({
          id: unit.unit_id,
          stockSlabId: unit.slab_id,
          stockInstanceNumber: index + 1,
          name: `${slab.stone_name} #${index + 1}`,
          width: dimensions.width,
          height: dimensions.height,
          stoneType: slab.stone_type,
          stoneName: slab.stone_name,
          primaryColor: slab.primary_color || undefined,
          secondaryColor: slab.secondary_color || undefined,
          thicknessMm: slab.thickness_mm,
        });
      });
    }
    return [...output, ...offCutSlabsInLayout];
  }, [allStockSlabs, layoutSlabUnits, projectId, selectedSlabMap, offCutSlabsInLayout]);

  const autoAssignedSlabMaterial = useMemo<AutoAssignedSlabMaterial | null>(() => {
    const candidates = nestingSlabs
      .map((slab) => {
        const materialName = slab.stoneName?.trim() ?? "";
        const stoneType = slab.stoneType?.trim() ?? "";
        const thicknessMm = slab.thicknessMm == null ? null : Number(slab.thicknessMm);
        if (!materialName || !stoneType || thicknessMm == null || !Number.isFinite(thicknessMm)) {
          return null;
        }
        const matchingOption = resolvePartMaterialOption(
          {
            stoneType,
            materialName,
            thicknessMm,
          },
          materialOptions
        );
        return {
          materialDefinitionId: matchingOption?.id ?? null,
          materialName,
          stoneType,
          thicknessMm,
          forcePartRotation: Boolean(matchingOption?.forcePartRotation),
        } satisfies AutoAssignedSlabMaterial;
      })
      .filter((option): option is AutoAssignedSlabMaterial => option != null);

    if (candidates.length === 0) return null;
    const uniqueSignatures = new Set(
      candidates.map((option) => `${option.stoneType}|${option.materialName}|${option.thicknessMm}`)
    );
    if (uniqueSignatures.size !== 1) return null;
    return candidates[0];
  }, [materialOptions, nestingSlabs]);

  const selectedSlabMaterial = useMemo<AutoAssignedSlabMaterial | null>(() => {
    if (!selectedLayoutSlabId) return null;
    const selectedSlab = nestingSlabs.find((slab) => slab.id === selectedLayoutSlabId);
    if (!selectedSlab) return null;

    const materialName = selectedSlab.stoneName?.trim() ?? "";
    const stoneType = selectedSlab.stoneType?.trim() ?? "";
    const thicknessMm = selectedSlab.thicknessMm == null ? null : Number(selectedSlab.thicknessMm);
    if (!materialName || !stoneType || thicknessMm == null || !Number.isFinite(thicknessMm)) {
      return null;
    }

    const matchingOption = resolvePartMaterialOption(
      {
        stoneType,
        materialName,
        thicknessMm,
      },
      materialOptions
    );

    return {
      materialDefinitionId: matchingOption?.id ?? null,
      materialName,
      stoneType,
      thicknessMm,
      forcePartRotation: Boolean(matchingOption?.forcePartRotation),
    };
  }, [materialOptions, nestingSlabs, selectedLayoutSlabId]);

  const effectiveDefaultSlabMaterial = selectedSlabMaterial ?? autoAssignedSlabMaterial;
  const optimizationReportingContext = useMemo(() => ({
    projectId,
    clientId: project?.client_id ?? null,
    projectName: project?.name ?? null,
    clientName: project?.client_name ?? null,
    triggerType: "manual_optimize",
  }), [project?.client_id, project?.client_name, project?.name, projectId]);

  useEffect(() => {
    if (!selectedLayoutSlabId) return;
    const selectedSlabStillExists = nestingSlabs.some((slab) => slab.id === selectedLayoutSlabId);
    if (!selectedSlabStillExists) {
      setSelectedLayoutSlabId(null);
    }
  }, [nestingSlabs, selectedLayoutSlabId]);

  const handleSelectedSlabChange = useCallback((slabId: string | null) => {
    setSelectedLayoutSlabId((current) => (current === slabId ? current : slabId));
  }, []);

  useEffect(() => {
    if (searchParams.get("autoOptimize") !== "1") return;

    if (nestingSlabs.length === 0) {
      setSelectSlabsDialogOpen(true);
      toast.info("Add slabs to layout first, then run optimization.");
    } else {
      setOptimizeTrigger((prev) => prev + 1);
    }

    consumeSearchFlag("autoOptimize");
  }, [searchParams, nestingSlabs.length, consumeSearchFlag]);

  const offCutUsageBySourceKey = useMemo(() => {
    const counts = new Map<string, number>();
    offCutSlabsInLayout.forEach((slab) => {
      const key = getOffCutSourceKeyFromLayoutSlab(slab);
      if (!key) return;
      counts.set(key, (counts.get(key) || 0) + 1);
    });
    return counts;
  }, [offCutSlabsInLayout]);

  const suggestedOffCuts = useMemo<SuggestedOffCutOption[]>(() => {
    return offCuts
      .map((offCut) => {
        const sourceKey = `offcut:${offCut.id}`;
        const usedInLayout = offCutUsageBySourceKey.get(sourceKey) || 0;
        const availableQuantity = Math.max(0, (offCut.quantity || 0) - usedInLayout);
        if (availableQuantity <= 0) return null;

        return {
          offCutId: offCut.id,
          stoneName: offCut.stone_name || "Off-cut",
          stoneType: offCut.stone_type || "",
          width: Number(offCut.width_mm) || 0,
          height: Number(offCut.length_mm) || 0,
          thicknessMm: offCut.thickness_mm,
          primaryColor: offCut.primary_color ?? undefined,
          secondaryColor: offCut.secondary_color ?? undefined,
          availableQuantity,
        } satisfies SuggestedOffCutOption;
      })
      .filter((value): value is SuggestedOffCutOption => value != null)
      .sort((a, b) => {
        if (b.availableQuantity !== a.availableQuantity) return b.availableQuantity - a.availableQuantity;
        return (b.width * b.height) - (a.width * a.height);
      });
  }, [offCutUsageBySourceKey, offCuts]);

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

  const handleAddOffCutToLayout = (slab: NestingSlab) => {
    setOffCutSlabsInLayout((prev) => [...prev, slab]);
    toast.success("Off-cut added to layout.");
  };

  const handleRemoveOffCutFromLayout = (slabId: string) => {
    setOffCutSlabsInLayout((prev) => prev.filter((s) => s.id !== slabId));
    toast.info("Off-cut removed from layout.");
  };

  const resolvePartMaterial = useCallback((part: {
    material_definition_id?: string | null;
    stone_type?: string | null;
    material_name?: string | null;
    thickness_mm?: number | null;
  }) => resolvePartMaterialOption({
    materialDefinitionId: part.material_definition_id,
    stoneType: part.stone_type,
    materialName: part.material_name,
    thicknessMm: part.thickness_mm,
  }, materialOptions), [materialOptions]);

  const handleEditPart = useCallback((partId: string) => {
    const part = parts.find((item) => item.id === partId);
    if (!part) return;
    setEditingPart(part);
    setFormOpen(true);
  }, [parts]);

  const handleUseSuggestedOffCut = useCallback(async (offCutId: string) => {
    const offCut = offCuts.find((item) => item.id === offCutId);
    if (!offCut) {
      toast.error("That off-cut is no longer available.");
      return;
    }
    setOffCutSlabsInLayout((prev) => [...prev, offCutToNestingSlab(offCut)]);
    toast.success("Off-cut added to layout. Re-running optimizer.");
  }, [offCuts]);

  const handleAddPart = () => {
    setEditingPart(null);
    setFormOpen(true);
  };

  const getSuggestedOffCutsForPartIds = useCallback((partIds: string[]) => {
    const candidateParts = parts.filter((item) => partIds.includes(item.id));
    return suggestedOffCuts.filter((option) =>
      candidateParts.some((part) => {
        if (!part.materialName || !part.stoneType || part.thicknessMm == null) return false;
        const matchesMaterial =
          option.stoneName === part.materialName &&
          option.stoneType === part.stoneType &&
          option.thicknessMm === part.thicknessMm;
        if (!matchesMaterial) return false;

        const fitsNormally = part.width <= option.width && part.height <= option.height;
        const fitsRotated = part.allowRotation && part.height <= option.width && part.width <= option.height;
        return fitsNormally || fitsRotated;
      })
    );
  }, [parts, suggestedOffCuts]);

  const handleImportPartsCsv = async (
    parts: CsvPartRow[],
    onProgress?: (p: { percent: number; completed: number; total: number; estimatedSecondsRemaining: number }) => void
  ) => {
    const rows: BulkPartRow[] = parts.map((p, index) => {
      const material = resolvePartMaterial(p);
      const hasMaterialInput = Boolean(
        p.material_definition_id ||
        p.material_name ||
        p.stone_type ||
        p.thickness_mm != null
      );
      if (hasMaterialInput && !material) {
        const message = `Imported part row ${index + 1} references a material that does not exist in Material Inventory.`;
        toast.error(message);
        throw new Error(message);
      }
      return {
        name: p.name,
        width_mm: p.width_mm,
        length_mm: p.length_mm,
        quantity: p.quantity,
        shape_type: p.shape_type,
        shape_data: p.shapeData ?? null,
        allow_rotation: p.allow_rotation || Boolean(material?.forcePartRotation),
        notes: p.notes ?? null,
        material_definition_id:
          material?.id ??
          effectiveDefaultSlabMaterial?.materialDefinitionId ??
          p.material_definition_id ??
          null,
        material_name:
          material?.materialName ??
          effectiveDefaultSlabMaterial?.materialName ??
          p.material_name ??
          null,
        stone_type:
          material?.stoneType ??
          effectiveDefaultSlabMaterial?.stoneType ??
          p.stone_type ??
          null,
        thickness_mm:
          material?.thicknessMm ??
          effectiveDefaultSlabMaterial?.thicknessMm ??
          p.thickness_mm ??
          null,
      };
    });
    if (projectId) {
      await bulkCreateParts.mutateAsync({ rows, onProgress });
      // Parts refetch via query invalidation in bulkCreateParts onSuccess
    } else {
      // Local session: build all parts at once (no DB, instant)
      const allNew: NestingPart[] = [];
      for (const p of rows) {
        const qty = Math.max(1, Math.floor(p.quantity));
        for (let i = 0; i < qty; i++) {
          allNew.push({
            id: `temp-${Date.now()}-${Math.random()}-${i}`,
            name: p.name,
            width: p.width_mm,
            height: p.length_mm,
            shapeType: p.shape_type,
            shapeData: p.shape_data as any,
            allowRotation: p.allow_rotation,
            isLocked: false,
            materialDefinitionId: p.material_definition_id ?? undefined,
            stoneType: p.stone_type ?? undefined,
            materialName: p.material_name ?? undefined,
            thicknessMm: p.thickness_mm ?? undefined,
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

      const selectedMaterial = resolvePartMaterial({
        material_definition_id:
          data.material_definition_id && data.material_definition_id !== "__unassigned_material__"
            ? data.material_definition_id
            : null,
      });
      const effectiveMaterial = selectedMaterial ?? effectiveDefaultSlabMaterial;

      const payload = {
        name: data.name,
        quantity: data.qty,
        width_mm: width,
        length_mm: height,
        shape_type: data.shape_type,
        shape_data: shapeData || null,
        allow_rotation: data.allow_rotation || Boolean(effectiveMaterial?.forcePartRotation),
        notes: data.notes || null,
        material_definition_id:
          selectedMaterial?.id ??
          effectiveDefaultSlabMaterial?.materialDefinitionId ??
          null,
        material_name: effectiveMaterial?.materialName ?? null,
        stone_type: effectiveMaterial?.stoneType ?? null,
        thickness_mm: effectiveMaterial?.thicknessMm ?? null,
      };

      if (editingPart) {
        if (projectId) {
          await updatePart.mutateAsync({
            id: editingPart.id,
            name: payload.name,
            width_mm: payload.width_mm,
            length_mm: payload.length_mm,
            shape_type: payload.shape_type,
            shape_data: payload.shape_data,
            allow_rotation: payload.allow_rotation,
            notes: payload.notes,
            material_definition_id: payload.material_definition_id,
            material_name: payload.material_name,
            stone_type: payload.stone_type,
            thickness_mm: payload.thickness_mm,
          });
        }

        setParts((prev) =>
          prev.map((part) =>
            part.id === editingPart.id
              ? {
                  ...part,
                  name: payload.name,
                  width: payload.width_mm,
                  height: payload.length_mm,
                  shapeType: payload.shape_type,
                  shapeData: (payload.shape_data as any) ?? undefined,
                  allowRotation: payload.allow_rotation,
                  materialDefinitionId: payload.material_definition_id ?? undefined,
                  materialName: payload.material_name ?? undefined,
                  stoneType: payload.stone_type ?? undefined,
                  thicknessMm: payload.thickness_mm ?? undefined,
                }
              : part
          )
        );
      } else {
        const newPart = await createPart.mutateAsync(payload);
        setParts((prev) => [...prev, ...newPart]);
      }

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

  const unassignedMaterialParts = parts.filter(
    (part) => !part.materialName || !part.stoneType || part.thicknessMm == null
  );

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

      {unassignedMaterialParts.length > 0 && (
        <Alert>
          <AlertCircle className="h-4 w-4" />
          <AlertTitle>Material assignment required</AlertTitle>
          <AlertDescription>
            {unassignedMaterialParts.length} part(s) do not have an assigned material. They can be edited in the parts list, and the optimizer will leave them unplaced until a compatible material is assigned.
          </AlertDescription>
        </Alert>
      )}

      <NestingWorkspace
        parts={parts}
        slabs={nestingSlabs}
        kerfWidth={kerfWidth}
        reportingContext={optimizationReportingContext}
        isLocked={isProjectLocked}
        onPartsChange={handlePartsChange}
        onKerfWidthChange={setKerfWidth}
        onAddPart={handleAddPart}
        onImportPartsCsv={() => setImportPartsCsvOpen(true)}
        onImportFromPlan={() => setPlanImageImportOpen(true)}
        onAddSlabs={() => setSelectSlabsDialogOpen(true)}
        onAddOffCut={() => setSelectOffCutDialogOpen(true)}
        onSelectedSlabChange={handleSelectedSlabChange}
        onSendBackToStock={handleSendBackToStock}
        onRemoveOffCutFromLayout={handleRemoveOffCutFromLayout}
        onEditPart={handleEditPart}
        optimizeTrigger={optimizeTrigger}
        onOptimizeTriggerChange={setOptimizeTrigger}
        getSuggestedOffCutsForPartIds={getSuggestedOffCutsForPartIds}
        onUseSuggestedOffCut={handleUseSuggestedOffCut}
      />

      <ImportPartsCsvDialog
        open={importPartsCsvOpen}
        onOpenChange={setImportPartsCsvOpen}
        onImport={handleImportPartsCsv}
        isImporting={bulkCreateParts.isPending || createPart.isPending}
        materialOptions={materialOptions}
        defaultMaterialId={effectiveDefaultSlabMaterial?.materialDefinitionId ?? null}
      />

      <PlanImageImportDialog
        open={planImageImportOpen}
        onOpenChange={setPlanImageImportOpen}
        onImport={handleImportPartsCsv}
        isImporting={bulkCreateParts.isPending || createPart.isPending}
        materialOptions={materialOptions}
        defaultMaterialId={effectiveDefaultSlabMaterial?.materialDefinitionId ?? null}
        onOpenCsvImport={() => setImportPartsCsvOpen(true)}
        onExtract={async (file, options) => {
          const url = import.meta.env.VITE_SUPABASE_URL;
          if (!url || typeof url !== "string" || url.length === 0) {
            console.warn("Plan image extraction: VITE_SUPABASE_URL not set.");
            return {
              parts: [],
              message:
                "Set VITE_SUPABASE_URL in your .env (and restart the app) and deploy the analyze-plan-image Edge Function to enable OCR. Add parts manually below until then.",
            };
          }
          try {
            console.info("Plan image extraction: invoking edge function", {
              fileName: file.name,
              fileType: file.type,
              fileSize: file.size,
              scaleMmPerUnit: options?.scaleMmPerUnit ?? null,
              supabaseUrl: url,
            });
            const imageBase64 = await readFileAsBase64(file);
            const result = await invokeAnalyzePlanImage({
              imageBase64,
              scaleMmPerUnit: options?.scaleMmPerUnit,
              projectId: projectId ?? undefined,
            });
            console.info("Plan image extraction: edge function response received", {
              partsCount: Array.isArray(result.parts) ? result.parts.length : null,
              message: result.message ?? null,
              drawingId: result.drawingId ?? null,
            });
            if (Array.isArray(result.parts)) {
              return {
                parts: result.parts,
                message: result.message,
                drawingId: result.drawingId,
              };
            }
            if (result.message) {
              return { parts: [], message: result.message };
            }
            return {
              parts: [],
              message:
                "Server extraction failed or returned no parts. Check that analyze-plan-image is deployed and GOOGLE_VISION_API_KEY is set in Edge Function secrets. Add parts manually below.",
            };
          } catch (e) {
            console.warn("Plan image extraction (Edge Function) failed:", e);
            return {
              parts: [],
              message:
                "Could not reach the Edge Function (network or function not deployed). Add parts manually below. Check the browser console for details.",
            };
          }
        }}
      />

      <PartFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        part={editingPart}
        materialOptions={materialOptions}
        defaultMaterialDefinitionId={effectiveDefaultSlabMaterial?.materialDefinitionId ?? null}
        onSubmit={handleFormSubmit}
        isSubmitting={createPart.isPending || updatePart.isPending}
      />

      <SelectSlabsDialog
        open={selectSlabsDialogOpen}
        onOpenChange={setSelectSlabsDialogOpen}
        selectedQuantities={selectedQuantitiesRecord}
        onConfirmQuantities={handleConfirmSlabCart}
      />

      <SelectOffCutDialog
        open={selectOffCutDialogOpen}
        onOpenChange={setSelectOffCutDialogOpen}
        onSelect={handleAddOffCutToLayout}
      />
    </div>
  );
}
