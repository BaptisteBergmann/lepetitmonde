-- Per-entry IANA zone so entries keep their lived wall-clock time when the family travels.
-- See .claude/plans/care-event-timezone.md. Additive only: RLS policies and the anon revoke
-- on care_events already apply; no policy change.
ALTER TABLE "public"."care_events"
  ADD COLUMN "time_zone" text NOT NULL DEFAULT 'Europe/Paris',
  -- Shape only (mirrors TZ_CHARSET_RE in care-time.ts); the app validates against ICU.
  ADD CONSTRAINT "care_events_time_zone_format"
    CHECK ("time_zone" ~ '^[A-Za-z0-9_/+-]{1,64}$');
-- No UPDATE grant on purpose: the zone is fixed at insert (INSERT is table-wide already).
