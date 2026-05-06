-- Add kerf_width_mm column that was missing from the live schema
ALTER TABLE public.projects ADD COLUMN IF NOT EXISTS kerf_width_mm NUMERIC NOT NULL DEFAULT 3;

COMMENT ON COLUMN public.projects.kerf_width_mm IS 'Blade kerf width in mm for nesting optimizer';

NOTIFY pgrst, 'reload schema';
