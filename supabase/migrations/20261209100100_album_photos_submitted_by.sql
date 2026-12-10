-- Credit and duplicate detection for photos that members sent and an admin approved.
-- submitted_by: who sent it (null for admin uploads, and once the sender's account is
-- deleted: the photo stays, the credit goes). content_hash: sha256 of the stored bytes,
-- filled for approved submissions only for now.
--
-- Note for the rls.md rollout: album_photos has no RLS and grants ALL to authenticated, so
-- today a client could write these columns directly. Once RLS exists, submitted_by must be
-- writable by admins only (or through approve_photo_submissions).
ALTER TABLE "public"."album_photos"
    ADD COLUMN IF NOT EXISTS "submitted_by" uuid NULL REFERENCES "public"."users"("id") ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS "content_hash" text NULL;

-- Not unique: only approved submissions fill it for now.
CREATE INDEX IF NOT EXISTS "album_photos_baby_content_hash_idx"
    ON "public"."album_photos" ("baby_id", "content_hash")
    WHERE "content_hash" IS NOT NULL;
