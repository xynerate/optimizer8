-- Add notes column to clients if it doesn't exist
ALTER TABLE public.clients ADD COLUMN IF NOT EXISTS notes TEXT;
