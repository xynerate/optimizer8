import { useCallback, useState } from "react";
import type {
  NestingAlgorithm,
  NestingPart,
  NestingRequest,
  NestingResult,
  NestingSlab,
  PlacedPart,
} from "./types";
import { optimizeLocally } from "./optimizer";

export interface UseNestingOptimizationOptions {
  kerfWidth: number;
  algorithm?: NestingAlgorithm;
  /**
   * Optional: provide your own optimizer (e.g. call your Supabase Edge Function or API).
   * If not provided, the built-in local optimizer is used.
   */
  optimizeFn?: (request: NestingRequest) => Promise<NestingResult>;
}

export function useNestingOptimization({
  kerfWidth,
  algorithm = "bottom-left",
  optimizeFn,
}: UseNestingOptimizationOptions) {
  const [isOptimizing, setIsOptimizing] = useState(false);
  const [result, setResult] = useState<NestingResult | null>(null);
  const [placements, setPlacements] = useState<PlacedPart[]>([]);

  const optimize = useCallback(
    async (parts: NestingPart[], slabs: NestingSlab[]): Promise<NestingResult | null> => {
      if (parts.length === 0) return null;
      if (slabs.length === 0) return null;

      setIsOptimizing(true);
      const request: NestingRequest = {
        parts,
        slabs,
        kerfWidth: Number(kerfWidth),
        algorithm: algorithm ?? "bottom-left",
      };

      const applyResult = (nestingResult: NestingResult) => {
        setResult(nestingResult);
        setPlacements(nestingResult.placements);
      };

      try {
        if (optimizeFn) {
          const res = await optimizeFn(request);
          applyResult(res);
          return res;
        }
        const res = optimizeLocally(
          parts,
          slabs,
          Number(kerfWidth),
          algorithm ?? "bottom-left"
        );
        applyResult(res);
        return res;
      } finally {
        setIsOptimizing(false);
      }
    },
    [kerfWidth, algorithm, optimizeFn]
  );

  const updatePlacement = useCallback((partId: string, updates: Partial<PlacedPart>) => {
    setPlacements((prev) =>
      prev.map((p) => (p.partId === partId ? { ...p, ...updates } : p))
    );
  }, []);

  const setPlacement = useCallback((partId: string, position: Partial<PlacedPart> & { slabId: string }) => {
    setPlacements((prev) =>
      prev.map((p) => (p.partId === partId ? { ...p, ...position } : p))
    );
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
    setPlacement,
    clearPlacements,
    setPlacements,
  };
}
