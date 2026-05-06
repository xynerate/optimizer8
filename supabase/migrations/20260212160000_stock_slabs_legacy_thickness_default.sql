-- Legacy column "thickness" (app sends thickness_mm). Set default so insert succeeds.
ALTER TABLE public.stock_slabs ADD COLUMN IF NOT EXISTS thickness NUMERIC NOT NULL DEFAULT 20;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'stock_slabs' AND column_name = 'thickness') THEN
    ALTER TABLE public.stock_slabs ALTER COLUMN thickness SET DEFAULT 20;
  END IF;
END $$;
