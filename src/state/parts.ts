import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { TablesInsert, TablesUpdate } from "@/types/supabase";
import { toast } from "sonner";
import type { NestingPart } from "@/lib/nesting-types";

type PartInsert = TablesInsert<"parts">;
type PartUpdate = TablesUpdate<"parts">;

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
}

/** Part row from CSV import (no project_id; used for bulk insert). */
export interface BulkPartRow {
  name: string;
  width_mm: number;
  length_mm: number;
  quantity: number;
  shape_type: "rectangle" | "l_shape" | "circle" | "arc";
  allow_rotation: boolean;
  notes?: string | null;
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
      }));

      const { data, error } = await supabase
        .from("parts")
        .insert(rows)
        .select()
        .order("created_at", { ascending: false });

      if (error) {
        console.error("Supabase error details:", { message: error.message, details: error.details, hint: error.hint, code: error.code });
        throw error;
      }

      const nestingParts: NestingPart[] = (data ?? []).map((row) => ({
        id: row.id,
        name: row.name,
        width: row.width_mm,
        height: row.length_mm,
        shapeType: row.shape_type,
        shapeData: row.shape_data as NestingPart["shapeData"],
        allowRotation: row.allow_rotation,
        isLocked: row.is_locked,
      }));
      return nestingParts;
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
      const { data, error } = await supabase.from("parts").update(updates).eq("id", id).select().single();
      if (error) throw error;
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
            shape_data: null,
            allow_rotation: row.allow_rotation,
            notes: row.notes ?? null,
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
        const { data, error } = await supabase
          .from("parts")
          .insert(batch)
          .select()
          .order("created_at", { ascending: false });
        if (error) throw error;
        const mapped = (data ?? []).map((row) => ({
          id: row.id,
          name: row.name,
          width: row.width_mm,
          height: row.length_mm,
          shapeType: row.shape_type,
          shapeData: row.shape_data as NestingPart["shapeData"],
          allowRotation: row.allow_rotation,
          isLocked: row.is_locked,
        })) as NestingPart[];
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
        .select("kerf_width_mm, locked")
        .eq("id", projectId)
        .single();
      if (error) throw error;
      return data as { kerf_width_mm: number; locked: boolean };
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
