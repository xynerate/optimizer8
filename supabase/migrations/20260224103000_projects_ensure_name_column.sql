-- Ensure projects table has a "name" column (handles legacy schemas)
-- Run this if you get "Could not find the 'name' column" from PostgREST when creating projects

DO $$
BEGIN
  -- If "name" column doesn't exist, add it or rename from common alternatives
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'projects' AND column_name = 'name'
  ) THEN
    -- Try renaming project_name to name if it exists
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'projects' AND column_name = 'project_name'
    ) THEN
      ALTER TABLE public.projects RENAME COLUMN project_name TO name;
    -- Try renaming title to name if it exists
    ELSIF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'projects' AND column_name = 'title'
    ) THEN
      ALTER TABLE public.projects RENAME COLUMN title TO name;
    -- Otherwise add the column (for existing rows, default to 'Untitled Project')
    ELSE
      ALTER TABLE public.projects ADD COLUMN name TEXT NOT NULL DEFAULT 'Untitled Project';
      ALTER TABLE public.projects ALTER COLUMN name DROP DEFAULT;
    END IF;
  END IF;
END $$;

-- Refresh PostgREST schema cache so it picks up the change
NOTIFY pgrst, 'reload schema';
