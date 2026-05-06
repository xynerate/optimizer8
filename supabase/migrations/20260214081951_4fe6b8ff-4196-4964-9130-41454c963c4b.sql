-- Create storage bucket for slab images (idempotent: skip if already exists)
INSERT INTO storage.buckets (id, name, public)
VALUES ('slab-images', 'slab-images', true)
ON CONFLICT (id) DO NOTHING;

-- Allow anyone to view slab images (public bucket); idempotent re-run
DROP POLICY IF EXISTS "Slab images are publicly accessible" ON storage.objects;
CREATE POLICY "Slab images are publicly accessible"
ON storage.objects FOR SELECT
USING (bucket_id = 'slab-images');

DROP POLICY IF EXISTS "Authenticated users can upload slab images" ON storage.objects;
CREATE POLICY "Authenticated users can upload slab images"
ON storage.objects FOR INSERT
WITH CHECK (bucket_id = 'slab-images' AND auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "Authenticated users can update slab images" ON storage.objects;
CREATE POLICY "Authenticated users can update slab images"
ON storage.objects FOR UPDATE
USING (bucket_id = 'slab-images' AND auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "Authenticated users can delete slab images" ON storage.objects;
CREATE POLICY "Authenticated users can delete slab images"
ON storage.objects FOR DELETE
USING (bucket_id = 'slab-images' AND auth.uid() IS NOT NULL);
