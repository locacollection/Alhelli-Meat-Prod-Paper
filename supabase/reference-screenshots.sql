-- Private temporary screenshot board.
-- Existing projects receive the group_id column through the idempotent ALTER below.
BEGIN;
CREATE TABLE IF NOT EXISTS public.reference_screenshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  group_id uuid NOT NULL DEFAULT gen_random_uuid(),
  title text NOT NULL DEFAULT '',
  notes text NOT NULL DEFAULT '',
  storage_path text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '7 days'),
  CONSTRAINT reference_screenshots_title_length CHECK (char_length(title) <= 120),
  CONSTRAINT reference_screenshots_notes_length CHECK (char_length(notes) <= 2000)
);
ALTER TABLE public.reference_screenshots ADD COLUMN IF NOT EXISTS group_id uuid;
UPDATE public.reference_screenshots SET group_id = gen_random_uuid() WHERE group_id IS NULL;
ALTER TABLE public.reference_screenshots ALTER COLUMN group_id SET DEFAULT gen_random_uuid();
ALTER TABLE public.reference_screenshots ALTER COLUMN group_id SET NOT NULL;
CREATE INDEX IF NOT EXISTS reference_screenshots_user_expiry_idx ON public.reference_screenshots(user_id, expires_at DESC);
CREATE INDEX IF NOT EXISTS reference_screenshots_user_group_idx ON public.reference_screenshots(user_id, group_id, created_at DESC);
ALTER TABLE public.reference_screenshots ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS reference_screenshots_select_own ON public.reference_screenshots;
DROP POLICY IF EXISTS reference_screenshots_insert_own ON public.reference_screenshots;
DROP POLICY IF EXISTS reference_screenshots_update_own ON public.reference_screenshots;
DROP POLICY IF EXISTS reference_screenshots_delete_own ON public.reference_screenshots;
CREATE POLICY reference_screenshots_select_own ON public.reference_screenshots FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);
CREATE POLICY reference_screenshots_insert_own ON public.reference_screenshots FOR INSERT TO authenticated WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY reference_screenshots_update_own ON public.reference_screenshots FOR UPDATE TO authenticated USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY reference_screenshots_delete_own ON public.reference_screenshots FOR DELETE TO authenticated USING ((SELECT auth.uid()) = user_id);
REVOKE ALL ON public.reference_screenshots FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.reference_screenshots TO authenticated;
INSERT INTO storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
VALUES ('temporary-reference-screenshots','temporary-reference-screenshots',false,15728640,ARRAY['image/jpeg','image/png','image/webp','image/gif'])
ON CONFLICT (id) DO UPDATE SET public=false,file_size_limit=15728640,allowed_mime_types=ARRAY['image/jpeg','image/png','image/webp','image/gif'];
DROP POLICY IF EXISTS reference_screenshots_storage_select_own ON storage.objects;
DROP POLICY IF EXISTS reference_screenshots_storage_insert_own ON storage.objects;
DROP POLICY IF EXISTS reference_screenshots_storage_update_own ON storage.objects;
DROP POLICY IF EXISTS reference_screenshots_storage_delete_own ON storage.objects;
CREATE POLICY reference_screenshots_storage_select_own ON storage.objects FOR SELECT TO authenticated USING (bucket_id='temporary-reference-screenshots' AND (storage.foldername(name))[1]=(SELECT auth.uid())::text);
CREATE POLICY reference_screenshots_storage_insert_own ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id='temporary-reference-screenshots' AND (storage.foldername(name))[1]=(SELECT auth.uid())::text);
CREATE POLICY reference_screenshots_storage_update_own ON storage.objects FOR UPDATE TO authenticated USING (bucket_id='temporary-reference-screenshots' AND (storage.foldername(name))[1]=(SELECT auth.uid())::text) WITH CHECK (bucket_id='temporary-reference-screenshots' AND (storage.foldername(name))[1]=(SELECT auth.uid())::text);
CREATE POLICY reference_screenshots_storage_delete_own ON storage.objects FOR DELETE TO authenticated USING (bucket_id='temporary-reference-screenshots' AND (storage.foldername(name))[1]=(SELECT auth.uid())::text);
COMMIT;