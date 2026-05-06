-- Remove legacy dimension checks on parts that conflict with modern writes.
-- Legacy columns (width/length) are retained for compatibility and synced by trigger.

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
      RAISE NOTICE 'Dropping parts check constraint %: %', r.conname, def;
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
  -- Keep modern mm columns populated.
  NEW.width_mm := COALESCE(NEW.width_mm, NEW.width, 0);
  NEW.length_mm := COALESCE(NEW.length_mm, NEW.length, 0);

  -- Keep legacy columns populated and normalized as short/long edge.
  NEW.width := COALESCE(LEAST(NEW.width_mm, NEW.length_mm), 0);
  NEW.length := COALESCE(GREATEST(NEW.width_mm, NEW.length_mm), 0);

  -- Keep lock columns in sync across legacy and modern names.
  NEW.is_locked := COALESCE(NEW.is_locked, NEW.locked, false);
  NEW.locked := COALESCE(NEW.locked, NEW.is_locked, false);

  RETURN NEW;
END;
$$;

NOTIFY pgrst, 'reload schema';
