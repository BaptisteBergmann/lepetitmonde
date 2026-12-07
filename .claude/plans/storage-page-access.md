# Storage proxy respects page access settings

Status: draft
Approved by:

## Decisions (2026-12-07)
- Admins keep full access to every object of their baby when a page is off (open question 1).
- Album share links stay active when Albums is turned off; no change to `/api/share` (open question 2).
- The Feed fix (`posts/`, `stories/` gated on the `feed` page) stays in scope (open question 3).

## Goal
`GET /api/storage/[babyId]/[...path]` serves album and anecdote media to any member who can see
the owning item, even after an admin has turned the Albums or Anecdotes page off (or restricted it
to a higher role). A member who kept a URL, for example from an old tab, a copied link or the browser
history, can still load the file. The proxy should apply the same page rule as the pages themselves,
for each path type, without slowing down the hot path.

## Out of scope
- RLS on `page_settings`, the album/anecdote tables or `storage.objects`. That work belongs to
  `.claude/plans/rls.md`, which someone else owns (see "Storage", lines ~335-348). This plan only
  changes the app-level check that `rls.md` already relies on ("every storage route keeps its own
  app check"). Do not edit `rls.md`.
- Public share links (`/api/share/[token]/[photoId]`). They have no session and no member, and an
  admin revokes them on their own. See open question 2.
- The ZIP export (`/api/export/[token]`, `src/utils/export/zip.ts`). It reads Storage directly
  through `fetchStorageObject` and is admin-only.
- Bug-report screenshots (`/api/bug-reports/[...path]`).
- Changes to the page settings UI or the registry defaults.

## Current state
- Route: `src/app/api/storage/[babyId]/[...path]/route.ts`. Order today: `getAuthUser` -> `getFeedViewer(babyId)`
  (membership plus circles) -> `hasUnsafePathSegment` -> `canViewStorageObject(babyId, path, viewer)` -> stream
  from Storage with the service role (`src/utils/storage-read.ts`). Responses are `private, no-cache`
  with the ETag forwarded, so every view revalidates and re-runs the check. `public/sw.js` does not
  cache `/api/storage`.
- `canViewStorageObject` (`src/utils/feed-access.ts`):
  - admins: always `true`.
  - `posts/<postId>/...` -> `findVisiblePost`; `stories/<storyId>/...` -> `findVisibleStory`;
    `anecdotes/<anecdoteId>/...` -> `findVisibleAnecdote`.
  - Any path, as a fallback: `canSeeAlbumPhotoPath`, which matches `album_photos.storage_path`/`thumbnail_path`
    in an album the viewer can see. This covers `albums/<albumId>/...`, `photos/<babyId>/...` (library and
    story copies made by `copyStoryPhotoToLibrary` in `src/utils/albums-internal.ts`), and post photos that
    `linkPostPhotos` mirrors into albums (shared `posts/...` path).
  - **None of these checks look at `page_settings`.**
- Page access rule:
  - `canAccessPage(entry, override, level)` in `src/utils/member-access.ts` is the pure rule (enabled AND rank >= required role).
  - Registry defaults are in `src/utils/page_registry.ts`. `albums` and `anecdotes` default to `defaultEnabled: false`, role `viewer`.
    `feed` defaults to enabled, role `viewer`.
  - `hasPageAccess` / `assertPageAccess` (`src/utils/actions/page_settings.ts`) go through `getPageSettings`, which also
    resolves translations (too heavy for this route). That function reads overrides through a module-private
    `pageOverridesCache` (5 s TTL, keyed by babyId) in a `'use server'` file, so other modules can't import that cache.
  - `fetchPageOverrides` logs and returns `[]` on error, which falls back to registry defaults.
  - `assertPageAccessForUser` (member-access.ts) does an uncached query each time. It is used by uploads, MCP, recaps and digests.
- Other loaders already gate media by page:
  - On this day (`src/utils/actions/on_this_day.ts`) checks `hasPageAccess` for `anecdotes` and `albums`.
  - Recaps (`src/utils/recaps-content.ts`) check `canUse(..., 'anecdotes')`.
  - Uploads (`isContributorUploadAllowed` in `src/app/api/upload/route.ts`) check `feed` / `anecdotes`.
  - Only the proxy lacks the check.
- `getFeedViewer` knows `access.access_level` but only exposes `isAdmin`/`isEditor`.

Drift from CLAUDE.md: Server Actions live in `src/utils/actions/`. There is no `@/utils/supabase/client`.

## Approach
Each kind of grant in `canViewStorageObject` is tied to the page it comes from. A grant only counts
when the viewer can open that page:

| Grant branch | Page |
|---|---|
| `posts/<id>` -> `findVisiblePost` | `feed` |
| `stories/<id>` -> `findVisibleStory` | `feed` |
| `anecdotes/<id>` -> `findVisibleAnecdote` | `anecdotes` |
| `canSeeAlbumPhotoPath` fallback (any path) | `albums` |

So a post photo mirrored into an album still loads while either Feed or Albums is open to the viewer,
and loads in neither case once both are closed. A branch whose page is closed is skipped before its query runs.
When no branch is open, the route answers 404 like a hidden object, with no visibility queries.

Admins keep their bypass. This matches `assertEditor`, which skips the page check for admins, and it
keeps the admin console, unsorted photos and admin previews working when a page is off. See open question 1.

Performance: page overrides are read through one shared TTL cache (5 s, per baby, shared by all users),
in a new server-only module. A grid of 50 thumbnails costs at most one `page_settings` query per baby
every 5 s, and usually none. The page check is pure in-memory work on `viewer.level` and the cached
overrides. Closed pages remove queries instead of adding them.

Alternative rejected: calling `hasPageAccess` from the route. It builds the whole translated page list on
every image request, and it lives in a `'use server'` file.
Using `assertPageAccessForUser` was also rejected: it runs an uncached query per call, which is up to 2 extra
queries on every media request.

## Data and migrations
- None. No `database.types.ts` regeneration.

## Access and security
- `/api/storage/[babyId]/[...path]`:
  - unchanged: session (`getAuthUser`), membership (`getFeedViewer` -> `getUserAccess`), path safety, and item/circle visibility.
  - new: for non-admins, the page that grants access must pass `canAccessPage` for the viewer's level and the baby's override.
    Hidden, missing and page-closed objects all return the same 404, so page state can't be probed per object.
- The overrides cache is keyed by `babyId` alone. Only read it after membership of that baby has been checked
  (`getFeedViewer` returned non-null), the same rule `getPageSettings` follows today.
- Fail closed: if the overrides query fails, `getPageOverrides` throws `AccessCheckError`, the TTL cache evicts the
  rejected promise, and the route returns `503` with `Retry-After: 5`. It does not fall back to registry defaults,
  which would open `feed`. `getPageSettings` keeps its current fallback (catch -> `[]`), so page rendering does not change.
- Staleness: after an admin toggles a page, the proxy follows within about 5 s (overrides TTL), plus the
  `getUserAccess` TTL (5 s) for role changes. Browser copies revalidate on every use (`no-cache`), so a cached image is not
  served after that window.
- No new service-role use. Storage reads keep using `fetchStorageObject` after the check passes.

## Steps
1. **refactor(page-settings): share the page overrides cache.** Files: new `src/utils/page-overrides.ts`, and
   `src/utils/actions/page_settings.ts`.
   - Move `fetchPageOverrides` and the `createTtlCache(5_000)` instance into the new `import 'server-only'` module
     (not `'use server'`), with a header comment: callers must have checked membership of `babyId`.
   - It exports `getPageOverrides(babyId): Promise<Map<PageId, PageOverride>>` and throws `AccessCheckError`
     (from `member-access.ts`) after logging, instead of returning `[]`.
   - `getPageSettings` calls it and catches the error into an empty map, which keeps today's behavior.
   - No behavior change. Typecheck and lint, then commit.
2. **feat(storage): expose the viewer's access level.** File: `src/utils/feed-access.ts`. Add `level: Enums<'role'>`
   to `FeedViewer` and set it in `getFeedViewer`. Existing callers are unaffected. This can be folded into step 3 if
   preferred.
3. **fix(storage): enforce page access in the media proxy.** Files: `src/utils/feed-access.ts` and
   `src/app/api/storage/[babyId]/[...path]/route.ts`.
   - Add a small pure helper next to `canViewStorageObject`:
     `viewerCanOpenPage(viewer, overrides, pageId)`. It finds the `PAGE_REGISTRY` entry, then calls
     `canAccessPage(entry, overrides.get(pageId), viewer.level)`.
   - In `canViewStorageObject`, after the admin early return, call `const overrides = await getPageOverrides(babyId)` once.
     Then gate each branch as in the Approach table:
     - `kind === 'posts' | 'stories'` only when `feed` is open.
     - `kind === 'anecdotes'` only when `anecdotes` is open.
     - the `canSeeAlbumPhotoPath` fallback only when `albums` is open.
     - otherwise `return false`.
   - Update the function's comment to say page access is part of the rule.
   - Route: catch `AccessCheckError` around `canViewStorageObject` and return `503` with `Retry-After: 5`.
     Log `warn` with a `reason` field ('page closed' is not distinguishable inside the boolean, so a single
     "not visible" log is fine; do not log override contents).
4. **docs: page access in the media proxy.** Files: `docs/architecture/Storage and media.md` (Read section: the page rule and
   the path-to-page table), `docs/features/Page settings.md` (enforcement also covers media URLs, within about 5 s), and
   `docs/architecture/Authorization.md` (one line next to `canViewStorageObject`). Commit, then a CHANGELOG commit after each
   commit as usual.
5. After verification: add `## Status: implemented` and move this file to `.claude/plans/done/`. Tell the `rls.md` owner that
   the `/api/storage` app check now also includes page access (their "Storage" section lists it as "session + getUserAccess").
   Do not edit their file.

## Translations
- None. The route's JSON errors are fixed strings, like today.

## Design
No UI change.

## Risks and open questions
1. **Admins when a page is off.** The plan keeps admins able to load every object in their baby, as today. That keeps the admin
   console and unsorted photos working. The alternative is to block admins too, which would match `canAccessPage`, since an admin
   can't open a disabled page either. Keep the bypass?
2. **Share links.** Turning Albums off does not suspend existing album share links (`/api/share`). Should it? If yes, it is a
   small change in `src/utils/album-share.ts` (check the `albums` override on the service role). Default: no, because admins
   revoke links explicitly.
3. **Feed included.** The same gap exists for `posts/` and `stories/` when the Feed page is turned off. The plan fixes it too, since
   it is the same table. Say if you want this limited to Albums and Anecdotes.
- Risk: legacy objects with no matching row already 404 for non-admins (security-hardening M1). This plan does not change that.
- Risk: someone who can see a post but has Albums closed now loses a mirrored album copy only through the album route. The same
  `posts/...` URL still loads through the feed branch. This is intended.

## How to verify
1. `pnpm typecheck` and `pnpm lint` pass.
2. As a viewer, with Albums and Anecdotes enabled, open an album photo, an album video (Range playback on iOS Safari), an anecdote
   photo, a post photo and a story. Everything loads. Copy each media URL (`/api/storage/<babyId>/...`).
3. As admin, turn **Albums** off. After about 5 s, as the viewer, refresh the copied URLs:
   - `albums/...` and `photos/...` return 404.
   - a post photo that is also in an album still loads, through the feed.
   - anecdote and story media still load.
4. Turn Albums back on with required role `admin`. A viewer gets 404; a contributor also gets 404; the admin gets 200.
5. Turn **Anecdotes** off. `anecdotes/...` returns 404 for the viewer. On this day and recaps already hide anecdotes, so no broken
   images appear in the feed.
6. Admin with both pages off: every URL still loads (bypass).
7. A user who is not a member of the baby: 403 as before. Logged out: 401.
8. Share link (`/share/<token>`) for an album with Albums turned off still loads, per open question 2.
9. Performance: open an album grid with about 50 thumbnails and check the logs. There is at most one `page_settings` fetch per 5 s per
   baby, and the "Storage object fetched" `durationMs` does not regress.
10. Fail closed: with the `page_settings` table temporarily unreachable (or the query forced to error in dev), a viewer gets 503 and
    no media.
