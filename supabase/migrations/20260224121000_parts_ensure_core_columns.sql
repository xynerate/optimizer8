-- Normalize legacy parts table to the column set expected by the app.
-- Handles installations where parts uses width/length/locked columns.
DO $$
DECLARE
  has_parts BOOLEAN;
  has_width BOOLEAN;
  has_length BOOLEAN;
  has_locked BOOLEAN;
BEGIN
  -- Ensure enum exists on projects created before this type.
  BEGIN
    CREATE TYPE public.shape_type AS ENUM ('rectangle', 'l_shape', 'circle', 'arc');
  EXCEPTION WHEN duplicate_object THEN
    NULL;
  END;

  SELECT EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name = 'parts'
  ) INTO has_parts;

  IF NOT has_parts THEN
    RETURN;
  END IF;

  ALTER TABLE public.parts ADD COLUMN IF NOT EXISTS width_mm NUMERIC;
  ALTER TABLE public.parts ADD COLUMN IF NOT EXISTS length_mm NUMERIC;
  ALTER TABLE public.parts ADD COLUMN IF NOT EXISTS shape_data JSONB;
  ALTER TABLE public.parts ADD COLUMN IF NOT EXISTS is_locked BOOLEAN;
  ALTER TABLE public.parts ADD COLUMN IF NOT EXISTS position_x NUMERIC;
  ALTER TABLE public.parts ADD COLUMN IF NOT EXISTS position_y NUMERIC;
  ALTER TABLE public.parts ADD COLUMN IF NOT EXISTS rotation_degrees NUMERIC;
  ALTER TABLE public.parts ADD COLUMN IF NOT EXISTS notes TEXT;
  ALTER TABLE public.parts ADD COLUMN IF NOT EXISTS allow_rotation BOOLEAN;
  ALTER TABLE public.parts ADD COLUMN IF NOT EXISTS shape_type public.shape_type;

  SELECT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'parts'
      AND column_name = 'width'
  ) INTO has_width;

  IF has_width THEN
    EXECUTE 'UPDATE public.parts SET width_mm = COALESCE(width_mm, "width"::numeric) WHERE width_mm IS NULL';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'parts'
      AND column_name = 'length'
  ) INTO has_length;

  IF has_length THEN
    EXECUTE 'UPDATE public.parts SET length_mm = COALESCE(length_mm, "length"::numeric) WHERE length_mm IS NULL';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'parts'
      AND column_name = 'locked'
  ) INTO has_locked;

  IF has_locked THEN
    EXECUTE 'UPDATE public.parts SET is_locked = COALESCE(is_locked, "locked"::boolean) WHERE is_locked IS NULL';
  END IF;

  UPDATE public.parts SET width_mm = 0 WHERE width_mm IS NULL;
  UPDATE public.parts SET length_mm = 0 WHERE length_mm IS NULL;
  UPDATE public.parts SET allow_rotation = true WHERE allow_rotation IS NULL;
  UPDATE public.parts SET is_locked = false WHERE is_locked IS NULL;
  UPDATE public.parts SET shape_type = 'rectangle'::public.shape_type WHERE shape_type IS NULL;
  UPDATE public.parts SET rotation_degrees = 0 WHERE rotation_degrees IS NULL;

  ALTER TABLE public.parts ALTER COLUMN width_mm SET DEFAULT 0;
  ALTER TABLE public.parts ALTER COLUMN length_mm SET DEFAULT 0;
  ALTER TABLE public.parts ALTER COLUMN allow_rotation SET DEFAULT true;
  ALTER TABLE public.parts ALTER COLUMN is_locked SET DEFAULT false;
  ALTER TABLE public.parts ALTER COLUMN shape_type SET DEFAULT 'rectangle'::public.shape_type;
  ALTER TABLE public.parts ALTER COLUMN rotation_degrees SET DEFAULT 0;

  ALTER TABLE public.parts ALTER COLUMN width_mm SET NOT NULL;
  ALTER TABLE public.parts ALTER COLUMN length_mm SET NOT NULL;
  ALTER TABLE public.parts ALTER COLUMN allow_rotation SET NOT NULL;
  ALTER TABLE public.parts ALTER COLUMN is_locked SET NOT NULL;
  ALTER TABLE public.parts ALTER COLUMN shape_type SET NOT NULL;
END $$;

NOTIFY pgrst, 'reload schema';
