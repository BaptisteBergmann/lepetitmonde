-- Capture date of an album photo, read from EXIF DateTimeOriginal at upload
-- (before the metadata is stripped) so "On this day" can surface photos that
-- were uploaded straight to an album. A plain `date`, like posts.taken_at: EXIF
-- holds the camera's local wall-clock time without a reliable zone. Null for
-- photos without EXIF, for mirrored post/story photos (the post's own date
-- already covers them) and for everything uploaded before this migration.
ALTER TABLE "public"."album_photos"
    ADD COLUMN IF NOT EXISTS "taken_at" date;

CREATE INDEX IF NOT EXISTS "album_photos_baby_taken_at_idx"
    ON "public"."album_photos" USING btree ("baby_id", "taken_at")
    WHERE "taken_at" IS NOT NULL;
