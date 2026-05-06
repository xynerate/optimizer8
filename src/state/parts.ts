import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { TablesInsert, TablesUpdate } from "@/types/supabase";
import { toast } from "sonner";
import type { NestingPart } from "@/lib/nesting-types";

type PartInsert = TablesInsert<"parts">;
type PartUpdate = TablesUpdate<"parts">;
type PartRecord = Record<string, unknown>;

interface CreatePartData {
  project_id?: string;
  name: string;
  quantity?: number;
  width_mm: number;
  length_mm: number;
  shape_type: "rectangle" | "l_shape" | "circle" | "arc";
  shape_data?: unknown;
  allow_rotation: boolean;
  notes?: string;
  material_definition_id?: string | null;
  material_name?: string | null;
  stone_type?: string | null;
  thickness_mm?: number | null;
}

function isMissingPartsColumnError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;

  const maybeError = error as {
    message?: unknown;
    details?: unknown;
    hint?: unknown;
  };
  const combined = `${String(maybeError.message ?? "")} ${String(maybeError.details ?? "")} ${String(maybeError.hint ?? "")}`.toLowerCase();
  const mentionsParts = combined.includes("parts");
  const missingColumn = combined.includes("column") && (combined.includes("does not exist") || combined.includes("could not find"));
  return mentionsParts && missingColumn;
}

function isLegacyWidthLengthConstraintError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;

  const maybeError = error as {
    message?: unknown;
    details?: unknown;
    hint?: unknown;
  };
  const combined = `${String(maybeError.message ?? "")} ${String(maybeError.details ?? "")} ${String(maybeError.hint ?? "")}`.toLowerCase();
  const nullWidthOrLengthViolation =
    combined.includes("null value in column") &&
    combined.includes("parts") &&
    (combined.includes("\"width\"") ||
      combined.includes("'width'") ||
      combined.includes("\"length\"") ||
      combined.includes("'length'"));

  const checkConstraintViolation =
    combined.includes("violates check constraint") &&
    combined.includes("parts") &&
    (combined.includes("parts_width_check") ||
      combined.includes("parts_length_check") ||
      combined.includes("\"width\"") ||
      combined.includes("'width'") ||
      combined.includes("\"length\"") ||
      combined.includes("'length'"));

  return nullWidthOrLengthViolation || checkConstraintViolation;
}

function toNumberOrZero(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function normalizeLegacyDimensions(widthValue: unknown, lengthValue: unknown): { width: number; length: number } {
  const width = toNumberOrZero(widthValue);
  const length = toNumberOrZero(lengthValue);
  return {
    width: Math.min(width, length),
    length: Math.max(width, length),
  };
}

function omitKeys(row: PartRecord, keys: string[]): PartRecord {
  const next = { ...row };
  keys.forEach((key) => {
    delete next[key];
  });
  return next;
}

function toLegacyInsertRows(
  rows: PartInsert[],
  options: { includeAllowRotation: boolean; includeLocked: boolean }
): PartRecord[] {
  return rows.map((row) => {
    const src = row as PartRecord;
    const { width, length } = normalizeLegacyDimensions(src.width_mm, src.length_mm);
    const legacy: PartRecord = {
      project_id: src.project_id,
      name: src.name,
      width,
      length,
      shape_type: src.shape_type,
    };

    if (options.includeAllowRotation && "allow_rotation" in src) {
      legacy.allow_rotation = src.allow_rotation;
    }
    if (options.includeLocked) {
      legacy.locked = false;
    }

    return legacy;
  });
}

function toLegacyUpdate(
  updates: Partial<PartUpdate>,
  options: { includeAllowRotation: boolean; includeLocked: boolean }
): PartRecord {
  const src = updates as PartRecord;
  const legacy: PartRecord = {};

  if ("name" in src) legacy.name = src.name;
  if ("shape_type" in src) legacy.shape_type = src.shape_type;
  if (options.includeAllowRotation && "allow_rotation" in src) legacy.allow_rotation = src.allow_rotation;

  const hasWidthMm = "width_mm" in src;
  const hasLengthMm = "length_mm" in src;
  if (hasWidthMm && hasLengthMm) {
    const { width, length } = normalizeLegacyDimensions(src.width_mm, src.length_mm);
    legacy.width = width;
    legacy.length = length;
  } else {
    if (hasWidthMm) legacy.width = toNumberOrZero(src.width_mm);
    if (hasLengthMm) legacy.length = toNumberOrZero(src.length_mm);
  }

  if (options.includeLocked && "is_locked" in src) legacy.locked = src.is_locked;

  return legacy;
}

async function insertPartsWithFallback(rows: PartInsert[]): Promise<unknown[]> {
  const modernRows = rows.map((row) => row as PartRecord);
  const modernWithoutAllow = modernRows.map((row) => omitKeys(row, ["allow_rotation"]));
  const legacyWithAllow = toLegacyInsertRows(rows, { includeAllowRotation: true, includeLocked: true });
  const legacyWithoutAllow = toLegacyInsertRows(rows, { includeAllowRotation: false, includeLocked: true });
  const legacyMinimal = toLegacyInsertRows(rows, { includeAllowRotation: false, includeLocked: false });

  const attempts: PartRecord[][] = [
    modernRows,
    modernWithoutAllow,
    legacyWithAllow,
    legacyWithoutAllow,
    legacyMinimal,
  ];

  let lastError: unknown = null;
  for (const attemptRows of attempts) {
    const { data, error } = await supabase.from("parts").insert(attemptRows).select("*");
    if (!error) return data ?? [];

    lastError = error;
    if (!isMissingPartsColumnError(error) && !isLegacyWidthLengthConstraintError(error)) {
      throw error;
    }
  }

  throw lastError ?? new Error("Failed to insert parts");
}

async function updatePartWithFallback(
  id: string,
  updates: Partial<PartUpdate>
): Promise<PartRecord> {
  const modern = updates as PartRecord;
  const modernWithoutAllow = omitKeys(modern, ["allow_rotation"]);
  const legacyWithAllow = toLegacyUpdate(updates, { includeAllowRotation: true, includeLocked: true });
  const legacyWithoutAllow = toLegacyUpdate(updates, { includeAllowRotation: false, includeLocked: true });
  const legacyMinimal = toLegacyUpdate(updates, { includeAllowRotation: false, includeLocked: false });

  const attempts: PartRecord[] = [
    modern,
    modernWithoutAllow,
    legacyWithAllow,
    legacyWithoutAllow,
    legacyMinimal,
  ];

  let lastError: unknown = null;
  for (const payload of attempts) {
    const { data, error } = await supabase
      .from("parts")
      .update(payload)
      .eq("id", id)
      .select("*")
      .single();

    if (!error) return (data ?? {}) as PartRecord;

    lastError = error;
    if (!isMissingPartsColumnError(error) && !isLegacyWidthLengthConstraintError(error)) {
      throw error;
    }
  }

  throw lastError ?? new Error("Failed to update part");
}

function mapPartRowToNestingPart(row: unknown): NestingPart {
  const r = row as Record<string, unknown>;

  return {
    id: String(r.id),
    name: String(r.name ?? ""),
    width: Number(r.width_mm ?? r.width ?? 0),
    height: Number(r.length_mm ?? r.length ?? 0),
    shapeType: (r.shape_type as NestingPart["shapeType"]) ?? "rectangle",
    shapeData: (r.shape_data as NestingPart["shapeData"]) ?? undefined,
    allowRotation: Boolean(r.allow_rotation ?? true),
    isLocked: Boolean(r.is_locked ?? r.locked ?? false),
    materialDefinitionId: typeof r.material_definition_id === "string" ? r.material_definition_id : undefined,
    stoneType: typeof r.stone_type === "string" ? r.stone_type : undefined,
    materialName: typeof r.material_name === "string" ? r.material_name : undefined,
    thicknessMm: r.thickness_mm == null ? undefined : Number(r.thickness_mm),
  };
}

/** Part row from CSV import (no project_id; used for bulk insert). */
export interface BulkPartRow {
  name: string;
  width_mm: number;
  length_mm: number;
  quantity: number;
  shape_type: "rectangle" | "l_shape" | "circle" | "arc";
  shape_data?: unknown;
  allow_rotation: boolean;
  notes?: string | null;
  material_definition_id?: string | null;
  material_name?: string | null;
  stone_type?: string | null;
  thickness_mm?: number | null;
}

export function useParts(projectId?: string | null) {
  const queryClient = useQueryClient();

  const createPart = useMutation({
    mutationFn: async (partData: CreatePartData) => {
      const quantity = Math.max(1, Math.floor(partData.quantity ?? 1));

      if (!projectId) {
        const nestingParts: NestingPart[] = Array.from({ length: quantity }, (_, index) => ({
          id: `temp-${Date.now()}-${Math.random()}-${index}`,
          name: partData.name,
          width: partData.width_mm,
          height: partData.length_mm,
          shapeType: partData.shape_type,
          shapeData: partData.shape_data,
          allowRotation: partData.allow_rotation,
          isLocked: false,
          materialDefinitionId: partData.material_definition_id ?? undefined,
          stoneType: partData.stone_type ?? undefined,
          materialName: partData.material_name ?? undefined,
          thicknessMm: partData.thickness_mm ?? undefined,
        }));
        return nestingParts;
      }

      const rows: PartInsert[] = Array.from({ length: quantity }, () => ({
        project_id: projectId,
        name: partData.name,
        width_mm: partData.width_mm,
        length_mm: partData.length_mm,
        shape_type: partData.shape_type,
        shape_data: partData.shape_data || null,
        allow_rotation: partData.allow_rotation,
        notes: partData.notes || null,
        material_definition_id: partData.material_definition_id ?? null,
        material_name: partData.material_name ?? null,
        stone_type: partData.stone_type ?? null,
        thickness_mm: partData.thickness_mm ?? null,
      }));

      const data = await insertPartsWithFallback(rows);

      const nestingParts: NestingPart[] = (data ?? []).map((row) => mapPartRowToNestingPart(row));
      if (nestingParts.length > 0) {
        return nestingParts;
      }

      // Fallback when insert succeeds but no rows are returned (e.g., restrictive RETURNING/RLS setup).
      return rows.map((row, index) => ({
        id: `pending-${Date.now()}-${index}`,
        name: String(row.name ?? ""),
        width: Number(row.width_mm ?? 0),
        height: Number(row.length_mm ?? 0),
        shapeType: (row.shape_type as NestingPart["shapeType"]) ?? "rectangle",
        shapeData: (row.shape_data as NestingPart["shapeData"]) ?? undefined,
        allowRotation: Boolean(row.allow_rotation ?? true),
        isLocked: false,
        materialDefinitionId: typeof row.material_definition_id === "string" ? row.material_definition_id : undefined,
        stoneType: typeof row.stone_type === "string" ? row.stone_type : undefined,
        materialName: typeof row.material_name === "string" ? row.material_name : undefined,
        thicknessMm: row.thickness_mm == null ? undefined : Number(row.thickness_mm),
      }));
    },
    onSuccess: (_data, variables) => {
      if (projectId) queryClient.invalidateQueries({ queryKey: ["project-parts", projectId] });
      const qty = Math.max(1, Math.floor(variables.quantity ?? 1));
      toast.success(qty === 1 ? "Part added successfully" : `${qty} parts added successfully`);
    },
    onError: (error: unknown) => {
      console.error("Failed to create part:", error);
      toast.error(`Failed to add part: ${(error as Error)?.message ?? "Unknown error occurred"}`);
    },
  });

  const updatePart = useMutation({
    mutationFn: async ({ id, ...updates }: { id: string } & Partial<PartUpdate>) => {
      if (!projectId) throw new Error("Cannot update part without a project");
      const data = await updatePartWithFallback(id, updates);
      return data;
    },
    onSuccess: () => {
      if (projectId) queryClient.invalidateQueries({ queryKey: ["project-parts", projectId] });
      toast.success("Part updated successfully");
    },
    onError: (error: unknown) => {
      console.error("Failed to update part:", error);
      toast.error("Failed to update part. Please try again.");
    },
  });

  const deletePart = useMutation({
    mutationFn: async (id: string) => {
      if (!projectId) return;
      const { error } = await supabase.from("parts").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      if (projectId) queryClient.invalidateQueries({ queryKey: ["project-parts", projectId] });
      toast.success("Part deleted successfully");
    },
    onError: (error: unknown) => {
      console.error("Failed to delete part:", error);
      toast.error("Failed to delete part. Please try again.");
    },
  });

  /** Bulk insert parts from CSV; only works when projectId is set. Batches inserts for speed. */
  const bulkCreateParts = useMutation({
    mutationFn: async (
      payload:
        | BulkPartRow[]
        | {
            rows: BulkPartRow[];
            onProgress?: (p: {
              percent: number;
              completed: number;
              total: number;
              estimatedSecondsRemaining: number;
            }) => void;
          }
    ) => {
      const rows = Array.isArray(payload) ? payload : payload.rows;
      const onProgress = Array.isArray(payload) ? undefined : payload.onProgress;

      if (!projectId) throw new Error("Select a project to import parts.");
      const insertRows: PartInsert[] = [];
      for (const row of rows) {
        const qty = Math.max(1, Math.floor(row.quantity));
        for (let i = 0; i < qty; i++) {
          insertRows.push({
            project_id: projectId,
            name: row.name,
            width_mm: row.width_mm,
            length_mm: row.length_mm,
            shape_type: row.shape_type,
            shape_data: row.shape_data ?? null,
            allow_rotation: row.allow_rotation,
            notes: row.notes ?? null,
            material_definition_id: row.material_definition_id ?? null,
            material_name: row.material_name ?? null,
            stone_type: row.stone_type ?? null,
            thickness_mm: row.thickness_mm ?? null,
          });
        }
      }
      if (insertRows.length === 0) return [];

      const BATCH_SIZE = 100;
      const allCreated: NestingPart[] = [];
      const total = insertRows.length;
      const startTime = Date.now();

      for (let i = 0; i < insertRows.length; i += BATCH_SIZE) {
        const batch = insertRows.slice(i, i + BATCH_SIZE);
        const data = await insertPartsWithFallback(batch);
        const mapped = (data ?? []).map((row) => mapPartRowToNestingPart(row)) as NestingPart[];
        allCreated.push(...mapped);

        if (onProgress) {
          const completed = allCreated.length;
          const elapsedSec = (Date.now() - startTime) / 1000;
          const rate = completed / elapsedSec;
          const remaining = total - completed;
          const estimatedSecondsRemaining = rate > 0 ? remaining / rate : 0;
          onProgress({
            percent: Math.min(99, Math.round((completed / total) * 100)),
            completed,
            total,
            estimatedSecondsRemaining,
          });
        }
      }

      if (onProgress) {
        onProgress({ percent: 100, completed: total, total, estimatedSecondsRemaining: 0 });
      }

      return allCreated;
    },
    onSuccess: (_data, variables) => {
      if (projectId) queryClient.invalidateQueries({ queryKey: ["project-parts", projectId] });
      const rows = Array.isArray(variables) ? variables : variables.rows;
      const total = rows.reduce((sum, r) => sum + Math.max(1, Math.floor(r.quantity)), 0);
      toast.success(`${total} part(s) imported successfully`);
    },
    onError: (error: unknown) => {
      console.error("Failed to bulk import parts:", error);
      toast.error(`Failed to import parts: ${(error as Error)?.message ?? "Unknown error"}`);
    },
  });

  return {
    createPart,
    updatePart,
    deletePart,
    bulkCreateParts,
  };
}

/** Project parts for nesting (used by Nesting page). State layer only. */
export function useProjectParts(projectId: string | null) {
  return useQuery({
    queryKey: ["project-parts", projectId],
    queryFn: async () => {
      if (!projectId) return [];
      const { data, error } = await supabase
        .from("parts")
        .select("*")
        .eq("project_id", projectId)
        .order("sort_order");
      if (error) throw error;
      return data;
    },
    enabled: !!projectId,
  });
}

/** Project settings (e.g. kerf, locked) for nesting. State layer only. */
export function useProjectSettings(projectId: string | null) {
  return useQuery({
    queryKey: ["project-settings", projectId],
    queryFn: async () => {
      if (!projectId) return null;
      const { data, error } = await supabase
        .from("projects")
        .select("*")
        .eq("id", projectId)
        .single();
      if (error) throw error;
      const row = (data ?? {}) as Record<string, unknown>;
      return {
        kerf_width_mm: Number(row.kerf_width_mm ?? 3),
        locked: Boolean(row.locked ?? false),
      } as { kerf_width_mm: number; locked: boolean };
    },
    enabled: !!projectId,
  });
}

/** Toggle the locked flag on a project. */
export function useToggleProjectLocked() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ projectId, locked }: { projectId: string; locked: boolean }) => {
      const { error } = await supabase
        .from("projects")
        .update({ locked } as any)
        .eq("id", projectId);
      if (error) throw error;
      return { projectId, locked };
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ["project-settings", variables.projectId] });
    },
  });
}
