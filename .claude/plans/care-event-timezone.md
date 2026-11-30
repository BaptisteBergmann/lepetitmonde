# Per-entry time zone for tracker entries

Status: approved
Approved by: user, 2026-11-30

## Approved decisions (these override anything below)
- Add a per-entry `time_zone` column (IANA name) to `care_events`. It is captured from the device's zone when the entry is created. Existing rows are backfilled to `Europe/Paris` (`FAMILY_TIME_ZONE`).
- **MCP default zone (user decision, overrides step 4 and the open question):** when an MCP call gives no `timeZone`, use the `time_zone` of the baby's most recent `care_events` row (by `started_at`). Fall back to `FAMILY_TIME_ZONE` only when the baby has no entries. The same resolved zone parses local `YYYY-MM-DDTHH:mm` inputs and is stored on the row (`add_tracker_entry`, `start_tracker_timer`). It is also the default request zone for `get_tracker_status` and `list_tracker_entries`. Update the tool descriptions and `TIME_HELP` to match.
- Display and analytics show each entry at the wall-clock time **in its own zone**. Past nights stay at 22:00, and trip nights show the local times the family actually lived.

- **2026-11-30, home zone is Montréal:** `FAMILY_TIME_ZONE` becomes `America/Toronto`. Migration `20261130180000` changes the column default and re-tags the backfilled `Europe/Paris` rows to Montréal.
- **2026-11-30, zone label removed:** the log row chip and the inline "(City)" on the running timer and last diaper are gone (`tracker.log.zoneHintLabel`, `tracker.zone.inline` removed). Only the edit modal note remains. The Design subsections describing them are superseded.

## Goal
The family is travelling in another time zone. Today every tracker entry is displayed and bucketed in the viewing device's zone (the `tz` cookie), so a 22:00 Paris bedtime from last week now shows as 16:00 on the list, the history and the time-of-day charts. Storing the zone each entry was logged in keeps every entry at the time it was lived, both before and during the trip.

## Out of scope
- Changing an existing entry's zone (from the edit modal or MCP). The zone is set when the row is inserted and never changes. A wrongly zoned entry (phone not yet switched after landing) is deleted and logged again. See Risks.
- A separate end-time zone. A sleep that spans a flight shows both ends in its start zone.
- Per-baby or per-user "home zone" settings. "Today" and the selected day stay in the viewer's device zone, as now.
- Time zones for other tables (calendar, health, todo). Health only uses `todayInZone` for date defaults and never reads `care_events`.
- Quiet hours and other uses of `FAMILY_TIME_ZONE` in notifications (`src/utils/actions/notify.ts`).
- The app-wide RLS rollout (`rls.md`), which someone else owns.

## Current state
- **Storage**: `care_events.started_at` and `ended_at` are `timestamptz` (`supabase/migrations/20261023100000_create_care_events.sql`). There is no zone column. Grants were hardened in `20261023120000_harden_care_events_grants.sql`: `authenticated` has table-wide SELECT, INSERT and DELETE, UPDATE **per column**, and `anon` is fully revoked. Each later additive migration (`20261108120100_care_events_diaper_fields.sql`, `20261119120100_care_events_pumping_reflux_fields.sql`) adds its own column-level UPDATE grant.
- **Zone sources**:
  - `src/components/tz_cookie.tsx` writes the `tz` cookie from `Intl…resolvedOptions().timeZone` when the page mounts.
  - `src/utils/care-timezone.ts` `getRequestTimeZone()` reads the cookie through `resolveTimeZone`.
  - `src/utils/hooks/use-display-time-zone.ts` gives client components the browser zone, using `FAMILY_TIME_ZONE` during SSR.
  - MCP tools take an optional `timeZone` that defaults to `FAMILY_TIME_ZONE` (`src/app/api/mcp/tools/shared.ts`).
- **Pure time helpers** (`src/utils/care-time.ts`):
  - `resolveTimeZone` (lenient, for the cookie) and `isValidTimeZone` (strict, for MCP).
  - `todayInZone`, `zonedDayBounds` (handles 23 h and 25 h days), `parseZonedDateTime`, `formatInZone`.
  - `overlapMs` and `computeDayTotals(events, bounds, now)`, which all take **one** zone.
  - `zoneParts` builds a new `Intl.DateTimeFormat` on every call.
- **Write paths**:
  - `src/utils/care-core.ts` has `createCareEventCore`, `startCareTimerCore`, `stopRunningTimer` (used by `stopCareTimerCore` and `stopCareTimerByKindCore`), `updateCareEventCore` and `deleteCareEventCore`.
  - Callers:
    1. The Server Actions in `src/utils/actions/care_events.ts`.
    2. The MCP tools in `src/app/api/mcp/tools/tracker.ts` (`add_tracker_entry`, `start_tracker_timer`, `stop_tracker_timer`).
    3. The offline replay route `src/app/api/tracker/sync/route.ts`, fed by `public/offline/app.js` and `public/offline/queue.js` (the static quick-log page). It is also fed by the `offline:` payloads in `now_panel.tsx` and `diaper_card.tsx`. `queue.js` merges a queued start and stop into one `create`.
  - Input validation is in `src/utils/care-validation.ts`.
- **Client callers**:
  - `now_panel.tsx`: start timer, breastfeed side, bottle, pumping, reflux and stop.
  - `diaper_card.tsx`: quick diaper.
  - `care_event_modal.tsx`: add, edit and delete. `toLocalInput` and `fromLocalInput` read `datetime-local` through the browser's `Date`, so they always use the device zone.
- **Read and format paths**, all in one zone:
  - `getTrackerDayCore` fetches `[viewer-midnight − 24 h, viewer-next-midnight)` and filters the rows with viewer bounds.
  - `getTrackerRangeCore` uses the same window across a range.
  - `getTrackerFirstDayCore` returns `todayInZone(tz, first.started_at)`.
  - `tracker/page.tsx` uses `computeDayTotals(events, zonedDayBounds(day, tz), now)`.
  - `care_log.tsx` uses `formatDateAtTimeParts(iso, locale, tz)` and checks whether an entry falls on the same day with `todayInZone(tz, …)`.
  - `now_panel.tsx` (running timer start time, around l.628) and `diaper_card.tsx` (l.152) format in `tz`.
  - `tracker/analytics/page.tsx` calls `computeTrackerAnalytics(rows, { tz, … })`. In `src/utils/care-analytics.ts` the day bounds, the 07:00–19:00 windows, `dayIndexOf` start bucketing, sleep day-splitting and the timeline minutes all use the single `tz`.
  - MCP `get_tracker_status` and `list_tracker_entries` (`formatEntry`, `computeDayTotals`).
  - `src/utils/digest-core.ts` (`entry()`, `trackerSection`) and `get_digest`.
  - `realtime-relay.ts` relays `care_events` changes without payloads, so it is unaffected.
- **Drift from CLAUDE.md**:
  - Server Actions live in `src/utils/actions/`.
  - There is no `@/utils/supabase/client`. Realtime goes through the server relay.
  - There is no test runner in `package.json`, so verification is `pnpm typecheck`, `pnpm lint` and manual checks.

## Approach
Store `time_zone` on each row. Every write fills it from the device that is logging: the client sends its `Intl` zone explicitly, the server falls back to the `tz` cookie, and MCP uses the `timeZone` argument or `FAMILY_TIME_ZONE`. Every read keeps doing its math on **real UTC instants** but takes the **day bounds, 07:00/19:00 windows and wall-clock formatting from the entry's own zone**:
- An entry belongs to local day D when it overlaps `zonedDayBounds(D, entry.time_zone)`.
- Sleep is clamped to those bounds.
- Feed gaps stay real start-to-start differences, attributed to the later feed's local day.

For a single-zone history this gives exactly what the app computes now, DST included. "Today" and the selected day stay in the viewer's device zone.

**Rejected alternative.** One alternative was to project each entry onto a "floating" wall-clock timeline (UTC + offset) and reuse the single-zone code with `UTC`. It was rejected because it distorts durations on DST nights and makes feed gaps negative across a westward flight.

**Editing.** The modal reads and writes `datetime-local` in the **entry's own zone** when editing, and in the **device zone** when adding. Editing "22:00" on a Paris entry from New York must mean 22:00 Paris, which is what the field displayed. Reading it in the device zone would silently move the entry by six hours on save.

**Stopping.** A timer keeps its start zone when stopped, and edits never change the zone.

## Data and migrations
New migration `supabase/migrations/<yyyymmddhhmmss>_care_events_time_zone.sql`. Copy the header style of `20261119120100_care_events_pumping_reflux_fields.sql`.

```sql
-- Per-entry IANA zone so entries keep their lived wall-clock time when the family travels.
-- See .claude/plans/care-event-timezone.md. Additive only: RLS policies and the anon revoke
-- on care_events already apply; no policy change.
ALTER TABLE "public"."care_events"
  ADD COLUMN "time_zone" text NOT NULL DEFAULT 'Europe/Paris',
  -- Shape only (mirrors TZ_CHARSET_RE in care-time.ts); the app validates against ICU.
  ADD CONSTRAINT "care_events_time_zone_format"
    CHECK ("time_zone" ~ '^[A-Za-z0-9_/+-]{1,64}$');
-- No UPDATE grant on purpose: the zone is fixed at insert (INSERT is table-wide already).
```

- **Backfill.** Postgres 11+ applies a constant default without rewriting the table, and every existing row reads `'Europe/Paris'`, so no separate `UPDATE` is needed.
- **The default stays.** It is a safety net for stale clients and old offline queue entries that don't send a zone. The app always sends one explicitly.
- **Validation constraint.** The CHECK enforces the shape only. A CHECK can't query `pg_timezone_names` (subqueries aren't allowed), and the server's ICU, not Postgres, is what formats the times. Real validity is checked in TypeScript with `isValidTimeZone`.
- **RLS and grants.** RLS and the policies are unchanged. A new column inherits the table's SELECT and INSERT grants for `authenticated` and the `GRANT ALL` for `service_role`, and `anon` stays revoked. Deliberately, there is **no** column UPDATE grant: `updateCareEventCore` must never send `time_zone`, and if it ever does, the web edit fails loudly. The memory note "new tables need RLS plus a full revoke" applies to tables, not to this column, and nothing in it breaks here.
- **Types.** Regenerate `src/utils/supabase/database.types.ts` with `mise run update_types` after `mise run db_push` (memory note: `supabase db push` may need `--debug` because of the TLS quirk). The `Row` type gets `time_zone: string`, and `Insert` and `Update` get `time_zone?: string`.

## Access and security
- No new route, action or table. Every changed core still calls `assertTrackerAccessForUser` (babyId UUID check plus tracker page access) before it reads or writes, and the cookie client keeps RLS (`is_baby_member`).
- **Client-controlled zone.** The zone in `CareEventInput.timeZone` and the start-timer `opts.timeZone` comes from the client, like the `tz` cookie. It only affects display and day bucketing, never authorization. The server validates it with `isValidTimeZone`. An invalid or unknown zone falls back to the request's cookie zone (`getRequestTimeZone()`, which itself falls back to `FAMILY_TIME_ZONE`) and is not rejected, because a browser can ship newer tzdata than the server's Node ICU. The DB CHECK backs this up.
- **MCP.** MCP uses the service-role client, as today. Nothing new is added: `timeZone` is already zod-validated as strict IANA (`shared.ts`), and the core still checks access.
- **Sync route.** `/api/tracker/sync` gets `timeZone: z.string().max(64).optional()` on the create and start payloads, with the same fallback to the cookie zone. It keeps its same-origin and session checks and still uses the cookie client.
- **Analytics.** `CareAnalyticsRow` gains `time_zone` only. It still has no note or creator columns.

## Steps
Each step should leave the app type-checking and working. Run `pnpm typecheck && pnpm lint` before each commit, and add the CHANGELOG follow-up commit after each one, per CLAUDE.md.

1. **Migration and types**
   - Write the migration above.
   - Apply it with `mise run db_push`.
   - Regenerate `database.types.ts` with `mise run update_types`.
   - Nothing reads the column yet, and the default fills new rows.
   - Files: `supabase/migrations/…_care_events_time_zone.sql`, `src/utils/supabase/database.types.ts`.
   - Commit: `feat(tracker): add time_zone column to care_events`.

2. **Zone-aware pure helpers** in `src/utils/care-time.ts`
   - Memoise `Intl.DateTimeFormat` per zone in `zoneParts` with a module-level `Map`. Analytics now calls it per row, with up to 1100 days in the `all` range.
   - Add `deviceTimeZone()`, which returns `Intl.DateTimeFormat().resolvedOptions().timeZone` or `FAMILY_TIME_ZONE`. It is client-safe.
   - Add `toZonedInput(date, tz)`, which returns `YYYY-MM-DDTHH:mm` in `tz` and is built on `zoneParts`. The existing `parseZonedDateTime(value, tz)` is its inverse.
   - Add `anyZoneDayWindow(day)`, which returns the widest UTC interval that can contain local day `day` in any zone: `[Date.UTC(day) − 14 h, Date.UTC(day + 1) + 12 h)`.
   - Add `zonedDayBoundsCached(day, tz)`, which returns `zonedDayBounds` cached by `` `${day}|${tz}` `` and is scoped to one computation (pass a `Map` in or create one per call).
   - Add `time_zone: string` to `TimedEvent`.
   - Change `computeDayTotals(events, day, now)` to take the **day string** instead of bounds, and use each event's own `zonedDayBounds(day, e.time_zone)` for "started on the day" and for the sleep clamp. `totalSleepMs` and `overlapMs` keep taking explicit bounds.
   - Update the header comment: a day is now the calendar day in each entry's zone.
   - Fix the call sites in the same commit:
     1. `tracker/page.tsx`
     2. `src/app/api/mcp/tools/tracker.ts` (twice)
     3. `src/utils/digest-core.ts`
   - Files: `src/utils/care-time.ts`, plus those call sites.
   - Commit: `refactor(tracker): bucket day totals by each entry's zone`.

3. **Write paths (server)**
   - `care-validation.ts`: add `timeZone?: string` to `CareEventInput`.
   - `care-core.ts`:
     - `createCareEventCore` and `startCareTimerCore` take a resolved zone and insert `time_zone`. For `startCareTimerCore` it goes in `opts.timeZone`.
     - Add a local `pickZone(value, fallback)` helper (`isValidTimeZone(value) ? value : fallback`). The cores require a zone, so every caller must decide its fallback explicitly. The proposed signature is `createCareEventCore(supabase, userId, babyId, input, fallbackTz)`, with `pickZone(input.timeZone, fallbackTz)` applied inside.
     - `updateCareEventCore` and `stopRunningTimer` don't change. Add a comment that `time_zone` is never sent, because there is no UPDATE grant.
   - `actions/care_events.ts`: `createCareEvent` and `startCareTimer` pass `await getRequestTimeZone()` as the fallback. `startCareTimer`'s opts type gains `timeZone?: string`.
   - `api/tracker/sync/route.ts`: add optional `timeZone` to `createPayload` and `startPayload`, pass it through, and use `await getRequestTimeZone()` as the fallback. The route has the request cookies.
   - MCP `add_tracker_entry` and `start_tracker_timer`: pass `tz`, which is already `timeZone ?? FAMILY_TIME_ZONE`, so the zone used to parse local times is the one stored. Extend `TIME_HELP` with one line saying that `timeZone` is also saved with the entry and should be where the baby is.
   - Files: `src/utils/care-validation.ts`, `src/utils/care-core.ts`, `src/utils/actions/care_events.ts`, `src/app/api/tracker/sync/route.ts`, `src/app/api/mcp/tools/tracker.ts`.
   - Commit: `feat(tracker): store the logging zone on new entries`.

4. **Write paths (clients)**
   - `now_panel.tsx`: add `timeZone: deviceTimeZone()` to every `startCareTimer` and `createCareEvent` call and to the `offline: { payload }` objects. Don't add it to stop calls.
   - `diaper_card.tsx`: the same for the quick diaper and its offline payload.
   - `public/offline/app.js`: add `timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone` to the `create` and `startTimer` payloads it enqueues.
   - `public/offline/queue.js`: when it merges a start and stop into a `create`, copy `start.payload.timeZone`. The SW cache key is per build (`offline-__SW_BUILD__`), so the new files ship on the next deploy.
   - Ops that are already queued without a zone fall back to the cookie zone, which is fine.
   - Files: `src/app/baby/[babyId]/tracker/_components/now_panel.tsx`, `diaper_card.tsx`, `public/offline/app.js`, `public/offline/queue.js`.
   - Commit: `feat(tracker): send the device zone when logging`.

5. **Edit modal interprets times in the entry's zone**
   - In `care_event_modal.tsx`, set `const [zone] = useState(() => event?.time_zone ?? deviceTimeZone())`, frozen at open like `openedAt`.
   - Replace `toLocalInput(date)` with `toZonedInput(date, zone)`, and `fromLocalInput(value)` with `parseZonedDateTime(value, zone)`, catching the `RangeError` and returning `null`. This covers the initial start and end values, `maxInput`, and the "Now" end button.
   - On create, send `timeZone: zone`. On update, send nothing zone-related.
   - Update the comment above the helpers.
   - The zone note in the modal (Design) lands in step 7.
   - Files: `src/app/baby/[babyId]/tracker/_components/care_event_modal.tsx`.
   - Commit: `fix(tracker): edit entry times in the entry's own zone`.

6. **Read paths: day view, analytics, MCP, digest**
   - `care-core.ts`, `getTrackerDayCore(…, day, tz)`:
     - Query `started_at` in `[anyZoneDayWindow(day).start − 24 h, anyZoneDayWindow(day).end)`, which keeps the existing 24 h look-back.
     - Then filter per row with `b = zonedDayBounds(day, row.time_zone)`: keep the row when `started < b.end` and (`ongoing` or `(ended ?? started) ≥ b.start`).
     - `tz` is no longer needed for the bounds. Keep the parameter for now, or remove it and update the callers.
   - `getTrackerRangeCore`:
     - Widen the window the same way, to `[anyZoneDayWindow(from).start − 24 h, anyZoneDayWindow(to).end)`.
     - Add `time_zone` to the `select` and to the `CareAnalyticsRow` `Pick`.
     - The 1000-row paging is unchanged.
   - `getTrackerFirstDayCore`: select `started_at, time_zone` and return `todayInZone(row.time_zone, …)`. The `tz` parameter is dropped.
   - `src/utils/care-analytics.ts`, `computeTrackerAnalytics`: `tz` stays for `today` and the `partial` flag only. `AnalyticsRow` gets `time_zone` via `TimedEvent`. Inside:
     - Build a `dayIndex: Map<string, number>` from `dayKeys`.
     - For each event, `startIdx = dayIndex.get(todayInZone(e.time_zone, start)) ?? -1`, and `startsInSpan = startIdx >= 0`. This replaces `dayIndexOf` and `startsMs`.
     - The per-event bounds are `zonedDayBoundsCached(day, e.time_zone)`. The per-event windows are `parseZonedDateTime(`${day}T07:00`, e.time_zone)` and the 19:00 equivalent, also cached per `day|zone`.
     - Sleep: walk the days from the local start day while `bounds_i.start < end`. For a sleep that started in the look-back, start from the first span day that it overlaps. Use `overlapMs(e, bounds_i)` and `overlapMs(e, window_i)`. Naps and the longest stretch use the start-day window in the entry's zone.
     - Feed gaps: keep sorting by real `started_at`, keep real `startMs − prevFeedMs` and the 8 h cutoff, and attribute each gap to `startIdx` (the later feed's local day).
     - Timeline row for day `i`:
       - `bStart`, `dayMin`, `dayWindowStartMin` and `dayWindowEndMin` come from the **viewer** zone's bounds, as today, so the row geometry is unchanged.
       - Each entry's minutes are `minutesSinceLocalMidnight` in **its own** zone. That is `(ms − zonedDayBounds(day, e.time_zone).start) / 60 000`, clamped to `[0, dayMin]`.
       - Entry membership uses the entry's own bounds, and the `continuesBefore`/`continuesAfter` flags come from those bounds.
       - Replace the early `break` on `startMs >= b.end` with a cheap upper guard: `startMs >= anyZoneDayWindow(day).end`, since the rows are sorted by real start.
     - Update the comments, including the "same zonedDayBounds the Suivi day page uses" note.
   - `tracker/analytics/page.tsx`: `getTrackerFirstDay` no longer needs the zone. Otherwise there is no change.
   - `actions/care_events.ts`: drop `getRequestTimeZone()` wherever the core no longer takes it.
   - `care_log.tsx`: the `label(iso, zone)` helper uses `formatDateAtTimeParts(iso, locale, event.time_zone)` and `todayInZone(event.time_zone, …) === day`. The list order stays real `started_at` desc.
   - `now_panel.tsx` (running timer start time) and `diaper_card.tsx` (last diaper time): format in `event.time_zone`. The `Elapsed` ago/elapsed values are instant-based and unchanged.
   - MCP `formatEntry(event)`: `startedLocal` and `endedLocal` are in `event.time_zone`. Add `timeZone: event.time_zone` to each entry, and update the `get_tracker_status` and `list_tracker_entries` descriptions: "startedLocal and endedLocal are wall-clock times in the entry's own timeZone. The day, today and totals use the request timeZone for the day and each entry's own zone for its time of day."
   - `digest-core.ts` `entry()`: the same treatment, with a `timeZone` field per entry.
   - Files: `src/utils/care-core.ts`, `src/utils/care-analytics.ts`, `src/utils/actions/care_events.ts`, `src/app/baby/[babyId]/tracker/analytics/page.tsx`, `tracker/_components/care_log.tsx`, `now_panel.tsx`, `diaper_card.tsx`, `src/app/api/mcp/tools/tracker.ts`, `src/utils/digest-core.ts`.
   - This step may be split into two commits:
     1. `feat(tracker): show and bucket entries in their own zone`, covering core, the list, the now panel, MCP and the digest.
     2. `feat(tracker): analytics by each entry's local day`, covering `care-analytics.ts`.

7. **Zone hint (UI, after design)** — see `## Design` for the final form.
   - Add `zoneHint(zone, viewerTz, at, locale)` to `src/utils/formatting.ts` (details in Design). It returns `null` when the zone's UTC offset at `at` equals the viewer zone's offset at `at`. This uses offsets, not names, so `Europe/Brussels` vs `Europe/Paris` shows nothing.
   - Render it in the care log row (chip), on the running timer start time and the last diaper time (inline text), and as a one-line note in the edit modal.
   - The analytics page gets no per-entry hint and no footnote.
   - `care_log.tsx` is a server component and gets the viewer `tz` as a prop. `now_panel.tsx` and `diaper_card.tsx` already receive `tz`. The modal compares against `deviceTimeZone()`.
   - Files: `src/utils/formatting.ts`, `care_log.tsx`, `now_panel.tsx`, `diaper_card.tsx`, `care_event_modal.tsx`, `messages/en.json`, `messages/fr.json`.
   - Commit: `feat(tracker): hint the zone on entries logged elsewhere`.

8. **Docs**
   - New note `docs/features/Tracker time zones.md`, with the `tags: [lepetitmonde/feature]` frontmatter and an `Up: [[Baby tracker]]` line, like `Pumping and reflux.md`. It covers:
     - the column, how a zone is captured on each write path, and the fallbacks
     - the edit rule
     - how days and "today" work
     - the edge cases listed below
   - Link the note from the docs hub `docs/Le petit monde.md`, under the tracker bullets: "[[Tracker time zones]] (entries keep the time they were lived when travelling)".
   - Update these existing notes:
     1. `docs/architecture/Internationalization.md` "Time zones": the cookie is now the viewer's "today" and the fallback zone for writes, and entries carry their own zone.
     2. `docs/features/Baby tracker.md` l.16: entries are displayed in their own zone.
     3. `docs/features/Tracker analytics.md` l.24 day rule: a day is the local calendar day in each entry's zone, "today" is the viewer's.
     4. `docs/features/Offline tracker.md`: the payloads carry `timeZone`.
     5. `docs/architecture/MCP server.md`, if it describes the tracker output fields.
     6. `docs/architecture/Data model.md`: no change is needed unless columns are listed there (today they aren't).
   - Commit: `docs(tracker): document per-entry time zones`.

9. **Wrap-up.** When the work is verified, add `## Status: implemented` to this plan and move it to `.claude/plans/done/`. Record the decision in `Projects/lepetitmonde/Decisions.md` in the vault, if it isn't already recorded.

## Translations
See the Copy table in `## Design` (final keys). The earlier proposals `tracker.log.zoneHint` and `tracker.analytics.zoneNote` are dropped.

No new error keys are needed, because an invalid zone falls back and is never rejected.

## Design

### User flow
1. The family logs entries abroad. Later, on any phone, someone opens the tracker → entries logged at a different UTC offset than the viewing device show their own wall-clock time plus a small zone chip ("New York"). Entries at the viewer's offset look exactly as today (no chip), so Paris/Brussels and all pre-trip history stay clean.
2. Tap such a row → the edit modal opens → a one-line note above the start field says the times are in that entry's zone → the fields show that zone's wall clock.
3. Adding a new entry never shows the note (it uses the device zone).

### Screens

#### Zone hint rule (shared)
`zoneHint(zone, viewerTz, at, locale)` in `src/utils/formatting.ts` returns `null` when the UTC offsets at `at` are equal (offset rule), or when the zone is invalid (wrap `Intl` in try/catch). Otherwise it returns `{ city, label }`:
- `city`: last segment of the IANA name with `_` replaced by a space ("America/New_York" → "New York"; "America/Argentina/Buenos_Aires" → "Buenos Aires"; "UTC" → "UTC"). Not translated: a place name is more recognisable to a family than "EST" or "UTC-5".
- `label`: `` `${city} (${offset})` `` where `offset` is the `timeZoneName: 'shortOffset'` part from `Intl.DateTimeFormat(locale, { timeZone: zone })` ("GMT-5"). Used for aria, `title` and the modal note only.

#### Day log row (`care_log.tsx`)
Wireframe (mobile, 375px):
```
 (o)  Sleep                          >
      22:00 – 06:30 · 8 h 30 [New York]
      by Marie
```
- Layout: inside the existing time-line `<span className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">`, render the chip right after `timeLine` and before the "Ongoing" badge. It wraps to its own line on narrow screens. Shown once per row (the end time shares the start zone). No change at larger widths.
- Components: existing `Badge` (`src/components/ui/badge.tsx`), `variant="outline"`, `className="font-normal"`, with a lucide `Globe` (`size-3`, `aria-hidden`) before the city. No new component.
- Typography and color: Badge defaults (DM Sans, text-xs, outline border, muted foreground). No new tokens; dark mode comes from the tokens.
- Interactions: the chip is not interactive; the whole row stays the edit button. It has `title={label}` (desktop hover) and `aria-hidden="true"`. The row `ariaLabel` summary appends the zone once: `` `${describeEvent}, ${start}, ${t('log.zoneHintLabel', { zone: label })}` ``.
- Data: `care_log.tsx` stays a server component and calls `zoneHint(event.time_zone, tz, new Date(event.started_at), locale)`.

#### Running timer start time (`now_panel.tsx`, `running.startedBy`)
```
 Started at 22:00 (New York) by Marie (for 2 h 10)
```
- Inline text in the existing muted `text-sm` paragraph, no chip. Pass `time` = `hint ? t('zone.inline', { time, zone: hint.city }) : time`. The `running.startedBy` message is unchanged.

#### Last diaper strip (`diaper_card.tsx`, `diaper.detailsPrompt`)
- Same treatment: `time` = "14:05 (New York)". The quick-log buttons show no time, so nothing else changes.

#### Care event modal note (`care_event_modal.tsx`)
```
 Sleep
 (globe) Times in New York (GMT-5),
         where this entry was logged.
 Start
 [ 20/11/2026 22:00            ]
```
- Shown only when `isEdit` and `zoneHint(event.time_zone, deviceTimeZone(), new Date(event.started_at), locale)` is non-null. Placed directly under the kind line (the `isEdit` `<p>`), above the Start field, so it is read before any time.
- Markup: `<p id="care-zone-note" className="flex items-start gap-2 text-xs text-muted-foreground"><Globe className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />{t('form.zoneNote', { zone: hint.label })}</p>`. `care-start` and `care-end` get `care-zone-note` appended to their `aria-describedby` (space-separated with the error id when both apply).
- Informational only: no dismiss, no extra focus stop. The "Now" end button already works in the entry's zone (step 5).

#### Analytics
No per-entry hint and no footnote. Charts bucket by each entry's local day and show no individual times to mislead; a footnote would add noise for a rare case.

### States
- Loading: unchanged (`tracker/loading.tsx`); the hint is computed from loaded data.
- Empty: unchanged, no hint.
- Error: an invalid zone makes `zoneHint` return `null` (no chip, no crash).
- Success: unchanged.
- Offline / slow: the hint uses only local data and `Intl`, so it renders the same offline. Entries queued offline carry the device zone, so they never show a hint on that device.
- Hydration: `care_log.tsx` renders on the server with the cookie `tz`. `now_panel` and `diaper_card` already receive `tz` as a prop, so use that, not `useDisplayTimeZone`, to avoid a mismatch.

### Copy
| Key | English | French |
|-----|---------|--------|
| tracker.log.zoneHintLabel | Time in {zone} | Heure : {zone} |
| tracker.zone.inline | {time} ({zone}) | {time} ({zone}) |
| tracker.form.zoneNote | Times in {zone}, where this entry was logged. | Heures : {zone}, là où cette entrée a été notée. |

Both locale files (`messages/en.json`, `messages/fr.json`, the only two) get these under the `tracker` namespace. "Heure : {zone}" avoids French elision problems with city names ("de Abidjan"). Chip text is the bare city, so it needs no key.

### Accessibility
- The chip uses the same muted text pairing as the existing time line and "by …" text. The full label (city and offset) lives in the row aria-label and `title`.
- The chip is `aria-hidden` so the zone is not read twice. Inline text in the now panel and diaper strip reads naturally.
- The modal note is tied to both datetime inputs with `aria-describedby`. No new focus stops and no motion.
- Touch targets are unchanged (the chip is non-interactive).

### Questions
- Hint rule: the design uses "offset differs". Zones with the same offset but different names (e.g. London in winter vs Lisbon) show nothing. Confirm.
- Analytics footnote: recommended no. Say if you want one.
- Wrong-zone entries still can't be fixed in the UI (delete and re-log); the modal note at least makes the zone visible.

## Risks and open questions
- **Resolved, superseded by Approved decisions (latest entry's zone): MCP default zone.** An MCP call without `timeZone` stores `Europe/Paris`, which matches how the tool parses local times today. If the family uses Claude while abroad, the model has to pass `timeZone`. The alternative is to default to the zone of the baby's most recent entry. That is smarter, but it costs one query and adds surprising behaviour. The proposal is to keep `FAMILY_TIME_ZONE` and make the tool description explicit.
- **Open question: hint rule.** Resolved in Design: show the hint only when the offset differs.
- **Wrong-zone entries.** For example, an entry logged in the first hour after landing, before the phone's zone has switched. It has no fix in the UI (out of scope): delete it and log it again. A "change zone" control would need a column UPDATE grant and a new migration.
- **Travel day.**
  - Westward, local times repeat. An entry at 10:00 New York can come after one at 14:00 Paris. The list stays in real order (`started_at` desc), so on that day the displayed times can look out of order. The zone chip explains it.
  - On the history row, bars can overlap, and one local day can hold more than 24 h of activity. The day's sleep can then exceed 24 h in theory, which is not clamped.
  - Eastward, a local day can be short.
  - All of this is accepted and documented, not special-cased.
- **Entry spanning a zone change.** A sleep that started in Paris and was stopped in New York shows both ends in Paris time, for example "22:00 – 09:00", with an exact duration. Day splitting uses Paris midnights. This is accepted because the zone is the start zone. A separate `end_time_zone` is out of scope.
- **Ongoing timer.**
  - Its zone is the zone where it was started, and stopping it doesn't change the zone.
  - Its start time shows in its own zone, with the hint if that zone differs.
  - In day totals and analytics it counts up to real `now`, split on its own zone's midnights.
  - A timer started on a Paris phone and viewed on a New York phone counts toward the New York viewer's "today" by its Paris local day. Near midnight it can land on "tomorrow" relative to the viewer. Analytics drops days after `to`, and the day view clamps future days, so it stays out of the totals until the viewer's day catches up. This is rare and accepted.
- **DST.** It is handled exactly, because bounds and windows come from `zonedDayBounds` and `parseZonedDateTime` in each entry's own zone. The timeline row geometry (`dayMin`) uses the viewer zone. On a DST day, an entry from another zone could be placed up to 1 h off within the row.
- **Day query window.** The window grows from about 48 h to about 74 h of rows per day view, which is negligible at this scale. Analytics loops call `todayInZone` and `zonedDayBounds` per row, which is why the formatter memoisation in step 2 matters.
- **Stale clients.** Old tabs and already-queued offline ops don't send a zone, so the server uses the cookie zone, or the DB default if the insert bypasses the app. No breakage.
- **Server-side tzdata.** If the browser knows a zone that Node's ICU doesn't, the entry silently falls back to the cookie or Paris. This is logged at `info` in `pickZone`, so it is visible.
- **Not destructive.** The migration is additive, the default is a constant, there is no table rewrite and there is no policy change. Rollback: `ALTER TABLE care_events DROP COLUMN time_zone` (it loses only zone data).

## How to verify
1. `pnpm typecheck` and `pnpm lint` are clean after each step.
2. **Migration.**
   - `mise run db_migration_status` shows it applied.
   - In SQL, `SELECT DISTINCT time_zone FROM care_events` returns only `Europe/Paris`.
   - An insert of `'bad zone!'` fails the CHECK.
   - As `authenticated`, `UPDATE care_events SET time_zone = 'UTC'` is denied (no column grant).
3. **Pre-trip history.** In Chrome DevTools > Sensors, set the location zone to `America/New_York` (or set the machine's TZ) and reload.
   - The `tz` cookie updates.
   - A Paris sleep at 22:00 last week shows "22:00" on the day log and on the analytics history, with the hint (once step 7 ships).
   - The day totals for that day are the same as before the change.
4. **New entries abroad.** While in the New York zone:
   - Start and stop a sleep, log a bottle and a diaper, and add an entry from the modal at 20:00.
   - The day log shows 20:00 and the rows store `America/New_York`.
   - Switch the emulated zone back to Paris. Those entries still show 20:00, now with the New York hint.
5. **Edit rule.** With the device in New York, open a Paris entry logged at 22:00.
   - The field reads 22:00, and the modal shows the zone note.
   - Save without changes: `started_at` is unchanged.
   - Change it to 22:30: the stored instant is 22:30 Paris.
   - Add a new entry: the field defaults to the New York wall clock, with no note.
6. **Offline.**
   - With the server stopped, queue a diaper on `/offline/`, then reconnect: the row has the device zone.
   - A queued start and stop merged into one create keeps its zone.
7. **MCP.**
   - `add_tracker_entry` with `timeZone: "America/New_York"` and `startedAt: "…T20:00"` stores that zone.
   - `list_tracker_entries` returns `startedLocal` "… 20:00" and `timeZone` for that entry, while Paris entries show Paris times.
   - Without `timeZone`, the entry stores `Europe/Paris`.
8. **Analytics.**
   - Over a range that mixes Paris and New York days, naps (07:00–19:00) and night sleep land where they were lived.
   - Feed intervals are never negative.
   - A sleep from 22:00 to 06:00 splits across two days in its own zone.
9. **User without access.** As a member without tracker access (page disabled, or a viewer when the page role is admin), `createCareEvent` with a `timeZone` and the sync route `create` op with a `timeZone` still return `unauthorized`/`forbidden`, and the MCP `list_tracker_entries` for another family's baby errors. The zone field opens no new path around `assertTrackerAccessForUser`.
