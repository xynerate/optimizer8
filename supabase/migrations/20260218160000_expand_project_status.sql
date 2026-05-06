-- Expand project_status enum to support the full workflow
ALTER TYPE public.project_status ADD VALUE IF NOT EXISTS 'optimized';
ALTER TYPE public.project_status ADD VALUE IF NOT EXISTS 'cutting';
ALTER TYPE public.project_status ADD VALUE IF NOT EXISTS 'archived';
