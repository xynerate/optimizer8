import React, { useState } from "react";
import { useMaterialBrands, useMaterialDefinitions, useMaterialInventoryMutations } from "@/state";
import { InventoryTreeView } from "@/components/inventory/InventoryTreeView";
import { AddBrandDialog } from "@/components/inventory/AddBrandDialog";
import { EditBrandDialog } from "@/components/inventory/EditBrandDialog";
import { MaterialFormDialog } from "@/components/inventory/MaterialFormDialog";
import { ImportMaterialsCsvDialog } from "@/components/inventory/ImportMaterialsCsvDialog";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Layers, AlertTriangle, FileUp } from "lucide-react";
import type { StoneType } from "@/lib/material-inventory-types";
import type { Tables, TablesInsert } from "@/types/supabase";
import type { MaterialCsvRow } from "@/lib/materialCsv";

type MaterialBrand = Tables<"material_brands">;
type MaterialDefinition = Tables<"material_definitions">;

export default function MaterialInventory() {
  const { data: brands = [], isLoading: brandsLoading, error: brandsError } = useMaterialBrands();
  const { data: materials = [], isLoading: materialsLoading, error: materialsError } =
    useMaterialDefinitions();

  const {
    createBrand,
    updateBrand,
    deleteBrand,
    createMaterial,
    updateMaterial,
    deleteMaterial,
    bulkCreateBrands,
    bulkCreateMaterials,
  } = useMaterialInventoryMutations();

  const [addBrandOpen, setAddBrandOpen] = useState(false);
  const [importCsvOpen, setImportCsvOpen] = useState(false);
  const [addBrandStoneType, setAddBrandStoneType] = useState<StoneType>("Natural");
  const [editBrandOpen, setEditBrandOpen] = useState(false);
  const [editingBrand, setEditingBrand] = useState<MaterialBrand | null>(null);
  const [materialFormOpen, setMaterialFormOpen] = useState(false);
  const [materialFormBrandId, setMaterialFormBrandId] = useState<string | null>(null);
  const [editingMaterial, setEditingMaterial] = useState<MaterialDefinition | null>(null);

  const isLoading = brandsLoading || materialsLoading;
  const error = brandsError ?? materialsError;

  const handleAddBrand = (stoneType: StoneType) => {
    setAddBrandStoneType(stoneType);
    setAddBrandOpen(true);
  };

  const handleAddBrandSubmit = async (name: string) => {
    const maxOrder = brands
      .filter((b) => b.stone_type === addBrandStoneType)
      .reduce((m, b) => Math.max(m, b.sort_order), 0);
    await createBrand.mutateAsync({
      stone_type: addBrandStoneType,
      name,
      sort_order: maxOrder + 1,
    });
  };

  const handleEditBrand = (brand: MaterialBrand) => {
    setEditingBrand(brand);
    setEditBrandOpen(true);
  };

  const handleEditBrandSubmit = async (name: string) => {
    if (!editingBrand) return;
    await updateBrand.mutateAsync({ id: editingBrand.id, name });
    setEditingBrand(null);
  };

  const handleAddMaterial = (brandId: string) => {
    setMaterialFormBrandId(brandId);
    setEditingMaterial(null);
    setMaterialFormOpen(true);
  };

  const handleEditMaterial = (material: MaterialDefinition) => {
    setMaterialFormBrandId(material.brand_id);
    setEditingMaterial(material);
    setMaterialFormOpen(true);
  };

  const handleMaterialFormSubmit = async (
    data: Omit<MaterialDefinition, "id" | "brand_id" | "created_at" | "updated_at">
  ) => {
    if (!materialFormBrandId) return;
    const payload = {
      ...data,
      brand_id: materialFormBrandId,
    };
    if (editingMaterial) {
      await updateMaterial.mutateAsync({
        id: editingMaterial.id,
        ...payload,
      });
    } else {
      await createMaterial.mutateAsync(payload);
    }
    setMaterialFormOpen(false);
    setEditingMaterial(null);
    setMaterialFormBrandId(null);
  };

  const handleDeleteMaterial = async (material: MaterialDefinition) => {
    await deleteMaterial.mutateAsync(material.id);
  };

  const handleDeleteBrand = async (brand: MaterialBrand) => {
    await deleteBrand.mutateAsync(brand.id);
  };

  const handleImportMaterials = async (rows: MaterialCsvRow[]) => {
    if (rows.length === 0) return;
    const key = (stoneType: string, name: string) => `${stoneType}\t${name}`;
    const existingMap = new Map<string, string>();
    brands.forEach((b) => existingMap.set(key(b.stone_type, b.name), b.id));
    const needed = new Map<string, { stone_type: StoneType; brand_name: string }>();
    rows.forEach((r) => {
      const k = key(r.stone_type, r.brand_name);
      if (!existingMap.has(k)) needed.set(k, { stone_type: r.stone_type, brand_name: r.brand_name });
    });
    const toCreate = Array.from(needed.values());
    if (toCreate.length > 0) {
      const maxOrderByType = new Map<string, number>();
      brands.forEach((b) => {
        const m = maxOrderByType.get(b.stone_type) ?? 0;
        maxOrderByType.set(b.stone_type, Math.max(m, b.sort_order));
      });
      const newBrands = toCreate.map(({ stone_type, brand_name }, i) => {
        const order = (maxOrderByType.get(stone_type) ?? 0) + i + 1;
        return { stone_type, name: brand_name, sort_order: order };
      });
      const created = await bulkCreateBrands.mutateAsync(newBrands);
      created.forEach((b) => existingMap.set(key(b.stone_type, b.name), b.id));
    }
    type DefInsert = TablesInsert<"material_definitions">;
    const defs: Array<Omit<DefInsert, "id" | "created_at" | "updated_at">> = rows.map((r) => {
      const brandId = existingMap.get(key(r.stone_type, r.brand_name))!;
      const def: Record<string, unknown> = {
        brand_id: brandId,
        material_name: r.material_name,
      };
      if (r.has_grain !== null) def.has_grain = r.has_grain;
      if (r.grain_direction !== null) def.grain_direction = r.grain_direction;
      if (r.force_part_rotation !== null) def.force_part_rotation = r.force_part_rotation;
      if (r.preferred_layout_mode !== null) def.preferred_layout_mode = r.preferred_layout_mode;
      if (r.thickness_mm !== null) def.thickness_mm = r.thickness_mm;
      if (r.width_mm !== null) def.width_mm = r.width_mm;
      if (r.length_mm !== null) def.length_mm = r.length_mm;
      if (r.part_padding_mm !== null) def.part_padding_mm = r.part_padding_mm;
      if (r.unit_cost !== null) def.unit_cost = r.unit_cost;
      if (r.unit_type !== null) def.unit_type = r.unit_type;
      if (r.inventory_count !== null) def.inventory_count = r.inventory_count;
      def.can_buy_more = r.can_buy_more;
      if (r.vendor_name !== null) def.vendor_name = r.vendor_name;
      if (r.markup_percentage !== null) def.markup_percentage = r.markup_percentage;
      if (r.tax_rate_1 !== null) def.tax_rate_1 = r.tax_rate_1;
      if (r.tax_rate_2 !== null) def.tax_rate_2 = r.tax_rate_2;
      if (r.trim_left_right_mm !== null) def.trim_left_right_mm = r.trim_left_right_mm;
      if (r.trim_top_bottom_mm !== null) def.trim_top_bottom_mm = r.trim_top_bottom_mm;
      if (r.reorder_threshold !== null) def.reorder_threshold = r.reorder_threshold;
      return def as Omit<DefInsert, "id" | "created_at" | "updated_at">;
    });
    await bulkCreateMaterials.mutateAsync(defs);
  };

  const isDeleting =
    deleteBrand.isPending || deleteMaterial.isPending;

  if (error) {
    const errMsg = (error as Error)?.message ?? String(error);
    const isMissingTable = /does not exist|relation .* does not exist/i.test(errMsg);
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Layers className="h-7 w-7" />
            Material Inventory
          </h1>
        </div>
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>Error loading catalog</AlertTitle>
          <AlertDescription>
            {errMsg}
            {isMissingTable ? (
              <>
                {" "}
                Run the migration:{" "}
                <code className="text-xs bg-destructive/20 px-1 rounded">
                  20260218120000_material_inventory_tables.sql
                </code>
              </>
            ) : (
              <>
                {" "}
                Check that the migration was applied to the same Supabase project this app uses, and that you are signed in.
              </>
            )}
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Layers className="h-7 w-7" />
            Material Inventory
          </h1>
          <p className="text-muted-foreground">
            Manage by stone type (Natural, Engineered, Quartz), then brand name. Each material under a brand has its own slab size (dimensions)—add multiple materials per brand for different sizes.
          </p>
        </div>
        <Button
          variant="outline"
          className="gap-2 shrink-0"
          onClick={() => setImportCsvOpen(true)}
        >
          <FileUp className="h-4 w-4" />
          Import CSV
        </Button>
      </div>

      {!isLoading && brands.length === 0 && materials.length === 0 && (
        <Alert className="border-amber-500/50 bg-amber-500/10">
          <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400" />
          <AlertTitle>Catalog empty</AlertTitle>
          <AlertDescription>
            No brands or materials yet. Use &quot;Add first brand&quot; under each stone type below to start.
            If adding fails, run the database migration:{" "}
            <code className="text-xs bg-muted px-1 rounded">20260218120000_material_inventory_tables.sql</code>
          </AlertDescription>
        </Alert>
      )}

      {isLoading ? (
        <div className="space-y-4">
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
        </div>
      ) : (
        <InventoryTreeView
          brands={brands}
          materials={materials}
          onAddBrand={handleAddBrand}
          onAddMaterial={handleAddMaterial}
          onEditMaterial={handleEditMaterial}
          onEditBrand={handleEditBrand}
          onDeleteMaterial={handleDeleteMaterial}
          onDeleteBrand={handleDeleteBrand}
          isDeleting={isDeleting}
        />
      )}

      <AddBrandDialog
        open={addBrandOpen}
        onOpenChange={setAddBrandOpen}
        stoneType={addBrandStoneType}
        onSubmit={handleAddBrandSubmit}
        isSubmitting={createBrand.isPending}
      />

      <EditBrandDialog
        open={editBrandOpen}
        onOpenChange={(open) => {
          setEditBrandOpen(open);
          if (!open) setEditingBrand(null);
        }}
        brand={editingBrand}
        onSubmit={handleEditBrandSubmit}
        isSubmitting={updateBrand.isPending}
      />

      <ImportMaterialsCsvDialog
        open={importCsvOpen}
        onOpenChange={setImportCsvOpen}
        existingBrands={brands}
        onImport={handleImportMaterials}
        isImporting={bulkCreateBrands.isPending || bulkCreateMaterials.isPending}
      />

      {materialFormBrandId && (
        <MaterialFormDialog
          open={materialFormOpen}
          onOpenChange={(open) => {
            setMaterialFormOpen(open);
            if (!open) {
              setEditingMaterial(null);
              setMaterialFormBrandId(null);
            }
          }}
          brandId={materialFormBrandId}
          material={editingMaterial}
          onSubmit={handleMaterialFormSubmit}
          isSubmitting={createMaterial.isPending || updateMaterial.isPending}
        />
      )}
    </div>
  );
}
