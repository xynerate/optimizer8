-- Drawings: one row per plan image analysis run
CREATE TABLE IF NOT EXISTS public.drawings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID REFERENCES public.projects(id) ON DELETE CASCADE,
  source_type TEXT NOT NULL DEFAULT 'plan_image',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Worktop measurements: extracted entities from a drawing
CREATE TABLE IF NOT EXISTS public.worktop_measurements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  drawing_id UUID NOT NULL REFERENCES public.drawings(id) ON DELETE CASCADE,
  entity TEXT NOT NULL,
  value NUMERIC,
  unit TEXT DEFAULT 'mm',
  width_mm NUMERIC,
  height_mm NUMERIC,
  extra JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_worktop_measurements_drawing_id ON public.worktop_measurements(drawing_id);
CREATE INDEX IF NOT EXISTS idx_drawings_project_id ON public.drawings(project_id);

ALTER TABLE public.drawings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.worktop_measurements ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow read drawings" ON public.drawings;
DROP POLICY IF EXISTS "Allow insert drawings" ON public.drawings;
DROP POLICY IF EXISTS "Allow update drawings" ON public.drawings;
DROP POLICY IF EXISTS "Allow delete drawings" ON public.drawings;
CREATE POLICY "Allow read drawings" ON public.drawings FOR SELECT TO authenticated USING (true);
CREATE POLICY "Allow insert drawings" ON public.drawings FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Allow update drawings" ON public.drawings FOR UPDATE TO authenticated USING (true);
CREATE POLICY "Allow delete drawings" ON public.drawings FOR DELETE TO authenticated USING (true);

DROP POLICY IF EXISTS "Allow read worktop_measurements" ON public.worktop_measurements;
DROP POLICY IF EXISTS "Allow insert worktop_measurements" ON public.worktop_measurements;
DROP POLICY IF EXISTS "Allow update worktop_measurements" ON public.worktop_measurements;
DROP POLICY IF EXISTS "Allow delete worktop_measurements" ON public.worktop_measurements;
CREATE POLICY "Allow read worktop_measurements" ON public.worktop_measurements FOR SELECT TO authenticated USING (true);
CREATE POLICY "Allow insert worktop_measurements" ON public.worktop_measurements FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Allow update worktop_measurements" ON public.worktop_measurements FOR UPDATE TO authenticated USING (true);
CREATE POLICY "Allow delete worktop_measurements" ON public.worktop_measurements FOR DELETE TO authenticated USING (true);
