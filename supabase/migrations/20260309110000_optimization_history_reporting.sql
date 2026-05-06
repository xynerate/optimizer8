-- Persist optimization/nesting runs for reporting and historical analysis.
-- The table may already exist in some environments, so this migration is defensive.

CREATE TABLE IF NOT EXISTS public.optimization_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID REFERENCES public.projects(id) ON DELETE CASCADE,
  client_id UUID REFERENCES public.clients(id) ON DELETE SET NULL,
  project_name_snapshot TEXT,
  client_name_snapshot TEXT,
  trigger_type TEXT NOT NULL DEFAULT 'manual',
  algorithm TEXT,
  kerf_width_mm NUMERIC,
  parts_count INTEGER NOT NULL DEFAULT 0,
  placed_parts_count INTEGER NOT NULL DEFAULT 0,
  unplaced_parts_count INTEGER NOT NULL DEFAULT 0,
  slab_count INTEGER NOT NULL DEFAULT 0,
  placed_area_mm2 NUMERIC,
  total_slab_area_mm2 NUMERIC,
  waste_area_mm2 NUMERIC,
  waste_percentage NUMERIC,
  computation_time_ms INTEGER,
  input_data JSONB,
  result_data JSONB,
  material_summary JSONB,
  slab_summary JSONB,
  organization_id UUID,
  triggered_by UUID DEFAULT auth.uid(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.optimization_history
  ADD COLUMN IF NOT EXISTS client_id UUID REFERENCES public.clients(id) ON DELETE SET NULL;

ALTER TABLE public.optimization_history
  ADD COLUMN IF NOT EXISTS project_name_snapshot TEXT;

ALTER TABLE public.optimization_history
  ADD COLUMN IF NOT EXISTS client_name_snapshot TEXT;

ALTER TABLE public.optimization_history
  ADD COLUMN IF NOT EXISTS algorithm TEXT;

ALTER TABLE public.optimization_history
  ADD COLUMN IF NOT EXISTS kerf_width_mm NUMERIC;

ALTER TABLE public.optimization_history
  ADD COLUMN IF NOT EXISTS parts_count INTEGER NOT NULL DEFAULT 0;

ALTER TABLE public.optimization_history
  ADD COLUMN IF NOT EXISTS placed_parts_count INTEGER NOT NULL DEFAULT 0;

ALTER TABLE public.optimization_history
  ADD COLUMN IF NOT EXISTS unplaced_parts_count INTEGER NOT NULL DEFAULT 0;

ALTER TABLE public.optimization_history
  ADD COLUMN IF NOT EXISTS slab_count INTEGER NOT NULL DEFAULT 0;

ALTER TABLE public.optimization_history
  ADD COLUMN IF NOT EXISTS placed_area_mm2 NUMERIC;

ALTER TABLE public.optimization_history
  ADD COLUMN IF NOT EXISTS total_slab_area_mm2 NUMERIC;

ALTER TABLE public.optimization_history
  ADD COLUMN IF NOT EXISTS waste_area_mm2 NUMERIC;

ALTER TABLE public.optimization_history
  ADD COLUMN IF NOT EXISTS material_summary JSONB;

ALTER TABLE public.optimization_history
  ADD COLUMN IF NOT EXISTS slab_summary JSONB;

ALTER TABLE public.optimization_history
  ADD COLUMN IF NOT EXISTS organization_id UUID;

ALTER TABLE public.optimization_history
  ADD COLUMN IF NOT EXISTS triggered_by UUID DEFAULT auth.uid();

ALTER TABLE public.optimization_history
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now();

CREATE OR REPLACE FUNCTION public.hydrate_optimization_history_context()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  derived_client_id UUID;
  derived_project_name TEXT;
  derived_client_name TEXT;
BEGIN
  IF NEW.project_id IS NOT NULL THEN
    SELECT
      p.client_id,
      p.name,
      c.name
    INTO
      derived_client_id,
      derived_project_name,
      derived_client_name
    FROM public.projects p
    LEFT JOIN public.clients c ON c.id = p.client_id
    WHERE p.id = NEW.project_id;

    IF NEW.client_id IS NULL THEN
      NEW.client_id := derived_client_id;
    END IF;

    IF NEW.project_name_snapshot IS NULL THEN
      NEW.project_name_snapshot := derived_project_name;
    END IF;

    IF NEW.client_name_snapshot IS NULL THEN
      NEW.client_name_snapshot := derived_client_name;
    END IF;
  END IF;

  IF NEW.client_id IS NOT NULL AND NEW.client_name_snapshot IS NULL THEN
    SELECT c.name
    INTO NEW.client_name_snapshot
    FROM public.clients c
    WHERE c.id = NEW.client_id;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS hydrate_optimization_history_context ON public.optimization_history;
CREATE TRIGGER hydrate_optimization_history_context
  BEFORE INSERT OR UPDATE ON public.optimization_history
  FOR EACH ROW
  EXECUTE FUNCTION public.hydrate_optimization_history_context();

UPDATE public.optimization_history oh
SET
  client_id = COALESCE(oh.client_id, p.client_id),
  project_name_snapshot = COALESCE(oh.project_name_snapshot, p.name),
  client_name_snapshot = COALESCE(oh.client_name_snapshot, c.name)
FROM public.projects p
LEFT JOIN public.clients c ON c.id = p.client_id
WHERE oh.project_id = p.id
  AND (
    oh.client_id IS NULL OR
    oh.project_name_snapshot IS NULL OR
    oh.client_name_snapshot IS NULL
  );

ALTER TABLE public.optimization_history ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Registered users can view optimization history" ON public.optimization_history;
CREATE POLICY "Registered users can view optimization history"
  ON public.optimization_history FOR SELECT
  TO authenticated
  USING (public.is_registered_user(auth.uid()));

DROP POLICY IF EXISTS "Registered users can insert optimization history" ON public.optimization_history;
CREATE POLICY "Registered users can insert optimization history"
  ON public.optimization_history FOR INSERT
  TO authenticated
  WITH CHECK (public.is_registered_user(auth.uid()));

DROP POLICY IF EXISTS "Admins and managers can update optimization history" ON public.optimization_history;
CREATE POLICY "Admins and managers can update optimization history"
  ON public.optimization_history FOR UPDATE
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'manager'))
  WITH CHECK (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'manager'));

CREATE INDEX IF NOT EXISTS idx_optimization_history_project_id
  ON public.optimization_history(project_id);

CREATE INDEX IF NOT EXISTS idx_optimization_history_client_id
  ON public.optimization_history(client_id);

CREATE INDEX IF NOT EXISTS idx_optimization_history_created_at
  ON public.optimization_history(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_optimization_history_project_created_at
  ON public.optimization_history(project_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_optimization_history_client_created_at
  ON public.optimization_history(client_id, created_at DESC);
