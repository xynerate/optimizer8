import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Tables, TablesInsert, TablesUpdate } from "@/types/supabase";
import { toast } from "sonner";

type StockSlab = Tables<"stock_slabs">;
type SlabInsert = TablesInsert<"stock_slabs">;
type SlabUpdate = TablesUpdate<"stock_slabs">;
type SlabQuantityUpdate = { id: string; quantity: number };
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

  const reserveSlab = useMutation({
    mutationFn: async ({ id, quantity = 1 }: { id: string; quantity?: number }) => {
      const { data: currentSlab, error: fetchError } = await supabase
        .from("stock_slabs")
        .select("quantity, reserved_quantity")
        .eq("id", id)
        .maybeSingle();
      if (fetchError) throw fetchError;
      if (!currentSlab) throw new Error("Slab not found");
      const currentReserved = currentSlab.reserved_quantity != null ? Number(currentSlab.reserved_quantity) : 0;
      const currentQuantity = Number(currentSlab.quantity);
      const newReserved = currentReserved + quantity;
      if (currentQuantity - newReserved < 0) {
        throw new Error(`Not enough stock available. Available: ${currentQuantity - currentReserved}, Requested: ${quantity}`);
      }
      const { data: updatedData, error: updateError } = await supabase
        .from("stock_slabs")
        .update({ reserved_quantity: newReserved })
        .eq("id", id)
        .select();
      if (updateError) throw updateError;
      if (!updatedData || updatedData.length === 0) throw new Error("Failed to update slab. No rows were updated.");
      if (updatedData.length > 1) console.warn(`Multiple slabs updated for id ${id}, using first result`);
      return updatedData[0];
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["stock-slabs"] });
    },
    onError: (error: unknown) => {
      console.error("Failed to reserve slab:", error);
    },
  });

  const releaseSlab = useMutation({
    mutationFn: async ({ id, quantity = 1 }: { id: string; quantity?: number }) => {
      const { data: currentSlab, error: fetchError } = await supabase
        .from("stock_slabs")
        .select("reserved_quantity")
        .eq("id", id)
        .maybeSingle();
      if (fetchError) throw fetchError;
      if (!currentSlab) throw new Error("Slab not found");
      const currentReserved = currentSlab.reserved_quantity != null ? Number(currentSlab.reserved_quantity) : 0;
      const newReserved = Math.max(0, currentReserved - quantity);
      const { data: updatedData, error: updateError } = await supabase
        .from("stock_slabs")
        .update({ reserved_quantity: newReserved })
        .eq("id", id)
        .select();
      if (updateError) throw updateError;
      if (!updatedData || updatedData.length === 0) throw new Error("Failed to update slab. No rows were updated.");
      if (updatedData.length > 1) console.warn(`Multiple slabs updated for id ${id}, using first result`);
      return updatedData[0];
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["stock-slabs"] });
    },
    onError: (error: unknown) => {
      console.error("Failed to release slab:", error);
      toast.error((error as Error)?.message ?? "Failed to release slab");
    },
  });

  const reserveSlabsBatch = useMutation({
    mutationFn: async (items: SlabQuantityUpdate[]) => {
      for (const item of items) {
        if (item.quantity <= 0) continue;
        await reserveSlab.mutateAsync(item);
      }
      return true;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["stock-slabs"] });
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

  const releaseSlabsBatch = useMutation({
    mutationFn: async (items: SlabQuantityUpdate[]) => {
      for (const item of items) {
        if (item.quantity <= 0) continue;
        await releaseSlab.mutateAsync(item);
      }
      return true;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["stock-slabs"] });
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
      const { error } = await (supabase as any).rpc("release_all_reservations_for_slab", {
        p_slab_id: slabId,
      });
      if (error) throw error;
      return true;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["stock-slabs"] });
      queryClient.invalidateQueries({ queryKey: ["project-layout-slab-units"] });
    },
    onError: (error: unknown) => {
      toast.error((error as Error)?.message ?? "Failed to return slab to stock.");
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
    reserveSlab,
    releaseSlab,
    reserveSlabsBatch,
    releaseSlabsBatch,
    reserveSlabsForLayout,
    releaseSlabsFromLayout,
    releaseLayoutSlabUnits,
    releaseAllReservationsForSlab,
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
