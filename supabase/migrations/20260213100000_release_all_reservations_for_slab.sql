-- RPC: Release all layout reservations for one slab (so it can be deleted or freed).
-- Use from Slabs page "Return to stock" when slab has reserved_quantity > 0.
CREATE OR REPLACE FUNCTION public.release_all_reservations_for_slab(p_slab_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r RECORD;
BEGIN
  IF p_slab_id IS NULL THEN
    RAISE EXCEPTION 'slab_id is required';
  END IF;

  FOR r IN
    SELECT project_id, reserved_qty
    FROM public.layout_slab_reservations
    WHERE slab_id = p_slab_id
    FOR UPDATE
  LOOP
    PERFORM public.release_slabs_from_layout(
      r.project_id,
      jsonb_build_array(jsonb_build_object('slab_id', p_slab_id, 'qty', r.reserved_qty))
    );
  END LOOP;
END;
$$;

GRANT EXECUTE ON FUNCTION public.release_all_reservations_for_slab(UUID) TO authenticated;

COMMENT ON FUNCTION public.release_all_reservations_for_slab(UUID) IS
  'Releases all project layout reservations for the given slab. Use before deleting a slab that has reserved_quantity > 0.';
