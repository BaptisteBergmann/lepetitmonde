-- Moves pending submissions into album_photos in one transaction. SECURITY INVOKER on
-- purpose: the caller's RLS applies to photo_submissions (admins only), and the explicit
-- admin check below fails early with a clear error. Deleting first (DELETE ... RETURNING)
-- makes two admins approving the same row at once safe: only one of them gets it.
-- p_album_id null = unsorted (admin-only visibility, as for every unsorted photo).
CREATE OR REPLACE FUNCTION "public"."approve_photo_submissions"(
    "p_baby_id" uuid,
    "p_ids" uuid[],
    "p_album_id" uuid DEFAULT NULL
)
RETURNS integer
LANGUAGE "plpgsql"
SECURITY INVOKER
SET "search_path" = 'public'
AS $$
DECLARE
  v_count integer;
BEGIN
  IF NOT public.is_baby_admin(p_baby_id) THEN
    RAISE EXCEPTION 'unauthorized' USING ERRCODE = '42501';
  END IF;

  IF p_album_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.albums WHERE id = p_album_id AND baby_id = p_baby_id
  ) THEN
    RAISE EXCEPTION 'album not in this baby' USING ERRCODE = '42501';
  END IF;

  WITH moved AS (
    DELETE FROM public.photo_submissions
    WHERE baby_id = p_baby_id AND id = ANY(p_ids)
    RETURNING *
  ),
  base AS (
    SELECT COALESCE(MAX(position) + 1, 0) AS start
    FROM public.album_photos
    WHERE baby_id = p_baby_id AND album_id IS NOT DISTINCT FROM p_album_id
  ),
  ordered AS (
    SELECT m.*, (ROW_NUMBER() OVER (ORDER BY m.taken_at NULLS LAST, m.created_at, m.id) - 1) AS rn
    FROM moved m
  ),
  inserted AS (
    INSERT INTO public.album_photos (
      baby_id, album_id, storage_path, thumbnail_path, mime_type, taken_at,
      submitted_by, content_hash, position
    )
    SELECT o.baby_id, p_album_id, o.storage_path, o.thumbnail_path, o.mime_type, o.taken_at,
           o.submitted_by, o.content_hash, b.start + o.rn
    FROM ordered o CROSS JOIN base b
    RETURNING 1
  )
  SELECT COUNT(*) INTO v_count FROM inserted;

  RETURN v_count;
END;
$$;

REVOKE EXECUTE ON FUNCTION "public"."approve_photo_submissions"(uuid, uuid[], uuid) FROM PUBLIC, "anon";
GRANT EXECUTE ON FUNCTION "public"."approve_photo_submissions"(uuid, uuid[], uuid) TO "authenticated";
