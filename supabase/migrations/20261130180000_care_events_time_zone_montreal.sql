-- The family's home zone is Montréal, not Paris. America/Toronto is the canonical
-- IANA name Montréal follows (and what devices there report).
-- Re-tag the rows backfilled as Europe/Paris by 20261130120000; rows logged since
-- carry their real device zone and are left alone.
ALTER TABLE "public"."care_events"
  ALTER COLUMN "time_zone" SET DEFAULT 'America/Toronto';

UPDATE "public"."care_events"
  SET "time_zone" = 'America/Toronto'
  WHERE "time_zone" = 'Europe/Paris';
