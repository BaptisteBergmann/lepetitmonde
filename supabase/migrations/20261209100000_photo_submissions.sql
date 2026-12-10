-- Photos and videos sent by members for an admin to review. The table holds pending rows
-- only: approving moves a row into album_photos (see approve_photo_submissions), rejecting
-- deletes it and its files. It is a separate table, not a status column on album_photos,
-- because album_photos has no RLS (rls.md rollout) and a status filter would have to be
-- remembered on every read path of that table.
--
-- Files live under submissions/<submitted_by>/<batch_id>/..., which the CHECKs below pin to
-- the sender so a row can never point at somebody else's object.
CREATE TABLE IF NOT EXISTS "public"."photo_submissions" (
    "id" uuid DEFAULT gen_random_uuid() NOT NULL,
    "baby_id" uuid NOT NULL,
    "submitted_by" uuid DEFAULT auth.uid() NOT NULL,
    "batch_id" uuid NOT NULL,
    "storage_path" character varying NOT NULL,
    "thumbnail_path" character varying,
    "mime_type" character varying NOT NULL,
    "taken_at" date,
    -- sha256 hex digest of the stored bytes, the duplicate backstop.
    "content_hash" text NOT NULL,
    "created_at" timestamptz DEFAULT now() NOT NULL,
    CONSTRAINT "photo_submissions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "photo_submissions_baby_id_fkey" FOREIGN KEY ("baby_id") REFERENCES "public"."babies"("id") ON DELETE CASCADE,
    CONSTRAINT "photo_submissions_submitted_by_fkey" FOREIGN KEY ("submitted_by") REFERENCES "public"."users"("id") ON DELETE CASCADE,
    CONSTRAINT "photo_submissions_storage_path_chk" CHECK ("storage_path" LIKE 'submissions/' || "submitted_by"::text || '/%'),
    CONSTRAINT "photo_submissions_thumbnail_path_chk" CHECK ("thumbnail_path" IS NULL OR "thumbnail_path" LIKE 'submissions/' || "submitted_by"::text || '/%')
);

CREATE INDEX IF NOT EXISTS "photo_submissions_baby_created_idx"
    ON "public"."photo_submissions" ("baby_id", "created_at");

CREATE INDEX IF NOT EXISTS "photo_submissions_baby_sender_idx"
    ON "public"."photo_submissions" ("baby_id", "submitted_by");

-- One row per stored object: a path can never be recorded twice, so a retry or a forged
-- request cannot make two rows share (and later delete) the same file.
CREATE UNIQUE INDEX IF NOT EXISTS "photo_submissions_storage_path_key"
    ON "public"."photo_submissions" ("storage_path");

CREATE UNIQUE INDEX IF NOT EXISTS "photo_submissions_baby_hash_key"
    ON "public"."photo_submissions" ("baby_id", "content_hash");

ALTER TABLE "public"."photo_submissions" ENABLE ROW LEVEL SECURITY;

-- The baseline's default privileges hand `authenticated` ALL on new tables: revoke it all,
-- then grant back what the policies below need. No UPDATE: approval only goes through
-- approve_photo_submissions.
REVOKE ALL ON TABLE "public"."photo_submissions" FROM "anon", "authenticated";
GRANT SELECT, INSERT, DELETE ON TABLE "public"."photo_submissions" TO "authenticated";
GRANT ALL ON TABLE "public"."photo_submissions" TO "service_role";

CREATE POLICY "photo_submissions_select" ON "public"."photo_submissions"
    FOR SELECT TO "authenticated"
    USING (
        "public"."is_baby_admin"("baby_id")
        OR ("submitted_by" = auth.uid() AND "public"."is_baby_member"("baby_id"))
    );

CREATE POLICY "photo_submissions_insert_own" ON "public"."photo_submissions"
    FOR INSERT TO "authenticated"
    WITH CHECK ("public"."is_baby_member"("baby_id") AND "submitted_by" = auth.uid());

CREATE POLICY "photo_submissions_delete" ON "public"."photo_submissions"
    FOR DELETE TO "authenticated"
    USING ("public"."is_baby_admin"("baby_id") OR "submitted_by" = auth.uid());
