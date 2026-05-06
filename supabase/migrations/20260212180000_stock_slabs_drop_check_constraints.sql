-- Drop check constraints on stock_slabs that block valid form data (e.g. length > 0 when default was 0).
-- Validation can be done in the app instead.

ALTER TABLE public.stock_slabs DROP CONSTRAINT IF EXISTS stock_slabs_length_check;
ALTER TABLE public.stock_slabs DROP CONSTRAINT IF EXISTS stock_slabs_width_check;
ALTER TABLE public.stock_slabs DROP CONSTRAINT IF EXISTS stock_slabs_thickness_check;
ALTER TABLE public.stock_slabs DROP CONSTRAINT IF EXISTS stock_slabs_height_check;
ALTER TABLE public.stock_slabs DROP CONSTRAINT IF EXISTS stock_slabs_width_mm_check;
ALTER TABLE public.stock_slabs DROP CONSTRAINT IF EXISTS stock_slabs_length_mm_check;
ALTER TABLE public.stock_slabs DROP CONSTRAINT IF EXISTS stock_slabs_thickness_mm_check;
ALTER TABLE public.stock_slabs DROP CONSTRAINT IF EXISTS stock_slabs_quantity_check;
