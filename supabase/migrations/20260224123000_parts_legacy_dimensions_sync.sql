-- Keep legacy parts columns (width, length, locked) in sync with modern columns.
-- This supports mixed deployments where constraints still exist on legacy columns.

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

  ALTER TABLE public.parts ADD COLUMN IF NOT EXISTS width NUMERIC;
  ALTER TABLE public.parts ADD COLUMN IF NOT EXISTS length NUMERIC;
  ALTER TABLE public.parts ADD COLUMN IF NOT EXISTS locked BOOLEAN;

  UPDATE public.parts
  SET width = COALESCE(width, width_mm, 0)
  WHERE width IS NULL;

  UPDATE public.parts
  SET length = COALESCE(length, length_mm, 0)
  WHERE length IS NULL;

  UPDATE public.parts
  SET locked = COALESCE(locked, is_locked, false)
  WHERE locked IS NULL;

  ALTER TABLE public.parts ALTER COLUMN width SET DEFAULT 0;
  ALTER TABLE public.parts ALTER COLUMN length SET DEFAULT 0;
  ALTER TABLE public.parts ALTER COLUMN locked SET DEFAULT false;
END $$;

CREATE OR REPLACE FUNCTION public.sync_parts_dimension_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  -- Backfill both modern and legacy columns so either write shape works.
  NEW.width_mm := COALESCE(NEW.width_mm, NEW.width, 0);
  NEW.length_mm := COALESCE(NEW.length_mm, NEW.length, 0);
  NEW.width := COALESCE(NEW.width, NEW.width_mm, 0);
  NEW.length := COALESCE(NEW.length, NEW.length_mm, 0);
  NEW.is_locked := COALESCE(NEW.is_locked, NEW.locked, false);
  NEW.locked := COALESCE(NEW.locked, NEW.is_locked, false);

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS sync_parts_dimension_columns ON public.parts;
CREATE TRIGGER sync_parts_dimension_columns
  BEFORE INSERT OR UPDATE ON public.parts
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_parts_dimension_columns();

NOTIFY pgrst, 'reload schema';
