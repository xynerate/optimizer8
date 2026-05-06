import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Database, Json } from "@/integrations/supabase/types";
import type { NestingAlgorithm, NestingPart, NestingResult, NestingSlab } from "@/lib/nesting-types";

type OptimizationHistoryTable = Database["public"]["Tables"]["optimization_history"];
type OptimizationHistoryRow = OptimizationHistoryTable["Row"];

export interface MaterialSummaryItem {
  signature: string;
  materialName: string;
  stoneType: string;
  thicknessMm: number | null;
  partsCount: number;
  placedPartsCount: number;
  unplacedPartsCount: number;
  partAreaMm2: number;
  placedAreaMm2: number;
  unplacedAreaMm2: number;
  slabCount: number;
  totalSlabAreaMm2: number;
  wasteAreaMm2: number;
}

export interface SlabSummaryItem {
  slabId: string;
  slabName: string;
  stoneName: string;
  stoneType: string;
  thicknessMm: number | null;
  totalAreaMm2: number;
  usedAreaMm2: number;
  wasteAreaMm2: number;
}

export interface OptimizationHistoryRun extends OptimizationHistoryRow {
  projectName: string | null;
  clientName: string | null;
  projectStatus: string | null;
  materialSummaryItems: MaterialSummaryItem[];
  slabSummaryItems: SlabSummaryItem[];
}

export interface OptimizationHistoryFilters {
  projectId?: string | null;
  clientId?: string | null;
  createdFrom?: string | null;
  createdTo?: string | null;
}

export interface RecordOptimizationRunInput {
  projectId: string;
  clientId?: string | null;
  projectName?: string | null;
  clientName?: string | null;
  algorithm: NestingAlgorithm;
  kerfWidth: number;
  parts: NestingPart[];
  slabs: NestingSlab[];
  result: NestingResult;
  computationTimeMs: number;
  triggerType?: string;
}

const QUERY_KEY = "optimization-history";

function normalizeText(value?: string | null): string {
  return (value ?? "").trim();
}

function materialSignature(input: {
  materialName?: string | null;
  stoneType?: string | null;
  thicknessMm?: number | null;
}): string | null {
  const materialName = normalizeText(input.materialName);
  const stoneType = normalizeText(input.stoneType);
  const thicknessMm = input.thicknessMm == null ? null : Number(input.thicknessMm);
  if (!materialName || !stoneType || thicknessMm == null || !Number.isFinite(thicknessMm)) {
    return null;
  }
  return `${stoneType.toLowerCase()}|${materialName.toLowerCase()}|${thicknessMm}`;
}

function partAreaMm2(part: Pick<NestingPart, "width" | "height">): number {
  return Math.max(0, Number(part.width) || 0) * Math.max(0, Number(part.height) || 0);
}

function buildMaterialSummary(parts: NestingPart[], slabs: NestingSlab[], result: NestingResult): MaterialSummaryItem[] {
  const placedPartIds = new Set(result.placements.map((placement) => placement.partId));
  const slabUsageBySlabId = new Map(result.slabUsage.map((item) => [item.slabId, item]));
  const groups = new Map<string, MaterialSummaryItem>();

  const ensureGroup = (input: {
    signature: string;
    materialName: string;
    stoneType: string;
    thicknessMm: number | null;
  }) => {
    const existing = groups.get(input.signature);
    if (existing) return existing;
    const next: MaterialSummaryItem = {
      signature: input.signature,
      materialName: input.materialName,
      stoneType: input.stoneType,
      thicknessMm: input.thicknessMm,
      partsCount: 0,
      placedPartsCount: 0,
      unplacedPartsCount: 0,
      partAreaMm2: 0,
      placedAreaMm2: 0,
      unplacedAreaMm2: 0,
      slabCount: 0,
      totalSlabAreaMm2: 0,
      wasteAreaMm2: 0,
    };
    groups.set(input.signature, next);
    return next;
  };

  parts.forEach((part) => {
    const signature = materialSignature({
      materialName: part.materialName,
      stoneType: part.stoneType,
      thicknessMm: part.thicknessMm,
    });
    if (!signature) return;
    const group = ensureGroup({
      signature,
      materialName: normalizeText(part.materialName),
      stoneType: normalizeText(part.stoneType),
      thicknessMm: part.thicknessMm == null ? null : Number(part.thicknessMm),
    });
    const area = partAreaMm2(part);
    group.partsCount += 1;
    group.partAreaMm2 += area;
    if (placedPartIds.has(part.id)) {
      group.placedPartsCount += 1;
      group.placedAreaMm2 += area;
    } else {
      group.unplacedPartsCount += 1;
      group.unplacedAreaMm2 += area;
    }
  });

  slabs.forEach((slab) => {
    const signature = materialSignature({
      materialName: slab.stoneName,
      stoneType: slab.stoneType,
      thicknessMm: slab.thicknessMm,
    });
    if (!signature) return;
    const group = ensureGroup({
      signature,
      materialName: normalizeText(slab.stoneName),
      stoneType: normalizeText(slab.stoneType),
      thicknessMm: slab.thicknessMm == null ? null : Number(slab.thicknessMm),
    });
    const usage = slabUsageBySlabId.get(slab.id);
    const totalAreaMm2 = usage?.totalArea ?? Math.max(0, Number(slab.width) || 0) * Math.max(0, Number(slab.height) || 0);
    const usedAreaMm2 = usage?.usedArea ?? 0;
    group.slabCount += 1;
    group.totalSlabAreaMm2 += totalAreaMm2;
    group.wasteAreaMm2 += Math.max(0, totalAreaMm2 - usedAreaMm2);
  });

  return Array.from(groups.values()).sort((a, b) => b.totalSlabAreaMm2 - a.totalSlabAreaMm2);
}

function buildSlabSummary(slabs: NestingSlab[], result: NestingResult): SlabSummaryItem[] {
  const slabUsageBySlabId = new Map(result.slabUsage.map((item) => [item.slabId, item]));
  return slabs.map((slab) => {
    const usage = slabUsageBySlabId.get(slab.id);
    const totalAreaMm2 = usage?.totalArea ?? Math.max(0, Number(slab.width) || 0) * Math.max(0, Number(slab.height) || 0);
    const usedAreaMm2 = usage?.usedArea ?? 0;
    return {
      slabId: slab.id,
      slabName: slab.name,
      stoneName: slab.stoneName,
      stoneType: slab.stoneType,
      thicknessMm: slab.thicknessMm == null ? null : Number(slab.thicknessMm),
      totalAreaMm2,
      usedAreaMm2,
      wasteAreaMm2: Math.max(0, totalAreaMm2 - usedAreaMm2),
    };
  });
}

function parseMaterialSummary(value: Json | null): MaterialSummaryItem[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is Record<string, unknown> => !!item && typeof item === "object")
    .map((item) => ({
      signature: String(item.signature ?? ""),
      materialName: String(item.materialName ?? ""),
      stoneType: String(item.stoneType ?? ""),
      thicknessMm: item.thicknessMm == null ? null : Number(item.thicknessMm),
      partsCount: Number(item.partsCount ?? 0),
      placedPartsCount: Number(item.placedPartsCount ?? 0),
      unplacedPartsCount: Number(item.unplacedPartsCount ?? 0),
      partAreaMm2: Number(item.partAreaMm2 ?? 0),
      placedAreaMm2: Number(item.placedAreaMm2 ?? 0),
      unplacedAreaMm2: Number(item.unplacedAreaMm2 ?? 0),
      slabCount: Number(item.slabCount ?? 0),
      totalSlabAreaMm2: Number(item.totalSlabAreaMm2 ?? 0),
      wasteAreaMm2: Number(item.wasteAreaMm2 ?? 0),
    }));
}

function parseSlabSummary(value: Json | null): SlabSummaryItem[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is Record<string, unknown> => !!item && typeof item === "object")
    .map((item) => ({
      slabId: String(item.slabId ?? ""),
      slabName: String(item.slabName ?? ""),
      stoneName: String(item.stoneName ?? ""),
      stoneType: String(item.stoneType ?? ""),
      thicknessMm: item.thicknessMm == null ? null : Number(item.thicknessMm),
      totalAreaMm2: Number(item.totalAreaMm2 ?? 0),
      usedAreaMm2: Number(item.usedAreaMm2 ?? 0),
      wasteAreaMm2: Number(item.wasteAreaMm2 ?? 0),
    }));
}

export function useRecordOptimizationRun() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: RecordOptimizationRunInput) => {
      const placedAreaMm2 = input.result.placements.reduce(
        (sum, placement) => sum + Math.max(0, Number(placement.width) || 0) * Math.max(0, Number(placement.height) || 0),
        0
      );
      const totalSlabAreaMm2 = input.result.slabUsage.reduce((sum, item) => sum + Math.max(0, Number(item.totalArea) || 0), 0);
      const wasteAreaMm2 = input.result.slabUsage.reduce(
        (sum, item) => sum + Math.max(0, (Number(item.totalArea) || 0) - (Number(item.usedArea) || 0)),
        0
      );
      const placedPartIds = new Set(input.result.placements.map((placement) => placement.partId));
      const materialSummary = buildMaterialSummary(input.parts, input.slabs, input.result);
      const slabSummary = buildSlabSummary(input.slabs, input.result);

      const payload: OptimizationHistoryTable["Insert"] = {
        project_id: input.projectId,
        client_id: input.clientId ?? null,
        project_name_snapshot: input.projectName ?? null,
        client_name_snapshot: input.clientName ?? null,
        trigger_type: input.triggerType ?? "manual_optimize",
        algorithm: input.algorithm,
        kerf_width_mm: input.kerfWidth,
        parts_count: input.parts.length,
        placed_parts_count: placedPartIds.size,
        unplaced_parts_count: input.result.unplacedParts.length,
        slab_count: input.slabs.length,
        placed_area_mm2: placedAreaMm2,
        total_slab_area_mm2: totalSlabAreaMm2,
        waste_area_mm2: wasteAreaMm2,
        waste_percentage: totalSlabAreaMm2 > 0 ? (wasteAreaMm2 / totalSlabAreaMm2) * 100 : 0,
        computation_time_ms: Math.max(0, Math.round(input.computationTimeMs)),
        input_data: {
          algorithm: input.algorithm,
          kerfWidth: input.kerfWidth,
          parts: input.parts,
          slabs: input.slabs,
        },
        result_data: input.result,
        material_summary: materialSummary as unknown as Json,
        slab_summary: slabSummary as unknown as Json,
      };

      const { data, error } = await supabase
        .from("optimization_history")
        .insert(payload)
        .select("id")
        .single();

      if (error) throw error;
      return data;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: [QUERY_KEY] });
    },
  });
}

export function useOptimizationHistory(filters?: OptimizationHistoryFilters) {
  return useQuery({
    queryKey: [QUERY_KEY, filters?.projectId ?? null, filters?.clientId ?? null, filters?.createdFrom ?? null, filters?.createdTo ?? null],
    queryFn: async (): Promise<OptimizationHistoryRun[]> => {
      let query = supabase
        .from("optimization_history")
        .select("*, projects(name, status), clients(name)")
        .order("created_at", { ascending: false });

      if (filters?.projectId) {
        query = query.eq("project_id", filters.projectId);
      }
      if (filters?.clientId) {
        query = query.eq("client_id", filters.clientId);
      }
      if (filters?.createdFrom) {
        query = query.gte("created_at", filters.createdFrom);
      }
      if (filters?.createdTo) {
        query = query.lte("created_at", filters.createdTo);
      }

      const { data, error } = await query;
      if (error) throw error;

      return (data ?? []).map((row: any) => ({
        ...(row as OptimizationHistoryRow),
        projectName: row.project_name_snapshot ?? row.projects?.name ?? null,
        clientName: row.client_name_snapshot ?? row.clients?.name ?? null,
        projectStatus: row.projects?.status ?? null,
        materialSummaryItems: parseMaterialSummary(row.material_summary ?? null),
        slabSummaryItems: parseSlabSummary(row.slab_summary ?? null),
      }));
    },
  });
}
