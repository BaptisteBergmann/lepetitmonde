# Monthly and yearly recaps

Status: approved (2026-12-06), not started
Approved by:

## Decisions (2026-12-06, approved by Baptiste)

- Removed after shipping (2026-12-06, Baptiste): the "Day to day" / "Au quotidien" tracker section. Recaps show photos, first times and growth only; the tracker parts below are history.
- Lazy delivery for now (`ensureDueRecaps` when an admin opens the feed/home); a secret-protected `/api/cron` endpoint comes later.
- The yearly recap covers the calendar year (delivered December–January).
- Recap shares stay photos-only (existing `photos` share kind).
- Monthly recaps for the first 24 months.
- Design follow-ups: recap card not dismissible in v1; Free card stats limited to photo count and firsts count; shared page stays a bare photo gallery.


## Goal
On each month birthday, give the family a keepsake page "Léa — 1 mois" built from what
they already recorded: best photos, growth, first times (anecdotes and calendar
milestones) and tracker totals. In December–January, add "L'année de Léa" for the
calendar year. Free families get a preview card in the feed; Pro gets the full page and
can share it. This is lever 5 of `saas-early-conversion.md`. No LLM: everything is
selection and arithmetic on existing rows.

## Out of scope
- Billing itself (`saas-polish.md` #6). Gating goes through a stub that always allows.
- Video or slideshow recaps (`saas-roadmap.md` "Monthly recap video"), PDF export, prints.
- Gift links on the Free yearly card (lever 1, `gift_subscriptions` not built). The card
  leaves a slot for it.
- Generated text (no LLM). Titles and section labels are fixed translations.
- A new public share page with recap text, growth or tracker data (see Access and
  security and open question 3).
- A scheduler service. v1 needs none (see Approach).

## Current state
- **No job runner**: no cron, no `pg_cron` / `pg_net` migration, no `instrumentation.ts`.
  The app already relies on lazy work: `pruneExpiredStories` runs fire-and-forget from
  `getActiveStories` after the membership check (`src/utils/actions/stories.ts`). A
  scheduled "Gazette" digest was built and reverted (`20260728154804_revert_gazette_schema.sql`:
  emailing photos off the server was rejected). `src/utils/digest-core.ts` is the MCP
  digest: it composes the cores (`getTrackerDayCore`, `computeDayTotals`, `listEventsCore`)
  and skips any section whose page the user can't access (`canUse`). Recaps copy that
  pattern; there is nothing to reuse as a trigger.
- **Data sources** (all baby-scoped):
  - Posts + photos: `posts.taken_at` (`date`), `post_photos`, mirrored into `album_photos`
    (unsorted, `source_post_id`) by `linkPostPhotos` (`src/utils/albums-internal.ts`).
    Reactions / comments / views loaded by `src/utils/feed-loaders.ts`.
  - Anecdotes: `anecdotes.happened_at` (`timestamptz`), optional photo; circle-scoped;
    `listAnecdotesPageCore` (`src/utils/anecdotes-core.ts`); page `anecdotes`.
  - First times: calendar `events` with `kind = 'life_stage'` and `milestone_type`
    (`first_smile`, `first_steps`…), circle-scoped via `events_circles`;
    `listEventsCore` (`src/utils/events-core.ts`); page `calendar`.
  - Growth: `growth_measurements` (`measured_on` date), `listGrowthMeasurementsCore`
    with `assertHealthAccessForUser` (`src/utils/health-core.ts`); page `health`.
  - Tracker: `care_events`, `getTrackerRangeCore` + `computeDayTotals`
    (`src/utils/care-core.ts`, `src/utils/care-time.ts`); page `tracker`.
  - Birth date: `baby_health_profiles.birth_date` (nullable, member-readable).
- **Visibility**: feed tables have no RLS yet; `src/utils/feed-access.ts` (`canSee`,
  `getFeedViewer`) is the rule. Tracker and health default to admin-only pages
  (`src/utils/page_registry.ts`).
- **Share links**: `createShare` (`src/utils/actions/shares.ts`, admins only) shares
  `album_photos` rows only, kinds `album` | `photos` (CHECK in
  `20261017090000_share_links.sql`), durations `SHARE_DURATIONS_HOURS` 24h / 7d / 30d
  (`src/utils/album-limits.ts`), token hashed, access log. The public page
  `src/app/share/[token]/page.tsx` shows a generic title for `photos` shares
  (`album-share.ts`: `name: null`); the share `label` is admin-only.
- **Notifications**: `notifyUsers(babyId, type, content, userIds)`
  (`src/utils/actions/notify.ts`, service role internally, honours per-type preferences and
  quiet hours). Types are the `notification_type` enum, mirrored in
  `src/utils/notification-types.ts`. Recipients come from `getVisibleUserIds` /
  `getVisibleUserIdsWith` (admins + members of the circles and circles below).
- **Billing**: `src/utils/plan-limits.ts` and `babies.owner_id` don't exist yet.

## Approach
**Hybrid: a small stored snapshot row per recap, contents computed on demand.**
- The row (`baby_recaps`) exists for what must not change after the fact: the period, the
  plan status at generation (downgrade never hides a recap made on Pro), one notification
  per recap (unique key), and the admins' photo curation.
- Everything else (photos, anecdotes, growth, totals) is computed when the page is viewed,
  per viewer, with the existing visibility and page-access rules. A deleted or re-scoped
  post disappears from the recap; a grandparent never sees a photo shared only with
  parents. Storing rendered content would freeze visibility at generation time, which is
  the wrong default for a privacy-first app.

**Trigger without a job runner: lazy, admin-triggered.** When an **admin** loads the feed
or the baby home, `ensureDueRecaps(babyId)` runs fire-and-forget after the membership
check (same pattern as `pruneExpiredStories`). It inserts the missing rows with
`ON CONFLICT DO NOTHING` and notifies only for rows it actually inserted, so concurrent
visits can't double-notify. Parents open the app daily, so the notification lands within
hours of the month birthday. Admin-only trigger means generation always runs with full
visibility on the user's own client, so no service role for reads.

Alternatives rejected for v1:
- `pg_cron` + `pg_net` calling the app: Supabase is self-hosted separately and the
  extensions aren't enabled anywhere; adds a DB → app call path with a secret.
- `/api/cron/recaps` protected by a `CRON_SECRET`, hit by a host cron or a sidecar
  container: a new public endpoint and a new service. Worth it only if lazy delivery is too
  late, or for the "On this day" push. Kept as open question 1.

### Periods and timing
- **Monthly**: month `n` (1…24) covers `[birth + (n-1) months, birth + n months)`
  (`addMonths` from `date-fns`, which clamps the 31st to the month's last day). Due when
  `today ≥ birth + n months`, with `today = todayInZone(getRequestTimeZone())`. Monthly
  recaps stop after 24 months (open question 4). No `birth_date` → no monthly recap; the
  admin sees a one-line hint on the recaps page to set it on the health page.
- **Yearly**: calendar year `Y`, period `[max(Jan 1, birth), Jan 1 Y+1)`. Row created from
  **Dec 1** of `Y`; contents stay live until Dec 31 since they're computed on view. Skipped
  if the period has fewer than 5 visible-to-admin photos (a baby born in November).
- **Backfill**: on first run for an existing baby, rows for all past due months are inserted
  silently (no notification). Only a row whose due date is within the last 7 days notifies.
- Feed card: shows the newest recap row for 7 days after its due date (monthly), or Dec 1 –
  Jan 31 (yearly). After that, recaps live on `/baby/[babyId]/recaps`.

### Contents (deterministic, no LLM)
Each section is omitted when the viewer can't access it or it's empty.
1. **Best photos** (feed access): images from posts in the period visible to the viewer,
   plus anecdote photos visible to the viewer. Score per photo = reactions + 2 × comments
   on its post (from `feed-loaders.ts`); max 2 photos per post; at least one per week of
   the period when available; up to 9 monthly / 24 yearly (2 per month). Tie-break by date.
   Admin curation (`pinned_photo_ids`) wins when set, filtered by the same visibility.
   Videos excluded in v1.
2. **First times** (anecdotes and/or calendar access): anecdotes in the period (newest
   first, up to 5) and `life_stage` events with a `milestone_type` in the period.
3. **Growth** (health access): last measurement in the period and the change from the last
   one before it (weight g, length mm, head mm). Formatting reuses `health-format.ts`.
4. **Tracker totals** (tracker access): feeds, bottle ml, sleep hours per day on average,
   wet / dirty diapers, using `getTrackerRangeCore` over the period and `computeDayTotals`
   per day (the per-day sum is what `digest-core.ts` does for a week).
5. **Yearly only**: one cover photo per month (strip of 12), firsts of the year, growth
   start → end, totals for the year.

## Plan gating
- Stub `src/utils/plan-limits.ts` (shared with `on-this-day.md`; whichever lands first
  creates it): `hasFeature(babyId, feature)` with `PlanFeature` including `'recap_full'`
  and `'recap_yearly'`, always `true` until billing lands. Takes `babyId` because
  `babies.owner_id` doesn't exist yet; billing will resolve owner → plan and return true
  whenever `ENABLE_BILLING` is off (self-hosted gets everything).
- At insert time: `full_access = await hasFeature(babyId, kind === 'year' ? 'recap_yearly' : 'recap_full')`.
- At view time: full page if `row.full_access || await hasFeature(...)`. So a recap made on
  Pro stays full after a downgrade, and upgrading unlocks older Free recaps too.
- Free (billing on only, unreachable with the stub): feed preview card (cover photo, title,
  photo count, 1–2 teaser numbers); the recap page shows the preview plus an upgrade
  prompt; the share button is hidden.
- Yearly notification goes to every family with the stub; with billing on, only Pro
  families are notified, Free families get the preview card only (lever 5 text).
- Never gated: the underlying posts, photos, anecdotes and measurements.

## Data and migrations
1. `supabase/migrations/<ts>_create_baby_recaps.sql`:
   ```
   baby_recaps (
     id uuid PK default gen_random_uuid(),
     baby_id uuid NOT NULL → babies(id) ON DELETE CASCADE,
     kind text NOT NULL CHECK (kind IN ('month','year')),
     period_start date NOT NULL,
     period_end date NOT NULL,           -- exclusive; CHECK period_end > period_start
     month_index smallint,               -- 1..24 for kind='month', NULL for 'year' (CHECK)
     full_access boolean NOT NULL DEFAULT false,
     pinned_photo_ids uuid[] NOT NULL DEFAULT '{}',  -- post_photos ids; CHECK cardinality <= 24
     created_at timestamptz NOT NULL DEFAULT now(),
     created_by uuid → users(id) ON DELETE SET NULL,
     updated_at timestamptz NOT NULL DEFAULT now(),
     updated_by uuid → users(id) ON DELETE SET NULL,
     UNIQUE (baby_id, kind, period_start)
   )
   ```
   - RLS on + full revoke (house pattern from `20261031100000_create_health.sql`):
     `REVOKE ALL ... FROM anon, authenticated`;
     `GRANT SELECT ON baby_recaps TO authenticated`;
     `GRANT INSERT (baby_id, kind, period_start, period_end, month_index, created_by) TO authenticated`
     (no `full_access`: column default false);
     `GRANT UPDATE (pinned_photo_ids, updated_at, updated_by) TO authenticated`;
     `GRANT ALL TO service_role`. No DELETE grant (rows go with the baby).
   - Policies: `select_member` USING `is_baby_member(baby_id)`; `insert_admin` WITH CHECK
     `is_baby_admin(baby_id) AND created_by = auth.uid()`; `update_admin` USING/WITH CHECK
     `is_baby_admin(baby_id) AND updated_by = auth.uid()`.
   - `full_access` is written only by the server with the service role, right after the
     insert, when `hasFeature` is true. The column grant stops an admin from setting it
     through PostgREST and bypassing the paywall.
   - `pinned_photo_ids` is an array without FK: ids that no longer exist or aren't visible
     are dropped at render.
2. `supabase/migrations/<ts>_add_new_recap_notification_type.sql`:
   `ALTER TYPE notification_type ADD VALUE 'new_recap';` (pattern:
   `20260724120000_add_circle_access_granted_notification_type.sql`).
- Regenerate `src/utils/supabase/database.types.ts` (`mise run update_types`) after both.
- No index beyond the unique key. Period queries use the indexes added by
  `on-this-day.md` step 1 (`posts (baby_id, taken_at)`, `anecdotes (baby_id, happened_at)`);
  if recaps ship first, take that migration from there. `growth_measurements` and
  `care_events` already have baby/date indexes.

## Access and security
- `ensureDueRecaps(babyId)` — server-only core (`src/utils/recaps-core.ts`, not
  `'use server'`). Called only from server pages after `getUserAccess` says admin; re-checks
  with `getAuthUser()` (`getUser`) + `getMemberAccess === 'admin'`. Inserts through the
  cookie client (RLS: admin). Service role used for one thing only: setting `full_access`
  on the rows it just inserted, after `hasFeature`.
- `getRecap(babyId, kind, key)` / `listRecaps(babyId)` — `'use server'` in
  `src/utils/actions/recaps.ts`. `getFeedViewer(babyId)` (null → `null`), feed page access,
  input validated (`kind` in set; month 1–24 integer; year 4 digits ≤ current). Each
  section reuses its core with the viewer's own `userId`, so page access and circle
  visibility are those of the viewer, not the admin who triggered generation. A missing row
  and a hidden one return the same `null`.
- `setRecapPhotos(babyId, recapId, photoIds)` — admin only (`assertAdmin` from
  `feed-access.ts`), checks every id is a `post_photos` row of a post with `baby_id =
  babyId`, max 24, then `revalidatePath`.
- **Sharing**: admin only, reusing `createShare({ kind: 'photos', photoIds, label, hoursValid })`
  as is, so caps (24h / 7d / 30d, single-use), hashing and the access log all apply. The
  recap's photos are mapped from `post_photos.storage_path` to `album_photos.id`
  (same baby, `source_post_id`). Anecdote photos aren't `album_photos`, so they're left out
  of the share. The public page shows photos only: no text, growth or tracker data leaves
  the app. Label defaults to "Léa — 1 mois" (admin-side only).
- **Notification** (`new_recap`): recipients = `getVisibleUserIds(babyId, circleIds)` where
  `circleIds` is the union of circles of the posts in the period, so only people who will
  see at least one photo get it. URL `/baby/[babyId]/recaps/m/[n]` (or `/y/[year]`). No
  photo or text in the push payload beyond the title ("Léa — 1 mois").
- No new public route, no auth change, no email.

## Steps
- [ ] 1. Gating stub — files: `src/utils/plan-limits.ts` (create, or add `'recap_full' |
      'recap_yearly'` if `on-this-day.md` made it).
- [ ] 2. Migrations — files: `supabase/migrations/<ts>_create_baby_recaps.sql`,
      `supabase/migrations/<ts>_add_new_recap_notification_type.sql`; then
      `mise run update_types` → `src/utils/supabase/database.types.ts`. Add `'new_recap'` to
      `ALL_NOTIFICATION_TYPES` (`src/utils/notification-types.ts`) and the
      `notificationTypes.new_recap` label keys in the same commit so the preferences list
      stays in sync. Apply after review (`supabase db push --debug` under `mise exec`).
- [ ] 3. Period helpers (pure) — files: `src/utils/recap-periods.ts`: `monthPeriod(birth, n)`,
      `dueMonths(birth, today)`, `yearPeriod(year, birth)`, `isYearRecapSeason(today)`,
      `feedCardWindow(row, today)`. No I/O, checkable in a scratch script.
- [ ] 4. Generation — files: `src/utils/recaps-core.ts`: `ensureDueRecaps(supabase, userId,
      babyId)`: admin check, read `birth_date`, upsert missing rows with
      `ignoreDuplicates`, service-role update of `full_access` for inserted rows,
      `notifyUsers(..., 'new_recap', ...)` for inserted rows due in the last 7 days. Pino child
      logger (`babyId`, inserted count). Never throws (best effort, like notify).
- [ ] 5. Trigger — files: `src/app/baby/[babyId]/feed/page.tsx`,
      `src/app/baby/[babyId]/page.tsx`: when `isAdmin`, call `ensureDueRecaps(...)` without
      awaiting, `.catch` → logger (copy the `pruneExpiredStories` call site comment).
- [ ] 6. Read side — files: `src/utils/recaps-core.ts` (`buildRecapCore(supabase, userId,
      babyId, row)` composing the section loaders, each wrapped like `canUse` in
      `digest-core.ts`), `src/utils/actions/recaps.ts` (`getRecap`, `listRecaps`,
      `getFeedRecapCard`, `setRecapPhotos`). Types from `database.types.ts`
      (`Tables<'baby_recaps'>`).
- [ ] 7. Feed card — files: `src/app/baby/[babyId]/feed/page.tsx`,
      `feed/_components/recap_card.tsx` (new), `feed/feed_view.tsx`. Own `Suspense`, passed
      into `FeedView` as a `ReactNode` slot (same slot as the "On this day" card if that
      ships first). Preview data only: title, cover, photo count, 1–2 numbers, link.
- [ ] 8. Recap pages — files: `src/app/baby/[babyId]/recaps/page.tsx` (list of available
      recaps, newest first), `recaps/m/[month]/page.tsx`, `recaps/y/[year]/page.tsx`,
      `loading.tsx` for each, `recaps/_components/*`. Server Components;
      `assertPageAccess(babyId, 'feed')`; `notFound()` for invalid or hidden. Not added to
      `PAGE_REGISTRY` (no nav entry in v1; reached from the card, notifications and a link
      on the feed). Client components only for the photo picker and share dialog.
- [ ] 9. Curation and share — files: `recaps/_components/recap_photo_picker.tsx`,
      `recaps/_components/share_recap_button.tsx`, reusing the expiry radio group from
      `src/app/baby/[babyId]/albums/_components/share_modal.tsx` and `createShare`.
      Admin only; hidden without full access.
- [ ] 10. Translations — files: `messages/en.json`, `messages/fr.json`.
- [ ] 11. Docs — files: `docs/features/Recaps.md` (new), link from `docs/Le petit monde.md`,
      `docs/features/Feed.md`, `docs/features/Share links.md`; add `new_recap` to
      `docs/architecture/Notifications pipeline.md`; add `baby_recaps` to
      `docs/architecture/Data model.md` and `docs/architecture/Row Level Security.md`.

Each step leaves the app working; commit after each (Conventional Commits +
`CHANGELOG.md` follow-up commit).

## Translations
New namespace `recaps` (EN / FR):
- `monthTitle` — "{name} — {count, plural, one {# month} other {# months}}" /
  "{name} — {count} mois"
- `yearTitle` — "{name}'s year {year}" / "L'année de {name} {year}"
- `sections.photos`, `sections.firsts`, `sections.growth`, `sections.tracker`,
  `sections.months` (yearly strip)
- `growth.weight`, `growth.length`, `growth.head`, `growth.change` (with sign)
- `tracker.feeds`, `tracker.bottleMl`, `tracker.sleepPerDay`, `tracker.diapers`
- `listTitle`, `listEmpty`, `needsBirthDate` (admin hint with link to health)
- `cardCta` — "See the recap" / "Voir le récap"
- `editPhotos`, `savePhotos`, `share`, `shareLabelDefault`
- `upgradeTitle`, `upgradeBody`, `upgradeCta` (billing on only)
- `pushNotifications.newRecap.title` / `.body`, `notificationTypes.new_recap`

## Design

Shared teaser: reuse `UpgradeNote` (`src/components/upgrade_note.tsx`) specified in
`on-this-day.md` > Design > "Shared locked/upgrade teaser" (Sparkles icon, muted rounded box, CTA
only when an `href` exists, none for now). If this plan is built first, create that component
from that spec. The tone is identical on both features: an invitation, never a padlock, never
blocking, never a modal.

### User flow
1. Admin opens the feed or home → recaps are silently generated in the background; members get a
   `new_recap` push "Léa — 1 mois".
2. Anyone with feed access opens the feed → a recap card sits at the top of the feed (above the
   "On this day" card when both exist) for 7 days (monthly) or Dec 1 – Jan 31 (yearly).
3. Tap the card → `/recaps/m/[n]` or `/recaps/y/[year]`: cover, then sections top to bottom.
4. Tap a photo → existing `PhotoLightbox`, swipe or arrow buttons between the recap's photos.
5. Admin taps "Edit photos" → picker dialog (up to 9 / 24), "Save" → page refreshes.
6. Admin taps "Share" → dialog with the expiry choices of album share, a clear "photos only"
   note, "Create link" → link shown with a copy button.
7. "All recaps" link at the bottom of the card/page → `/recaps` list, newest first.
8. Free (billing on only): the card is the same plus an `UpgradeNote`; the page shows cover,
   title, photo count, teaser numbers, a list of what Pro includes, and an `UpgradeNote`.

### Screens
#### Feed card `feed/_components/recap_card.tsx` (Server Component, no client JS)
Wireframe (mobile, 375px):
```
+-----------------------------------+
|                                   |
|        [ cover photo 4:3 ]        |
|  ░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░░  |   dark gradient at the bottom
|  Léa — 1 mois                     |   font-display, white
+-----------------------------------+
| 24 photos      3 premières fois   |   2 teaser stats
| [   Voir le récap   ]             |   primary button look
| (Sparkles) Free note (Free only)  |
+-----------------------------------+
```
- Layout: `rounded-3xl bg-landing-surface text-landing-foreground border border-landing-border shadow-sm overflow-hidden mb-4`
  like `post_card.tsx`. Whole card is one `<Link>` (stretched; the CTA is a styled `<span>`
  inside it, not a nested link). Cover `aspect-[4/3] relative bg-muted`; title overlaid at the
  bottom-left over `bg-gradient-to-t from-black/65 to-transparent` (`p-4 pt-12`), text `text-white`
  `font-display text-2xl font-semibold`. Body `p-4 space-y-3`. Stats `flex flex-wrap gap-x-4 gap-y-1
  text-sm text-landing-muted` (value in `font-medium text-landing-foreground`). CTA
  `buttonVariants({ variant: 'default' })` look, `h-11 w-full`.
- Cover = top scored visible photo. No visible photo (viewer sees nothing) → no card at all.
  Yearly card: title `yearTitle`, small `Sparkles`-free label; same layout, cover = first of the
  12-month strip. A reserved empty slot `div` is NOT rendered for the future gift link.
- Free: identical card plus an `UpgradeNote` (`recaps.upgradeTitle` / `upgradeBody`) under the CTA;
  the stats shown are the teaser numbers only (photo count, firsts count).
- Components: `Link`, `buttonVariants` (`@/components/ui/button`), `UpgradeNote`, lucide, `cn`.
  Same image tag and proxy URLs as `post_card.tsx`.
- Typography/color: `font-display` for the title; DM Sans for the rest; tokens `landing-*`, `primary`.
  Dark mode: the gradient and white title are theme-independent (they sit on a photo).
- Interactions: navigation only; `transition-shadow motion-reduce:transition-none` hover shadow.

#### Recap page `recaps/m/[month]/page.tsx` and `recaps/y/[year]/page.tsx` (Server Components)
Wireframe (mobile):
```
+-----------------------------------+
| < Tous les récaps                 |
|                                   |
| Léa — 1 mois                      |   h1 font-display text-3xl
| 6 nov. – 6 déc. 2026              |   text-sm muted
| [Modifier les photos] [Partager]  |   admins only, outline buttons
|                                   |
| +-------------------------------+ |
| | Les plus belles photos        | |   section card
| | [ big photo 4:3 spanning 2  ] | |
| | [sq][sq]                      | |
| | [sq][sq]                      | |
| +-------------------------------+ |
| | Premières fois                | |
| |  (icon) Premier sourire - 3 d.| |
| |  "Elle a attrapé..." - 8 d.   | |
| +-------------------------------+ |
| | Croissance                    | |
| |  Poids 4,2 kg  +600 g         | |
| |  Taille 55 cm  +2 cm          | |
| +-------------------------------+ |
| | Au quotidien (tracker)        | |
| |  [stat][stat] [stat][stat]    | |
| +-------------------------------+ |
+-----------------------------------+
```
- Layout: `mx-auto max-w-2xl px-4 sm:px-6 space-y-4`; from `md:` `max-w-3xl`, photo grid 3 columns.
  Back link `touch-target` with `ChevronLeft`. Each section is a card
  `rounded-3xl bg-landing-surface border border-landing-border p-4` with `<h2 class="font-display text-xl font-semibold mb-3">`.
  Sections appear only when non-empty for the viewer, in this order: photos, first times, growth,
  tracker; a viewer who only has photos sees a complete page (header + photos), no placeholder
  for hidden sections and no hint that others exist.
- **Photos**: `grid grid-cols-2 gap-1.5`, first photo `col-span-2 aspect-[4/3]`, others `aspect-square`,
  `rounded-2xl overflow-hidden`; `sm:grid-cols-3`. Each photo is a `<button>` opening `PhotoLightbox`
  (client island that wraps only the grid; the rest of the page stays server-rendered). Max 9 monthly.
- **First times**: list `divide-y divide-landing-border`; row = round icon tile (`size-9 rounded-full bg-accent`
  with `Sparkles` for milestones / `MessageSquareQuote` for anecdotes) + text `text-sm font-medium`
  (milestone label from the existing milestone translations, or anecdote text `line-clamp-3`) +
  date `text-xs text-landing-muted`. Anecdote rows link to `/anecdotes`. Max 5 anecdotes + milestones.
- **Growth**: reuse the `<dl>` tile style of `tracker/analytics/_components/stat_cards.tsx`
  (`grid grid-cols-2 gap-2`, tile `rounded-2xl border border-landing-border bg-landing-surface p-3`, value
  `font-display text-xl font-semibold`). Tiles: weight, length, head, each with the change vs. the previous
  measurement shown neutral with an arrow icon and words, no green/red (same rule as StatCards). Format with
  `health-format.ts`. A tile is skipped if its value is missing. Odd count → last tile `col-span-2`.
- **Tracker totals**: same tile style: feeds, bottle (only if any), sleep per day (avg), diapers wet / dirty.
  Use `CARE_KIND_CONFIG` icons and `CARE_TONE_CLASSES` like StatCards.
- **Yearly extra**: "Month by month" strip placed right after the header: `grid grid-cols-3 sm:grid-cols-4 gap-1.5`,
  12 tiles `aspect-square rounded-2xl`, month name overlaid (`text-xs text-white` on a bottom gradient); a month without
  photo is a `bg-muted` tile with the month name in `text-landing-muted` (never hidden, keeps the grid readable).
  Then the same four sections with year totals; photos up to 24, growth shows start → end.
- Admin buttons: "Edit photos" (outline, `Pencil` icon) and "Share" (outline, `Share2`), `h-11`, in a
  `flex flex-wrap gap-2`; hidden for non-admins and, for Share, when not full access.
- **Photo picker** `recap_photo_picker.tsx` (client; built on `components/ui/dialog.tsx`, `z-[60]` already
  from Dialog): title `editPhotos`; grid `grid-cols-3 gap-1.5` of all visible photos in the period,
  each a toggle button (`aria-pressed`) with a check badge (`Check` in a `bg-primary text-primary-foreground`
  circle) and `ring-2 ring-primary` when selected; counter `selectedCount` "5 / 9" in the footer; Save disabled
  when 0 selected or unchanged; "Reset to automatic" text button clears the pins. Sticky footer inside the dialog.
- **Share dialog** `share_recap_button.tsx` (client; `Dialog`): reuse the expiry radio group from
  `albums/_components/share_modal.tsx` (24 h / 7 days / 30 days). Under the title a `text-sm`
  note with `Image` icon: `shareOnlyPhotos`. After "Create link": the URL in a read-only `Input` with a
  "Copy" button, sonner toast `shareCopied`.
- **List page** `recaps/page.tsx`: `max-w-2xl`, h1 `listTitle`, then vertical list newest first; the yearly recap
  of the current season first. Item = link row `rounded-3xl border bg-landing-surface p-3 flex gap-3 min-h-20`:
  `size-16 rounded-2xl` cover thumb, title `font-display text-base font-semibold`, line 2 period text
  `text-sm text-landing-muted`. Admin without `birth_date`: a `needsBirthDate` note box on top (same box look as
  `UpgradeNote` but with `Info` icon) linking to the health page.

### States
- Loading: feed card: `<Suspense fallback={null}>` (no placeholder). Pages: `loading.tsx` per route
  (list, month, year) with a skeleton shaped like the page (title bar, photo grid blocks, two section cards),
  `role="status"`, sr-only `recaps.loading`, `animate-pulse motion-reduce:animate-none`, `bg-landing-border`
  (same as `feed_skeleton.tsx`).
- Empty: no recap yet → feed shows no card. List page: centered `Sparkles`-free `BookHeart` icon
  (`size-10 text-landing-camel`), `listEmpty` text; admin without birth date sees the `needsBirthDate` note.
  A recap section with no content is omitted, never an empty box.
- Error: section loaders are wrapped like `canUse` in `digest-core.ts`; a failing section is omitted and logged,
  the rest renders. A missing or hidden recap → `notFound()`. Route errors: `recaps/error.tsx` copying
  `albums/error.tsx` (retry + link to `/recaps`). Picker/share failures: sonner error toast with the existing
  generic error key, dialog stays open with the selection intact.
- Success: picker save → toast `photosSaved` + `router.refresh()`; share created → link shown and `shareCreated` toast;
  copy → `shareCopied` toast.
- Offline / slow: Save and Create link are disabled offline using `useOnline` (`@/components/use_online`) with the
  pattern of `health/_components/offline_notice.tsx` (a `role="status"` muted line `offline`). Buttons show a
  spinner (`Loader2 animate-spin motion-reduce:animate-none`) and are disabled while pending. Reading pages is
  plain server rendering.
- Locked (Free, billing on only): card = full card + `UpgradeNote`. Page = header, cover photo, photo count and
  1-2 teaser numbers, then a `ul` titled `includedInPro` listing the four section names with `Check` icons (muted),
  then `UpgradeNote`. No blur, no padlock, no admin buttons. A recap already `full_access` shows in full.

### Copy
Namespace `recaps` (extends the Translations list above, which stays valid).
| Key | English | French |
|-----|---------|--------|
| monthTitle | {name} — {count, plural, one {# month} other {# months}} | {name} — {count} mois |
| yearTitle | {name}'s year {year} | L'année de {name} {year} |
| listTitle | Recaps | Les récaps |
| listEmpty | Your first recap arrives on {name}'s one-month birthday. | Le premier récap arrive pour le premier mois de {name}. |
| needsBirthDate | Add {name}'s birth date on the health page to get monthly recaps. | Ajoutez la date de naissance de {name} dans la page santé pour recevoir les récaps mensuels. |
| allRecaps | All recaps | Tous les récaps |
| cardCta | See the recap | Voir le récap |
| periodRange | {start} – {end} | {start} – {end} |
| photoCount | {count, plural, one {# photo} other {# photos}} | {count, plural, one {# photo} other {# photos}} |
| firstsCount | {count, plural, one {# first} other {# firsts}} | {count, plural, one {# première fois} other {# premières fois}} |
| sections.photos | Best photos | Les plus belles photos |
| sections.firsts | First times | Premières fois |
| sections.growth | Growth | Croissance |
| sections.tracker | Day to day | Au quotidien |
| sections.months | Month by month | Mois par mois |
| growth.weight | Weight | Poids |
| growth.length | Length | Taille |
| growth.head | Head circumference | Périmètre crânien |
| growth.change | {delta} since last time | {delta} depuis la dernière fois |
| tracker.feeds | Feeds per day | Tétées par jour |
| tracker.bottleMl | Bottle per day | Biberons par jour |
| tracker.sleepPerDay | Sleep per day | Sommeil par jour |
| tracker.diapers | Diapers per day | Couches par jour |
| editPhotos | Edit photos | Modifier les photos |
| editPhotosHint | Choose up to {max} photos for this recap. | Choisissez jusqu'à {max} photos pour ce récap. |
| selectedCount | {count} / {max} selected | {count} / {max} sélectionnées |
| resetPhotos | Back to automatic selection | Revenir à la sélection automatique |
| savePhotos | Save | Enregistrer |
| photosSaved | Photos saved | Photos enregistrées |
| share | Share | Partager |
| shareLabelDefault | {name} — {count, plural, one {# month} other {# months}} | {name} — {count} mois |
| shareOnlyPhotos | Only the photos are shared, not the text, growth or daily numbers. | Seules les photos sont partagées, pas les textes, la croissance ni les chiffres du quotidien. |
| shareCreate | Create link | Créer le lien |
| shareCreated | Link created | Lien créé |
| shareCopy | Copy | Copier |
| shareCopied | Link copied | Lien copié |
| offline | You're offline. Reconnect to make changes. | Vous êtes hors ligne. Reconnectez-vous pour modifier. |
| loading | Loading the recap | Chargement du récap |
| includedInPro | With the full recap | Dans le récap complet |
| upgradeTitle | Get the full recap | Découvrez le récap complet |
| upgradeBody | Best photos, first times, growth and daily numbers, ready to keep and share. | Les plus belles photos, les premières fois, la croissance et le quotidien, à garder et à partager. |
| upgradeCta | Learn more | En savoir plus |
| pushNotifications.newRecap.title | {name} — {count, plural, one {# month} other {# months}} | {name} — {count} mois |
| pushNotifications.newRecap.body | The recap is ready. | Le récap est prêt. |
| notificationTypes.new_recap | New recap | Nouveau récap |

### Accessibility
- Page has one `<h1>` (title); sections are `<section aria-labelledby>` with `<h2>`; stat tiles are `<dl>`
  like `stat_cards.tsx`. The feed card is one link whose accessible name is the title + stats text
  (`aria-label` not needed; the visible text is inside the link); cover `alt=""` because the title
  names it.
- Recap photos: `alt` = the post caption when present, else `"{name}, {date}"` (a `photoAlt` key:
  "Photo of {name}, {date}" / "Photo de {name}, {date}"). Lightbox is the existing keyboard-usable one
  (Esc, arrows) at `z-[60]`; dialogs use `components/ui/dialog.tsx` (focus trap, Esc, focus return).
- Picker toggles: `<button aria-pressed>` with the photo alt as name; selection not color-only (check
  badge + ring). Counter in an `aria-live="polite"` region.
- Growth and tracker deltas: arrow icon + words/signs, with sr-only full sentence (copy the StatCards pattern).
- Targets >= 44px (`h-11` buttons, `touch-target` links, photo tiles are large). Visible focus via global ring.
- Contrast: white title on the card cover sits on a `from-black/65` gradient (>= 4.5:1 for large text);
  all other text uses `landing-foreground` / `landing-muted` token pairs, valid in light and dark.
- Reduced motion: only `animate-pulse` and spinners, both with `motion-reduce:` opt-outs; no entrance animations.
- French: titles allow wrapping (`text-balance`), buttons `flex-wrap` so "Modifier les photos" and "Partager"
  stack on 320px screens.

### Questions
- The feed will now stack two cards at the top (recap above On this day). Should the recap card be dismissible
  after the first view to avoid the feed feeling crowded for 7 days? Not designed (no per-user state in the plan).
- Share dialog shows "Only the photos are shared": confirm admins accept that the public page is a bare
  photo gallery without the recap title.
- Teaser numbers on the Free card come from sections the viewer may not access (growth, tracker): design uses only
  photo count and firsts count, which need no extra access. Confirm.
- Yearly strip: months before the baby's birth are not shown (a baby born in March shows 10 tiles); confirm.

Notes for the designer (behaviour and data only):
- Feed card (everyone with feed access, when a recap is in its window): title, cover photo,
  photo count, up to 2 teaser numbers, CTA. Free and Pro cards carry the same data; Free
  adds an upgrade line (billing on only) and, later, a "gift Pro" slot for the yearly card.
- Recap page sections in order: photos, first times, growth, tracker totals. Any section
  can be absent for a given viewer (no health / tracker access, no anecdotes). Must still
  look complete with only photos.
- Yearly page adds a 12-month strip (one cover per month, some months may be empty).
- Admin-only controls: "edit photos" (pick up to 9 / 24 from the period's photos) and
  "share" (same expiry choices as album share). Show that only photos are shared.
- Recaps list page: one entry per month and year, newest first.
- Lightbox and dialogs follow `docs/z-index.md`; mobile-first.

## Risks and open questions
1. **Delivery timing**: lazy, admin-triggered generation sends the notification the first
   time a parent opens the app on or after the month birthday. OK for v1, or add a daily
   `/api/cron/recaps` (secret header, timing-safe compare, host cron or sidecar) now? The
   same trigger would carry the optional "On this day" push. Recommended: lazy first.
2. **Which year for the yearly recap**: calendar year (matches the Dec–Jan gifting window;
   recommended) or birth year (first birthday)? Could add a "first birthday" recap later as
   month 12.
3. **Shared page content**: v1 shares photos only, with the generic "selection" title. A
   real public recap page (title, captions) means a new share `kind = 'recap'` (CHECK
   change on `album_shares`, new branch in `album-share.ts`) and exposing text publicly.
   Do it later, or never?
4. **How long monthly recaps run**: 24 months (recommended), 12, or forever?
5. **Notification audience**: only people who can see at least one photo of the month
   (recommended), or every member with feed access?
6. **Photo scoring**: reactions + comments is cheap and explainable, but quiet families
   get "first photos by date". Acceptable, since admins can curate?
7. **Downgrade rule for the yearly recap** created on Dec 1 on Pro, then downgraded on
   Dec 20: stays full (row flag). Confirm that's intended.
8. Risk: when `rls.md` puts RLS on posts / anecdotes, nothing changes here because every
   read uses the viewer's own client; generation reads as an admin.

## How to verify
- Set a test baby's `birth_date` to 1 month + 1 day ago, open the feed as admin: one
  `baby_recaps` row (month 1) is inserted, members who see a post from that month get a
  `new_recap` notification, the feed shows the card. Reload twice: no new row, no second
  notification.
- Birth date 5 months ago on a baby with no rows: rows for months 1–5 appear, only month 5
  notifies (if due within 7 days).
- Viewer opens the feed first (no admin visit yet): no row is created.
- Recap page as admin shows all four sections; as a grandparent in circle "family" without
  tracker/health access: only photos from posts shared with "family" and first times they
  can see; no growth, no tracker.
- **User without access**: a member of another baby calling `getRecap(babyId, 'month', 1)`
  gets `null`; the page 404s. A viewer trying `setRecapPhotos` or `createShare` gets
  `unauthorized`.
- PostgREST insert with `full_access: true` as an admin is rejected (column not granted).
- Share: admin shares a monthly recap for 7 days; the public link shows only photos; the
  access log records the open; expiry options are only 24h / 7d / 30d / once.
- Temporarily make `hasFeature` return false: new rows have `full_access = false`, the page
  shows the preview + prompt; a row created earlier with `full_access = true` still shows
  in full. Restore the stub.
- On Dec 1 (or with a fixed `today` in a scratch run of `recap-periods.ts`): the yearly row
  is created and the card shows until Jan 31.
- `pnpm typecheck` and `pnpm lint` pass.

## Deviations from this plan (builder)

- Read side lives in `src/utils/recaps-content.ts` (`buildRecapCore`, `buildRecapCovers`), not `recaps-core.ts`.
- Share reuses `ShareModal` (moved to `src/components/share_modal.tsx`, new optional `description` and `defaultLabel` props) instead of a new share dialog; the picker uses the app's `Modal` (built on `Dialog`) rather than `Dialog` directly.
- Identity of a recap is month number / year via partial unique indexes (not `UNIQUE (baby_id, kind, period_start)`); rows are inserted one by one and a unique violation is skipped, because PostgREST can't target a partial index with ON CONFLICT. A birth date change moves the dates of existing monthly rows silently (second service-role use).
- `triggerDueRecaps` wrapper with a 10-minute per-admin cache; `error.tsx` and a shared skeleton added; a small "All recaps" link stays on the feed after the card window.
- Yearly growth shows the change since the last measurement before the year; tracker values are per-day averages over days with entries; diapers are one tile (wet and dirty).
- Anecdote photos can't be pinned (pins are post_photos ids). Videos are excluded everywhere, including pin validation.
- Push title has no baby name (`notifyUsers` prefixes it for multi-baby users); recipients also need the feed page.
- Feed card prefers a fresh monthly recap over the yearly one and falls back when the viewer sees no photo.
- The list page loads covers for all recaps in one query pass.

## Follow-ups (from review round 2, low)

- [ ] After a birth date change, also move the birth-year yearly row (`yearPeriod`), and leave monthly rows alone when their new end date is after today.
- [ ] In the row-by-row insert loop, keep going after a non-duplicate error and log once, so earlier rows still get `full_access` and notifications.
