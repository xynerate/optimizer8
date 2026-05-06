-- Ensure stock_slabs has every column expected by the app.
-- Use when the table was created from an older/different schema and is missing columns.
-- All additions are IF NOT EXISTS so safe to run multiple times.

-- Required dimensions and identifiers (NOT NULL, so need DEFAULT for existing rows)
ALTER TABLE public.stock_slabs ADD COLUMN IF NOT EXISTS stone_type TEXT NOT NULL DEFAULT '';
ALTER TABLE public.stock_slabs ADD COLUMN IF NOT EXISTS stone_name TEXT NOT NULL DEFAULT '';
ALTER TABLE public.stock_slabs ADD COLUMN IF NOT EXISTS width_mm NUMERIC NOT NULL DEFAULT 0;
ALTER TABLE public.stock_slabs ADD COLUMN IF NOT EXISTS length_mm NUMERIC NOT NULL DEFAULT 0;
ALTER TABLE public.stock_slabs ADD COLUMN IF NOT EXISTS thickness_mm NUMERIC NOT NULL DEFAULT 20;
ALTER TABLE public.stock_slabs ADD COLUMN IF NOT EXISTS quantity INTEGER NOT NULL DEFAULT 1;

-- Optional pricing and metadata
ALTER TABLE public.stock_slabs ADD COLUMN IF NOT EXISTS primary_color TEXT;
ALTER TABLE public.stock_slabs ADD COLUMN IF NOT EXISTS secondary_color TEXT;
ALTER TABLE public.stock_slabs ADD COLUMN IF NOT EXISTS cost_per_unit NUMERIC;
ALTER TABLE public.stock_slabs ADD COLUMN IF NOT EXISTS charge_per_unit NUMERIC;
ALTER TABLE public.stock_slabs ADD COLUMN IF NOT EXISTS location TEXT;
ALTER TABLE public.stock_slabs ADD COLUMN IF NOT EXISTS notes TEXT;
ALTER TABLE public.stock_slabs ADD COLUMN IF NOT EXISTS image_url TEXT;

-- Timestamps (NOT NULL with DEFAULT)
ALTER TABLE public.stock_slabs ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE public.stock_slabs ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

-- Reservation tracking (from later migration)
ALTER TABLE public.stock_slabs ADD COLUMN IF NOT EXISTS reserved_quantity INTEGER NOT NULL DEFAULT 0;

-- Index for reserved_quantity if missing
CREATE INDEX IF NOT EXISTS idx_stock_slabs_reserved ON public.stock_slabs(reserved_quantity);
