-- Ensure clients table has a "name" column (handles tables created with different schemas)
-- Run this if you get "Could not find the 'name' column" from PostgREST

DO $$
BEGIN
  -- If "name" column doesn't exist, add it or rename from common alternatives
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'clients' AND column_name = 'name'
  ) THEN
    -- Try renaming client_name to name if it exists
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'clients' AND column_name = 'client_name'
    ) THEN
      ALTER TABLE public.clients RENAME COLUMN client_name TO name;
    -- Try renaming company_name to name if it exists
    ELSIF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'clients' AND column_name = 'company_name'
    ) THEN
      ALTER TABLE public.clients RENAME COLUMN company_name TO name;
    -- Otherwise add the column (for existing rows, default to 'Unnamed')
    ELSE
      ALTER TABLE public.clients ADD COLUMN name TEXT NOT NULL DEFAULT 'Unnamed';
      ALTER TABLE public.clients ALTER COLUMN name DROP DEFAULT;
    END IF;
  END IF;
END $$;

-- Refresh PostgREST schema cache so it picks up the change
NOTIFY pgrst, 'reload schema';
