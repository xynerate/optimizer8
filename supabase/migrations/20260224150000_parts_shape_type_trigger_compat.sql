-- Fix mixed-schema compatibility for parts.shape_type in trigger logic.
-- Some legacy databases have parts.shape_type as varchar instead of enum.
-- COALESCE(varchar, enum) fails, so avoid enum-casting inside trigger assignment.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name = 'parts'
  ) THEN
    RETURN;
  END IF;

  -- Ensure column exists for trigger compatibility on older schemas.
  ALTER TABLE public.parts ADD COLUMN IF NOT EXISTS shape_type TEXT;
END $$;

CREATE OR REPLACE FUNCTION public.sync_parts_dimension_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  NEW.width_mm := COALESCE(NEW.width_mm, NEW.width, 0);
  NEW.length_mm := COALESCE(NEW.length_mm, NEW.length, 0);
  NEW.width := COALESCE(LEAST(NEW.width_mm, NEW.length_mm), 0);
  NEW.length := COALESCE(GREATEST(NEW.width_mm, NEW.length_mm), 0);
  NEW.is_locked := COALESCE(NEW.is_locked, NEW.locked, false);
  NEW.locked := COALESCE(NEW.locked, NEW.is_locked, false);
  NEW.allow_rotation := COALESCE(NEW.allow_rotation, true);

  IF NEW.shape_type IS NULL OR NULLIF(BTRIM(NEW.shape_type::text), '') IS NULL THEN
    NEW.shape_type := 'rectangle';
  END IF;

  RETURN NEW;
END;
$$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name = 'parts'
  ) THEN
    DROP TRIGGER IF EXISTS sync_parts_dimension_columns ON public.parts;
    CREATE TRIGGER sync_parts_dimension_columns
      BEFORE INSERT OR UPDATE ON public.parts
      FOR EACH ROW
      EXECUTE FUNCTION public.sync_parts_dimension_columns();
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
