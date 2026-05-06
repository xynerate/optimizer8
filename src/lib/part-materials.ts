import type { Tables } from "@/types/supabase";

type MaterialBrand = Tables<"material_brands">;
type MaterialDefinition = Tables<"material_definitions">;

export interface PartMaterialOption {
  id: string;
  brandId: string;
  brandName: string;
  stoneType: string;
  materialName: string;
  thicknessMm: number;
  forcePartRotation: boolean;
  label: string;
}

function normalizeText(value?: string | null): string {
  return (value ?? "").trim().toLowerCase();
}

export function buildPartMaterialOptions(
  brands: MaterialBrand[],
  definitions: MaterialDefinition[]
): PartMaterialOption[] {
  const brandById = new Map(brands.map((brand) => [brand.id, brand]));

  return definitions
    .map((definition) => {
      const brand = brandById.get(definition.brand_id);
      if (!brand) return null;

      return {
        id: definition.id,
        brandId: definition.brand_id,
        brandName: brand.name,
        stoneType: brand.stone_type,
        materialName: definition.material_name,
        thicknessMm: Number(definition.thickness_mm) || 0,
        forcePartRotation: Boolean(definition.force_part_rotation),
        label: `${brand.stone_type} / ${brand.name} / ${definition.material_name} (${definition.thickness_mm} mm)`,
      } satisfies PartMaterialOption;
    })
    .filter((option): option is PartMaterialOption => option != null)
    .sort((a, b) => a.label.localeCompare(b.label));
}

export function resolvePartMaterialOption(
  input: {
    materialDefinitionId?: string | null;
    stoneType?: string | null;
    materialName?: string | null;
    thicknessMm?: number | null;
  },
  options: PartMaterialOption[]
): PartMaterialOption | null {
  if (input.materialDefinitionId) {
    return options.find((option) => option.id === input.materialDefinitionId) ?? null;
  }

  const stoneType = normalizeText(input.stoneType);
  const materialName = normalizeText(input.materialName);
  const thicknessMm = input.thicknessMm == null ? null : Number(input.thicknessMm);
  if (!stoneType || !materialName || thicknessMm == null || !Number.isFinite(thicknessMm)) {
    return null;
  }

  return (
    options.find(
      (option) =>
        normalizeText(option.stoneType) === stoneType &&
        normalizeText(option.materialName) === materialName &&
        Number(option.thicknessMm) === thicknessMm
    ) ?? null
  );
}

export function formatPartMaterialSummary(input: {
  materialName?: string | null;
  stoneType?: string | null;
  thicknessMm?: number | null;
}): string {
  if (!input.materialName || !input.stoneType || input.thicknessMm == null) {
    return "Material unassigned";
  }

  return `${input.materialName} | ${input.stoneType} | ${input.thicknessMm} mm`;
}
