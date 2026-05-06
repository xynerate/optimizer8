-- Ensure remaining legacy-missing columns exist for app compatibility.

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name = 'off_cuts'
  ) THEN
    ALTER TABLE public.off_cuts ADD COLUMN IF NOT EXISTS primary_color TEXT;
    ALTER TABLE public.off_cuts ADD COLUMN IF NOT EXISTS secondary_color TEXT;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name = 'parts'
  ) THEN
    ALTER TABLE public.parts ADD COLUMN IF NOT EXISTS cutout_data JSONB;
    ALTER TABLE public.parts ADD COLUMN IF NOT EXISTS assigned_offcut_id UUID;

    IF EXISTS (
      SELECT 1
      FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_name = 'off_cuts'
    ) THEN
      IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'parts_assigned_offcut_id_fkey'
          AND conrelid = 'public.parts'::regclass
      ) THEN
        ALTER TABLE public.parts
          ADD CONSTRAINT parts_assigned_offcut_id_fkey
          FOREIGN KEY (assigned_offcut_id)
          REFERENCES public.off_cuts(id)
          ON DELETE SET NULL;
      END IF;
    END IF;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
