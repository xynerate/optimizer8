import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Tables, TablesInsert, TablesUpdate } from "@/types/supabase";
import { toast } from "sonner";
import type { StoneType } from "@/lib/material-inventory-types";

type MaterialBrand = Tables<"material_brands">;
type MaterialDefinition = Tables<"material_definitions">;
type BrandInsert = TablesInsert<"material_brands">;
type BrandUpdate = TablesUpdate<"material_brands">;
type DefinitionInsert = TablesInsert<"material_definitions">;
type DefinitionUpdate = TablesUpdate<"material_definitions">;

const QUERY_KEY_BRANDS = ["material-brands"];
const QUERY_KEY_DEFINITIONS = ["material-definitions"];

function isMissingTableError(err: unknown): boolean {
  const msg = (err as { message?: string })?.message ?? "";
  return (
    /relation ["']?material_brands["']? does not exist/i.test(msg) ||
    /relation ["']?material_definitions["']? does not exist/i.test(msg) ||
    /does not exist/i.test(msg)
  );
}

export function useMaterialBrands(stoneType?: StoneType) {
  return useQuery({
    queryKey: [...QUERY_KEY_BRANDS, stoneType ?? "all"],
    queryFn: async () => {
      let q = supabase
        .from("material_brands")
        .select("*")
        .order("sort_order")
        .order("name");
      if (stoneType) {
        q = q.eq("stone_type", stoneType);
      }
      const { data, error } = await q;
      if (error) {
        if (isMissingTableError(error)) return [] as MaterialBrand[];
        throw error;
      }
      return data as MaterialBrand[];
    },
    retry: (_, error) => !isMissingTableError(error),
  });
}

export function useMaterialDefinitions(brandId?: string | null) {
  return useQuery({
    queryKey: [...QUERY_KEY_DEFINITIONS, brandId ?? "all"],
    queryFn: async () => {
      let q = supabase
        .from("material_definitions")
        .select("*")
        .order("material_name");
      if (brandId) {
        q = q.eq("brand_id", brandId);
      }
      const { data, error } = await q;
      if (error) {
        if (isMissingTableError(error)) return [] as MaterialDefinition[];
        throw error;
      }
      return data as MaterialDefinition[];
    },
    retry: (_, error) => !isMissingTableError(error),
  });
}

export function useMaterialInventoryMutations() {
  const queryClient = useQueryClient();

  const createBrand = useMutation({
    mutationFn: async (brand: Omit<BrandInsert, "id" | "created_at" | "updated_at">) => {
      const { data, error } = await supabase
        .from("material_brands")
        .insert(brand)
        .select()
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEY_BRANDS });
      toast.success("Brand added");
    },
    onError: (e: unknown) => {
      toast.error((e as Error)?.message ?? "Failed to add brand");
    },
  });

  const updateBrand = useMutation({
    mutationFn: async ({ id, ...updates }: BrandUpdate & { id: string }) => {
      const { data, error } = await supabase
        .from("material_brands")
        .update(updates)
        .eq("id", id)
        .select()
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEY_BRANDS });
      toast.success("Brand updated");
    },
    onError: (e: unknown) => {
      toast.error((e as Error)?.message ?? "Failed to update brand");
    },
  });

  const deleteBrand = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("material_brands").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEY_BRANDS });
      queryClient.invalidateQueries({ queryKey: QUERY_KEY_DEFINITIONS });
      toast.success("Brand deleted");
    },
    onError: (e: unknown) => {
      toast.error((e as Error)?.message ?? "Failed to delete brand");
    },
  });

  const createMaterial = useMutation({
    mutationFn: async (def: Omit<DefinitionInsert, "id" | "created_at" | "updated_at">) => {
      const { data, error } = await supabase
        .from("material_definitions")
        .insert(def)
        .select()
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEY_DEFINITIONS });
      toast.success("Material added");
    },
    onError: (e: unknown) => {
      toast.error((e as Error)?.message ?? "Failed to add material");
    },
  });

  const updateMaterial = useMutation({
    mutationFn: async ({ id, ...updates }: DefinitionUpdate & { id: string }) => {
      const { name: _n, ...cleanUpdates } = updates as Record<string, unknown>;
      const { data, error } = await supabase
        .from("material_definitions")
        .update(cleanUpdates as DefinitionUpdate)
        .eq("id", id)
        .select()
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEY_DEFINITIONS });
      toast.success("Material updated");
    },
    onError: (e: unknown) => {
      toast.error((e as Error)?.message ?? "Failed to update material");
    },
  });

  const deleteMaterial = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("material_definitions").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEY_DEFINITIONS });
      toast.success("Material deleted");
    },
    onError: (e: unknown) => {
      toast.error((e as Error)?.message ?? "Failed to delete material");
    },
  });

  const bulkCreateBrands = useMutation({
    mutationFn: async (brands: Array<Omit<BrandInsert, "id" | "created_at" | "updated_at">>) => {
      if (brands.length === 0) return [] as MaterialBrand[];
      const { data, error } = await supabase
        .from("material_brands")
        .insert(brands)
        .select("id, stone_type, name");
      if (error) throw error;
      return data as MaterialBrand[];
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEY_BRANDS });
    },
    onError: (e: unknown) => {
      toast.error((e as Error)?.message ?? "Failed to add brands");
    },
  });

  const bulkCreateMaterials = useMutation({
    mutationFn: async (defs: Array<Omit<DefinitionInsert, "id" | "created_at" | "updated_at">>) => {
      if (defs.length === 0) return { count: 0 };
      const cleanDefs = defs.map((d) => {
        const { name: _n, ...rest } = d as Record<string, unknown>;
        return rest;
      });
      const { data, error } = await supabase
        .from("material_definitions")
        .insert(cleanDefs as DefinitionInsert[])
        .select("id");
      if (error) throw error;
      return { count: data?.length ?? defs.length };
    },
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEY_DEFINITIONS });
      toast.success(`${result.count} material(s) imported`);
    },
    onError: (e: unknown) => {
      toast.error((e as Error)?.message ?? "Failed to import materials");
    },
  });

  return {
    createBrand,
    updateBrand,
    deleteBrand,
    createMaterial,
    updateMaterial,
    deleteMaterial,
    bulkCreateBrands,
    bulkCreateMaterials,
  };
}
