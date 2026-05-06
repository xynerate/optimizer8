-- Final guardrails for mixed legacy schemas.
-- Ensures all app-required projects/parts fields exist and PostgREST cache is refreshed.

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name = 'projects'
  ) THEN
    ALTER TABLE public.projects ADD COLUMN IF NOT EXISTS description TEXT;
    ALTER TABLE public.projects ADD COLUMN IF NOT EXISTS locked BOOLEAN;
    ALTER TABLE public.projects ADD COLUMN IF NOT EXISTS kerf_width_mm NUMERIC;

    UPDATE public.projects SET locked = false WHERE locked IS NULL;
    UPDATE public.projects SET kerf_width_mm = 3 WHERE kerf_width_mm IS NULL;

    ALTER TABLE public.projects ALTER COLUMN locked SET DEFAULT false;
    ALTER TABLE public.projects ALTER COLUMN kerf_width_mm SET DEFAULT 3;
    ALTER TABLE public.projects ALTER COLUMN locked SET NOT NULL;
    ALTER TABLE public.projects ALTER COLUMN kerf_width_mm SET NOT NULL;
  END IF;
END $$;

DO $$
BEGIN
  BEGIN
    CREATE TYPE public.shape_type AS ENUM ('rectangle', 'l_shape', 'circle', 'arc');
  EXCEPTION WHEN duplicate_object THEN
    NULL;
  END;
END $$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name = 'parts'
  ) THEN
    ALTER TABLE public.parts ADD COLUMN IF NOT EXISTS width_mm NUMERIC;
    ALTER TABLE public.parts ADD COLUMN IF NOT EXISTS length_mm NUMERIC;
    ALTER TABLE public.parts ADD COLUMN IF NOT EXISTS allow_rotation BOOLEAN;
    ALTER TABLE public.parts ADD COLUMN IF NOT EXISTS is_locked BOOLEAN;
    ALTER TABLE public.parts ADD COLUMN IF NOT EXISTS shape_type public.shape_type;
    ALTER TABLE public.parts ADD COLUMN IF NOT EXISTS shape_data JSONB;
    ALTER TABLE public.parts ADD COLUMN IF NOT EXISTS cutout_data JSONB;
    ALTER TABLE public.parts ADD COLUMN IF NOT EXISTS notes TEXT;
    ALTER TABLE public.parts ADD COLUMN IF NOT EXISTS position_x NUMERIC;
    ALTER TABLE public.parts ADD COLUMN IF NOT EXISTS position_y NUMERIC;
    ALTER TABLE public.parts ADD COLUMN IF NOT EXISTS rotation_degrees NUMERIC;
    ALTER TABLE public.parts ADD COLUMN IF NOT EXISTS sort_order INTEGER;

    -- Keep legacy columns present for older checks/triggers.
    ALTER TABLE public.parts ADD COLUMN IF NOT EXISTS width NUMERIC;
    ALTER TABLE public.parts ADD COLUMN IF NOT EXISTS length NUMERIC;
    ALTER TABLE public.parts ADD COLUMN IF NOT EXISTS locked BOOLEAN;

    UPDATE public.parts SET width_mm = COALESCE(width_mm, width, 0) WHERE width_mm IS NULL;
    UPDATE public.parts SET length_mm = COALESCE(length_mm, length, 0) WHERE length_mm IS NULL;
    UPDATE public.parts SET allow_rotation = true WHERE allow_rotation IS NULL;
    UPDATE public.parts SET is_locked = COALESCE(is_locked, locked, false) WHERE is_locked IS NULL;
    UPDATE public.parts SET shape_type = 'rectangle'::public.shape_type WHERE shape_type IS NULL;
    UPDATE public.parts SET rotation_degrees = 0 WHERE rotation_degrees IS NULL;
    UPDATE public.parts SET sort_order = 0 WHERE sort_order IS NULL;

    -- Normalize legacy dimensions so width <= length for older constraints.
    UPDATE public.parts
    SET width = LEAST(width_mm, length_mm),
        length = GREATEST(width_mm, length_mm)
    WHERE width IS DISTINCT FROM LEAST(width_mm, length_mm)
       OR length IS DISTINCT FROM GREATEST(width_mm, length_mm);

    UPDATE public.parts SET locked = COALESCE(locked, is_locked, false) WHERE locked IS NULL;

    ALTER TABLE public.parts ALTER COLUMN width_mm SET DEFAULT 0;
    ALTER TABLE public.parts ALTER COLUMN length_mm SET DEFAULT 0;
    ALTER TABLE public.parts ALTER COLUMN allow_rotation SET DEFAULT true;
    ALTER TABLE public.parts ALTER COLUMN is_locked SET DEFAULT false;
    ALTER TABLE public.parts ALTER COLUMN shape_type SET DEFAULT 'rectangle'::public.shape_type;
    ALTER TABLE public.parts ALTER COLUMN rotation_degrees SET DEFAULT 0;
    ALTER TABLE public.parts ALTER COLUMN sort_order SET DEFAULT 0;
    ALTER TABLE public.parts ALTER COLUMN width SET DEFAULT 0;
    ALTER TABLE public.parts ALTER COLUMN length SET DEFAULT 0;
    ALTER TABLE public.parts ALTER COLUMN locked SET DEFAULT false;

    ALTER TABLE public.parts ALTER COLUMN width_mm SET NOT NULL;
    ALTER TABLE public.parts ALTER COLUMN length_mm SET NOT NULL;
    ALTER TABLE public.parts ALTER COLUMN allow_rotation SET NOT NULL;
    ALTER TABLE public.parts ALTER COLUMN is_locked SET NOT NULL;
    ALTER TABLE public.parts ALTER COLUMN shape_type SET NOT NULL;
    ALTER TABLE public.parts ALTER COLUMN width SET NOT NULL;
    ALTER TABLE public.parts ALTER COLUMN length SET NOT NULL;
    ALTER TABLE public.parts ALTER COLUMN locked SET NOT NULL;
  END IF;
END $$;

DO $$
DECLARE
  r RECORD;
  def TEXT;
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name = 'parts'
  ) THEN
    RETURN;
  END IF;

  FOR r IN
    SELECT c.conname, c.oid
    FROM pg_constraint c
    WHERE c.conrelid = 'public.parts'::regclass
      AND c.contype = 'c'
  LOOP
    def := pg_get_constraintdef(r.oid);
    IF r.conname IN ('parts_width_check', 'parts_length_check')
       OR def ILIKE '%"width"%'
       OR def ILIKE '% width %'
       OR def ILIKE '%"length"%'
       OR def ILIKE '% length %'
    THEN
      EXECUTE format('ALTER TABLE public.parts DROP CONSTRAINT IF EXISTS %I', r.conname);
    END IF;
  END LOOP;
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
  NEW.shape_type := COALESCE(NEW.shape_type, 'rectangle'::public.shape_type);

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
