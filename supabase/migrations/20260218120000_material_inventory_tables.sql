-- Material inventory hierarchy: Stone Type → Brand → Material Definition
-- Stone types: Natural, Engineered, Quartz

CREATE TABLE IF NOT EXISTS public.material_brands (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  stone_type TEXT NOT NULL CHECK (stone_type IN ('Natural', 'Engineered', 'Quartz')),
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_material_brands_stone_type ON public.material_brands(stone_type);

CREATE TABLE IF NOT EXISTS public.material_definitions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_id UUID NOT NULL REFERENCES public.material_brands(id) ON DELETE CASCADE,

  -- Material Info
  material_name TEXT NOT NULL,
  has_grain BOOLEAN NOT NULL DEFAULT false,
  grain_direction TEXT NOT NULL DEFAULT 'Doesn''t matter' CHECK (grain_direction IN ('Doesn''t matter', 'With grain', 'Against grain')),
  force_part_rotation BOOLEAN NOT NULL DEFAULT false,
  preferred_layout_mode TEXT NOT NULL DEFAULT 'Standard' CHECK (preferred_layout_mode IN ('Standard', 'Custom')),

  -- Dimensions (mm)
  thickness_mm NUMERIC NOT NULL DEFAULT 20,
  width_mm NUMERIC NOT NULL DEFAULT 3000,
  length_mm NUMERIC NOT NULL DEFAULT 1400,
  part_padding_mm NUMERIC NOT NULL DEFAULT 0,

  -- Inventory and Cost
  unit_cost NUMERIC NOT NULL DEFAULT 0,
  unit_type TEXT NOT NULL DEFAULT 'slab' CHECK (unit_type IN ('slab', 'square meter')),
  inventory_count INTEGER NOT NULL DEFAULT 0,
  can_buy_more BOOLEAN NOT NULL DEFAULT true,
  vendor_name TEXT DEFAULT '',
  markup_percentage NUMERIC NOT NULL DEFAULT 0,
  tax_rate_1 NUMERIC NOT NULL DEFAULT 0,
  tax_rate_2 NUMERIC NOT NULL DEFAULT 0,

  -- Trim Settings (mm)
  trim_left_right_mm NUMERIC NOT NULL DEFAULT 0,
  trim_top_bottom_mm NUMERIC NOT NULL DEFAULT 0,

  -- Reorder Logic
  reorder_threshold INTEGER NOT NULL DEFAULT 1,

  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_material_definitions_brand_id ON public.material_definitions(brand_id);

-- RLS policies (allow authenticated users full access; idempotent re-run)
ALTER TABLE public.material_brands ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.material_definitions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow read material_brands" ON public.material_brands;
DROP POLICY IF EXISTS "Allow insert material_brands" ON public.material_brands;
DROP POLICY IF EXISTS "Allow update material_brands" ON public.material_brands;
DROP POLICY IF EXISTS "Allow delete material_brands" ON public.material_brands;
CREATE POLICY "Allow read material_brands" ON public.material_brands FOR SELECT TO authenticated USING (true);
CREATE POLICY "Allow insert material_brands" ON public.material_brands FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Allow update material_brands" ON public.material_brands FOR UPDATE TO authenticated USING (true);
CREATE POLICY "Allow delete material_brands" ON public.material_brands FOR DELETE TO authenticated USING (true);

DROP POLICY IF EXISTS "Allow read material_definitions" ON public.material_definitions;
DROP POLICY IF EXISTS "Allow insert material_definitions" ON public.material_definitions;
DROP POLICY IF EXISTS "Allow update material_definitions" ON public.material_definitions;
DROP POLICY IF EXISTS "Allow delete material_definitions" ON public.material_definitions;
CREATE POLICY "Allow read material_definitions" ON public.material_definitions FOR SELECT TO authenticated USING (true);
CREATE POLICY "Allow insert material_definitions" ON public.material_definitions FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Allow update material_definitions" ON public.material_definitions FOR UPDATE TO authenticated USING (true);
CREATE POLICY "Allow delete material_definitions" ON public.material_definitions FOR DELETE TO authenticated USING (true);
