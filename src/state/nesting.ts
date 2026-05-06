import { useCallback, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { NestingAlgorithm, NestingPart, NestingResult, NestingSlab, PlacedPart } from "@/lib/nesting-types";
import { optimizeLocally } from "./nesting-local-optimizer";
import { useRecordOptimizationRun } from "./reports";

interface UseNestingOptimizationOptions {
  kerfWidth: number;
  algorithm?: NestingAlgorithm;
  reportingContext?: {
    projectId?: string | null;
    clientId?: string | null;
    projectName?: string | null;
    clientName?: string | null;
    triggerType?: string;
  };
}

export function useNestingOptimization({
  kerfWidth,
  algorithm = "bottom-left",
  reportingContext,
}: UseNestingOptimizationOptions) {
  const [isOptimizing, setIsOptimizing] = useState(false);
  const [result, setResult] = useState<NestingResult | null>(null);
  const [placements, setPlacements] = useState<PlacedPart[]>([]);
  const recordOptimizationRun = useRecordOptimizationRun();

  const optimize = useCallback(
    async (parts: NestingPart[], slabs: NestingSlab[]) => {
      if (parts.length === 0) {
        toast.error("No parts to optimize");
        return null;
      }
      if (slabs.length === 0) {
        toast.error("No slabs available for nesting");
        return null;
      }

      setIsOptimizing(true);
      const startedAt = performance.now();

      const applyResult = (nestingResult: NestingResult) => {
        setResult(nestingResult);
        setPlacements(nestingResult.placements);

        if (nestingResult.unplacedParts?.length > 0) {
          toast.warning(`${nestingResult.unplacedParts.length} part(s) could not be placed`);
        } else {
          toast.success("Optimization complete");
        }
      };

      try {
        const body = {
          parts: parts.map((p) => ({
            id: p.id,
            name: p.name,
            width: Number(p.width),
            height: Number(p.height),
            shapeType: p.shapeType,
            shapeData: p.shapeData,
            allowRotation: Boolean(p.allowRotation),
            isLocked: Boolean(p.isLocked),
            materialDefinitionId: p.materialDefinitionId,
            stoneType: p.stoneType,
            materialName: p.materialName,
            thicknessMm: p.thicknessMm,
            lockedPosition: p.lockedPosition
              ? {
                  slabId: p.lockedPosition.slabId,
                  x: Number(p.lockedPosition.x),
                  y: Number(p.lockedPosition.y),
                  rotation: Number(p.lockedPosition.rotation),
                }
              : undefined,
          })),
          slabs: slabs.map((s) => ({
            id: s.id,
            name: s.name,
            width: Number(s.width),
            height: Number(s.height),
            stoneType: s.stoneType,
            stoneName: s.stoneName,
            thicknessMm: s.thicknessMm,
          })),
          kerfWidth: Number(kerfWidth),
          algorithm: algorithm ?? "bottom-left",
        };

        const { data, error } = await supabase.functions.invoke("optimize-nesting", { body });

        if (error || !data || !Array.isArray((data as NestingResult).placements)) {
          if (error) {
            console.error("Edge optimizer failed, using fallback:", error);
            toast.warning("Optimizer function unavailable. Used local optimizer instead.");
          } else {
            toast.warning("Invalid optimizer response. Used local optimizer instead.");
          }
          const fallback = optimizeLocally(parts, slabs, Number(kerfWidth), algorithm ?? "bottom-left");
          applyResult(fallback);
          if (reportingContext?.projectId) {
            try {
              await recordOptimizationRun.mutateAsync({
                projectId: reportingContext.projectId,
                clientId: reportingContext.clientId ?? null,
                projectName: reportingContext.projectName ?? null,
                clientName: reportingContext.clientName ?? null,
                algorithm,
                kerfWidth: Number(kerfWidth),
                parts,
                slabs,
                result: fallback,
                computationTimeMs: performance.now() - startedAt,
                triggerType: reportingContext.triggerType ?? "manual_optimize",
              });
            } catch (saveError) {
              console.warn("Failed to save optimization history:", saveError);
            }
          }
          return fallback;
        }

        const edgeResult = data as NestingResult;
        applyResult(edgeResult);
        if (reportingContext?.projectId) {
          try {
            await recordOptimizationRun.mutateAsync({
              projectId: reportingContext.projectId,
              clientId: reportingContext.clientId ?? null,
              projectName: reportingContext.projectName ?? null,
              clientName: reportingContext.clientName ?? null,
              algorithm,
              kerfWidth: Number(kerfWidth),
              parts,
              slabs,
              result: edgeResult,
              computationTimeMs: performance.now() - startedAt,
              triggerType: reportingContext.triggerType ?? "manual_optimize",
            });
          } catch (saveError) {
            console.warn("Failed to save optimization history:", saveError);
          }
        }
        return edgeResult;
      } catch (error) {
        console.error("Optimization failed, using fallback:", error);
        toast.warning("Optimizer function failed. Used local optimizer instead.");
        const fallback = optimizeLocally(parts, slabs, Number(kerfWidth), algorithm ?? "bottom-left");
        applyResult(fallback);
        if (reportingContext?.projectId) {
          try {
            await recordOptimizationRun.mutateAsync({
              projectId: reportingContext.projectId,
              clientId: reportingContext.clientId ?? null,
              projectName: reportingContext.projectName ?? null,
              clientName: reportingContext.clientName ?? null,
              algorithm,
              kerfWidth: Number(kerfWidth),
              parts,
              slabs,
              result: fallback,
              computationTimeMs: performance.now() - startedAt,
              triggerType: reportingContext.triggerType ?? "manual_optimize",
            });
          } catch (saveError) {
            console.warn("Failed to save optimization history:", saveError);
          }
        }
        return fallback;
      } finally {
        setIsOptimizing(false);
      }
    },
    [algorithm, kerfWidth, recordOptimizationRun, reportingContext]
  );

  const updatePlacement = useCallback((partId: string, updates: Partial<PlacedPart>) => {
    setPlacements((prev) => prev.map((p) => (p.partId === partId ? { ...p, ...updates } : p)));
  }, []);

  const lockPart = useCallback((partId: string, position: { x: number; y: number; rotation: number; slabId: string }) => {
    setPlacements((prev) => prev.map((p) => (p.partId === partId ? { ...p, ...position } : p)));
  }, []);

  const clearPlacements = useCallback(() => {
    setPlacements([]);
    setResult(null);
  }, []);

  return {
    isOptimizing,
    result,
    placements,
    optimize,
    updatePlacement,
    lockPart,
    clearPlacements,
    setPlacements,
  };
}
