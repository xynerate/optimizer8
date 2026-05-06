/**
 * Slab Optimizer Plugin
 *
 * Use in any React app: types, local optimizer, and hook.
 * Provide your own UI or backend (e.g. Supabase Edge) via the optimizeFn option.
 */

export type {
  NestingPart,
  NestingSlab,
  PlacedPart,
  NestingResult,
  NestingRequest,
  NestingAlgorithm,
  SlabUsage,
  LShapeData,
  CircleData,
  ArcData,
  CutoutData,
  EdgeProfile,
} from "./types";

export { optimizeLocally } from "./optimizer";
export { useNestingOptimization } from "./useNestingOptimization";
export type { UseNestingOptimizationOptions } from "./useNestingOptimization";
