-- Ensure parts.allow_rotation exists on legacy databases where parts table predated this column.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name = 'parts'
  ) THEN
    ALTER TABLE public.parts ADD COLUMN IF NOT EXISTS allow_rotation BOOLEAN;
    UPDATE public.parts
    SET allow_rotation = true
    WHERE allow_rotation IS NULL;
    ALTER TABLE public.parts ALTER COLUMN allow_rotation SET DEFAULT true;
    ALTER TABLE public.parts ALTER COLUMN allow_rotation SET NOT NULL;
  END IF;
END $$;
