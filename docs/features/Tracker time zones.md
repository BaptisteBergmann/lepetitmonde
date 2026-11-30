---
tags: [lepetitmonde/feature]
---

# Tracker time zones

Up: [[Baby tracker]] · Code: `src/utils/care-time.ts`, `care-core.ts`, `care-analytics.ts`, `tracker/_components/care_event_modal.tsx`, `care_log.tsx` · Migrations: `20261130120000_care_events_time_zone.sql`, `20261130180000_care_events_time_zone_montreal.sql` (one-time re-tag of the backfilled Paris rows to Montréal) · Plan: `.claude/plans/care-event-timezone.md`

Every `care_events` row stores the IANA zone it was logged in (`time_zone`, default `America/Toronto`, i.e. Montréal). When the family travels, an entry keeps the wall-clock time it was lived: a Montréal bedtime at 22:00 stays 22:00 on the day log and in [[Tracker analytics]], whatever zone the phone is in now. Timestamps themselves are still UTC; durations and feed gaps are real elapsed time.

## How a zone is captured

The zone is fixed when the row is inserted and the app never changes it (the column has no `UPDATE` grant, see [[Row Level Security]]).

| Write path | Zone used | Fallback |
| --- | --- | --- |
| Web quick actions, add modal | the device zone, sent as `timeZone` | the `tz` cookie, then `America/Toronto` (Montréal) |
| Offline quick-log page and queue | the device zone, in the `create` and `startTimer` payloads; a merged start and stop keeps the start's zone | the `tz` cookie |
| [[MCP server]] `add_tracker_entry`, `start_tracker_timer`, `get_digest` (day boundaries only) | `timeZone` argument | the zone of the baby's latest entry (by `started_at`), `America/Toronto` (Montréal) when there are none |

An unknown zone (a browser with newer tzdata than the server) is not rejected: it falls back as above and is logged. A timer keeps its start zone when stopped. On read, a stored zone the runtime doesn't know never throws: the server uses `America/Toronto` (Montréal) (`entryZone`), the browser the viewer's own zone (`displayZone`), and the offline page the device zone.

## Editing

The edit modal reads and writes its `datetime-local` fields in the **entry's own zone**, so "22:00" on a Paris entry means 22:00 Paris from anywhere. A note under the kind line names the zone when its UTC offset differs from the device's. Adding an entry uses the device zone. A wrongly zoned entry (phone not switched yet after landing) can't be re-zoned: delete it and log it again.

## Days and "today"

- "Today" and the selected day stay in the viewer's device zone (the `tz` cookie).
- An entry belongs to a day when it overlaps that day in its own zone. The day view fetches the widest window any zone can map to the day, then filters each row on its own bounds (`anyZoneDayWindow`, `zonedDayBounds`).
- Day totals take the day string and bucket each entry in its own zone (`computeDayTotals`).
- Analytics: starts, sleep splitting, the 07:00 to 19:00 windows and naps use the entry's zone. Feed gaps stay real start-to-start differences, attributed to the later feed's day. The history timeline keeps the viewer's row length and places each entry at its own minutes since its own midnight.
- Zone hint: an entry at a different UTC offset than the viewer shows a small city chip on the log row, inline text on the running timer and last diaper, and the modal note. Same-offset zones (Paris and Brussels) show nothing.

## Edge cases

- Westward trip: local times repeat, so the list (real `started_at` order) can look out of order on the travel day. The chip explains it.
- A sleep spanning a zone change shows both ends in its start zone.
- A timer started in another zone can land on the viewer's "tomorrow" near midnight and stay out of totals until the viewer's day catches up.
- On a DST day, an entry from another zone can be placed up to 1 h off within a history row.

## MCP

`list_tracker_entries`, `get_tracker_status` and the digest return `startedLocal` and `endedLocal` in the entry's own zone, plus a `timeZone` per entry.
