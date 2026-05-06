-- Ensure slab_number has a default so app inserts (which don't send it) get a value.
-- Add column if missing; set default if it already exists.
ALTER TABLE public.stock_slabs ADD COLUMN IF NOT EXISTS slab_number TEXT;

ALTER TABLE public.stock_slabs
  ALTER COLUMN slab_number SET DEFAULT ('SLAB-' || replace(gen_random_uuid()::text, '-', ''));
