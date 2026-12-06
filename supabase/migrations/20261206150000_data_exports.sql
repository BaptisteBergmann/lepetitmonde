-- Log of data export requests (GDPR Art. 20). One row per user and scope (baby_id null =
-- whole account) per rolling 24 h; it is also the persistent rate limit and carries the
-- download link state. Only the sha256 of the link token is stored, never the token, and no
-- exported content. Service role only: every access goes through the export action and the
-- /api/export route, which scope queries by the session's user id by hand.
CREATE TABLE IF NOT EXISTS "public"."data_exports" (
    "id" uuid DEFAULT gen_random_uuid() NOT NULL,
    "user_id" uuid NOT NULL,
    "baby_id" uuid,
    "token_hash" text NOT NULL,
    "created_at" timestamptz DEFAULT now() NOT NULL,
    "expires_at" timestamptz NOT NULL,
    "download_count" integer DEFAULT 0 NOT NULL,
    "last_downloaded_at" timestamptz,
    "completed_at" timestamptz,
    "bytes" bigint,
    "file_count" integer,
    CONSTRAINT "data_exports_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "data_exports_token_hash_key" UNIQUE ("token_hash"),
    CONSTRAINT "data_exports_download_count_check" CHECK ("download_count" >= 0 AND "download_count" <= 3),
    CONSTRAINT "data_exports_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE CASCADE,
    CONSTRAINT "data_exports_baby_id_fkey" FOREIGN KEY ("baby_id") REFERENCES "public"."babies"("id") ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS "data_exports_user_created_idx"
    ON "public"."data_exports" ("user_id", "created_at" DESC);

-- Backstop for a double click: at most one export per user and scope per UTC day. The app
-- enforces the rolling 24 h window; this can only ever reject a concurrent duplicate, never a
-- legitimate request (a row from the previous day is still inside the window and answered
-- as rate limited before any insert).
CREATE UNIQUE INDEX IF NOT EXISTS "data_exports_user_scope_day_key"
    ON "public"."data_exports" (
        "user_id",
        COALESCE("baby_id", '00000000-0000-0000-0000-000000000000'::uuid),
        (("created_at" AT TIME ZONE 'UTC')::date)
    );

ALTER TABLE "public"."data_exports" ENABLE ROW LEVEL SECURITY;

-- No policies on purpose. The baseline's default privileges hand `authenticated` ALL on new
-- tables, so revoke everything and grant back only the service role.
REVOKE ALL ON TABLE "public"."data_exports" FROM "anon", "authenticated";
GRANT ALL ON TABLE "public"."data_exports" TO "service_role";
