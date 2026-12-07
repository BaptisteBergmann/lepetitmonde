# Sleep window, next feed estimate and "Est-ce normal ?" ranges

Status: implemented on dev (2026-12-06), medical review pending (step 9). Not moved to done/ until the review.
Approved by:

## Decisions (2026-12-06, approved by Baptiste)

- Free shows yesterday (a complete day), not today.
- Wake windows shown as "repères indicatifs", weighted toward the baby's own data.
- Add `gestational_age_weeks` for corrected age.
- Showing the age band to tracker-only members is acceptable.
- Medical wording reviewer: still open (user to name one). Build behind the plan; the "Est-ce normal ?" ranges stay off on any public SaaS stack until reviewed.
- Design follow-ups: section title "Repères habituels" / "Typical ranges" (no "normal" verdict wording anywhere); one disclaimer per section; teaser has no CTA until billing exists; the preterm / corrected-age line is shown only to members with health access.


## Goal
New parents get nothing from Pro in the first month (`saas-early-conversion.md`, lever 3). This plan adds two
things to the tracker. The first is a **next nap / next feed estimate** on the Suivi page. It combines age-based
wake windows and feed intervals with the baby's own data from the last ~3 days. The second is an **"Est-ce normal ?"**
comparison on tracker analytics: feeds/day, diapers/day and sleep/day against published ranges for the baby's age.
Both use plain TS on rows we already store. There is no LLM and no new service. The wording is informational, cites
its sources and never diagnoses.

## Plan gating
- New helper `hasFeature(supabase, babyId, feature)` in `src/utils/plan-limits.ts`. This is the file
  `saas-polish.md` #6 plans; this plan creates it with `hasFeature` only, and the billing work adds `checkLimit` later.
  - **Stub:** returns `true` (self-hosted and billing-off get everything). The one exception is a dev-only override:
    `NODE_ENV !== 'production' && process.env.DEV_FORCE_FREE_PLAN === 'true'` returns `false`. This lets the
    builder, the reviewer and the designer see the locked state locally. It is set in a personal `mise.toml`, never
    on a container.
  - **Drift:** the caller's example was `hasFeature(ownerId, …)`, but `babies` has **no `owner_id` column** today
    (`database.types.ts`, `babies` = `id, baby_surname, created_at`). The helper takes `babyId` and resolves the
    owner inside once `saas-polish.md` #7 adds it. That way call sites don't change when billing lands.
  - Features introduced here: `'sleep_prediction'` and `'tracker_norms_history'`. `'pediatrician_pdf'` comes from
    `pediatrician-pdf.md`. Typed as a `PlanFeature` string union.
- **Free:**
  - On the Suivi card, Free sees a locked teaser ("Prochaine sieste estimée : 🔒 Pro") and the same for the next feed.
  - On analytics, "Est-ce normal ?" shows only one day for Free (see open question 1).
- **Pro:** the full estimate, and "Est-ce normal ?" over the selected range (7d / 30d / 90d).
- **Enforced on the server.** For Free, the estimate is never computed and never sent to the client: the page passes
  `{ locked: true }` and no times. Blurring real data client-side is not allowed.
- **Never gated:** logging (timers, quick logs, offline replay, MCP), the existing Suivi totals and the existing
  analytics charts. Growth percentile charts stay free.

## Out of scope
- Push notifications or reminders ("nap in 10 min"). The estimate is something to look at, not an alert.
- Showing estimates on the offline quick-log page (`public/offline/*`) or putting them in the offline snapshot.
- MCP tools for estimates or norms. This could be a follow-up `get_tracker_forecast`.
- Per-baby settings for the day/night window. The analytics 07:00–19:00 constants are reused.
- Changing the growth charts to corrected age. See open question 4.
- Pumping and reflux ranges. Pumping is the parent's milk, and reflux has no meaningful "normal count".
- Any LLM, external API or new dependency.

## Current state
- **Data:** `care_events` (`supabase/migrations/20261023100000_create_care_events.sql`, plus the diaper,
  pumping/reflux and `time_zone` migrations `20261130120000` / `20261130180000`).
  - `started_at` / `ended_at` are `timestamptz`, and each row has its own IANA `time_zone`.
  - `ongoing` marks a running timer. There is at most one per kind (unique index).
  - An entry lasts at most 24 h (CHECK).
  - RLS lets baby members read. The app narrows access through the `tracker` page settings
    (`assertTrackerAccessForUser` in `src/utils/care-core.ts`).
- **Suivi page:** `src/app/baby/[babyId]/tracker/page.tsx` loads `getTrackerDay` and `getTrackerNow`
  (`src/utils/actions/care_events.ts` → `src/utils/care-core.ts`).
  - `TrackerNow` already carries `lastSleep` (latest ended sleep), `lastFeed`, `lastBreastfeed`, `lastBottle` and
    `ongoing.sleep` / `ongoing.breastfeed`.
  - `now_panel.tsx` already shows "awake for" from `lastSleep` through `Elapsed`
    (`_components/elapsed.tsx`, ticks every 15 s and avoids hydration mismatch with a server `now`).
  - `TrackerLive` refreshes the route when `care_events` changes (relay, no payloads).
  - `OfflineRuntime` wraps `NowPanel` and owns the pending offline queue.
- **Analytics:** `src/app/baby/[babyId]/tracker/analytics/page.tsx` calls `computeTrackerAnalytics`
  (`src/utils/care-analytics.ts`).
  - It produces per-day `DayStats` (`sleepMs`, `feedCount`, `diaperCount`, `wetCount`, `dirtyCount`, `partial`,
    `logged`) and a `RangeSummary` (`avgSleepMs`, `avgFeedCount`, `avgWetCount`, `avgDirtyCount`, `loggedDays`,
    `diaperLoggedDays`).
  - Constants already used: `DAY_START_HOUR = 7`, `NIGHT_START_HOUR = 19`, `MAX_FEED_GAP_MS = 8 h` and
    `MIN_COMPARISON_DAYS = 3`.
  - Each row is bucketed in its own zone (`entryZone`), and "today" is in the viewer's zone (`getRequestTimeZone`,
    `tz` cookie).
- **Age:** `baby_health_profiles.birth_date`
  (`supabase/migrations/20261031100000_create_health.sql`).
  - RLS SELECT allows any baby member, but the app gates reads behind the `health` page
    (`assertHealthAccessForUser` in `src/utils/health-core.ts`).
  - There is **no** gestational age or due date column anywhere, so corrected age can't be computed today.
  - `ageInDays` lives in `src/utils/growth-who.ts`.
- **No test runner** in `package.json`. Pure functions are checked by hand (see How to verify).
- **Drift from CLAUDE.md:** Server Actions live in `src/utils/actions/`. There is no `@/utils/supabase/client`.

## Approach
1. **One pure module, `src/utils/care-forecast.ts`.** It is client-safe and does no I/O, like `care-analytics.ts`.
   - `forecastNextNap(input)` and `forecastNextFeed(input)` take: the narrow rows from the last 72 h (plus the 24 h
     look-back), `now`, the viewer zone, the baby's age in days (or `null`) and the running timers.
   - Each returns either `{ status: 'estimate', from: ISO, to: ISO, basis: 'personal' | 'blended' | 'age' }` or a
     reason it can't estimate: `'sleeping'`, `'feeding'`, `'night'`, `'not_enough_data'`, `'no_age'`.
   - It returns a **window** (for example 10:40–11:05), never a single minute.
2. **One reference table, `src/utils/care-norms.ts`.** It holds age bands → wake window min/max, feeds/day,
   wet/dirty diapers/day and total sleep/24 h.
   - Every band carries a `sourceId`, and the sources are a typed list (name, publisher, year, URL).
   - Values are data, not logic, so the medical reviewer signs off on one file.
3. **Server side.** A new core read, `getTrackerForecastCore`, checks tracker access and plan, fetches the narrow
   rows and the age, and runs the pure functions. The page renders the result. Absolute ISO times go to a small
   client component that formats them in the viewer zone and re-evaluates "now" with the same ticking pattern as
   `Elapsed`.
4. **Norms on analytics** reuse the existing `DayStats` and `RangeSummary`. No new query except the age.

Alternative not chosen: computing in SQL (a Postgres function). The logic needs per-row zones, day/night splitting
and blending. That already lives in TS (`care-analytics.ts`), so SQL would duplicate it and need a migration, RLS
review and type regen for no gain.

### Algorithm details (for the builder; the numbers are reviewed in `care-norms.ts`)
- **Age band.** Use `ageDays = ageInDays(birth_date, today)`. Use corrected age when `gestational_age_weeks < 37`
  and chronological age < 24 months: `max(0, ageDays − (40 − ga) × 7)`. When the column is absent or null, use
  chronological age.
- **Wake windows, personal.** Take each ended sleep that **starts in daytime** (07:00–19:00 in its own
  `entryZone`). Its wake window is `started_at − previous sleep's ended_at`.
  - Keep a value only if the previous sleep ended at most 8 h earlier, and only if it falls within
    `[0.5 × band.min, 2 × band.max]`. A wake window outside that range is almost certainly a missed log.
  - Take the median of the kept values.
- **Blend.** `w = min(1, n / 6)`, where `n` is the number of kept wake windows.
  - `target = w × personalMedian + (1 − w) × bandMidpoint`, clamped to `[band.min × 0.75, band.max × 1.25]`.
  - Window = `lastSleep.ended_at + target ± 10 min`, widened to ±15 min when `basis = 'age'`.
  - With no birth date: personal only, and only if `n ≥ 3`. Otherwise `'no_age'`, and the UI asks an admin to set
    the birth date (a link to Health, shown only to members with health access).
- **Next nap states.**
  - Running sleep timer → `'sleeping'`.
  - Current time in viewer zone outside 07:00–19:00 → `'night'`.
  - No `lastSleep` in the last 24 h → `'not_enough_data'`.
  - If now is already past the window → still `'estimate'`. The UI says "dès que possible / any time now", with
    no overdue counter and no warning colour.
- **Next feed.**
  - Feeds are `breastfeed` + `bottle` (`FEED_KINDS`). Starts within 30 min of the previous one are merged into a
    single feed (a breastfeed then a top-up bottle).
  - Use start-to-start intervals ≤ `MAX_FEED_GAP_MS`. Compute the median separately for day and night (same
    07–19 split on the feed's own zone). Use the period-specific median when it has ≥ 3 samples, else all.
  - Blend with the band's typical interval (24 h / feeds-per-day midpoint) using the same `w`.
  - Running breastfeed timer → `'feeding'`.
  - Anchor = start of the last (merged) feed.
- **Sparse data.** Fewer than 3 samples and no birth date gives `'not_enough_data'` with a short hint ("logguez
  quelques siestes"). `basis` is passed to the UI so it can say "d'après son âge" vs "d'après ses 3 derniers jours".
- **Time zones.**
  - Day/night classification of past rows uses each row's own `time_zone` (`entryZone`), as in analytics.
  - "Now is night" and the displayed clock times use the viewer zone. The parent is where the device is.
  - A trip shows up as a jump in wake windows. That is accepted: the clamps absorb it.
- **Offline.** If `OfflineRuntime` has pending unsent entries, the estimate is stale. The card shows a "en attente
  de synchronisation" state instead of times. `OfflineRuntime` already tracks the queue, so expose a boolean through
  its existing children render or a tiny context.
- **Realtime.** Nothing new. `TrackerLive` → `router.refresh()` recomputes the estimate on the server after every
  change by any parent.

### "Est-ce normal ?" (analytics)
- Metrics: feeds/day (`feedCount`), wet diapers/day (`wetCount`), dirty diapers/day (`dirtyCount`) and total sleep
  per day (`sleepMs`). Each is compared to the band for the baby's age **on that day**, since bands change within a
  90-day range.
- Result per metric: `below` / `within` / `above` / `no_reference` (age band has no published range, for example
  dirty diapers after 6 weeks) / `not_logged`.
  - Wording is neutral ("en dessous de la fourchette habituelle"), never "anormal", "trop" or "insuffisant".
  - A `below` / `above` result **always** comes with: "Chaque bébé est différent. Si quelque chose vous inquiète,
    parlez-en à votre médecin ou sage-femme." It must never say to wait or that it is fine.
- **Days with incomplete logging are not judged.** A day counts only when it is `logged` and not `partial`, and
  (for diapers) has `diaperCount > 0`. Missing logs must not read as "too few feeds".
- **Pro:** the range average (`RangeSummary`) vs the band at the range's midpoint age, plus how many of the logged
  days fell within. This needs `loggedDays ≥ MIN_COMPARISON_DAYS`.
- **Free:** one day only (see open question 1), and a locked line for the range comparison.
- **No birth date:** the section shows a single "Ajoutez la date de naissance pour comparer" line. The link goes to
  Health for members with health access, and is plain text otherwise.
- **Sources:** every comparison has a "Sources" disclosure listing the `care-norms.ts` sources, with links.

## Data and migrations
- **Optional (open question 3):** migration `supabase/migrations/<ts>_baby_health_profiles_gestational_age.sql`.
  - `ALTER TABLE baby_health_profiles ADD COLUMN gestational_age_weeks smallint` with
    `CHECK (gestational_age_weeks IS NULL OR gestational_age_weeks BETWEEN 22 AND 44)`.
  - `GRANT UPDATE (gestational_age_weeks)` to `authenticated`. Column-level grants follow the existing pattern; the
    table already has RLS on and a full revoke from `anon` and `authenticated`, and the existing admin-only
    INSERT/UPDATE policies cover the new column.
  - Additive and nullable, so no backfill.
- If the migration ships, regenerate `src/utils/supabase/database.types.ts`
  (`mise exec -- supabase gen types …`, as the other plans do).
- No new tables, buckets or RLS policies otherwise.

## Access and security
- **`getTrackerForecastCore(supabase, userId, babyId, tz)`** (new, in `src/utils/care-core.ts` or a new
  `src/utils/care-forecast-core.ts` with `import 'server-only'`):
  1. `assertTrackerAccessForUser` first (page enabled, role allowed, UUID check).
  2. Then `hasFeature`. If it returns `false`, return `{ locked: true }` before any `care_events` query.
  3. Rows are read with the user's cookie client, so RLS still applies.
  4. Narrow columns only: `kind, started_at, ended_at, ongoing, time_zone` (the `CareAnalyticsRow` pick). No notes,
     no `created_by`.
- **Age for tracker users (privacy decision, flag for review):**
  - `getBabyAgeForTrackerCore` reads `birth_date` (and `gestational_age_weeks`) from `baby_health_profiles` with the
    user's client. RLS allows any member.
  - It returns **only** the age band id / corrected age in days to the page, never `birth_date` itself. A member
    who has tracker access but not health access therefore learns the age band, not the date.
  - Logged at debug level without the date.
- **Server Action wrapper:** `getTrackerForecast(babyId)` in `src/utils/actions/care_events.ts`, same
  `requireUserId()` + `getAuthUser()` pattern as `getTrackerNow`. It is a read, but it lives in the existing actions
  file like the other tracker reads.
- **Pino:** a child logger `{ function, babyId }` in each new core function. Log `basis` / `status` at debug level,
  and never timestamps of the baby's events at info level.
- No service role, no new route handler, no public endpoint.

## Steps
- [ ] 1. **Plan gating helper.** Create `src/utils/plan-limits.ts` (`import 'server-only'`) with `PlanFeature` and
      `hasFeature(supabase, babyId, feature)`: stub `true`, plus the dev-only `DEV_FORCE_FREE_PLAN` override.
      Add a header comment pointing to `saas-polish.md` #6/#7 for the real implementation.
      Files: `src/utils/plan-limits.ts`. Commit `feat(billing): add hasFeature stub for Pro features`.
- [ ] 2. **(If open question 3 = yes) Gestational age.** Migration plus regenerated types. Add the field to
      `HealthProfile`, `loadProfile`, `upsertHealthProfileCore`, `health-validation.ts` and the profile card edit
      form (admin only; UI by the designer). Add a shared helper `src/utils/baby-age.ts`
      (`ageDays`, `correctedAgeDays`, `isPreterm`), which `pediatrician-pdf.md` reuses.
      Files: `supabase/migrations/<ts>_…sql`, `src/utils/supabase/database.types.ts`, `src/utils/health-core.ts`,
      `src/utils/health-validation.ts`, `src/app/baby/[babyId]/health/_components/profile_card.tsx`,
      `src/utils/baby-age.ts`, `messages/{en,fr}.json`.
- [ ] 3. **Reference ranges.** `src/utils/care-norms.ts`: `AGE_BANDS` (by days), `NORM_SOURCES` and
      `bandForAge(days)`. Every value carries `// TO REVIEW` until the medical sign-off (step 9). It is client-safe.
      Files: `src/utils/care-norms.ts`.
- [ ] 4. **Pure forecast.** `src/utils/care-forecast.ts` with `forecastNextNap`, `forecastNextFeed`, the merge,
      median and blend helpers, and the result types. Reuse `entryZone`, `zoneParts` / `todayInZone` from
      `care-time.ts`, plus `DAY_START_HOUR`, `NIGHT_START_HOUR` and `MAX_FEED_GAP_MS` from `care-analytics.ts`.
      Files: `src/utils/care-forecast.ts`.
- [ ] 5. **Server read.** `getTrackerForecastCore` and `getBabyAgeForTrackerCore`, plus the action
      `getTrackerForecast`. The query is `started_at >= now − 96 h`, ordered ascending, with a limit (~500 rows;
      log a warning if hit).
      Files: `src/utils/care-core.ts` (or `src/utils/care-forecast-core.ts`), `src/utils/actions/care_events.ts`.
- [ ] 6. **Suivi UI.** Fetch `getTrackerForecast` in the `Promise.all` of `tracker/page.tsx` and pass it to a new
      client component `_components/forecast_card.tsx` (or a strip inside `NowPanel`, the designer decides). It
      covers the locked teaser, the estimate window, the sleeping / feeding / night / not-enough-data / no-age /
      pending-sync states, the basis line and an "i" disclosure with the method and sources. Hide while
      `OfflineRuntime` has pending entries. Follow `docs/z-index.md` for any popover.
      Files: `src/app/baby/[babyId]/tracker/page.tsx`, `src/app/baby/[babyId]/tracker/_components/forecast_card.tsx`,
      `src/app/baby/[babyId]/tracker/_components/offline_runtime.tsx` (pending flag),
      `messages/{en,fr}.json`.
- [ ] 7. **Norms compute.** Add `compareToNorms(days: DayStats[], summary, ageAt(day))` to `src/utils/care-norms.ts`
      (or `care-analytics.ts`). It is pure and returns per-metric results for the selected day and for the range.
      Files: `src/utils/care-norms.ts`.
- [ ] 8. **Analytics UI.** On `tracker/analytics/page.tsx`, read the age (step 5 helper) and
      `hasFeature(…, 'tracker_norms_history')`, and render `_components/norms_section.tsx` (server component, like
      `stat_cards.tsx`).
      - Free gets the single-day comparison plus a locked range line. The range comparison is not computed for Free.
      - Pro gets the range plus the in-range day count.
      - Sources disclosure and the fixed disclaimer.
      Files: `src/app/baby/[babyId]/tracker/analytics/page.tsx`,
      `src/app/baby/[babyId]/tracker/analytics/_components/norms_section.tsx`, `messages/{en,fr}.json`.
- [ ] 9. **Medical wording review (blocking before enabling on a public SaaS stack).** Export the FR/EN strings and
      the `care-norms.ts` table for the reviewer named in `saas-early-conversion.md` open question 4. Apply their
      edits, then remove the `// TO REVIEW` markers.
- [ ] 10. **Docs.** New `docs/features/Sleep window and norms.md`, linked from `docs/Le petit monde.md` next to
      [[Tracker analytics]]. Update `docs/features/Baby tracker.md` (Suivi card) and `Tracker analytics.md`. If step 2
      ships, update `docs/features/Health.md`. Add the plan link and the `hasFeature` stub note to
      `saas-early-conversion.md` lever 3.

Each step is its own conventional commit, followed by the CHANGELOG commit (CLAUDE.md git workflow).

## Translations
New keys in `messages/en.json` and `messages/fr.json`:
- `plan.locked.badge` ("Pro"), `plan.locked.cta`. These are shared with `pediatrician-pdf.md`; whichever plan ships
  first adds them.
- `tracker.forecast.*`:
  - `title`, `nextNap`, `nextFeed`, `window` ("{from} – {to}"), `anyTime`
  - `basis.personal`, `basis.blended`, `basis.age`
  - `state.sleeping`, `state.feeding`, `state.night`, `state.notEnoughData`, `state.noAge`, `state.pendingSync`
  - `lockedTeaserNap`, `lockedTeaserFeed`
  - `method.title`, `method.body`, `sources`, `disclaimer`
- `tracker.analytics.norms.*`:
  - `title` ("Est-ce normal ?" / "Is this typical?")
  - `metric.feeds`, `metric.wet`, `metric.dirty`, `metric.sleep`
  - `result.below`, `result.within`, `result.above`, `result.noReference`, `result.notLogged`
  - `range` ("{min}–{max} par jour")
  - `daysWithin` ("{within} jours sur {total} dans la fourchette")
  - `freeDayOnly`, `lockedRange`, `noBirthDate`, `addBirthDate`, `disclaimer`, `sources`, `incompleteDays`
- `health.profile.gestationalAge*` (label, hint, weeks unit, validation error), only if step 2 ships.
- `tracker.norms.source.*` for source names, if they are translated. URLs stay in `care-norms.ts`.

## Design

### Decisions taken in this design
- The forecast sits **between `DiaperCard` and `LastFeedCard`** in `NowPanel`, not under the sleep tile. The three
  big tiles and the pumping/reflux row stay exactly where they are, so logging never moves. The "awake for" hint
  on the sleep tile stays as is.
- Method and sources open in a **Dialog**, not a Popover: a source list with links is too cramped for an anchored
  popover on a 375px phone.
- The Free teaser is **static text, no button and no link**: there is no billing UI yet. `plan.locked.cta` is
  added to the messages (shared key) but is **not rendered** by this plan until billing exists.
- "Est-ce normal ?" shows the disclaimer **once, right under the metric list**, whenever at least one metric is
  below or above. A per-row repeat would be four copies of the same sentence. The medical reviewer must confirm
  this satisfies "always comes with" (step 9).

### User flow
1. Parent opens Suivi → sees the three tiles, pumping/reflux, the diaper card, then the **forecast card** with a
   next-nap window and a next-feed window in large type.
2. Parent taps the small "How is this estimated?" button on the card → Dialog with the method, the sources (links)
   and the fixed disclaimer. Esc / Close returns focus to the button.
3. Parent starts a sleep → the card switches (via the existing refresh) to "Asleep now" for the nap row; the feed
   row keeps its estimate.
4. Free parent sees a quiet two-row teaser in the same place and carries on logging.
5. Parent opens Analytics → under `StatCards`, an "Est-ce normal ?" section: four metrics, each a value against a
   usual range, then the disclaimer, then a "Sources" disclosure.
6. Free parent sees yesterday's comparison and a locked "average over N days" row.
7. Admin edits the health profile → optional "Gestational age at birth" field (Health page).

### Screens

#### Suivi: ForecastCard (`tracker/_components/forecast_card.tsx`, client)
Wireframe (mobile, 375px), estimate state:
```
 ... diaper card ...
+--------------------------------------------+
| (moon) Next nap                       [ i ] |
|  10:40 – 11:05                              |
|  based on the last few days                 |
|--------------------------------------------|
| (drop) Next feed                            |
|  12:15 – 12:45                              |
|  based on his/her age (rough guide)         |
+--------------------------------------------+
 [ Last feed card ... ]
```
Wireframe, Free locked teaser:
```
+--------------------------------------------+
| (moon) Next nap estimate        [lock Pro]  |
|--------------------------------------------|
| (drop) Next feed estimate       [lock Pro]  |
+--------------------------------------------+
```
- Layout:
  - One `Card` (`border-landing-border bg-landing-surface`, same as `LastFeedCard`), two rows separated by a
    `Separator`. Each row `min-h-16`, `flex items-start gap-3`, padded `p-3`.
  - Row = round icon chip (same `size-8 rounded-full` + `CARE_TONE_CLASSES` pattern as the tiles; nap uses the
    `sleep` kind icon and tone, feed uses the `breastfeed` kind icon and tone) + text column.
  - Text column: label (`text-xs font-semibold uppercase tracking-wider text-muted-foreground`, like the other
    card headings), then the window in `font-display text-2xl font-semibold` (clearly bigger than the label), then
    the basis line `text-xs text-muted-foreground`.
  - The window text uses the viewer's locale clock format with a thin en dash: "10:40 – 11:05". Keep it on one
    line (`whitespace-nowrap`); at 375px it is ~150px wide, no truncation in FR or EN.
  - The info button sits top right of the card, `Button variant="ghost" size="icon-lg"` (44px) with the lucide
    `Info` icon and `aria-label` "How is this estimated?". It opens the method Dialog.
  - Teaser rows: `min-h-14`, label in `text-sm font-semibold`, `Badge variant="secondary"` on the right with the
    lucide `Lock` icon (`size-3`) + "Pro". The whole card uses the same border and surface as the estimate card,
    **not** a dashed or tinted border, and no warning colour, so it does not read as an error. Total height ~112px.
  - Larger screens (`md+`): same card, rows side by side in a `grid grid-cols-2` with a vertical separator; the
    page column is already `max-w` constrained, no other change.
- Components:
  - Reuse `Card`/`CardContent` (`src/components/ui/card.tsx`), `Badge`, `Button`, `Separator`, `Dialog`
    (`src/components/ui/dialog.tsx`, z-[60] per `docs/z-index.md`), `CARE_KIND_CONFIG` / `CARE_TONE_CLASSES`.
  - New: `forecast_card.tsx` (client, built from `Card`) and `forecast_method_dialog.tsx` (built from the
    `Dialog` primitive). No new primitive.
  - Composition: `NowPanel` gets a `forecast: ReactNode` slot rendered between `DiaperCard` and `LastFeedCard`;
    `page.tsx` passes `<ForecastCard …/>`. Do not import the card inside `NowPanel` (CLAUDE.md composition rule).
    `ForecastCard` reads the pending/unreachable flag from `useOffline()`.
- Typography and color:
  - Tokens only: `bg-landing-surface`, `border-landing-border`, `text-landing-foreground`, `text-muted-foreground`,
    `text-primary` (never for judgement). Fraunces (`font-display`) for the time windows, DM Sans for labels.
  - No red, no green, no amber anywhere in this card. "Any time now" uses the normal foreground colour.
  - Dark mode: all tokens already have dark values; the chips use the existing tone classes. No extra work.
- Interactions:
  - The card is read-only, apart from the info button. Times are plain text, not tappable.
  - The window text is recomputed against "now" with the `Elapsed` tick pattern (every 15 s, server `now` first
    render to avoid a hydration mismatch). When now passes the window start, the text switches to
    "Any time now" without a colour change. Do not show an overdue counter.
  - The card region is **not** `aria-live` (it would chatter on every refresh). The existing `role="status"`
    announcer in `NowPanel` is unchanged.

##### Row states (each row is independent: nap and feed can differ)
| State | Big line (font-display) | Small line | Notes |
|-------|-------------------------|------------|-------|
| estimate, `basis: personal` | `10:40 – 11:05` | "Based on the last few days" | |
| estimate, `basis: blended` | window | "Based on the last few days and age (rough guide)" | |
| estimate, `basis: age` | window (wider) | "Based on age only (rough guide)" | |
| estimate, window passed | "Any time now" | basis line | no colour change, no counter |
| `sleeping` (nap row) | "Asleep now" | "The next estimate appears after waking." | feed row unaffected |
| `feeding` (feed row) | "Feeding now" | "The next estimate appears after the feed." | |
| `night` (nap row) | "Night time" | "Nap estimates are shown during the day." | row stays visible so the layout does not jump |
| `not_enough_data` | "Not enough data yet" (`text-base font-semibold`, not display) | "Log a few naps (or feeds) and an estimate will appear." | muted, no icon change |
| `no_age`, health access | "Add the birth date" | link "Open Health" (`text-sm underline`, 44px tap area) | |
| `no_age`, no health access | "Birth date needed" | "Ask a family admin to add it." | plain text |
| pending sync / unreachable | "Waiting to sync" with `WifiOff`-style `RefreshCw` icon | "Estimates come back once your entries are saved." | replaces **both** rows' time lines; `role="status"` on this state only |
| forecast load error | "Estimate unavailable right now" | none | quiet; never a toast. Logging unaffected |

##### Method dialog (`forecast_method_dialog.tsx`)
```
+--------------------------------------+
| How is this estimated?          [X]  |
|                                      |
| These times are rough guides. They   |
| combine your baby's recent naps and  |
| feeds with typical ranges for their  |
| age. ...                             |
|                                      |
| Sources                              |
|  - National Sleep Foundation, 2015 > |
|  - AAP HealthyChildren.org        >  |
|                                      |
| [ note ] Every baby is different...  |
|                                      |
| [          Close  (44px)           ] |
+--------------------------------------+
```
- Layout: standard `Dialog` full-width on mobile (max-h `85dvh`, body `overflow-y-auto`), centred `max-w-md` on
  `sm+`. Sources are a `ul` of external links (`min-h-11`, `ExternalLink` icon `size-4`, `target="_blank"`
  `rel="noopener noreferrer"`, plus an sr-only "(opens in a new tab)"). The disclaimer sits in a
  `rounded-2xl bg-muted p-3 text-sm` block.
- Wake-window caveat, shown here and nowhere else on the card: "Wake-time guides come from common sleep guides,
  not a medical standard."

#### Analytics: NormsSection (`analytics/_components/norms_section.tsx`, server)
Wireframe (mobile), Pro, range 7d:
```
 [ StatCards ... ]

 (book) IS THIS TYPICAL?
 Average over the last 7 days, compared with usual
 ranges for a 6-week-old.

+--------------------------------------------+
| (breast) Feeds per day                      |
| 9                         usual: 8 – 12     |
| |----[=========o=======]---------|          |
| Within the usual range                      |
|  5 of 7 days within the range               |
|--------------------------------------------|
| (diaper) Wet diapers per day                |
| 4                         usual: 6 – 8      |
| |-----------[=====o=====]--------|          |
| (down) Below the usual range                |
|--------------------------------------------|
| (diaper) Dirty diapers  ...                 |
| (moon) Sleep per day    ...                 |
+--------------------------------------------+
 [heart] Every baby is different. If something
 worries you, talk to your doctor or midwife.

 > Sources   (disclosure)
 Days with missing entries are not compared (2).
```
Wireframe, Free:
```
 (book) IS THIS TYPICAL?
 Yesterday, Sat 5 Dec, compared with usual
 ranges for a 6-week-old.
 [ 4 metric rows exactly as above, for one day ]
 [heart] disclaimer (if any below/above)
+--------------------------------------------+
| (lock) Average over 7 days          [Pro]  |
| Compare a whole week or month.              |
+--------------------------------------------+
 Today is still in progress, so it is not compared.
```
- Layout:
  - Heading: same style as `SectionHeading` (`text-xs font-semibold uppercase tracking-wider text-muted-foreground`
    with a round icon chip), but `SectionHeading` is typed on `CareKind`. Add an optional `icon` + neutral tone
    variant to it rather than creating a second heading component. Neutral chip: `bg-muted text-foreground`,
    lucide `BookOpen`.
  - Intro line `text-sm text-muted-foreground` stating exactly what is compared and the age used.
  - One `Card` (`border-landing-border bg-landing-surface`) with four rows separated by `Separator`; each row
    `p-3 space-y-2`, stacked (no side-by-side columns) so French labels never truncate.
  - Row header: kind chip (`CARE_KIND_CONFIG` icon and tone: `breastfeed` for feeds, `diaper` for both diaper
    rows, `sleep` for sleep) + metric label (`text-sm font-semibold`).
  - Value line: measured value in `font-display text-xl font-semibold`; usual range on the right in
    `text-xs text-muted-foreground` ("usual: 8–12 per day"). Both wrap under each other below 340px.
  - **Range bar** (decorative, `aria-hidden`; the information is also in text): a `h-2 rounded-full bg-muted`
    track; the usual range as an inset segment `bg-primary/30` with a 1px `ring-1 ring-primary/50`; the measured
    value as a `size-3.5 rounded-full bg-foreground` marker with `ring-2 ring-landing-surface`. Scale 0 to
    `max(band.max × 1.5, value × 1.1)`, same scale for the row's value and band. The marker never turns red or
    green; position and the text carry the meaning.
  - Result line under the bar, `text-sm text-foreground` with a small lucide icon, **same colour for all three
    results**: `Check` (within), `ArrowDown` (below), `ArrowUp` (above). Text always accompanies the icon.
  - Pro only: second muted line "5 of 7 days within the range" (`text-xs text-muted-foreground`).
  - `no_reference`: no bar, muted "No usual range for this age" line. `not_logged`: no bar, muted
    "Not logged on this day" (Free) or "Not enough logged days" (Pro, `< MIN_COMPARISON_DAYS`).
  - Disclaimer block: `rounded-2xl bg-muted p-3 text-sm` with lucide `HeartHandshake` (`size-4`, `aria-hidden`).
    Shown right under the card **only** when at least one row is below/above.
  - Sources: native `<details>` disclosure (`summary` `min-h-11`), listing sources as links, as in the Suivi
    dialog. Server component friendly (no JS).
  - `incompleteDays` footnote `text-xs text-muted-foreground`: "N days with missing entries were not compared."
  - `md+`: the four rows become a `grid grid-cols-2` inside the card (each cell keeps its own stacked layout);
    the section stays within the page's existing max width.
- States specific to this section:
  - **Free, day mode:** label "Yesterday, Sat 5 Dec". The range selector (7d/30d/90d) still drives the rest of
    the page and does not change this section for Free. The locked row says "Average over {n} days" using the
    selected range, so it reads as an extension of what is selected.
  - **Free, yesterday incomplete** (`partial` or not `logged`): no rows, one muted line "Yesterday wasn't fully
    logged, so there is nothing to compare." The locked range row still shows.
  - **No birth date:** the card is replaced by one line: "Add a birth date to compare." Link "Open Health" only for
    members with health access (`min-h-11`), plain text otherwise ("Ask a family admin to add it").
  - **Corrected age used** (gestational age set and `< 37` weeks): intro adds "Using corrected age (born at 32
    weeks)." so parents understand the band.
  - **Locked row** is a static `div` (no button, no link), same card styling, `Lock` icon + `Badge` "Pro". Not
    focusable. It has a visible text description, so no hidden information for screen readers.
- Components: `Card`, `Separator`, `Badge`, existing `SectionHeading` (extended), `CARE_KIND_CONFIG`,
  `CARE_TONE_CLASSES`, `Formatters` from `analytics_format` for values. New: `norms_section.tsx`,
  `norm_range_bar.tsx` (pure presentational `div`s, no primitive).
- Typography and color: same as above; Fraunces only for the measured value. No `text-destructive`, no green.
- Interactions: none beyond the Sources disclosure and the Health link.

#### Health profile card: gestational age field (only if step 2 ships)
Wireframe (edit form row, mobile):
```
 Gestational age at birth (optional)
 [ 32 ] weeks
 Leave empty if born at term (37 weeks or more).
 Used for corrected age in sleep and growth guides.
```
- Layout: a new `Field` (`src/components/ui/field.tsx`) in the existing edit form of `profile_card.tsx`, after birth
  date. `Input` `type="text" inputMode="numeric" pattern="[0-9]*" maxLength={2}` `h-12 w-24 text-center`, with
  the unit "weeks" as muted text on its right (same pattern as the "ml" suffix in `AmountPanel`). Hint below in
  `text-xs text-muted-foreground`; error below in `text-sm text-destructive` with `aria-invalid` and
  `aria-describedby`.
- Read view (admin and members with health access): add a line "Born at 32 weeks · corrected age 3 months" only
  when the value is `< 37`; nothing for term babies or empty. Admin-only edit like the other profile fields.

### States
- Loading:
  - Suivi: the page already awaits data in `Promise.all` and uses its `loading.tsx`. Add one skeleton block there
    (`rounded-2xl bg-muted motion-safe:animate-pulse`, `h-28`) between the diaper and last-feed skeletons.
  - Analytics: add a `h-64` skeleton card to `analytics/loading.tsx` after the stat cards skeleton.
  - After a realtime refresh the old card stays on screen until the new data arrives (no flicker to skeleton).
- Empty / sparse data:
  - Suivi: per-row `not_enough_data` (see table). Never a blank card.
  - Analytics: per-row `not_logged` / `no_reference`; if all four are unavailable, the card is replaced by "Not
    enough logged days to compare yet." and the Sources disclosure is hidden.
- Locked (Free): teaser card on Suivi; one-day comparison plus locked row on analytics. **Server-enforced**: the
  client receives `{ locked: true }` and no times or range numbers, so there is nothing to blur. The component
  must not render hidden or blurred real values. Pro: everything described above.
- Error:
  - Suivi forecast read fails: the "Estimate unavailable right now" row text; the rest of Suivi unaffected, no toast.
  - Analytics norms fail: the section shows "Comparison unavailable right now." in a muted card; other sections
    unaffected. Access errors keep the existing `error.tsx`.
- Success: nothing to confirm; this is read-only. The gestational age save uses the existing profile save feedback.
- Offline / slow:
  - Pending queue or `unreachable`: "Waiting to sync" state described above (Suivi). Analytics is a server page;
    offline it follows the existing page behaviour, no new state.
  - Slow network: the previous estimate remains until the refresh completes.

### Copy
Neutral, no medical advice, never "normal/abnormal" as a verdict. "Bébé" is used instead of a name or pronoun.
FR and EN sentences are the final strings unless the medical reviewer changes them (step 9).

| Key | English | French |
|-----|---------|--------|
| plan.locked.badge | Pro | Pro |
| plan.locked.cta | Included with Pro | Inclus avec Pro |
| tracker.forecast.title | Estimates | Estimations |
| tracker.forecast.nextNap | Next nap | Prochaine sieste |
| tracker.forecast.nextFeed | Next feed | Prochain repas |
| tracker.forecast.window | {from} – {to} | {from} – {to} |
| tracker.forecast.anyTime | Any time now | Dès maintenant |
| tracker.forecast.basis.personal | Based on the last few days | D'après les derniers jours de bébé |
| tracker.forecast.basis.blended | Based on the last few days and age (rough guide) | D'après ses derniers jours et son âge (repère indicatif) |
| tracker.forecast.basis.age | Based on age only (rough guide) | D'après son âge seulement (repère indicatif) |
| tracker.forecast.state.sleeping | Asleep now | Il ou elle dort |
| tracker.forecast.state.sleepingHint | The next estimate appears after waking. | La prochaine estimation apparaît au réveil. |
| tracker.forecast.state.feeding | Feeding now | Repas en cours |
| tracker.forecast.state.feedingHint | The next estimate appears after the feed. | La prochaine estimation apparaît après le repas. |
| tracker.forecast.state.night | Night time | C'est la nuit |
| tracker.forecast.state.nightHint | Nap estimates are shown during the day. | Les estimations de sieste s'affichent en journée. |
| tracker.forecast.state.notEnoughData | Not enough data yet | Pas encore assez de données |
| tracker.forecast.state.notEnoughDataHint | Log a few naps or feeds and an estimate will appear. | Enregistrez quelques siestes ou repas et une estimation apparaîtra. |
| tracker.forecast.state.noAge | Add the birth date | Ajoutez la date de naissance |
| tracker.forecast.state.noAgeLink | Open Health | Ouvrir Santé |
| tracker.forecast.state.noAgeMember | Birth date needed | Date de naissance nécessaire |
| tracker.forecast.state.noAgeMemberHint | Ask a family admin to add it. | Demandez à un administrateur de l'ajouter. |
| tracker.forecast.state.pendingSync | Waiting to sync | En attente de synchronisation |
| tracker.forecast.state.pendingSyncHint | Estimates come back once your entries are saved. | Les estimations reviennent une fois vos saisies enregistrées. |
| tracker.forecast.state.unavailable | Estimate unavailable right now | Estimation indisponible pour le moment |
| tracker.forecast.lockedTeaserNap | Next nap estimate | Estimation de la prochaine sieste |
| tracker.forecast.lockedTeaserFeed | Next feed estimate | Estimation du prochain repas |
| tracker.forecast.method.open | How is this estimated? | Comment est-ce estimé ? |
| tracker.forecast.method.title | How is this estimated? | Comment est-ce estimé ? |
| tracker.forecast.method.body | These times are rough guides, not advice. They combine your baby's recent naps and feeds with typical ranges for their age. Every baby has their own rhythm. | Ces horaires sont des repères indicatifs, pas des conseils. Ils combinent les siestes et repas récents de bébé avec des fourchettes habituelles pour son âge. Chaque bébé a son propre rythme. |
| tracker.forecast.method.wakeWindows | Wake-time guides come from common sleep guides, not a medical standard. | Les durées d'éveil par âge viennent de guides de sommeil courants, pas d'une norme médicale. |
| tracker.forecast.sources | Sources | Sources |
| tracker.forecast.disclaimer | Every baby is different. If something worries you, talk to your doctor or midwife. | Chaque bébé est différent. Si quelque chose vous inquiète, parlez-en à votre médecin ou sage-femme. |
| tracker.analytics.norms.title | Is this typical? | Est-ce normal ? |
| tracker.analytics.norms.introDay | {date} compared with usual ranges for age {age}. | {date}, comparé aux fourchettes habituelles pour {age}. |
| tracker.analytics.norms.introRange | Average over the last {days} days, compared with usual ranges for age {age}. | Moyenne des {days} derniers jours, comparée aux fourchettes habituelles pour {age}. |
| tracker.analytics.norms.correctedAge | Using corrected age (born at {weeks} weeks). | Âge corrigé utilisé (naissance à {weeks} semaines). |
| tracker.analytics.norms.metric.feeds | Feeds per day | Repas par jour |
| tracker.analytics.norms.metric.wet | Wet diapers per day | Couches mouillées par jour |
| tracker.analytics.norms.metric.dirty | Dirty diapers per day | Couches sales par jour |
| tracker.analytics.norms.metric.sleep | Sleep per day | Sommeil par jour |
| tracker.analytics.norms.range | usual: {min}–{max} per day | habituel : {min}–{max} par jour |
| tracker.analytics.norms.result.within | Within the usual range | Dans la fourchette habituelle |
| tracker.analytics.norms.result.below | Below the usual range | En dessous de la fourchette habituelle |
| tracker.analytics.norms.result.above | Above the usual range | Au-dessus de la fourchette habituelle |
| tracker.analytics.norms.result.noReference | No usual range for this age | Pas de fourchette habituelle à cet âge |
| tracker.analytics.norms.result.notLogged | Not logged on this day | Non saisi ce jour-là |
| tracker.analytics.norms.result.notEnoughDays | Not enough logged days | Pas assez de jours saisis |
| tracker.analytics.norms.daysWithin | {within} of {total} days within the range | {within} jours sur {total} dans la fourchette |
| tracker.analytics.norms.freeDayOnly | Yesterday, {date} | Hier, {date} |
| tracker.analytics.norms.todayNote | Today is still in progress, so it is not compared. | Aujourd'hui n'est pas terminé, il n'est donc pas comparé. |
| tracker.analytics.norms.lockedRange | Average over {days} days | Moyenne sur {days} jours |
| tracker.analytics.norms.lockedRangeHint | Compare a whole week or month. | Comparez une semaine ou un mois entier. |
| tracker.analytics.norms.noBirthDate | Add a birth date to compare. | Ajoutez la date de naissance pour comparer. |
| tracker.analytics.norms.addBirthDate | Open Health | Ouvrir Santé |
| tracker.analytics.norms.askAdmin | Ask a family admin to add it. | Demandez à un administrateur de l'ajouter. |
| tracker.analytics.norms.yesterdayIncomplete | Yesterday wasn't fully logged, so there is nothing to compare. | Hier n'a pas été saisi en entier, il n'y a donc rien à comparer. |
| tracker.analytics.norms.allUnavailable | Not enough logged days to compare yet. | Pas encore assez de jours saisis pour comparer. |
| tracker.analytics.norms.unavailable | Comparison unavailable right now. | Comparaison indisponible pour le moment. |
| tracker.analytics.norms.incompleteDays | {count} days with missing entries were not compared. | {count} jours avec des saisies manquantes n'ont pas été comparés. |
| tracker.analytics.norms.disclaimer | Every baby is different. If something worries you, talk to your doctor or midwife. | Chaque bébé est différent. Si quelque chose vous inquiète, parlez-en à votre médecin ou sage-femme. |
| tracker.analytics.norms.sources | Sources | Sources |
| tracker.norms.opensNewTab | (opens in a new tab) | (s'ouvre dans un nouvel onglet) |
| health.profile.gestationalAge | Gestational age at birth (optional) | Âge gestationnel à la naissance (facultatif) |
| health.profile.gestationalAgeUnit | weeks | semaines |
| health.profile.gestationalAgeHint | Leave empty if born at term (37 weeks or more). Used for corrected age in sleep guides. | Laissez vide si bébé est né à terme (37 semaines ou plus). Sert à l'âge corrigé dans les repères de sommeil. |
| health.profile.gestationalAgeError | Enter a number between 22 and 44. | Saisissez un nombre entre 22 et 44. |
| health.profile.bornAtWeeks | Born at {weeks} weeks · corrected age {age} | Né à {weeks} semaines · âge corrigé {age} |

### Accessibility
- Every estimate row is a `div` with a visible text label; the clock window is real text (not an image). The
  window is read as "from 10:40 to 11:05" through an sr-only prefix, since the en dash reads poorly.
- The info button has `aria-label` (icon-only), is 44px, and the Dialog traps focus, closes on Esc and returns
  focus to the button. Close button label "Close" reuses `common` keys.
- The range bar is `aria-hidden`; each row exposes the same facts as text ("Feeds per day: 9. Usual 8 to 12 per
  day. Within the usual range."). Compose that sentence in an sr-only span.
- Results are never colour-only: icon + words, same colour for all three.
- The teaser rows are plain text with the "Pro" badge text; the lock icon is `aria-hidden`.
- Time classes use `motion-safe:` for the skeleton pulse; nothing else animates. `prefers-reduced-motion` needs no
  other handling.
- Contrast: `text-muted-foreground` on `landing-surface` is already used for small text in the tracker; basis lines
  stay `text-xs`, so keep `text-muted-foreground` (never `/70` opacity variants) to hold 4.5:1 in light and dark.
- Focus order on Suivi: tiles, pumping/reflux, diaper actions, info button (+ Health link if shown), last feed.
- All tap targets (info button, Health links, Sources `summary`, source links) are at least 44px high.
- French: no row relies on a single line apart from the time window (short). Labels and hints wrap.

### Questions
- **Teaser without a CTA:** with no billing UI, the teaser has no button. Is plain "Pro" text acceptable, or do you
  want a "Learn more" link to a pricing page later? (Flag for planner: nothing to link to today.)
- **Disclaimer placement:** one disclaimer under the metric list instead of per metric (see Decisions). The medical
  reviewer must confirm this satisfies the plan's "always comes with" rule.
- **"Est-ce normal ?" title:** the plan keeps this title, but "normal" is a verdict word. Suggest keeping it for
  parents' search-intent language only if the reviewer agrees; otherwise "Repères habituels" / "Typical ranges".
- **Free label "Yesterday":** if the baby is under 1 day old or yesterday precedes the birth date, the Free block
  shows only the locked row and the today note.
- **Tracker-only members** see "usual ranges for age 6 weeks" in the intro (the approved age-band exposure); they
  never see the birth date. Confirm that the exact corrected-age line ("born at 32 weeks") is also acceptable for
  them, since it reveals prematurity. Otherwise show it only to members with health access.

## Risks and open questions
1. **"Free: today only" vs partial days.** Today is still running: 2 feeds at 9 a.m. would read as "below the range",
   which is misleading and alarming. Recommendation: Free gets **yesterday** (last complete day), plus today shown as
   "so far" with no judgement. Alternatively, keep "today" and judge it only after 19:00. Please choose.
2. **Medical review owner** (`saas-early-conversion.md` open question 4). Step 9 blocks public enablement, not
   self-hosted use. Candidate sources to confirm (all values marked TO REVIEW):
   - National Sleep Foundation 2015 (Hirshkowitz et al.) for sleep per 24 h, 0–3 months and 4–11 months.
   - AASM consensus 2016 (Paruthi et al.) for 4–12 months and up.
   - AAP / HealthyChildren.org for feeds per day (breastfed newborns 8–12 per 24 h) and wet/dirty diapers in the
     first weeks.
   - Société canadienne de pédiatrie / Caring for Kids and Santé publique France "1000 premiers jours" for FR/QC
     families.
   - **Wake windows have no strong published source.** They come from consumer sleep guides. Present them as
     "repères indicatifs" and say so in the method text, or drop wake windows and use only the baby's own data
     (personal-only mode, no estimate until 3 days of data). Please decide.
3. **Premature babies.** Add `gestational_age_weeks` (step 2, small additive migration, admin-edited on Health)?
   Without it, a baby born at 32 weeks gets bands ~8 weeks too old: shorter naps flagged as "below", too few feeds
   expected. Recommendation: yes. If not, show a note that the ranges assume a term baby.
4. Should growth percentile charts also switch to corrected age once the column exists? That is out of scope here,
   but it would be inconsistent to leave them.
5. **Privacy:** members with tracker access but no health access would see the baby's age band, derived from the
   health profile. Acceptable? The alternative is to hide estimates' age basis for them (personal-only).
6. With billing off, the `hasFeature` stub means nobody sees the teaser in production until billing ships. That is
   intended. Locally, verify with `DEV_FORCE_FREE_PLAN=true`.
7. The estimate is informational. It must not be pushed as a notification without a new decision, because of
   liability and alert fatigue.

## How to verify
1. `pnpm typecheck && pnpm lint`.
2. Hand-check the pure functions in a scratch script (`tsx` or `node --experimental-strip-types` over fixture rows),
   not committed, with these fixtures:
   - a 6-week-old with regular naps, which should give `basis = 'personal'`;
   - day-1 data only, which should give `'age'`;
   - no birth date with 2 naps, which should give `'not_enough_data'`;
   - a running sleep, which should give `'sleeping'`;
   - 21:00 viewer time, which should give `'night'`;
   - a breastfeed plus a bottle 15 min apart, which should count as one feed;
   - a trip: rows in `Europe/Paris` then `America/Toronto`, where classification follows each row's zone.
3. Suivi:
   - Log a sleep ending 1 h ago. The window appears.
   - Start a sleep timer. The card switches to sleeping.
   - A second parent logs a nap on another device. The card updates via realtime.
4. Offline: go offline, log a diaper and a sleep, return. The card shows pending sync until the queue drains, then
   the estimate.
5. Analytics:
   - 7d range with 3+ logged days gives four comparisons, each with sources.
   - A day with no diapers logged gives "not logged", not "below".
   - With no birth date, the add-birth-date hint links to Health only for a member with health access.
6. With `DEV_FORCE_FREE_PLAN=true`:
   - Suivi shows the teaser, and the RSC payload / network contains **no** estimate times.
   - Analytics shows one day plus the locked range line.
   - Logging still works.
7. **User without access:**
   - A member whose role is below the tracker page role, or a non-member, hits the Suivi and analytics URLs and gets
     the existing access error.
   - Calling `getTrackerForecast(otherBabyId)` from the console gets `unauthorized` and no rows.
8. FR and EN: all strings render, and no "anormal" / "abnormal" wording appears anywhere.
