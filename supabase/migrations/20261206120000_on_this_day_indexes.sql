-- Indexes for the "On this day" lookups (posts by taken_at, anecdotes by
-- happened_at, highlighted stories by created_at). Additive only. The posts
-- index also serves the feed's existing taken_at ordering.
CREATE INDEX IF NOT EXISTS "posts_baby_taken_at_idx"
    ON "public"."posts" USING btree ("baby_id", "taken_at" DESC);

CREATE INDEX IF NOT EXISTS "anecdotes_baby_happened_at_idx"
    ON "public"."anecdotes" USING btree ("baby_id", "happened_at" DESC);

-- Highlighted stories are the only ones that outlive 24h (expires_at IS NULL).
CREATE INDEX IF NOT EXISTS "stories_baby_highlighted_created_idx"
    ON "public"."stories" USING btree ("baby_id", "created_at")
    WHERE "expires_at" IS NULL;
