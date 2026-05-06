import { useCallback } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Tables, TablesInsert, TablesUpdate } from "@/types/supabase";
import { toast } from "sonner";

type StockSlab = Tables<"stock_slabs">;
type SlabInsert = TablesInsert<"stock_slabs">;
type SlabUpdate = TablesUpdate<"stock_slabs">;
type LayoutReservationItem = { slab_id: string; qty: number };

interface ProjectLayoutSlabUnit {
  unit_id: string;
  slab_id: string;
  slab: StockSlab;
}

export function useSlabs() {
  const queryClient = useQueryClient();

  const slabsQuery = useQuery({
    queryKey: ["stock-slabs"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("stock_slabs")
        .select("*")
        .order("stone_name");

      if (error) throw error;
      return data as StockSlab[];
    },
  });

  const createSlab = useMutation({
    mutationFn: async (slab: Omit<SlabInsert, "id" | "created_at" | "updated_at">) => {
      if (!slab.stone_type || !slab.stone_name || !slab.width_mm || !slab.length_mm) {
        throw new Error("Missing required fields: stone_type, stone_name, width_mm, and length_mm are required");
      }

      const { data, error } = await supabase.from("stock_slabs").insert(slab).select().single();

      if (error) {
        console.error("Supabase error details:", { message: error.message, details: error.details, hint: error.hint, code: error.code });
        throw error;
      }
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["stock-slabs"] });
      toast.success("Slab added successfully");
    },
    onError: (error: unknown) => {
      console.error("Failed to create slab:", error);
      const errorMessage = (error as { message?: string; error_description?: string })?.message ?? (error as { error_description?: string })?.error_description ?? "Unknown error occurred";
      toast.error(`Failed to add slab: ${errorMessage}`);
    },
  });

  const bulkCreateSlabs = useMutation({
    mutationFn: async (slabs: Array<Omit<SlabInsert, "id" | "created_at" | "updated_at">>) => {
      if (slabs.length === 0) return { count: 0 };
      const { data, error } = await supabase.from("stock_slabs").insert(slabs).select("id");
      if (error) throw error;
      return { count: data?.length ?? slabs.length };
    },
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["stock-slabs"] });
      toast.success(`${result.count} slab(s) imported successfully.`);
    },
    onError: (error: unknown) => {
      const msg = (error as Error)?.message ?? "Bulk import failed.";
      toast.error(msg);
    },
  });

  const updateSlab = useMutation({
    mutationFn: async ({ id, ...updates }: SlabUpdate & { id: string }) => {
      const { created_at, updated_at, reserved_quantity, ...cleanUpdates } = updates as SlabUpdate & { created_at?: string; updated_at?: string; reserved_quantity?: number };
      const { data, error } = await supabase.from("stock_slabs").update(cleanUpdates).eq("id", id).select();
      if (error) throw error;
      if (!data || data.length === 0) throw new Error("Failed to update slab. No rows were updated.");
      if (data.length > 1) console.warn(`Multiple slabs updated for id ${id}, using first result`);
      return data[0];
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["stock-slabs"] });
      toast.success("Slab updated successfully");
    },
    onError: (error: unknown) => {
      console.error("Failed to update slab:", error);
      toast.error("Failed to update slab. Make sure you have admin or manager permissions.");
    },
  });

  const deleteSlab = useMutation({
    mutationFn: async (id: string) => {
      const { data: currentSlab, error: fetchError } = await supabase
        .from("stock_slabs")
        .select("id, stone_name, quantity, reserved_quantity")
        .eq("id", id)
        .maybeSingle();
      if (fetchError) throw fetchError;
      if (!currentSlab) throw new Error("Slab not found");
      const reserved = (currentSlab.reserved_quantity as number) || 0;
      if (reserved > 0) {
        throw new Error(`Cannot delete slab "${currentSlab.stone_name}". It has ${reserved} slab(s) currently reserved in layout. Please return them to stock first.`);
      }
      const { data, error } = await supabase.from("stock_slabs").delete().eq("id", id).select();
      if (error) throw error;
      if (!data || data.length === 0) throw new Error("Failed to delete slab. No rows were deleted. You may not have permission to delete this slab.");
      return data[0];
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["stock-slabs"] });
      toast.success("Slab deleted successfully");
    },
    onError: (error: unknown) => {
      console.error("Failed to delete slab:", error);
      // Toast is shown by the caller when not retrying with supervisor (avoids double toast).
    },
  });

  const deleteSlabWithSupervisor = useMutation({
    mutationFn: async ({ slabId, password }: { slabId: string; password: string }) => {
      const url = import.meta.env.VITE_SUPABASE_URL;
      if (!url || typeof url !== "string") {
        throw new Error("Missing VITE_SUPABASE_URL in .env");
      }
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) {
        throw new Error("Not signed in. Sign in and try again.");
      }
      const res = await fetch(`${url.replace(/\/$/, "")}/functions/v1/supervisor-delete-slab`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ slabId, password }),
      });
      const body = await res.json().catch(() => ({}));
      const bodyError = (body && typeof body.error === "string" ? body.error : null) ?? body.details ?? body.message;
      if (!res.ok) {
        const statusHint = res.status === 401 ? " (not signed in or session expired)" : res.status === 404 ? " (function not deployed?)" : "";
        throw new Error(bodyError || `Request failed ${res.status}${statusHint}`);
      }
      const ok = body && body.success === true;
      if (!ok) {
        throw new Error(bodyError ?? "Delete failed.");
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["stock-slabs"] });
      toast.success("Slab deleted successfully");
    },
    onError: (error: unknown) => {
      toast.error((error as Error)?.message ?? "Supervisor delete failed.");
    },
  });

  const reserveSlabsForLayout = useMutation({
    mutationFn: async ({
      projectId,
      items,
    }: {
      projectId: string;
      items: LayoutReservationItem[];
    }) => {
      const { error } = await (supabase as any).rpc("reserve_slabs_for_layout", {
        p_project_id: projectId,
        p_items: items,
      });
      if (error) throw error;
      return true;
    },
    onSuccess: (_, vars) => {
      queryClient.invalidateQueries({ queryKey: ["stock-slabs"] });
      queryClient.invalidateQueries({ queryKey: ["project-layout-slab-units", vars.projectId] });
    },
  });

  const releaseSlabsFromLayout = useMutation({
    mutationFn: async ({
      projectId,
      items,
    }: {
      projectId: string;
      items: LayoutReservationItem[];
    }) => {
      const { error } = await (supabase as any).rpc("release_slabs_from_layout", {
        p_project_id: projectId,
        p_items: items,
      });
      if (error) throw error;
      return true;
    },
    onSuccess: (_, vars) => {
      queryClient.invalidateQueries({ queryKey: ["stock-slabs"] });
      queryClient.invalidateQueries({ queryKey: ["project-layout-slab-units", vars.projectId] });
    },
  });

  const releaseLayoutSlabUnits = useMutation({
    mutationFn: async ({
      projectId,
      unitIds,
    }: {
      projectId: string;
      unitIds: string[];
    }) => {
      const { error } = await (supabase as any).rpc("release_layout_slab_units", {
        p_project_id: projectId,
        p_unit_ids: unitIds,
      });
      if (error) throw error;
      return true;
    },
    onSuccess: (_, vars) => {
      queryClient.invalidateQueries({ queryKey: ["stock-slabs"] });
      queryClient.invalidateQueries({ queryKey: ["project-layout-slab-units", vars.projectId] });
    },
  });

  const releaseAllReservationsForSlab = useMutation({
    mutationFn: async (slabId: string) => {
      const { data: beforeRow, error: beforeError } = await supabase
        .from("stock_slabs")
        .select("reserved_quantity")
        .eq("id", slabId)
        .maybeSingle();
      if (beforeError) throw beforeError;

      const beforeReserved = Number(beforeRow?.reserved_quantity ?? 0);
      let usedFallback = false;

      const { error } = await (supabase as any).rpc("release_all_reservations_for_slab", {
        p_slab_id: slabId,
      });
      if (error) throw error;

      const { data: afterRpcRow, error: afterRpcError } = await supabase
        .from("stock_slabs")
        .select("reserved_quantity")
        .eq("id", slabId)
        .maybeSingle();
      if (afterRpcError) throw afterRpcError;

      let finalReserved = Number(afterRpcRow?.reserved_quantity ?? 0);

      if (finalReserved > 0) {
        usedFallback = true;

        const { error: deleteUnitsError } = await supabase
          .from("layout_slab_units")
          .delete()
          .eq("slab_id", slabId);
        if (deleteUnitsError) throw deleteUnitsError;

        const { error: deleteResError } = await supabase
          .from("layout_slab_reservations")
          .delete()
          .eq("slab_id", slabId);
        if (deleteResError) throw deleteResError;

        const { data: resetRow, error: resetError } = await supabase
          .from("stock_slabs")
          .update({ reserved_quantity: 0 })
          .eq("id", slabId)
          .select("reserved_quantity")
          .maybeSingle();
        if (resetError) throw resetError;

        finalReserved = Number(resetRow?.reserved_quantity ?? 0);
      }

      if (finalReserved > 0) {
        throw new Error("Could not fully return slab to stock.");
      }

      return {
        released: Math.max(0, beforeReserved - finalReserved),
        usedFallback,
      };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["stock-slabs"] });
      queryClient.invalidateQueries({ queryKey: ["project-layout-slab-units"] });
    },
    onError: (error: unknown) => {
      toast.error((error as Error)?.message ?? "Failed to return slab to stock.");
    },
  });

  const repairReservationDrift = useMutation({
    mutationFn: async () => {
      const { data: units, error: unitsError } = await supabase
        .from("layout_slab_units")
        .select("project_id, slab_id");
      if (unitsError) throw unitsError;

      const unitsByProjectSlab = new Map<string, { project_id: string; slab_id: string; reserved_qty: number }>();
      const unitsBySlab = new Map<string, number>();

      for (const unit of (units ?? []) as Array<{ project_id: string; slab_id: string }>) {
        const projectId = unit.project_id;
        const slabId = unit.slab_id;
        const key = `${projectId}:${slabId}`;

        const existing = unitsByProjectSlab.get(key);
        if (existing) {
          existing.reserved_qty += 1;
        } else {
          unitsByProjectSlab.set(key, { project_id: projectId, slab_id: slabId, reserved_qty: 1 });
        }

        unitsBySlab.set(slabId, (unitsBySlab.get(slabId) ?? 0) + 1);
      }

      const { data: reservationRows, error: reservationsError } = await supabase
        .from("layout_slab_reservations")
        .select("id, reserved_qty");
      if (reservationsError) throw reservationsError;
      const previousReservationRows = reservationRows?.length ?? 0;

      if (previousReservationRows > 0) {
        const { error: deleteReservationsError } = await supabase
          .from("layout_slab_reservations")
          .delete()
          .gte("reserved_qty", 0);
        if (deleteReservationsError) throw deleteReservationsError;
      }

      const rebuiltReservationRows = Array.from(unitsByProjectSlab.values());
      if (rebuiltReservationRows.length > 0) {
        const { error: insertReservationsError } = await supabase
          .from("layout_slab_reservations")
          .insert(rebuiltReservationRows);
        if (insertReservationsError) throw insertReservationsError;
      }

      const { data: stockRows, error: stockError } = await supabase
        .from("stock_slabs")
        .select("id, reserved_quantity");
      if (stockError) throw stockError;

      let correctedSlabs = 0;
      for (const slab of (stockRows ?? []) as Array<{ id: string; reserved_quantity: number }>) {
        const targetReserved = unitsBySlab.get(slab.id) ?? 0;
        const currentReserved = Number(slab.reserved_quantity ?? 0);
        if (currentReserved === targetReserved) continue;

        const { error: updateError } = await supabase
          .from("stock_slabs")
          .update({ reserved_quantity: targetReserved })
          .eq("id", slab.id);
        if (updateError) throw updateError;
        correctedSlabs += 1;
      }

      return {
        unitCount: units?.length ?? 0,
        previousReservationRows,
        rebuiltReservationRows: rebuiltReservationRows.length,
        correctedSlabs,
      };
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["stock-slabs"] });
      queryClient.invalidateQueries({ queryKey: ["project-layout-slab-units"] });
    },
    onError: (error: unknown) => {
      toast.error((error as Error)?.message ?? "Failed to repair reservation drift.");
    },
  });

  return {
    slabs: slabsQuery.data ?? [],
    isLoading: slabsQuery.isLoading,
    error: slabsQuery.error,
    createSlab,
    bulkCreateSlabs,
    updateSlab,
    deleteSlab,
    deleteSlabWithSupervisor,
    reserveSlabsForLayout,
    releaseSlabsFromLayout,
    releaseLayoutSlabUnits,
    releaseAllReservationsForSlab,
    repairReservationDrift,
  };
}

/** Slabs with quantity > 0 (for nesting). State layer only. */
export function useSlabsWithStock() {
  return useQuery({
    queryKey: ["stock-slabs-with-stock"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("stock_slabs")
        .select("*")
        .gt("quantity", 0)
        .order("stone_name");
      if (error) throw error;
      return data as StockSlab[];
    },
  });
}

export function useProjectLayoutSlabUnits(projectId: string | null) {
  return useQuery({
    queryKey: ["project-layout-slab-units", projectId],
    enabled: !!projectId,
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("layout_slab_units")
        .select("id,slab_id,stock_slabs(*)")
        .eq("project_id", projectId)
        .order("created_at");

      if (error) throw error;

      const rows = (data || []) as Array<{
        id: string;
        slab_id: string;
        stock_slabs: StockSlab | null;
      }>;

      return rows
        .filter((row) => row.stock_slabs)
        .map((row) => ({
          unit_id: row.id,
          slab_id: row.slab_id,
          slab: row.stock_slabs as StockSlab,
        })) as ProjectLayoutSlabUnit[];
    },
  });
}

/** Upload a slab image to storage; used by UI so it does not import Supabase directly. */
export function useSlabImageUpload() {
  const uploadSlabImage = useCallback(async (file: File): Promise<string | null> => {
    if (!file.type.startsWith("image/")) {
      toast.error("Please select an image file");
      return null;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error("Image must be under 5MB");
      return null;
    }
    try {
      const ext = file.name.split(".").pop();
      const fileName = `${crypto.randomUUID()}.${ext}`;
      const filePath = `slabs/${fileName}`;
      const { error: uploadError } = await supabase.storage
        .from("slab-images")
        .upload(filePath, file);
      if (uploadError) throw uploadError;
      const {
        data: { publicUrl },
      } = supabase.storage.from("slab-images").getPublicUrl(filePath);
      toast.success("Image uploaded");
      return publicUrl;
    } catch (err) {
      console.error("Upload failed:", err);
      toast.error("Failed to upload image");
      return null;
    }
  }, []);
  return { uploadSlabImage };
}
