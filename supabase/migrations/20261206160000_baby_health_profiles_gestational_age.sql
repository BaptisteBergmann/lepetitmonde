-- Gestational age at birth, for corrected age (sleep window and typical ranges).
-- See .claude/plans/sleep-window.md.
--
-- Additive and nullable: no backfill, existing rows read as "born at term / unknown".
-- The table already has RLS on, a full revoke from anon/authenticated and admin-only
-- INSERT/UPDATE policies, which cover the new column. UPDATE is granted per column
-- (see 20261031100000_create_health.sql), so the new column needs its own grant.

ALTER TABLE "public"."baby_health_profiles"
  ADD COLUMN "gestational_age_weeks" smallint;

ALTER TABLE "public"."baby_health_profiles"
  ADD CONSTRAINT "baby_health_profiles_gestational_age_range"
  CHECK ("gestational_age_weeks" IS NULL OR "gestational_age_weeks" BETWEEN 22 AND 44);

GRANT UPDATE ("gestational_age_weeks") ON TABLE "public"."baby_health_profiles" TO "authenticated";
