# On this day / Ce jour-là

Status: built, pending migrations applied and manual check (album photo capture date included; no push notification, step 9 skipped)
Approved by:

## Decisions (2026-12-06, approved by Baptiste)

- Store a capture date for album photos (EXIF `taken_at` read at upload, before stripping) so they can appear in On this day.
- Monthly matches stop after the first year (yearly only afterwards), as planned.
- This plan is built first and owns the shared `src/utils/plan-limits.ts` (`hasFeature`) and `src/utils/features.ts`; later plans reuse its signature.
- Design follow-ups: feed card shows 4 rows + "Tout voir (N)"; Free full page has no day arrows; story rows link to `/feed?storyId=…` (the feed already highlights `storyId`).


## Goal
Show members the posts, anecdotes and highlighted stories from the same date in past
months (baby under 1 year) or past years, as a card at the top of the feed. This is the
looking-back feature FamilyAlbum charges for, and a Free → Pro lever
(`saas-early-conversion.md` lever 5): Free sees up to 3 items, Pro sees them all and can
browse day by day. A viewer only ever sees items they can already see in the feed.

## Out of scope
- Billing itself (Stripe, `/pricing`, real plan lookup): `saas-polish.md` #6. This plan
  ships with a stub that always allows (see Plan gating).
- Album photos uploaded straight to an album or to "unsorted". They have no capture date
  (`album_photos` only has `created_at`, and EXIF is stripped on upload by
  `src/utils/image-metadata.ts`), so the upload date would be wrong for photos uploaded
  later. See open question 2.
- Expired stories: they are deleted by `pruneExpiredStories` (`src/utils/actions/stories.ts`).
  Only highlighted stories (`expires_at IS NULL`) still exist.
- MCP tool for this feature.
- Push notification in v1 (needs a scheduler, see step 9 and `recaps.md`).
- Dismissing or hiding the card per user.

## Current state
- Feed: `src/app/baby/[babyId]/feed/page.tsx` (Server Component) checks
  `assertPageAccess(babyId, 'feed')`, then `FeedContent` loads circles, posts, highlights
  and stories in one `Promise.all` and renders the client `FeedView`
  (`feed/feed_view.tsx`). Members with no circle get `PendingCircleAccessNotice`.
- Visibility rule (no RLS on feed tables yet, so this is the only protection):
  admins see everything; others need one of the item's circles in their effective circles
  (`getUserCircleIds`, direct + ancestors). No circle = admin-only. Implemented in
  `canSee` / `getFeedViewer` in `src/utils/feed-access.ts` (server-only), and repeated in
  `withVisibility` + `getPosts` in `src/utils/actions/posts.ts`, `listAnecdotesPageCore`
  in `src/utils/anecdotes-core.ts`, and `getHighlights` in
  `src/utils/actions/story_highlights.ts`.
- Dates:
  - `posts.taken_at` is a `date` (no time zone), picked by the author
    (`20260721200201_create_posts.sql`). Matches directly on the date.
  - `anecdotes.happened_at` is `timestamptz`. Needs a time zone to get its day.
  - `stories.created_at` is `timestamptz`; highlighted stories have `expires_at IS NULL`.
  - Photos of a post live in `post_photos` and are mirrored into `album_photos`
    (unsorted, `source_post_id`) by `linkPostPhotos` (`src/utils/albums-internal.ts`).
- Time zones: there is **no baby time zone column**. Care events store a per-row
  `time_zone` (`20261130120000_care_events_time_zone.sql`); the request zone comes from the
  `tz` cookie via `getRequestTimeZone()` (`src/utils/care-timezone.ts`), falling back to
  `FAMILY_TIME_ZONE = 'America/Toronto'` (`src/utils/formatting.ts`). `todayInZone`,
  `zonedDayBounds`, `shiftDay` are in `src/utils/care-time.ts`.
- Birth date: `baby_health_profiles.birth_date` (`date`, nullable), readable by any member
  (RLS `is_baby_member`).
- Page access: anecdotes are gated by the `anecdotes` page (`PAGE_REGISTRY`,
  `src/utils/page_registry.ts`, default off / viewer); `assertPageAccessForUser` in
  `src/utils/member-access.ts`.
- Indexes: none on `posts (baby_id, taken_at)`, `anecdotes (baby_id, happened_at)` or
  `stories (baby_id, created_at)`; only PKs. The feed's `getPosts` already orders by
  `taken_at` without an index.
- Billing: `src/utils/plan-limits.ts` and `src/utils/features.ts` do not exist yet
  (planned in `saas-polish.md` #1 and #6). `babies` has no `owner_id` column yet either
  (`database.types.ts`: `id, baby_surname, created_at`).

Drift noted: the request mentions "care events use the baby's timezone". The code stores a
zone per care event and uses the viewer's device zone for display; there is no baby-level
zone. This plan uses the viewer's zone (same as the tracker).

## Approach
Compute on demand, per request, with no new table. A pure helper turns "today" (in the
viewer's zone) into a short list of candidate past dates. Three loaders fetch posts
(`taken_at IN dates`), anecdotes (`happened_at` inside the zoned day windows of those dates)
and highlighted stories (same windows on `created_at`), then filter each row with the
existing visibility rule. The feed renders a card in its own `Suspense` so it never delays
the posts. A Pro-only page `/baby/[babyId]/feed/on-this-day?date=YYYY-MM-DD` shows every
item for a day with previous/next day navigation.

Alternative rejected: a SQL RPC matching `extract(day ...)`. It would be an RPC callable for
any `baby_id` with no RLS on posts (an id oracle), and the date list is short enough for an
indexed `IN` / range query.

### Which dates match
`candidateDates(today, { monthly, earliest })` in a new pure module:
- **Yearly**: the same month and day in every previous year, back to `earliest`.
- **Monthly** (only while the baby is under 1 year): the same day of the month in each
  previous month, back to `earliest`. "Under 1 year" uses `birth_date`; when it is null,
  monthly is on while the oldest post is less than 12 months old.
- **End of month**: on the last day of a month, also match the later days that month
  doesn't have (Feb 28 matches the 29th, 30th and 31st of past months; Feb 28 of a common
  year matches Feb 29). Without this, items from the 31st would never come back.
- `earliest` = the baby's oldest post date (one cheap query: order by `taken_at` asc
  limit 1), capped to 20 years. Today itself is never a candidate.
- Each candidate carries a label: "1 month ago", "3 months ago", "1 year ago"…

### Which items, in what order
- Items: a **post** (with its photos and caption), an **anecdote** (only if the viewer has
  `anecdotes` page access, checked with the same helper the anecdotes page uses), a
  **highlighted story**.
- Sort: newest candidate date first; within a date, items with media first, then by time.
- Free subset: the first 3 items of that order, preferring one per distinct date (so 3
  items span 3 different past dates when possible).
- Nothing visible → no card at all (no empty card in the feed). The full page has its own
  empty state per day.

## Plan gating
- New stub `src/utils/plan-limits.ts` (shared with `recaps.md`; whichever lands first
  creates it):
  ```ts
  import 'server-only'
  export type PlanFeature = 'on_this_day_full' | 'recap_full' | 'recap_yearly'
  // Stub until billing (saas-polish.md #6): always true, which is also the
  // final behaviour when ENABLE_BILLING is off (self-hosted gets everything).
  export async function hasFeature(babyId: string, feature: PlanFeature): Promise<boolean>
  ```
  It takes a `babyId`, not an `ownerId`: `babies.owner_id` doesn't exist yet. When billing
  lands it resolves `babies.owner_id` → plan and `getFeatures().billing`. Note in
  `saas-polish.md` #6 that `checkLimit` and `hasFeature` live side by side.
- Call site: `hasFeature(babyId, 'on_this_day_full')` once per request in the loader.
  - false: the card gets the 3-item subset plus `hiddenCount`, and the full page renders
    only today's 3 items with an upgrade prompt; `?date=` other than today redirects to
    today. Upgrade prompt only when billing is on (the stub never reaches this branch).
  - true: the card gets all items for today (capped at 12 in the card, with "see all"),
    and the full page allows any date.
- The limit is on browsing, not on content: every item stays in the feed, albums and
  anecdotes pages for everyone. Downgrading hides nothing that exists elsewhere.

## Data and migrations
- One migration, indexes only (additive, no lock concerns at this size):
  `supabase/migrations/<ts>_on_this_day_indexes.sql`
  - `CREATE INDEX posts_baby_taken_at_idx ON posts (baby_id, taken_at DESC);`
    (also helps the feed's existing `getPosts` order)
  - `CREATE INDEX anecdotes_baby_happened_at_idx ON anecdotes (baby_id, happened_at DESC);`
  - `CREATE INDEX stories_baby_highlighted_created_idx ON stories (baby_id, created_at) WHERE expires_at IS NULL;`
- No new table, no RLS change. `database.types.ts` does not change (indexes only); no
  regeneration needed.

## Access and security
- New Server Action / loader `getOnThisDay(babyId, date?)` in
  `src/utils/actions/on_this_day.ts` (`'use server'`):
  1. `getFeedViewer(babyId)` (uses `getAuthUser` → `getUser`, then `getUserAccess` and
     `getUserCircleIds`). null → return `null`.
  2. Feed page access: `assertPageAccess(babyId, 'feed')` semantics (same as the page).
  3. `date` from the client is validated with `isValidDay` (`care-time.ts`) and rejected if
     in the future. Without full access, any date other than today is ignored.
  4. Every query is scoped by `.eq('baby_id', babyId)`; every row passes `canSee(viewer, circleIds)`
     (export a small `isVisibleTo(viewer, circleIds)` from `feed-access.ts` rather than
     copying the rule a fifth time).
  5. Media URLs reuse `/api/storage/[babyId]/...` (`toPostWithDetails` pattern), which
     re-checks visibility per object through `canViewStorageObject`.
- The cookie client only; no service role. No new public endpoint.
- Non-member, or member with no circle: no card (feed already shows the pending notice).
- When RLS lands on these tables (`rls.md`, owned elsewhere), nothing here needs to change:
  queries already go through the user's client.

## Steps
- [ ] 1. Indexes migration — files: `supabase/migrations/<ts>_on_this_day_indexes.sql`.
      Create with `mise run db_migration_new`; apply only after review (`supabase db push --debug`
      under `mise exec`).
- [ ] 2. Plan gating stub — files: `src/utils/plan-limits.ts` (skip if `recaps.md` created
      it; add `'on_this_day_full'` to `PlanFeature`).
- [ ] 3. Pure date helper — files: `src/utils/on-this-day.ts` (no `server-only`, no I/O):
      `candidateDates(today, { monthly, earliest })` with the end-of-month rule, and
      `pickFreeSubset(items, 3)`. Write it so it can be checked by hand in a scratch script
      (no test runner in the repo).
- [ ] 4. Visibility helper — files: `src/utils/feed-access.ts`: export
      `isVisibleTo(viewer, circleIds)` wrapping the existing `canSee`.
- [ ] 5. Loader — files: `src/utils/actions/on_this_day.ts`. Exports
      `getOnThisDay(babyId, date?)` returning
      `{ day, isFull, items: OnThisDayItem[], hiddenCount } | null`, where
      `OnThisDayItem` is a discriminated union (`post` | `anecdote` | `story`) with
      `id, date, ago: { months, years }, caption/content, media: { url, thumbnailUrl, mimeType }[]`
      and the deep link (`/baby/[id]/feed?postId=`, `/baby/[id]/anecdotes`,
      `/baby/[id]/feed?storyId=`). Uses types from `database.types.ts` (`Tables<'posts'>` etc.).
      Pino child logger with `babyId`, `day`, counts and duration (`withTiming`).
      Anecdote and story windows: one `.or()` of `and(x.gte.<start>,x.lt.<end>)` per
      candidate date, built from `zonedDayBounds(day, tz)` ISO strings only (safe for
      PostgREST filter syntax, same reasoning as the cursor regex in `anecdotes-core.ts`).
      Posts: `.in('taken_at', dates)`. Three queries in parallel, plus one for `earliest`
      and one for `birth_date`.
- [ ] 6. Feed card — files: `src/app/baby/[babyId]/feed/page.tsx`,
      `feed/_components/on_this_day_card.tsx` (new), `feed/feed_view.tsx`. Load in a
      separate `<Suspense fallback={null}>` server component (`OnThisDaySection`) that is
      passed to `FeedView` as a `ReactNode` prop (e.g. `aboveFeed`), so the client view
      never imports a Server Component and the posts never wait for it. Card is a client
      component only if the design needs interaction (carousel); otherwise server.
- [ ] 7. Full page — files: `src/app/baby/[babyId]/feed/on-this-day/page.tsx`,
      `loading.tsx`. Server Component; `assertPageAccess(babyId, 'feed')`; reads
      `searchParams.date`; previous/next day links are plain `<Link>`s (no client state).
      Full access: any past/present day; otherwise redirect to today.
- [ ] 8. Translations (FR/EN) — files: `messages/en.json`, `messages/fr.json`.
- [ ] 9. (Optional, after `recaps.md` step for the daily trigger exists) Push "Ce jour-là"
      once per user per day at most, only when there is at least one visible item, new
      notification type `on_this_day` (enum migration, `ALL_NOTIFICATION_TYPES`,
      `notificationTypes.on_this_day` keys, default **off** in preferences UI). Not in v1.
- [ ] 10. Docs — files: `docs/features/On this day.md` (new), link it from
      `docs/Le petit monde.md` and from `docs/features/Feed.md`.

Each step leaves the app working; commit after each (Conventional Commits +
`CHANGELOG.md` follow-up commit).

## Translations
New namespace `onThisDay` in `messages/en.json` and `messages/fr.json`:
- `title` — "On this day" / "Ce jour-là"
- `monthsAgo` — ICU plural: "{count, plural, one {# month ago} other {# months ago}}" /
  "{count, plural, one {Il y a # mois} other {Il y a # mois}}"
- `yearsAgo` — "{count, plural, one {# year ago} other {# years ago}}" /
  "{count, plural, one {Il y a # an} other {Il y a # ans}}"
- `seeAll` — "See all" / "Tout voir"
- `moreItems` — "{count, plural, one {# more memory} other {# more memories}}" /
  "{count, plural, one {# autre souvenir} other {# autres souvenirs}}"
- `emptyDay` — "Nothing from this day yet." / "Aucun souvenir ce jour-là."
- `previousDay`, `nextDay`, `today` — navigation labels (also used as `aria-label`s)
- `upgradeTitle`, `upgradeBody`, `upgradeCta` — only rendered when billing is on
- `anecdoteLabel`, `storyLabel` — item type labels
- `pageTitle` — "On this day — {date}" / "Ce jour-là — {date}"

## Design

### Shared locked/upgrade teaser (also used by `recaps.md`)
One new tiny server component `src/components/upgrade_note.tsx` (`UpgradeNote`), built from plain
elements and `buttonVariants`, no new primitive. Used by both features so Free looks the same
everywhere.
- Look: `rounded-2xl bg-muted/60 border border-landing-border px-3 py-2.5 flex items-start gap-3`
  (dark mode automatic via tokens). Left icon `Sparkles` (lucide, `size-4`, `text-primary`,
  `aria-hidden`), NOT a padlock: nothing is taken away from the family, it is an invitation.
  Text `text-sm text-landing-muted`; bold first line `text-landing-foreground font-medium`.
- Props: `title`, `body`, optional `cta` + `href`. **No billing UI exists yet: when `href` is
  absent the CTA is not rendered at all** (never a dead button, never `#`). The text alone stays.
  Builder passes no `href` for now; when `/pricing` exists, one shared constant supplies it.
- Never blocks content, never a modal, never a repeating banner; at most one per page.
- Only rendered when `isFull === false`, which the stub never produces. It must still be built
  and checkable by temporarily flipping the stub (see How to verify).

### User flow
1. Open the feed → above the first post (under the story tray) the "On this day" card appears
   once its Suspense resolves; if nothing matches, nothing appears and no space is reserved.
2. Tap a row in the card → goes to that item (post in the feed via `?postId=`, anecdote page,
   story via `?storyId=`).
3. Tap the card title or "See all (N)" (shown when more than 4 items) → full page for today.
4. On the full page, tap previous / next day arrows → same page with `?date=`; "Back to today"
   resets. Empty day → friendly empty state, arrows still work.
5. Free (billing on only): card shows 3 rows, an "N more memories" line and the `UpgradeNote`;
   the full page shows only today with the same note and no day arrows.

### Screens
#### Feed card `feed/_components/on_this_day_card.tsx` (Server Component)
Wireframe (mobile, 375px):
```
+-----------------------------------+
| (calendar-heart)  Ce jour-là   >  |   title row, a link to the full page
|-----------------------------------|
| Il y a 1 an                       |   group label
| [thumb 64] Premier bain !         |
| [      ]   12 juil. 2025          |
| [thumb 64] "Elle a ri pour la..." |
| [      ]   Anecdote · 6 déc. 2025 |
| Il y a 3 mois                     |
| [thumb 64] Balade au parc         |
| [      ]   6 sept. 2026           |
|                                   |
|  Tout voir (9)                    |   only if more than 4 items
+-----------------------------------+
```
- Layout: container `rounded-3xl bg-landing-surface text-landing-foreground border border-landing-border shadow-sm overflow-hidden`
  (same as `post_card.tsx`), `mb-4` like other feed blocks, padding `p-4`. Max 4 rows shown even
  when the loader returns up to 12 (keeps the feed short; the rest is behind "See all"). Rows
  are a vertical list, **no horizontal carousel** (no hidden gesture, no client JS).
  Group label per distinct `ago` (`text-sm font-medium text-landing-muted mt-3 first:mt-0`);
  rows within a group `gap-2`.
- Row: a single `<Link>`, `flex items-center gap-3 rounded-2xl p-2 -mx-2 min-h-16 hover:bg-muted/60 active:bg-muted`,
  focus ring from the global `focus-visible` style. Thumb `size-16 shrink-0 rounded-2xl object-cover bg-muted`.
  Text block `min-w-0 flex-1`: line 1 caption/content `text-sm font-medium line-clamp-2`;
  line 2 meta `text-xs text-landing-muted flex flex-wrap` = type label (anecdote/story only)
  + date (`d MMM yyyy`, `getDateFnsLocale`). Meta wraps, never truncates.
- Thumbnail rules: first media `thumbnailUrl`; video with null thumbnail → `bg-muted` tile with
  `Play` icon (`size-5 text-muted-foreground`); anecdote without photo → `MessageSquareQuote` icon
  tile; story → its image with `ring-2 ring-primary` to echo the story tray. Multiple media:
  small `+N` pill bottom-right (`text-[11px] bg-black/60 text-white rounded-full px-1.5`).
- Title row: `font-display text-lg font-semibold` with `CalendarHeart` (`size-5 text-primary`) left and
  `ChevronRight` (`size-4 text-landing-muted`) right; link, `min-h-11`, to the full page.
- Footer "See all (N)": ghost-style link (`buttonVariants({ variant: 'ghost' })`), `h-11 w-full justify-center text-primary`.
  Shown when items > 4. N = total items.
- Free (`!isFull`): rows = the 3 subset items; below the list a `moreItems` line
  (`text-sm text-landing-muted`) when `hiddenCount > 0`, then `UpgradeNote`
  (`upgradeTitle`, `upgradeBody`). No "See all" for Free; the title row is still a link.
- Components: `Link`, `buttonVariants` (`@/components/ui/button`), lucide icons, `cn`. Image tag
  as in `post_card.tsx` (same media proxy URLs).
- Typography/color: `font-display` only on the title; the rest DM Sans. Tokens
  `landing-surface / landing-foreground / landing-muted / landing-border`, `muted`, `primary`. No raw colours.
  Dark mode: all tokens have `.dark` values; thumbnails keep a `bg-muted` placeholder; the
  `black/60` pill works on both.
- Interactions: plain navigation, no optimistic state. Press feedback is background only;
  `transition-colors motion-reduce:transition-none`.

#### Full page `feed/on-this-day/page.tsx` (Server Component)
Wireframe (mobile):
```
+-----------------------------------+
| <  Retour au fil                  |   link to feed
|                                   |
| [<]   samedi 6 décembre   [>]     |   day nav, h2 font-display
|        Aujourd'hui / Retour       |
|                                   |
| Il y a 1 an                       |
| +-------------------------------+ |
| | [img][img][img]               | |   media, up to 3 + "+N"
| | Premier bain ! ...            | |   caption line-clamp-4
| | 6 déc. 2025                   | |
| +-------------------------------+ |
| Il y a 3 mois                     |
| +-------------------------------+ |
+-----------------------------------+
```
- Layout: `mx-auto max-w-2xl px-4 sm:px-6 space-y-4` (feed container width). Day nav: copy the
  markup of `tracker/_components/day_nav.tsx` into `feed/on-this-day/_components/day_nav.tsx`
  with `base = /baby/${babyId}/feed/on-this-day` (do not edit the tracker one). Keep
  `buttonVariants({variant:'outline', size:'icon-lg'}) rounded-2xl` arrows (>=44px), "next"
  disabled on today, "Back to today" link with `touch-target`. Arrows are never disabled
  otherwise; a day without items shows the empty state.
- Item card: same shell as the feed card; the whole card is a `<Link>` to the item. Media: 1 image
  `aspect-[4/3]` full width; 2 images `grid-cols-2 gap-0.5 aspect-[2/1]`; 3+ images the first spans
  2 cols (`aspect-[2/1]`) then two squares, last with `+N`. Videos with null thumb use the `Play`
  tile. Body `p-4`: caption `text-sm line-clamp-4`, meta `text-xs text-landing-muted`.
  `ago` group labels as in the card. From `md:` the items sit in `grid md:grid-cols-2 gap-4` and
  the container becomes `max-w-4xl`.
- Free (`!isFull`): no day nav; heading shows "Today" only, then the 3 items, `moreItems`, `UpgradeNote`.
- `PhotoLightbox` is not used (taps navigate to the item; page stays server-only).

### States
- Loading: feed card: `<Suspense fallback={null}>` as planned (no placeholder for a card that may
  not exist, so the feed never jumps). Full page `loading.tsx`: nav skeleton + 2 card skeletons,
  copying `feed/_components/feed_skeleton.tsx` (`role="status"`, sr-only `onThisDay.loading`,
  `animate-pulse motion-reduce:animate-none`, `bg-landing-border` blocks, `rounded-3xl`).
- Empty: feed card renders nothing. Full page, a day with no items: centered `CalendarHeart`
  (`size-10 text-landing-camel`), `font-display text-lg` `emptyDay`, and a link "Back to today"
  when not today. Same style as the empty state in `feed_view.tsx`.
- Error: card: errors are caught in `OnThisDaySection`, render nothing, log with Pino (a missing
  memory card must never break the feed). Full page: add `feed/on-this-day/error.tsx` copying
  `albums/error.tsx` (TriangleAlert, `common.errorTitle`, retry button, secondary link
  `onThisDay.backToFeed` to `/baby/[babyId]/feed`).
- Success: none (read only).
- Offline / slow: pages are server-rendered; offline behavior is the PWA's existing one, no extra
  UI. Thumbs keep `bg-muted` while lazy-loading.
- Locked (Free, billing on only): see "Shared locked/upgrade teaser" and the Free notes above.

### Copy
Namespace `onThisDay`. This table supersedes the Translations list above.
| Key | English | French |
|-----|---------|--------|
| title | On this day | Ce jour-là |
| monthsAgo | {count, plural, one {# month ago} other {# months ago}} | Il y a {count} mois |
| yearsAgo | {count, plural, one {# year ago} other {# years ago}} | {count, plural, one {Il y a # an} other {Il y a # ans}} |
| seeAll | See all | Tout voir |
| seeAllCount | See all ({count}) | Tout voir ({count}) |
| moreItems | {count, plural, one {# more memory} other {# more memories}} | {count, plural, one {# autre souvenir} other {# autres souvenirs}} |
| emptyDay | Nothing from this day yet. | Aucun souvenir ce jour-là. |
| previousDay | Previous day | Jour précédent |
| nextDay | Next day | Jour suivant |
| today | Today | Aujourd'hui |
| backToToday | Back to today | Retour à aujourd'hui |
| backToFeed | Back to the feed | Retour au fil |
| anecdoteLabel | Anecdote | Anecdote |
| storyLabel | Story | Story |
| moreMedia | {count} more photos | {count} autres photos |
| videoSr | Video | Vidéo |
| loading | Loading memories | Chargement des souvenirs |
| upgradeTitle | See every memory from this day | Retrouvez tous les souvenirs de ce jour |
| upgradeBody | Your plan shows 3 memories a day. Nothing is lost: everything is still in the feed. | Votre formule affiche 3 souvenirs par jour. Rien n'est perdu : tout reste dans le fil. |
| upgradeCta | Learn more | En savoir plus |
| pageTitle | On this day — {date} | Ce jour-là — {date} |

### Accessibility
- Card is a `<section aria-labelledby>` with an `<h2>` title; group labels are `<h3>`; rows sit in a `<ul>`.
- Row link name = its visible text (caption, type, date), with the group heading as
  `aria-describedby`. Thumbnails are decorative (`alt=""`); the `+N` pill has sr-only `moreMedia`;
  video tiles have sr-only `videoSr`.
- All tap targets >= 44px (rows `min-h-16`, arrows `icon-lg`, footer link `h-11`). Visible focus
  via the global ring.
- Contrast: `landing-muted` on `landing-surface` is already used for post meta in both themes;
  `UpgradeNote` uses the same pair. White on `bg-black/60` pill is fine.
- Dates use the active locale; day arrows have `aria-label`s (`previousDay`, `nextDay`). Each day is
  a full navigation, so focus resets to the top of the page.
- Reduced motion: only `animate-pulse` (with `motion-reduce:animate-none`) and a color transition
  (`motion-reduce:transition-none`).

### Questions
- Card shows only 4 rows although the plan caps Pro at 12 in the card: OK? (Recommended, keeps the
  feed short; "See all" reaches the rest. Otherwise show all 12 grouped.)
- Free full page: day arrows hidden (as designed) rather than visible and leading to the upgrade
  note. Hidden is calmer and avoids a dead end. OK?
- Story rows deep link to `?storyId=`: confirm the feed opens the story viewer from that param;
  otherwise link stories to the feed top.

Notes for the designer (behaviour and data only):
- Card sits at the top of the feed, under the story tray, above the first post. Only shown
  when there is at least one visible item.
- Data per item: type (post / anecdote / story), "how long ago" label, the date, caption or
  anecdote text (may be long, truncate), 0–n media (images and videos, thumbnail URL may be
  null for videos), deep link.
- Several past dates can match the same day (1 month ago, 2 months ago, 1 year ago): group
  or label by "ago".
- Free state (billing on only): 3 items + "N more memories" + upgrade prompt. Pro: up to
  12 items + "see all".
- Full page: one day at a time, previous / next day, "back to today", empty state per day.
- Any overlay (lightbox) must follow `docs/z-index.md` (`z-[60]` for full-screen overlays).
- Must work on narrow mobile (see `.claude/plans/done/albums-mobile-overflow.md`).

## Risks and open questions
1. **Time zone choice**: the viewer's zone (cookie) decides which anecdotes and stories
   fall on "today". Two relatives in Paris and Montréal can see slightly different
   anecdotes on the same evening. Alternative: always use `FAMILY_TIME_ZONE`. Recommended:
   viewer's zone (consistent with the tracker).
2. **Album-only photos**: include them by upload date, or add `album_photos.taken_at`
   filled from EXIF `DateTimeOriginal` before stripping (`/api/upload`)? Recommended: a
   separate small plan; old uploads would stay without a date.
3. **Monthly matches after 1 year**: stop entirely (recommended, else the card shows up
   almost every day), or keep monthly for the second year too?
4. **Push notification**: worth adding once a daily trigger exists (see `recaps.md`)? It is
   the strongest re-engagement hook but also the noisiest; default off.
5. Free cap counts items, not photos: a post with 10 photos is 1 item. Confirm.
6. Performance: at ~20 users the queries are tiny. The `.or()` string grows with the number
   of candidate dates (≤ 11 monthly + ≤ 20 yearly); acceptable.

## How to verify
- Admin with a post dated exactly 1 month ago and one dated 1 year ago: the card shows both
  with the right "ago" labels; tapping opens the post in the feed (`?postId=`).
- Baby with `birth_date` 14 months ago: monthly matches are gone, yearly ones remain.
- On Feb 28 (or temporarily with a fixed `today` in a scratch run of `candidateDates`):
  items from Jan 29–31 appear.
- Anecdote at 23:30 local: set the `tz` cookie to two zones and check it moves day.
- **User without access**: viewer in circle A only, with a matching post shared to circle B
  only → not in the card, not on the full page, and its media URL returns 404 via the
  storage proxy. A user from another baby calling `getOnThisDay(otherBabyId)` gets `null`.
- Viewer without `anecdotes` page access: no anecdotes in the card.
- Temporarily make `hasFeature` return false: card shows 3 items + count, `?date=` other
  than today redirects to today. Restore the stub.
- `pnpm typecheck` and `pnpm lint` pass; feed time to first post unchanged (card in its own
  Suspense).
