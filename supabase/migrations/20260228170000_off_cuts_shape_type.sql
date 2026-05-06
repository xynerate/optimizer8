-- Add shape_type and shape_data to off_cuts for L-shaped (and other) off-cuts.
-- Reuses the existing shape_type enum from parts.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'off_cuts' AND column_name = 'shape_type'
  ) THEN
    ALTER TABLE public.off_cuts
      ADD COLUMN shape_type public.shape_type NOT NULL DEFAULT 'rectangle';
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'off_cuts' AND column_name = 'shape_data'
  ) THEN
    ALTER TABLE public.off_cuts
      ADD COLUMN shape_data jsonb;
  END IF;
END $$;

COMMENT ON COLUMN public.off_cuts.shape_type IS 'rectangle, l_shape, circle, or arc';
COMMENT ON COLUMN public.off_cuts.shape_data IS 'For l_shape: { mainWidth, mainHeight, cutoutWidth, cutoutHeight, cutoutPosition }';

NOTIFY pgrst, 'reload schema';
