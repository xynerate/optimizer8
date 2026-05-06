-- Add locked flag to projects (manual workflow: lock diagram to prevent re-optimization)
ALTER TABLE public.projects ADD COLUMN IF NOT EXISTS locked BOOLEAN NOT NULL DEFAULT false;
