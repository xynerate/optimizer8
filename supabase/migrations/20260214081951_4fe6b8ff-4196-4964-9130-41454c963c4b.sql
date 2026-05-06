
-- Create storage bucket for slab images
INSERT INTO storage.buckets (id, name, public)
VALUES ('slab-images', 'slab-images', true);

-- Allow anyone to view slab images (public bucket)
CREATE POLICY "Slab images are publicly accessible"
ON storage.objects FOR SELECT
USING (bucket_id = 'slab-images');

-- Authenticated users can upload slab images
CREATE POLICY "Authenticated users can upload slab images"
ON storage.objects FOR INSERT
WITH CHECK (bucket_id = 'slab-images' AND auth.uid() IS NOT NULL);

-- Authenticated users can update their uploads
CREATE POLICY "Authenticated users can update slab images"
ON storage.objects FOR UPDATE
USING (bucket_id = 'slab-images' AND auth.uid() IS NOT NULL);

-- Authenticated users can delete slab images
CREATE POLICY "Authenticated users can delete slab images"
ON storage.objects FOR DELETE
USING (bucket_id = 'slab-images' AND auth.uid() IS NOT NULL);
