/**
 * Material inventory types and calculation helpers.
 * Hierarchy: Stone Type (Natural | Engineered | Quartz) → Brand → Material
 */

export const STONE_TYPES = ['Natural', 'Engineered', 'Quartz'] as const;
export type StoneType = (typeof STONE_TYPES)[number];

export const GRAIN_DIRECTIONS = ["Doesn't matter", 'With grain', 'Against grain'] as const;
export type GrainDirection = (typeof GRAIN_DIRECTIONS)[number];

export const LAYOUT_MODES = ['Standard', 'Custom'] as const;
export type LayoutMode = (typeof LAYOUT_MODES)[number];

export const UNIT_TYPES = ['slab', 'square meter'] as const;
export type UnitType = (typeof UNIT_TYPES)[number];

export interface MaterialBrand {
  id: string;
  stone_type: StoneType;
  name: string;
  sort_order: number;
  created_at?: string;
  updated_at?: string;
}

export interface MaterialDefinition {
  id: string;
  brand_id: string;

  // Material Info
  material_name: string;
  has_grain: boolean;
  grain_direction: GrainDirection;
  force_part_rotation: boolean;
  preferred_layout_mode: LayoutMode;

  // Dimensions (mm)
  thickness_mm: number;
  width_mm: number;
  length_mm: number;
  part_padding_mm: number;

  // Inventory and Cost
  unit_cost: number;
  unit_type: UnitType;
  inventory_count: number;
  can_buy_more: boolean | null;
  vendor_name: string;
  markup_percentage: number;
  tax_rate_1: number;
  tax_rate_2: number;

  // Trim Settings (mm)
  trim_left_right_mm: number;
  trim_top_bottom_mm: number;

  // Reorder Logic
  reorder_threshold: number;

  created_at?: string;
  updated_at?: string;
}

/** Computed: effectiveCost = unitCost * (1 + markup/100) * (1 + tax1/100 + tax2/100) */
export function calcEffectiveCost(m: MaterialDefinition): number {
  return (
    m.unit_cost *
    (1 + m.markup_percentage / 100) *
    (1 + m.tax_rate_1 / 100 + m.tax_rate_2 / 100)
  );
}

/** Computed: area = width * length (mm²) */
export function calcArea(m: MaterialDefinition): number {
  return m.width_mm * m.length_mm;
}

/** Computed: volume = width * length * thickness (mm³) */
export function calcVolume(m: MaterialDefinition): number {
  return m.width_mm * m.length_mm * m.thickness_mm;
}

/** Reorder alert: inventoryCount < threshold AND canBuyMore */
export function shouldReorder(m: MaterialDefinition): boolean {
  return m.inventory_count < m.reorder_threshold && (m.can_buy_more ?? false);
}

export interface MaterialDefinitionInsert
  extends Omit<MaterialDefinition, 'id' | 'created_at' | 'updated_at'> {}

export interface MaterialDefinitionUpdate
  extends Partial<Omit<MaterialDefinition, 'id' | 'brand_id' | 'created_at'>> {}
