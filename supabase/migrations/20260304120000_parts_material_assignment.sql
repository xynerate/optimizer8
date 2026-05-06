-- Explicit part material assignment.
-- Adds a direct link from parts to material_definitions plus denormalized snapshot fields
-- used by the optimizer and UI.

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name = 'parts'
  ) THEN
    ALTER TABLE public.parts
      ADD COLUMN IF NOT EXISTS material_definition_id UUID,
      ADD COLUMN IF NOT EXISTS material_name TEXT,
      ADD COLUMN IF NOT EXISTS stone_type TEXT,
      ADD COLUMN IF NOT EXISTS thickness_mm NUMERIC;

    IF NOT EXISTS (
      SELECT 1
      FROM pg_constraint
      WHERE conname = 'parts_material_definition_id_fkey'
    ) THEN
      ALTER TABLE public.parts
        ADD CONSTRAINT parts_material_definition_id_fkey
        FOREIGN KEY (material_definition_id)
        REFERENCES public.material_definitions(id)
        ON DELETE SET NULL;
    END IF;

    CREATE INDEX IF NOT EXISTS idx_parts_material_definition_id
      ON public.parts(material_definition_id);

    CREATE INDEX IF NOT EXISTS idx_parts_material_signature
      ON public.parts(stone_type, material_name, thickness_mm);
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.sync_part_material_snapshot()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  material_row RECORD;
BEGIN
  IF NEW.material_definition_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT
    md.material_name,
    md.thickness_mm,
    mb.stone_type
  INTO material_row
  FROM public.material_definitions md
  JOIN public.material_brands mb
    ON mb.id = md.brand_id
  WHERE md.id = NEW.material_definition_id;

  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  NEW.material_name := material_row.material_name;
  NEW.thickness_mm := material_row.thickness_mm;
  NEW.stone_type := material_row.stone_type;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS parts_sync_material_snapshot ON public.parts;
CREATE TRIGGER parts_sync_material_snapshot
BEFORE INSERT OR UPDATE OF material_definition_id
ON public.parts
FOR EACH ROW
EXECUTE FUNCTION public.sync_part_material_snapshot();

UPDATE public.parts p
SET
  material_name = md.material_name,
  stone_type = mb.stone_type,
  thickness_mm = md.thickness_mm
FROM public.material_definitions md
JOIN public.material_brands mb
  ON mb.id = md.brand_id
WHERE p.material_definition_id = md.id
  AND (
    p.material_name IS DISTINCT FROM md.material_name
    OR p.stone_type IS DISTINCT FROM mb.stone_type
    OR p.thickness_mm IS DISTINCT FROM md.thickness_mm
  );

UPDATE public.parts p
SET
  material_name = COALESCE(p.material_name, s.stone_name),
  stone_type = COALESCE(p.stone_type, s.stone_type),
  thickness_mm = COALESCE(p.thickness_mm, s.thickness_mm)
FROM public.stock_slabs s
WHERE p.assigned_slab_id = s.id
  AND (
    p.material_name IS NULL
    OR p.stone_type IS NULL
    OR p.thickness_mm IS NULL
  );

UPDATE public.parts p
SET
  material_name = COALESCE(p.material_name, o.stone_name),
  stone_type = COALESCE(p.stone_type, o.stone_type),
  thickness_mm = COALESCE(p.thickness_mm, o.thickness_mm)
FROM public.off_cuts o
WHERE p.assigned_offcut_id = o.id
  AND (
    p.material_name IS NULL
    OR p.stone_type IS NULL
    OR p.thickness_mm IS NULL
  );

NOTIFY pgrst, 'reload schema';
