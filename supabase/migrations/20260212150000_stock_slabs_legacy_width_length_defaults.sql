-- Legacy columns: some schemas use "width" / "length" / "height" (not width_mm/length_mm).
-- App sends width_mm/length_mm; if DB has width/length NOT NULL, set defaults so insert succeeds.

ALTER TABLE public.stock_slabs ADD COLUMN IF NOT EXISTS width NUMERIC NOT NULL DEFAULT 0;
ALTER TABLE public.stock_slabs ADD COLUMN IF NOT EXISTS length NUMERIC NOT NULL DEFAULT 0;
ALTER TABLE public.stock_slabs ADD COLUMN IF NOT EXISTS height NUMERIC NOT NULL DEFAULT 20;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'stock_slabs' AND column_name = 'width') THEN
    ALTER TABLE public.stock_slabs ALTER COLUMN width SET DEFAULT 0;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'stock_slabs' AND column_name = 'length') THEN
    ALTER TABLE public.stock_slabs ALTER COLUMN length SET DEFAULT 0;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'stock_slabs' AND column_name = 'height') THEN
    ALTER TABLE public.stock_slabs ALTER COLUMN height SET DEFAULT 20;
  END IF;
END $$;
