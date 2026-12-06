# Data export (GDPR Art. 20)

Status: implemented, awaiting migration apply and manual verification (2026-12-06)

Deviations: no change to `feed-access.ts` (the collectors filter by authorship or admin, so no circle visibility rule is needed); `errors.*` keys live under `serverErrors`; the README uses the deployment locale (`DEFAULT_LOCALE`); `[name]-[id]` placeholders in the README because ICU treats `<...>` as tags.
Approved by:

## Decisions (2026-12-06, approved by Baptiste)

- Add the `client-zip` dependency.
- A member's export holds only their own contributions; admins export everything they can see for the baby.
- Send a "your data was exported" email with no link.
- Limits as planned: 1 export per scope per 24 h, 3 downloads, 24 h expiry. Expired stories go to their creator and admins only.
- "Own contributions" (non-admin members) = rows they created or authored: posts/stories and their media, comments and reactions, anecdotes, calendar events, care events and health entries they logged, buy-list/todo items they created, guesses, plus their own profile and settings. Admins export everything they can see for the baby. This overrides the plan's "Baby scope" table and open question 2.
- Design follow-ups: one export card on Settings (not per-baby buttons); "vous" in French copy.


Expands `saas-polish.md` #14 ("Data export"). Once this plan is approved, #14
points here.

## Goal

Any signed-in user, on every plan and on self-hosted installs too, can download a
zip of their data. That is JSON of every row they can see in the app, plus the
original stored media files (photos, videos, thumbnails, byte-for-byte as stored).
It covers either their whole account (every baby they belong to) or a single baby.
This is GDPR Art. 20 portability, and also an "I can leave with my memories"
promise for the SaaS.

## Out of scope

- Async/background generation and "your export is ready" emails. There is no
  job runner (`saas-polish.md` → Out of scope: "Background job runner …
  async exports"). v1 streams the zip directly in the download request
- Import into another instance / restore from an export
- PDF or photobook export (`saas-polish.md` out of scope)
- Re-encoding, resizing or re-stripping media. Files ship as stored
- Admin "export a whole baby including what the admin can't see": admins
  already see everything in their baby, so no special mode is needed
- The storage backend switch itself (`saas-pre-launch.md` #10). This plan only
  makes sure export reads storage through one helper that the switch can change

## Current state

- **No export exists.** `users` has only `id, first_name, last_name, created_at`
  (no `last_export_at`; `saas-polish.md` "Data and migrations" proposed it).
- **No job runner, no queue.** Long work today happens in-request (upload
  route streaming to Storage).
- **Storage:** one bucket per baby, named after the `babyId`. Object paths
  (validated in `src/app/api/upload/route.ts` `isAllowedUploadPath`):
  `posts|stories|albums|anecdotes/<uuid>/[thumbnails/]<file>` and
  `photos/<babyId>/<file>`. Path columns: `post_photos.storage_path/thumbnail_path`,
  `stories.media_path/thumbnail_path`, `album_photos.storage_path/thumbnail_path`,
  `anecdotes.photo_path/photo_thumbnail_path`, `bug_reports.screenshot_path`
  (separate bucket, served by `src/app/api/bug-reports/[...path]/route.ts`).
  Album photos can point to the same object as a post or story photo
  (`source_post_id`, `source_story_id`), so paths must be deduplicated.
- **Storage reads** go through `src/app/api/storage/[babyId]/[...path]/route.ts`,
  which calls the Storage REST API directly with the service role and pipes
  `upstreamResponse.body`, so the whole object is never buffered. Export does the
  same. Storage has no RLS policies by design (service role only).
- **Visibility rules are app-layer** (most tables have no RLS yet, `rls.md`):
  `src/utils/feed-access.ts` (`getFeedViewer`, the private `canSee`,
  `findVisiblePost/Story/Anecdote`, `canSeeAlbumPhotoPath`,
  `canViewStorageObject`, `assertCommentVisible`), circle tree via
  `getUserCircleIds`, and page gating via `canAccessPage` /
  `assertPageAccessForUser` in `src/utils/member-access.ts` with defaults in
  `src/utils/page_registry.ts` (tracker, health, inventory, todo default to
  admin-only; unsorted album photos are admin-only).
- **EXIF:** images are stripped on upload (`stripImageMetadata` in
  `src/utils/image-metadata.ts`, fails closed) and thumbnails are re-encoded by
  sharp. **Videos pass through unchanged** (upload route, `isVideo` branch), so
  phone videos may still carry GPS/creation metadata. Export ships them as
  stored (see Risks).
- **Rate limiting:** `src/utils/rate-limit.ts` is in-memory and resets on
  restart. A concurrency limiter with bounded waiting exists in
  `image-metadata.ts` (`acquireStripSlotWithTimeout`) and can be copied.
- **Share-link token pattern:** `src/utils/share-token.ts`
  (`generateShareToken` 256-bit base64url, store only `hashShareToken`,
  `shareLogId` for logs), used by `album_shares` (`token_hash`, `expires_at`,
  `revoked_at`, `single_use`).
- **Settings page:** `src/app/settings/page.tsx` with cards in
  `src/app/settings/_components/` (`account_card.tsx`,
  `baby_settings_card.tsx` per baby, etc.).
- **Zip:** no zip dependency in `package.json`.

## Approach

1. In settings, the user asks for an export (account or one baby). A Server Action
   checks the session, applies the rate limit, creates a `data_exports` row
   (sha256 of a random token, 24 h expiry) and returns a download URL
   `/api/export/<token>`.
2. The browser opens that URL as a plain download. The route handler requires
   **the same signed-in user** as the row plus a valid, unexpired, not-exhausted
   token. So the link alone is not a bearer credential, which keeps
   `saas-polish.md` #14's "no emailed signed URL" rule.
3. The handler streams a zip built on the fly. Per baby, it collects the rows
   the user can see (service-role queries filtered by the same app-layer rules
   as the UI) as JSON, then streams each visible media file from Storage into the
   zip one at a time. Nothing larger than one table's JSON is held in memory.
4. A process-wide semaphore (e.g. 2 concurrent exports, short wait queue) keeps
   the container safe.

Alternatives not chosen:
- Async generation to a stored zip + email link: needs a job runner or
  `after()` in the web process. A container restart kills it, and it doubles
  storage. Revisit if streaming hits real limits.
- `users.last_export_at`: the `data_exports` table gives the same persistent rate
  limit and also carries the token/expiry. It replaces that column.
- Plain Server Action returning the zip: actions buffer and can't stream binary
  downloads.

## Data and migrations

New migration `supabase/migrations/<timestamp>_data_exports.sql`:

- [ ] `data_exports`
  - `id uuid PK default gen_random_uuid()`
  - `user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE`
  - `baby_id uuid NULL REFERENCES babies(id) ON DELETE CASCADE` (null = whole account)
  - `token_hash text NOT NULL UNIQUE`
  - `created_at timestamptz NOT NULL default now()`
  - `expires_at timestamptz NOT NULL` (created_at + 24 h, set by the app)
  - `download_count integer NOT NULL default 0`, max 3 (resume after a dropped connection)
  - `last_downloaded_at timestamptz NULL`
  - `completed_at timestamptz NULL`, `bytes bigint NULL`, `file_count integer NULL` (ops stats, no content)
  - index `(user_id, created_at desc)`
- [ ] RLS enabled, `REVOKE ALL ON data_exports FROM anon, authenticated`, no
      policies, service role only (pattern
      `20261023120000_harden_care_events_grants.sql` / `harden_share_tables_grants`)
- [ ] Regenerate `src/utils/supabase/database.types.ts`
- [ ] Update `saas-polish.md` "Data and migrations": replace the
      `users.last_export_at` bullet with a pointer to this table

Retention: rows older than 30 days can be deleted by hand (no job runner). They
hold no content, only who exported when. List this in the privacy policy data
inventory (`saas-polish.md` #10).

## What goes in the zip

```
lepetitmonde-export-<yyyy-mm-dd>/
  README.txt                    # structure, field meanings, export date, scope (user's locale)
  account.json                  # account scope only, see below
  errors.json                   # only if some media couldn't be fetched (path + reason)
  babies/<baby-surname-slug>-<first 8 of id>/
    baby.json                   # baby row, your role/nickname/relation, member list (names only)
    data/<table>.json           # one file per table, rows as visible to you
    media/<storage path as stored, e.g. posts/<uuid>/IMG_1234.jpg>
```

JSON keeps the stored path columns unchanged, so `media/` + the path column finds
the file. Paths are already validated on upload; each is still run through
`hasUnsafePathSegment` (`src/utils/storage-path.ts`) before becoming a zip entry
name (zip-slip guard).

**Account scope (`account.json`):** own `users` row, auth email, own
`baby_access` rows, `notification_settings`/`notification_preferences`, own
`bug_reports` (+ screenshots under `bug-reports/`), `api_tokens` and
`oauth_grants` **metadata only** (name, created/last used/revoked, scopes, never
hashes or secrets), push subscriptions as count + created dates only (endpoints
are bearer capabilities). Then every baby the user is a member of, as above.

**Baby scope, per table, using the same rule the UI uses for this user:**

| Data | Who gets it |
|---|---|
| `babies`, member list (first/last name, nickname, relation, role), `circles` the user can see | every member. **No emails of other users** |
| `posts`, `post_photos`, `posts_circles`, `polls`, `poll_options` | posts visible via `canSee` (admins: all) |
| `post_comments`, `comment_reactions` | comments visible per `assertCommentVisible` rules |
| `post_reactions`, `poll_votes` | on visible posts, author shown as display name (as in the UI popovers) |
| `stories`, `stories_circles`, `story_highlights`, `story_highlight_items`, `story_reactions` | visible per `findVisibleStory` rule; include expired stories the user created; admins: all |
| `anecdotes` (+ circles) | `findVisibleAnecdote` rule |
| `albums`, `album_photos` | albums whose circles the user can see; unsorted photos (`album_id` null) admins only |
| `events` (+ circles) | same circle rule as the calendar loader |
| `guess_questions`, `guesses` | as the guess page shows them |
| `care_events` | page access `tracker` |
| `baby_health_profiles`, `growth_measurements`, `vaccinations` | page access `health` |
| `inventory_items` | page access `inventory`; else the buy-list subset if page access `buy-list` |
| `todo_lists`, `todo_items` | page access `todo` |
| `page_settings`, `invitations` (no invitee emails, no tokens), `album_shares` (label/kind/expiry/opened, no `token_hash`), `album_share_*` | admins only |
| `post_views`, `story_views` | own rows only |
| `notifications` | own rows only |
| `push_subscriptions`, `oauth_clients`, `api_tokens` hashes, any `token_hash` | never |

Other users' content (comments, reactions, photos posted by another parent) is
included when the user can already see it in the app: Art. 20 covers data
"provided by" the subject. Including the visible family context matches what a
user could save by hand, and leaves out nothing they couldn't already see.
Authors are given as `{ id, displayName }`, with no email. See open question 2.

User ids: kept as-is so rows can be joined. They are random UUIDs with no
meaning outside the app.

## Access and security

- **`exportRequest` Server Action** (`src/utils/actions/export.ts`, `'use server'`)
  - `getUser()` (never `getSession()`); 401 without a user
  - Baby scope: `getUserAccess(babyId)` must return a row (any member)
  - Rate limit (persistent, survives restarts): at most one `data_exports`
    row per user and scope per rolling 24 h. If one exists and is not
    expired, **rotate its `token_hash`** and return the new link, keeping its
    `expires_at` and `download_count`. The plain token is never stored, so
    rotating is the only way to show the link again, e.g. after a page
    reload. If it exists but is expired or exhausted, return
    `exportRateLimited` with the time the next request is allowed
  - Inserts with the service-role client (`src/utils/supabase/admin.ts`),
    since the table is service-role only
  - Optionally sends a notification email "an export of your data was
    requested" (no link) via `src/utils/email.ts`. See open question 4
- **`GET /api/export/[token]` route handler** (`src/app/api/export/[token]/route.ts`)
  - `getAuthUser()`; 401 without a user. `/api` is outside the proxy
    matcher, so this check is the only one
  - `isPlausibleShareToken`, then look up by `hashShareToken(token)`;
    require `row.user_id === user.id`, `expires_at > now()`,
    `download_count < 3`. Every failure answers the same 404
  - Atomically increment `download_count` (`UPDATE … WHERE download_count < 3 RETURNING`)
  - **Re-check membership at download time:** for each baby in scope,
    resolve `getFeedViewer(babyId)` again and skip babies the user no
    longer belongs to. Access lost between request and download means no data
  - Service role for DB reads and Storage reads, because tables lack RLS and
    Storage is service-role only. Every query is filtered by `baby_id` and
    the visibility rule above, and every media path comes from a visible row
    (never from the request)
  - Headers: `Content-Type: application/zip`,
    `Content-Disposition: attachment; filename="lepetitmonde-export-<date>.zip"`,
    `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`,
    `Referrer-Policy: no-referrer`
- **Concurrency:** `acquireExportSlotWithTimeout` (copy of the
  `image-metadata.ts` slot pattern, max 2 active, 4 waiters, 10 s). If no slot,
  return 429 with a translated "try again in a few minutes"; `download_count`
  is not incremented
- **Logging (pino):** child logger `{ function: 'GET', route: '/api/export/[token]', exportId: shareLogId(row.id), userId, scope }`.
  Log start, per-baby counts, total bytes/files, duration, client abort, and
  per-file fetch errors (path only). Never log tokens, row contents or file
  names beyond the storage path
- **Tokens never in logs or URLs other than the download link.** The link is
  shown only in the UI that requested it

## Visibility code reuse

Don't write a second copy of the visibility rules. Builder:
- export `canSee` from `src/utils/feed-access.ts` (or add an exported
  `filterVisible(viewer, rows, circleIdsOf)` helper next to it)
- reuse the existing loaders where they already return "everything visible to
  this viewer" without pagination (check `src/utils/feed-loaders.ts`,
  `events-core.ts`, `anecdotes-core.ts`, `care-core.ts`, `health-core.ts`,
  `inventory-core.ts`, `todo-core.ts`). Where a loader paginates, query
  directly and filter with the shared helper
- page gating via `canAccessPage` with the user's role and the baby's
  `page_settings`, the same as `assertPageAccessForUser`

Each table loader lives in `src/utils/export/collect.ts` and returns
`{ name, rows, mediaPaths }`, so the zip writer gets one deduped, ordered list of
media paths per baby.

## Streaming

- New dependency for the zip: recommended **`client-zip`** (MIT, zero deps,
  web streams, Zip64 for >4 GB, store-only, so no CPU spent recompressing
  JPEG/MP4). It takes an async iterable of `{ name, input, lastModified, size? }`
  and returns a `ReadableStream`. Builder confirms it runs under the Node
  version in `mise.toml`. Fallback: `archiver` (Node streams, wider use,
  more deps). See open question 1
- Media input = `fetchStorageObject(babyId, path)` → `Response` whose body is
  streamed into the zip. Extract it from the storage proxy route into
  `src/utils/storage-read.ts` (same URL/headers as today) and make the proxy use
  it too. That gives one place for the S3 backend switch (`saas-pre-launch.md` #10)
  to change
- Files are fetched one at a time inside the async generator, so memory stays
  bounded to one table's JSON plus stream buffers
- A failed media fetch (404/5xx) is recorded in `errors.json` and the zip
  continues. Headers are already sent, so the status can't change
- Client abort: listen on `request.signal`, stop the generator, release the
  slot, log `aborted`
- Total time is long for large families (download-bound). Self-hosted Node has
  no route timeout. Cloudflare Tunnel (`docker-compose.cloudflared.yml`) only
  limits time to first byte, and bytes start flowing immediately (README first).
  Set `export const dynamic = 'force-dynamic'`, plus `runtime = 'nodejs'`
- No `Content-Length` (unknown ahead of time); the browser shows progress
  without a total

## Steps

1. **Migration + types**
   - [ ] `supabase/migrations/<ts>_data_exports.sql`; regenerate `database.types.ts`
   - Commit.

2. **Storage read helper (refactor, no behavior change)**
   - [ ] `src/utils/storage-read.ts` `fetchStorageObject(bucket, path, init?)` from
         the proxy route's upstream fetch (forwards Range/conditional headers
         when given)
   - [ ] Use it in `src/app/api/storage/[babyId]/[...path]/route.ts`
   - Files: `src/utils/storage-read.ts`, the storage route
   - Verify feed photos/videos still load and seek. Commit.

3. **Collectors**
   - [ ] Export `canSee` (or the helper) from `src/utils/feed-access.ts`
   - [ ] `src/utils/export/collect.ts`: `collectAccount(userId)` and
         `collectBaby(viewer, babyId)` per the table above (`server-only`,
         not `'use server'`)
   - [ ] Unit-level manual check: run against a viewer in a sub-circle and
         compare counts with what the feed/albums pages show
   - Files: `src/utils/feed-access.ts`, `src/utils/export/collect.ts`
   - Commit.

4. **Zip stream + route**
   - [ ] `pnpm add client-zip` (after open question 1 is answered)
   - [ ] `src/utils/export/zip.ts`: async generator yielding README, JSON
         entries, then media per baby (deduped, `hasUnsafePathSegment`
         guarded), then `errors.json`
   - [ ] `src/utils/export/limits.ts`: slot semaphore
   - [ ] `src/app/api/export/[token]/route.ts` per "Access and security"
   - Commit.

5. **Request action + settings UI**
   - [ ] `src/utils/actions/export.ts` `requestExport({ babyId?: string })`
         returning `{ url, expiresAt }` or a translated error (`rateLimited`, `unauthorized`)
   - [ ] Settings UI per Design: account export on the account area,
         per-baby export in each `BabySettingsCard`
   - Files: `src/utils/actions/export.ts`, `src/app/settings/page.tsx`,
     `src/app/settings/_components/*` (designer decides), `messages/{en,fr}.json`
   - Commit.

6. **Docs and plan bookkeeping**
   - [ ] `docs/features/Data export.md` (what's in the zip, rules, limits,
         how to answer a manual GDPR request), linked from
         `docs/features/Settings and profile.md` and the docs hub
   - [ ] `saas-polish.md` #14: point to this plan, tick what shipped
   - [ ] `saas-polish.md` #10 privacy draft: mention the export and the
         `data_exports` log
   - Commit.

## Translations

`settingsPage.export`:
- `title`, `description` (what's included, that media are original files, that big journals take a while)
- `exportAccount`, `exportBaby` (with `{babyName}`)
- `preparing`, `ready` ("Ton export est prêt jusqu'à {time}"), `download`
- `rateLimited` ("Un export a déjà été demandé aujourd'hui")
- `busy` ("Beaucoup d'exports en cours, réessaie dans quelques minutes")
- `expired` (UI state once the link's expiry has passed; the route itself answers a generic 404)

`export.readme.*`: README.txt sections (intro, folder layout, field notes, the "videos are as recorded" note), rendered with the user's locale via `getTranslations` in the route.

`errors`: `exportRateLimited`, `exportBusy`.

## Design

Existing patterns reused: settings cards (`src/app/settings/_components/*`) are `Card` with `border-landing-border bg-landing-surface`, title `font-display text-base font-semibold` with a lucide icon in `text-primary`, description `text-xs text-landing-muted`, fields with `Field`/`FieldGroup` (`src/components/ui/field.tsx`), buttons `size="sm"`/default with `cursor-pointer`, feedback with `sonner` toasts. Tokens only (`landing-*`, `primary`, `destructive`), which already have `.dark` overrides, so dark mode needs no new values. The French UI uses "vous" everywhere (about 100 uses, no "tu"), so the plan's "Ton export" / "réessaie" strings are changed to "Votre export" / "réessayez" below.

Note for the planner (decision vs plan body): the approved decision says a member's export holds **only their own contributions**, and admins get everything they can see. The plan's "Baby scope" table and open question 2 still describe "everything visible to you" for every member. The design below follows the decision (it changes what the UI promises). The collectors table needs updating before the builder starts.

### User flow
1. User opens Settings → scrolls to the new card "Export my data".
2. Picks what to export: "Everything (my whole account)" or one baby. Default: the whole account.
3. Reads one line telling them what they will get (depends on role, see below).
4. Taps "Prepare my export" → the button shows a spinner and "Preparing…" for about a second.
5. Sees "Your export is ready until 6:42 PM" and a "Download" button. Taps it → the browser starts a native download. A note says it can take several minutes and to keep the app open.
6. A confirmation email (no link) arrives: "an export of your data was requested".
7. If they come back the same day and tap "Prepare my export" again for the same choice, they get a fresh link (same expiry). After the link is used up or has expired, they see when the next export is possible.

### Screens

#### Export card (Settings page, new component `data_export_card.tsx`)
Wireframe (mobile, 375px):
```
+-----------------------------------+
| (download) Export my data         |
| Download a copy of your data: the |
| content as files and your photos  |
| and videos in their original      |
| quality.                          |
|                                   |
| What do you want to export?       |
| +-------------------------------+ |
| | (o) Everything                | |
| |     Your account and all your | |
| |     babies                    | |
| +-------------------------------+ |
| | ( ) Baby Dupont               | |
| |     Only this baby            | |
| +-------------------------------+ |
|                                   |
| (i) You get your own posts,       |
|     comments, photos and logs.    |   member
|   or                              |
| (i) You get everything you can    |
|     see for this baby.            |   admin
|                                   |
| [      Prepare my export       ]  |
|                                   |
| We'll email you a confirmation,   |
| without a link. One export per    |
| choice per day.                   |
+-----------------------------------+

Ready:
| (check) Your export is ready      |
| until 6:42 PM                     |
| [ (download) Download           ] |
| Large journals can take several   |
| minutes. Keep the app open, ideally |
| on Wi-Fi. If the download fails,  |
| try again later. The link works   |
| 3 times.                          |
```
- Layout: one card, placed after the account card and before the API tokens card on `/settings` (it is personal, like the account, and below the personal info). Single column at all widths; the card keeps the page's existing max width. Primary action is a full-width button on mobile (`w-full h-11`), auto width from `sm`. Spacing as other cards (`CardContent space-y-4`).
- Scope choice: a radio group of option cards (one for the whole account, one per baby the user belongs to), each at least 56px tall. This is the same `RoleChoice` pattern as in `contributor-role.md`: new `src/components/ui/radio-group.tsx` (Shadcn, built on `@base-ui/react` Radio and RadioGroup), shared between the two features. Baby names use `babySurname` as in `baby_settings_card.tsx`. If the user has more than 4 babies the list scrolls with the page (no inner scroll). With exactly one baby, both options are still shown, because the account export also contains account data.
- Scope hint (below the choice, `Info` icon + `text-xs text-landing-muted`):
  - Whole account: "Your account details, then for each baby: everything you can see if you are an admin there, or your own contributions if you are a member." (single sentence; the per-baby role split is explained once here).
  - One baby, user is an admin there: "Everything you can see for this baby."
  - One baby, user is a member: "Your own posts, comments, photos and logs for this baby. Not the rest of the family's journal."
  The role per baby is already known by the settings page (`isAdmin` is passed to `BabySettingsCard`), so pass it to the card.
- Components: `Card`, `CardHeader`, `CardTitle`, `CardDescription`, `CardContent`, `Button` (primary, `Download` icon), `Loader2`, `CheckCircle2`, `Clock` icons from lucide. Download button is an `<a>` styled with `buttonVariants()` from `src/components/ui/button.tsx`, with `href={url}` and the `download` attribute, so a 404/429 answer shows as a failed download instead of replacing the settings page with an error page.
- Typography and color: title `font-display`, option title `text-sm font-semibold text-landing-foreground`, option hint `text-xs text-landing-muted`. Selected option `border-primary bg-primary/5` plus the filled radio dot. Ready panel: `rounded-2xl border border-primary/30 bg-primary/5 p-4` with a `text-primary` check icon and `text-sm font-semibold` text. Rate-limited panel: `border-landing-border bg-muted/40` with a `Clock` icon and `text-sm`. Error text: `text-sm text-destructive`.
- Interactions:
  - Changing the radio resets the panel to idle (the status is per scope). Remembering the status for each scope in client state during the session is allowed but not required.
  - "Prepare my export": calls `requestExport({ babyId? })`. The button is disabled with `Loader2` and "Preparing…" during the call. Focus then moves to the result panel heading.
  - "Download": a plain link. After tapping it, the helper text changes to "Download started. Your browser shows the progress. This can take a few minutes." and the button stays enabled (a retry is allowed, up to 3 downloads, which is the link limit, not shown as a counter).
  - The "ready until" time is formatted in the user's locale and time zone (use `getLocaleTag(useLocale())` as in `display_invitations.tsx`); if the expiry is not today, show the date too.
  - A client timer flips "ready" to "expired" when `expiresAt` passes with the page still open.

### States
- Idle: radio group, scope hint, "Prepare my export" button and the one-line email/limit note.
- Preparing (loading): button disabled with spinner and "Preparing…". The radio group is disabled too, so the scope can't change mid-request. Typically under a second, so no skeleton.
- Ready: green-ish panel is `primary/5`, with the expiry time, the Download button and the long-download note. The Download button gets focus after the panel appears.
- Rate-limited (a link was used up or expired earlier in the last 24 h): `Clock` panel with "You already requested this export. You can ask for a new one at {time}." The Prepare button is disabled until then; it stays visible so the reason is clear. Different scopes are independent: switching the radio shows the idle state for the other scope.
- Expired (page was open past the expiry, or the server says the link expired): muted panel "This link has expired." plus a Prepare button to ask for a new one (allowed once the rolling 24 h has passed; if not yet, the server answers rate-limited and the rate-limited panel shows the time).
- Busy (download answered 429 by the server): the browser shows a failed download. The ready panel's permanent note says "If the download fails, try again in a few minutes." and the `export.busy` text is returned by the route for logs/clients. The link and the download count are not consumed on a busy answer, so a retry works.
- Error: `requestExport` fails (network, server, session expired): inline `role="alert"` text under the button, "We couldn't prepare your export. Check your connection and try again." and the button stays enabled for a retry. Session expired: the same text, plus the app's usual redirect to login on the next navigation.
- Empty: not applicable. A user always has at least their account. A baby with no content still exports the baby, member and settings files, so nothing special is shown.
- Success: the ready panel is the success state. No toast, since the panel is on screen and a toast would add noise. The email is confirmation, not a dependency.
- Offline / slow: if `navigator.onLine` is false, the Prepare button is disabled and the note "You're offline. Connect to prepare your export." replaces the email note. A request stuck for more than 10 seconds keeps the spinner and adds the line "This is taking longer than usual…" (`aria-live="polite"`). A download that is interrupted can be retried from the same link, up to 3 times.
- Dark mode: panels use `bg-primary/5` and `border-primary/30`, `bg-muted/40`, which render correctly on the dark `landing-surface`. Icons use `text-primary` (the lightened dark primary).
- iOS PWA note: downloads from a standalone PWA on iPhone open the share/preview sheet instead of saving straight to Files. The helper text for "ready" therefore ends with "On iPhone, choose Save to Files." The builder must test this on a real device (see Questions).

### Copy
| Key | English | French |
|-----|---------|--------|
| settingsPage.export.title | Export my data | Exporter mes données |
| settingsPage.export.description | Download a copy of your data: the content as files, plus your photos and videos in their original quality. | Téléchargez une copie de vos données : le contenu sous forme de fichiers, et vos photos et vidéos en qualité d'origine. |
| settingsPage.export.scopeLegend | What do you want to export? | Que voulez-vous exporter ? |
| settingsPage.export.exportAccount | Everything | Tout |
| settingsPage.export.exportAccountHint | Your account and all your babies | Votre compte et tous vos bébés |
| settingsPage.export.exportBaby | {babyName} | {babyName} |
| settingsPage.export.exportBabyHint | Only this baby | Uniquement ce bébé |
| settingsPage.export.scopeHintAccount | Your account details, then for each baby: everything you can see if you are an admin there, or your own contributions if you are a member. | Les informations de votre compte, puis pour chaque bébé : tout ce que vous voyez si vous en êtes admin, ou vos propres contributions si vous en êtes membre. |
| settingsPage.export.scopeHintAdmin | Everything you can see for this baby. | Tout ce que vous voyez pour ce bébé. |
| settingsPage.export.scopeHintMember | Your own posts, comments, photos and logs for this baby. Not the rest of the family's journal. | Vos propres publications, commentaires, photos et saisies pour ce bébé. Pas le reste du journal de la famille. |
| settingsPage.export.prepare | Prepare my export | Préparer mon export |
| settingsPage.export.preparing | Preparing… | Préparation… |
| settingsPage.export.slow | This is taking longer than usual… | Cela prend plus de temps que d'habitude… |
| settingsPage.export.limitNote | We'll email you a confirmation, without a link. One export per choice per day. | Nous vous enverrons un e-mail de confirmation, sans lien. Un export par choix et par jour. |
| settingsPage.export.offline | You're offline. Connect to prepare your export. | Vous êtes hors ligne. Connectez-vous pour préparer votre export. |
| settingsPage.export.ready | Your export is ready until {time} | Votre export est prêt jusqu'à {time} |
| settingsPage.export.download | Download | Télécharger |
| settingsPage.export.downloadNote | Large journals can take several minutes. Keep the app open, ideally on Wi-Fi. If the download fails, try again in a few minutes. The link works 3 times. On iPhone, choose "Save to Files". | Un gros journal peut prendre plusieurs minutes. Gardez l'application ouverte, idéalement en Wi-Fi. Si le téléchargement échoue, réessayez dans quelques minutes. Le lien fonctionne 3 fois. Sur iPhone, choisissez « Enregistrer dans Fichiers ». |
| settingsPage.export.downloadStarted | Download started. Your browser shows the progress. This can take a few minutes. | Téléchargement lancé. Votre navigateur affiche la progression. Cela peut prendre quelques minutes. |
| settingsPage.export.rateLimited | You already requested this export. You can ask for a new one at {time}. | Vous avez déjà demandé cet export. Vous pourrez en redemander un à {time}. |
| settingsPage.export.expired | This link has expired. | Ce lien a expiré. |
| settingsPage.export.busy | Many exports are running. Try again in a few minutes. | Beaucoup d'exports sont en cours. Réessayez dans quelques minutes. |
| settingsPage.export.error | We couldn't prepare your export. Check your connection and try again. | Nous n'avons pas pu préparer votre export. Vérifiez votre connexion et réessayez. |
| errors.exportRateLimited | An export was already requested. Try again later. | Un export a déjà été demandé. Réessayez plus tard. |
| errors.exportBusy | Many exports are running. Try again in a few minutes. | Beaucoup d'exports sont en cours. Réessayez dans quelques minutes. |
| export.email.subject | An export of your data was requested | Un export de vos données a été demandé |
| export.email.body | An export of your data was requested from your account. If this was you, there is nothing to do. If not, change your password now. | Un export de vos données a été demandé depuis votre compte. Si c'est vous, il n'y a rien à faire. Sinon, changez votre mot de passe dès maintenant. |

The plan's keys `ready`, `busy`, `rateLimited` keep their names; their French wording moves from "tu" to "vous". `export.email.*` is new (the email decision was approved after the plan's translation list was written). `export.readme.*` stays as the plan lists it, to be written by the builder in the same "vous" tone.

### Accessibility
- Scope choice is a radio group in a `fieldset` with a `legend`. Arrow keys move, Space selects, the whole card is the click target (min 56px tall). The scope hint is tied to the group with `aria-describedby`, and updates when the selection changes.
- Result panels are in an `aria-live="polite"` region, so "ready", "rate limited" and errors are announced without stealing focus. Errors use `role="alert"`.
- The Download link has the visible text "Download", and `aria-describedby` points to the long-download note. It is a real link, so it works with a long press on mobile and keyboard Enter.
- Disabled "Prepare" button always sits next to a visible reason (the rate-limited or offline text), never disabled silently.
- Focus order: radio group, Prepare, then the result panel's Download. After "Prepare" completes, focus moves to the Download button (ready) or the panel (error, rate-limited).
- Touch targets: radio cards and buttons at least 44px tall. Icons are decorative (`aria-hidden`), the text carries the state, so color is never the only signal.
- Contrast: all text is `text-landing-foreground`, `text-landing-muted` or `text-destructive` on the card, the existing pairings. Panels use only tints of tokens.
- Reduced motion: the only animation is the `Loader2` spinner. Replace it with static text ("Preparing…") under `motion-reduce:` if the global rule doesn't already cover it (builder confirms).

### Questions
- **Decision vs plan text:** the approved decision limits members to their own contributions, but the "Baby scope" table and open question 2 still say "everything the user can see". The UI copy follows the decision. The planner needs to define "own contributions" precisely (own posts/stories/comments/reactions/anecdotes/photos, own care events, own health rows, own album photos? shared family posts they appear in?). The copy "posts, comments, photos and logs" may need adjusting once that is defined.
- Should the export be offered per baby from the baby settings card too (the plan's step 5 said so), or only from this one card? The design uses one card with a scope choice, because rate limits are per scope and one place avoids showing three buttons and three statuses on a phone. If you prefer per-baby buttons, the radio group simply becomes a button inside each `BabySettingsCard`.
- The size hint (count of photos and videos per baby) is not included, since it needs a count query. It would help users decide on Wi-Fi or not. Add to scope?
- The iOS standalone PWA download behavior needs a real-device test before release. If saving is awkward there, a fallback is "open in Safari" guidance. Not designed.
- Re-authentication before export (the stricter option in open question 4) was not chosen by the decision. If it is added later, the Prepare button would open a password dialog (existing `Dialog`/`confirm-dialog`).

## Risks and open questions

1. **Zip dependency:** OK to add `client-zip` (zero deps)? Alternative `archiver`
2. **Other people's content in a member's export:** plan includes everything the
   user can already see (others' comments, photos, reactions) with display names,
   no emails. Alternative: only the user's own contributions plus media they
   uploaded. Stricter for third-party privacy, much less useful. Confirm
3. **Rate limit:** 1 request per scope per 24 h, 3 downloads per link, 24 h
   expiry. OK? Account scope and per-baby scope count separately
4. **Notification email on request** (no link, "an export was requested, if
   this wasn't you change your password"): cheap protection against a stolen
   session bulk-downloading a child's photos. Recommended; confirm. Re-auth
   before export (like account deletion #13) is the stricter alternative
5. **Video metadata:** videos are stored with their original metadata (possibly
   GPS). The export just reflects that, but it's a pre-existing privacy gap
   worth its own fix (strip with ffmpeg on upload, or document it). Images
   uploaded before metadata stripping shipped may also still carry EXIF
6. **Very large accounts:** a multi-GB download over a flaky mobile connection
   can fail; 3 downloads per link and per-baby exports are the mitigation.
   Async generation stays out of scope until a job runner exists
7. **Storage egress cost** on the SaaS: a full export reads every object once.
   Fine at OVH prices; the rate limit bounds abuse
8. **Expired stories:** included for their creator and admins only (they're
   no longer visible to others in the UI). Confirm

## How to verify

- Admin of baby A requests an account export → downloads a zip; `unzip -l`
  shows README, `account.json`, `babies/<a>/data/*.json`, media under the same
  paths as the JSON columns; photo count matches the albums + feed
- Media bytes match: `sha256sum` of an exported photo equals the file fetched
  through `/api/storage/...`
- Viewer in a sub-circle of baby A: export only contains posts/albums visible in
  their feed, no `care_events`/`health` (admin-only pages), no unsorted
  photos, no other members' emails anywhere (`grep -r @` on the JSON)
- **User without access:** user B opens user A's `/api/export/<token>` link while
  signed in as B → 404; signed out → 401; after A is removed from baby A,
  A's existing link no longer includes baby A
- Second request in the same day for the same scope → rate-limited message;
  4th download of one link → 404; link after 24 h → 404
- Three exports started at once → the third gets 429 while two stream; memory of
  the container stays flat (`docker stats`) during a multi-GB export
- Cancel the download midway → logs show `aborted`, slot released (a new export
  can start)
- Logs contain no token and no row contents
- `pnpm typecheck` and `pnpm lint` pass

## Follow-ups (from review round 2, low)

- [ ] Members should not receive the whole `baby_health_profiles` row just because they were the last to edit it (it mixes fields edited by others): limit members to growth and vaccination rows they created.
- [ ] Client ignores a superseded `requestExport` response (only reachable by scripted concurrent calls).
