-- Allow can_buy_more to be NULL (e.g. when unknown or not applicable)
ALTER TABLE public.material_definitions
  ALTER COLUMN can_buy_more DROP NOT NULL,
  ALTER COLUMN can_buy_more SET DEFAULT true;
