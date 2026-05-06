-- Ensure every column that the add-slab form might touch (or legacy names) has a DEFAULT.
-- Form sends: stone_type, stone_name, width_mm, length_mm, thickness_mm, quantity,
--             primary_color, secondary_color, cost_per_unit, charge_per_unit, location, notes.
-- DB may use legacy names: width, length, thickness, height, name, type, slab_number.
-- This adds any missing columns and sets DEFAULT on all so NOT NULL is never violated.

-- Add every possible column (app and legacy names) if missing
ALTER TABLE public.stock_slabs ADD COLUMN IF NOT EXISTS slab_number TEXT DEFAULT ('SLAB-' || replace(gen_random_uuid()::text, '-', ''));
ALTER TABLE public.stock_slabs ADD COLUMN IF NOT EXISTS stone_type TEXT NOT NULL DEFAULT '';
ALTER TABLE public.stock_slabs ADD COLUMN IF NOT EXISTS stone_name TEXT NOT NULL DEFAULT '';
ALTER TABLE public.stock_slabs ADD COLUMN IF NOT EXISTS type TEXT NOT NULL DEFAULT '';
ALTER TABLE public.stock_slabs ADD COLUMN IF NOT EXISTS name TEXT NOT NULL DEFAULT '';
ALTER TABLE public.stock_slabs ADD COLUMN IF NOT EXISTS width_mm NUMERIC NOT NULL DEFAULT 0;
ALTER TABLE public.stock_slabs ADD COLUMN IF NOT EXISTS length_mm NUMERIC NOT NULL DEFAULT 0;
ALTER TABLE public.stock_slabs ADD COLUMN IF NOT EXISTS thickness_mm NUMERIC NOT NULL DEFAULT 20;
ALTER TABLE public.stock_slabs ADD COLUMN IF NOT EXISTS width NUMERIC NOT NULL DEFAULT 0;
ALTER TABLE public.stock_slabs ADD COLUMN IF NOT EXISTS length NUMERIC NOT NULL DEFAULT 0;
ALTER TABLE public.stock_slabs ADD COLUMN IF NOT EXISTS thickness NUMERIC NOT NULL DEFAULT 20;
ALTER TABLE public.stock_slabs ADD COLUMN IF NOT EXISTS height NUMERIC NOT NULL DEFAULT 20;
ALTER TABLE public.stock_slabs ADD COLUMN IF NOT EXISTS quantity INTEGER NOT NULL DEFAULT 1;
ALTER TABLE public.stock_slabs ADD COLUMN IF NOT EXISTS primary_color TEXT;
ALTER TABLE public.stock_slabs ADD COLUMN IF NOT EXISTS secondary_color TEXT;
ALTER TABLE public.stock_slabs ADD COLUMN IF NOT EXISTS cost_per_unit NUMERIC;
ALTER TABLE public.stock_slabs ADD COLUMN IF NOT EXISTS charge_per_unit NUMERIC;
ALTER TABLE public.stock_slabs ADD COLUMN IF NOT EXISTS location TEXT;
ALTER TABLE public.stock_slabs ADD COLUMN IF NOT EXISTS notes TEXT;
ALTER TABLE public.stock_slabs ADD COLUMN IF NOT EXISTS image_url TEXT;
ALTER TABLE public.stock_slabs ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE public.stock_slabs ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE public.stock_slabs ADD COLUMN IF NOT EXISTS reserved_quantity INTEGER NOT NULL DEFAULT 0;

-- Set DEFAULT on every column that might already exist as NOT NULL (so inserts succeed when app omits)
DO $$
DECLARE
  col TEXT;
  default_sql TEXT;
BEGIN
  FOR col IN SELECT column_name FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'stock_slabs'
  LOOP
    BEGIN
      CASE col
        WHEN 'slab_number' THEN default_sql := 'ALTER TABLE public.stock_slabs ALTER COLUMN slab_number SET DEFAULT (''SLAB-'' || replace(gen_random_uuid()::text, ''-'', ''))';
        WHEN 'stone_type', 'type' THEN default_sql := 'ALTER TABLE public.stock_slabs ALTER COLUMN ' || quote_ident(col) || ' SET DEFAULT ''''';
        WHEN 'stone_name', 'name' THEN default_sql := 'ALTER TABLE public.stock_slabs ALTER COLUMN ' || quote_ident(col) || ' SET DEFAULT ''''';
        WHEN 'width_mm', 'width', 'length_mm', 'length' THEN default_sql := 'ALTER TABLE public.stock_slabs ALTER COLUMN ' || quote_ident(col) || ' SET DEFAULT 0';
        WHEN 'thickness_mm', 'thickness', 'height' THEN default_sql := 'ALTER TABLE public.stock_slabs ALTER COLUMN ' || quote_ident(col) || ' SET DEFAULT 20';
        WHEN 'quantity' THEN default_sql := 'ALTER TABLE public.stock_slabs ALTER COLUMN quantity SET DEFAULT 1';
        WHEN 'created_at', 'updated_at' THEN default_sql := 'ALTER TABLE public.stock_slabs ALTER COLUMN ' || quote_ident(col) || ' SET DEFAULT now()';
        WHEN 'reserved_quantity' THEN default_sql := 'ALTER TABLE public.stock_slabs ALTER COLUMN reserved_quantity SET DEFAULT 0';
        ELSE default_sql := NULL;
      END CASE;
      IF default_sql IS NOT NULL THEN
        EXECUTE default_sql;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      NULL; -- skip if column type doesn't allow default or other issue
    END;
  END LOOP;
END $$;

CREATE INDEX IF NOT EXISTS idx_stock_slabs_reserved ON public.stock_slabs(reserved_quantity);
