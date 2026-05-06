-- Project-level slab reservation summary.
CREATE TABLE IF NOT EXISTS public.layout_slab_reservations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  slab_id UUID NOT NULL REFERENCES public.stock_slabs(id) ON DELETE CASCADE,
  reserved_qty INTEGER NOT NULL DEFAULT 0 CHECK (reserved_qty >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (project_id, slab_id)
);

-- Per-unit reservations for stable slab instance IDs in layout.
CREATE TABLE IF NOT EXISTS public.layout_slab_units (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  slab_id UUID NOT NULL REFERENCES public.stock_slabs(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.layout_slab_reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.layout_slab_units ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Registered users can view layout slab reservations"
  ON public.layout_slab_reservations FOR SELECT
  TO authenticated
  USING (public.is_registered_user(auth.uid()));

CREATE POLICY "Registered users can manage layout slab reservations"
  ON public.layout_slab_reservations FOR ALL
  TO authenticated
  USING (public.is_registered_user(auth.uid()))
  WITH CHECK (public.is_registered_user(auth.uid()));

CREATE POLICY "Registered users can view layout slab units"
  ON public.layout_slab_units FOR SELECT
  TO authenticated
  USING (public.is_registered_user(auth.uid()));

CREATE POLICY "Registered users can manage layout slab units"
  ON public.layout_slab_units FOR ALL
  TO authenticated
  USING (public.is_registered_user(auth.uid()))
  WITH CHECK (public.is_registered_user(auth.uid()));

DROP TRIGGER IF EXISTS update_layout_slab_reservations_updated_at ON public.layout_slab_reservations;
CREATE TRIGGER update_layout_slab_reservations_updated_at
  BEFORE UPDATE ON public.layout_slab_reservations
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();

-- Guardrails on aggregate stock count to prevent silent drift.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'stock_slabs_reserved_qty_non_negative'
  ) THEN
    ALTER TABLE public.stock_slabs
      ADD CONSTRAINT stock_slabs_reserved_qty_non_negative
      CHECK (reserved_quantity >= 0);
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'stock_slabs_reserved_qty_le_quantity'
  ) THEN
    ALTER TABLE public.stock_slabs
      ADD CONSTRAINT stock_slabs_reserved_qty_le_quantity
      CHECK (reserved_quantity <= quantity);
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.reserve_slabs_for_layout(
  p_project_id UUID,
  p_items JSONB
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  item JSONB;
  v_slab_id UUID;
  v_qty INTEGER;
  v_total_qty INTEGER;
  v_reserved_qty INTEGER;
BEGIN
  IF p_project_id IS NULL THEN
    RAISE EXCEPTION 'project_id is required';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
    RAISE EXCEPTION 'items must be a JSON array';
  END IF;

  FOR item IN SELECT value FROM jsonb_array_elements(p_items)
  LOOP
    v_slab_id := (item->>'slab_id')::UUID;
    v_qty := COALESCE((item->>'qty')::INTEGER, 0);

    IF v_slab_id IS NULL OR v_qty <= 0 THEN
      RAISE EXCEPTION 'Invalid reservation item: %', item;
    END IF;

    SELECT quantity, reserved_quantity
      INTO v_total_qty, v_reserved_qty
    FROM public.stock_slabs
    WHERE id = v_slab_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Slab % not found', v_slab_id;
    END IF;

    IF v_reserved_qty + v_qty > v_total_qty THEN
      RAISE EXCEPTION 'Not enough stock for slab %. Available: %, Requested: %',
        v_slab_id, (v_total_qty - v_reserved_qty), v_qty;
    END IF;

    INSERT INTO public.layout_slab_reservations (project_id, slab_id, reserved_qty)
    VALUES (p_project_id, v_slab_id, v_qty)
    ON CONFLICT (project_id, slab_id)
    DO UPDATE SET
      reserved_qty = public.layout_slab_reservations.reserved_qty + EXCLUDED.reserved_qty,
      updated_at = now();

    INSERT INTO public.layout_slab_units (project_id, slab_id)
    SELECT p_project_id, v_slab_id
    FROM generate_series(1, v_qty);

    UPDATE public.stock_slabs
    SET reserved_quantity = reserved_quantity + v_qty
    WHERE id = v_slab_id;
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.release_slabs_from_layout(
  p_project_id UUID,
  p_items JSONB
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  item JSONB;
  v_slab_id UUID;
  v_qty INTEGER;
  v_project_reserved_qty INTEGER;
  v_deleted_count INTEGER;
BEGIN
  IF p_project_id IS NULL THEN
    RAISE EXCEPTION 'project_id is required';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
    RAISE EXCEPTION 'items must be a JSON array';
  END IF;

  FOR item IN SELECT value FROM jsonb_array_elements(p_items)
  LOOP
    v_slab_id := (item->>'slab_id')::UUID;
    v_qty := COALESCE((item->>'qty')::INTEGER, 0);

    IF v_slab_id IS NULL OR v_qty <= 0 THEN
      RAISE EXCEPTION 'Invalid release item: %', item;
    END IF;

    SELECT reserved_qty
      INTO v_project_reserved_qty
    FROM public.layout_slab_reservations
    WHERE project_id = p_project_id
      AND slab_id = v_slab_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'No reservation for project % and slab %', p_project_id, v_slab_id;
    END IF;

    IF v_project_reserved_qty < v_qty THEN
      RAISE EXCEPTION 'Cannot release % units from slab %. Project only has % reserved',
        v_qty, v_slab_id, v_project_reserved_qty;
    END IF;

    WITH units_to_delete AS (
      SELECT id
      FROM public.layout_slab_units
      WHERE project_id = p_project_id
        AND slab_id = v_slab_id
      ORDER BY created_at DESC
      LIMIT v_qty
    )
    DELETE FROM public.layout_slab_units
    WHERE id IN (SELECT id FROM units_to_delete);

    GET DIAGNOSTICS v_deleted_count = ROW_COUNT;
    IF v_deleted_count <> v_qty THEN
      RAISE EXCEPTION 'Reservation unit mismatch for project % and slab %', p_project_id, v_slab_id;
    END IF;

    IF v_project_reserved_qty = v_qty THEN
      DELETE FROM public.layout_slab_reservations
      WHERE project_id = p_project_id
        AND slab_id = v_slab_id;
    ELSE
      UPDATE public.layout_slab_reservations
      SET reserved_qty = reserved_qty - v_qty,
          updated_at = now()
      WHERE project_id = p_project_id
        AND slab_id = v_slab_id;
    END IF;

    UPDATE public.stock_slabs
    SET reserved_quantity = reserved_quantity - v_qty
    WHERE id = v_slab_id;
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.release_layout_slab_units(
  p_project_id UUID,
  p_unit_ids UUID[]
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_unit_id UUID;
  v_slab_id UUID;
BEGIN
  IF p_project_id IS NULL THEN
    RAISE EXCEPTION 'project_id is required';
  END IF;

  IF p_unit_ids IS NULL OR array_length(p_unit_ids, 1) IS NULL THEN
    RAISE EXCEPTION 'unit_ids are required';
  END IF;

  FOREACH v_unit_id IN ARRAY p_unit_ids
  LOOP
    SELECT slab_id
      INTO v_slab_id
    FROM public.layout_slab_units
    WHERE id = v_unit_id
      AND project_id = p_project_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Layout slab unit % not found in project %', v_unit_id, p_project_id;
    END IF;

    DELETE FROM public.layout_slab_units
    WHERE id = v_unit_id;

    UPDATE public.layout_slab_reservations
    SET reserved_qty = reserved_qty - 1,
        updated_at = now()
    WHERE project_id = p_project_id
      AND slab_id = v_slab_id;

    DELETE FROM public.layout_slab_reservations
    WHERE project_id = p_project_id
      AND slab_id = v_slab_id
      AND reserved_qty <= 0;

    UPDATE public.stock_slabs
    SET reserved_quantity = reserved_quantity - 1
    WHERE id = v_slab_id;
  END LOOP;
END;
$$;

GRANT EXECUTE ON FUNCTION public.reserve_slabs_for_layout(UUID, JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.release_slabs_from_layout(UUID, JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.release_layout_slab_units(UUID, UUID[]) TO authenticated;

CREATE INDEX IF NOT EXISTS idx_layout_slab_reservations_project_id
  ON public.layout_slab_reservations(project_id);

CREATE INDEX IF NOT EXISTS idx_layout_slab_reservations_slab_id
  ON public.layout_slab_reservations(slab_id);

CREATE INDEX IF NOT EXISTS idx_layout_slab_units_project_id
  ON public.layout_slab_units(project_id);

CREATE INDEX IF NOT EXISTS idx_layout_slab_units_project_slab
  ON public.layout_slab_units(project_id, slab_id);
