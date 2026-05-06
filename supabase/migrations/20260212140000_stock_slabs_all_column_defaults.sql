-- Ensure every stock_slabs column exists and has a DEFAULT so app inserts never hit not-null.
-- 1) Add any missing columns with defaults.
-- 2) Set DEFAULT on all columns that may be NOT NULL (fixes existing columns created without default).

-- Add missing columns (no-op if present)
ALTER TABLE public.stock_slabs ADD COLUMN IF NOT EXISTS slab_number TEXT DEFAULT ('SLAB-' || replace(gen_random_uuid()::text, '-', ''));
ALTER TABLE public.stock_slabs ADD COLUMN IF NOT EXISTS stone_type TEXT NOT NULL DEFAULT '';
ALTER TABLE public.stock_slabs ADD COLUMN IF NOT EXISTS stone_name TEXT NOT NULL DEFAULT '';
ALTER TABLE public.stock_slabs ADD COLUMN IF NOT EXISTS primary_color TEXT;
ALTER TABLE public.stock_slabs ADD COLUMN IF NOT EXISTS secondary_color TEXT;
ALTER TABLE public.stock_slabs ADD COLUMN IF NOT EXISTS width_mm NUMERIC NOT NULL DEFAULT 0;
ALTER TABLE public.stock_slabs ADD COLUMN IF NOT EXISTS length_mm NUMERIC NOT NULL DEFAULT 0;
ALTER TABLE public.stock_slabs ADD COLUMN IF NOT EXISTS thickness_mm NUMERIC NOT NULL DEFAULT 20;
ALTER TABLE public.stock_slabs ADD COLUMN IF NOT EXISTS quantity INTEGER NOT NULL DEFAULT 1;
ALTER TABLE public.stock_slabs ADD COLUMN IF NOT EXISTS cost_per_unit NUMERIC;
ALTER TABLE public.stock_slabs ADD COLUMN IF NOT EXISTS charge_per_unit NUMERIC;
ALTER TABLE public.stock_slabs ADD COLUMN IF NOT EXISTS location TEXT;
ALTER TABLE public.stock_slabs ADD COLUMN IF NOT EXISTS notes TEXT;
ALTER TABLE public.stock_slabs ADD COLUMN IF NOT EXISTS image_url TEXT;
ALTER TABLE public.stock_slabs ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE public.stock_slabs ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE public.stock_slabs ADD COLUMN IF NOT EXISTS reserved_quantity INTEGER NOT NULL DEFAULT 0;

-- Set defaults on existing columns (so NOT NULL is satisfied when app omits value)
ALTER TABLE public.stock_slabs ALTER COLUMN slab_number SET DEFAULT ('SLAB-' || replace(gen_random_uuid()::text, '-', ''));
ALTER TABLE public.stock_slabs ALTER COLUMN stone_type SET DEFAULT '';
ALTER TABLE public.stock_slabs ALTER COLUMN stone_name SET DEFAULT '';
ALTER TABLE public.stock_slabs ALTER COLUMN width_mm SET DEFAULT 0;
ALTER TABLE public.stock_slabs ALTER COLUMN length_mm SET DEFAULT 0;
ALTER TABLE public.stock_slabs ALTER COLUMN thickness_mm SET DEFAULT 20;
ALTER TABLE public.stock_slabs ALTER COLUMN quantity SET DEFAULT 1;
ALTER TABLE public.stock_slabs ALTER COLUMN created_at SET DEFAULT now();
ALTER TABLE public.stock_slabs ALTER COLUMN updated_at SET DEFAULT now();
ALTER TABLE public.stock_slabs ALTER COLUMN reserved_quantity SET DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_stock_slabs_reserved ON public.stock_slabs(reserved_quantity);
