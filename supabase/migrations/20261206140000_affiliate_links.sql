-- Affiliate links on the buy-list (.claude/plans/affiliate-links.md).

-- The shop link of an inventory item. App-layer validation (parseItemUrl) is the
-- real check; the constraint is a backstop against a direct PostgREST write.
ALTER TABLE "public"."inventory_items"
    ADD COLUMN IF NOT EXISTS "url" text,
    ADD CONSTRAINT "inventory_items_url_check"
        CHECK ("url" IS NULL OR (char_length("url") <= 2000 AND "url" ~* '^https?://'));

-- Per-family opt-out. On by default: the feature itself stays behind the
-- ENABLE_AFFILIATE_LINKS flag, so self-hosted installs are unaffected.
ALTER TABLE "public"."babies"
    ADD COLUMN IF NOT EXISTS "affiliate_links_enabled" boolean NOT NULL DEFAULT true;

-- Anonymous daily click counter. Deliberately no user, baby, item, IP or
-- user-agent column: only how many tagged redirects happened per partner per day.
CREATE TABLE IF NOT EXISTS "public"."affiliate_click_daily" (
    "day" date NOT NULL,
    "partner" text NOT NULL,
    "clicks" integer NOT NULL DEFAULT 0,
    PRIMARY KEY ("day", "partner")
);

ALTER TABLE "public"."affiliate_click_daily" ENABLE ROW LEVEL SECURITY;

-- No policies: only the service role (which bypasses RLS) reads it, from the
-- dashboard side. The baseline's default privileges gave anon/authenticated ALL
-- on every new table, so revoke explicitly.
REVOKE ALL ON TABLE "public"."affiliate_click_daily" FROM "anon", "authenticated", "public";
REVOKE ALL ON TABLE "public"."affiliate_click_daily" FROM "service_role";
GRANT SELECT ON TABLE "public"."affiliate_click_daily" TO "service_role";

-- SECURITY DEFINER so the service role needs no write grant on the table: the
-- only way to change a counter is this function.
CREATE OR REPLACE FUNCTION "public"."increment_affiliate_click"("p_partner" text)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET "search_path" = ''
AS $$
    INSERT INTO "public"."affiliate_click_daily" ("day", "partner", "clicks")
    VALUES ((now() AT TIME ZONE 'utc')::date, "p_partner", 1)
    ON CONFLICT ("day", "partner")
    DO UPDATE SET "clicks" = "public"."affiliate_click_daily"."clicks" + 1;
$$;

REVOKE EXECUTE ON FUNCTION "public"."increment_affiliate_click"(text) FROM PUBLIC, "anon", "authenticated";
GRANT EXECUTE ON FUNCTION "public"."increment_affiliate_click"(text) TO "service_role";
