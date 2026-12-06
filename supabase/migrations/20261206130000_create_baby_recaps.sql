-- Monthly and yearly recaps (see .claude/plans/recaps.md). The row only stores what must
-- not change after the fact: the period, whether the recap was generated on a full plan,
-- and the admins' photo curation. Photos, firsts, growth and totals are computed when the
-- page is viewed, with each viewer's own visibility.
CREATE TABLE "public"."baby_recaps" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "baby_id" uuid NOT NULL,
  "kind" text NOT NULL,
  "period_start" date NOT NULL,
  "period_end" date NOT NULL,                -- exclusive
  "month_index" smallint,                    -- 1..24 for kind = 'month', NULL for 'year'
  "full_access" boolean DEFAULT false NOT NULL,
  "pinned_photo_ids" uuid[] DEFAULT '{}' NOT NULL,   -- post_photos ids, no FK: stale ids are dropped at render
  "created_at" timestamptz DEFAULT now() NOT NULL,
  "created_by" uuid,
  "updated_at" timestamptz DEFAULT now() NOT NULL,
  "updated_by" uuid,
  CONSTRAINT "baby_recaps_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "baby_recaps_baby_id_fkey" FOREIGN KEY ("baby_id") REFERENCES "public"."babies"("id") ON DELETE CASCADE,
  CONSTRAINT "baby_recaps_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE SET NULL,
  CONSTRAINT "baby_recaps_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE SET NULL,
  CONSTRAINT "baby_recaps_kind" CHECK ("kind" IN ('month', 'year')),
  CONSTRAINT "baby_recaps_period" CHECK ("period_end" > "period_start"),
  CONSTRAINT "baby_recaps_month_index" CHECK (
    ("kind" = 'month' AND "month_index" BETWEEN 1 AND 24) OR ("kind" = 'year' AND "month_index" IS NULL)
  ),
  CONSTRAINT "baby_recaps_pinned_max" CHECK (cardinality("pinned_photo_ids") <= 24)
);

ALTER TABLE "public"."baby_recaps" OWNER TO "postgres";

-- Identity of a recap is the month number (monthly) or the year (yearly), not its dates:
-- changing the birth date shifts the dates of a monthly recap but must not create a second one.
CREATE UNIQUE INDEX "baby_recaps_month_unique" ON "public"."baby_recaps" ("baby_id", "month_index") WHERE "kind" = 'month';
CREATE UNIQUE INDEX "baby_recaps_year_unique" ON "public"."baby_recaps" ("baby_id", "period_end") WHERE "kind" = 'year';

-- The baseline's default privileges grant ALL to anon/authenticated on every new table, so
-- revoke everything and grant back only what the app needs (same as care_events, health).
ALTER TABLE "public"."baby_recaps" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "public"."baby_recaps" FROM "anon", "authenticated";
GRANT SELECT ON TABLE "public"."baby_recaps" TO "authenticated";
-- No full_access here: admins can't unlock the full recap through PostgREST. The server
-- sets it with the service role right after the insert when the plan allows it.
GRANT INSERT ("baby_id", "kind", "period_start", "period_end", "month_index", "created_by")
    ON TABLE "public"."baby_recaps" TO "authenticated";
GRANT UPDATE ("pinned_photo_ids", "updated_at", "updated_by")
    ON TABLE "public"."baby_recaps" TO "authenticated";
GRANT ALL ON TABLE "public"."baby_recaps" TO "service_role";

CREATE POLICY "baby_recaps_select_member" ON "public"."baby_recaps"
    FOR SELECT TO "authenticated" USING ("public"."is_baby_member"("baby_id"));
CREATE POLICY "baby_recaps_insert_admin" ON "public"."baby_recaps"
    FOR INSERT TO "authenticated"
    WITH CHECK ("public"."is_baby_admin"("baby_id") AND "created_by" = "auth"."uid"());
CREATE POLICY "baby_recaps_update_admin" ON "public"."baby_recaps"
    FOR UPDATE TO "authenticated"
    USING ("public"."is_baby_admin"("baby_id"))
    WITH CHECK ("public"."is_baby_admin"("baby_id") AND "updated_by" = "auth"."uid"());
