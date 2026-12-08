# Albums grid: load covers and counts in one query (#10)

## Status: implemented

Shipped in `7f1109f`: `getAlbums` loads covers (`cover:album_photos(...)` with per-embed `order`/`limit(1)`) and counts (`photo_count:album_photos(count)`) in the list query; `getAlbumCover` removed. Docs step folded into the same commit. No migration.

Approved by: Baptiste ("work until you really need me", 2026-12-08)

## Goal
`getAlbums` runs 1 query for the album list plus 1 query (`count: 'exact'` + `limit(1)`) for each visible album. With 30 albums, that is 31 queries on every visit to the albums page and the admin page. This plan loads the cover and the photo count for every album in the album-list query itself.

## Out of scope
- `getAllAlbumPhotos` (albums.ts:540-569). It still loads every photo row on the albums page. See the risk about `max_rows` below.
- Pagination of the albums grid.
- Denormalised `cover_path` / `photo_count` columns on `albums`. They would need triggers to stay in sync for a gain this app doesn't need.
- Moving album visibility into SQL (as #9 does for posts). The album list has no limit, so the JS filter can't drop rows that should be shown.

## Current state
- `src/utils/actions/albums.ts:458-479` `getAlbumCover()` runs one `album_photos` query per album: `select('storage_path, thumbnail_path', { count: 'exact' }).eq('album_id', …).order('position').limit(1)`.
- `src/utils/actions/albums.ts:481-511` `getAlbums()`:
  1. selects `'*, albums_circles (circle_id)'` for the baby;
  2. filters visibility in JS. Admins see every album. Other members see an album if one of its `albums_circles` is in `userCircleIds`, which comes from `getUserCircleIds` and includes ancestor circles;
  3. calls `getAlbumCover` for each visible album through `Promise.all` (496-506).
- Callers: `src/app/baby/[babyId]/albums/page.tsx:54` and `src/app/baby/[babyId]/admin/page.tsx:41` (admin only). The UI reads `coverUrl` and `photoCount` (`albums_view.tsx:168-183`, `admin/_components/display_circle_access.tsx:74`).
- Circle visibility for covers: photos have no circles of their own. An `album_photos` row is visible exactly when its album is (`getAlbum` at 571-588 returns every photo of a visible album). So "which photos count toward the cover and count" means "all photos of the album, ordered by `position`". No per-photo filter is needed, and the new query keeps that rule unchanged.
- An embedded `(count)` already runs in production in `src/utils/actions/shares.ts:126` (`album_share_photos (count)`), so this PostgREST deployment supports it.

## Approach
Use one batched PostgREST query instead of an RPC. Extend the `getAlbums` select with two aliased embeds of `album_photos`:

```ts
.select('*, albums_circles (circle_id), photo_count:album_photos(count), cover:album_photos(storage_path, thumbnail_path)')
.eq('baby_id', babyId)
.order('created_at', { ascending: false })
.order('position', { referencedTable: 'cover', ascending: true })
.limit(1, { referencedTable: 'cover' })
```

PostgREST applies `cover.order` / `cover.limit` to each album separately, as a lateral subquery. So each album returns at most one cover row and a `[{ count }]` aggregate. Then delete `getAlbumCover`.

Rejected alternatives:
- **RPC `get_album_covers(baby_id, album_ids[])`.** It works, but it needs a migration, grants and a types regen for something PostgREST already does. Keep it as the fallback if the embedded `order`/`limit` misbehaves on this PostgREST version (see Risks).
- **One `.in('album_id', ids)` query over `album_photos`, grouped in JS.** It returns one row per photo, so it grows with the total photo count and is silently cut off at PostgREST `max_rows` (1000 in `supabase/config.toml:18`). That would give wrong counts once the library is large.

## Data and migrations
- None.
- `database.types.ts` does not need regenerating.

## Access and security
- No new route or action. `getAlbums` keeps the same `withVisibility(babyId)` check (`getAuthUser` + `getUserAccess` + `getUserCircleIds`) and the same JS visibility filter.
- Covers of hidden albums are now fetched in the same query and dropped by the JS filter, together with their album row. They never leave the server. This is the same exposure as today's `select('*')` on hidden album rows.
- No service-role use.

## Steps
1. **`perf(albums): load album covers and counts in the list query`**. Files: `src/utils/actions/albums.ts`.
   - Delete `getAlbumCover` (lines 458-479, including its comment block). Replace that comment with one line explaining the per-album `cover` limit.
   - In `getAlbums` (481-511), switch to the select/order/limit above, and remove the `Promise.all`. Map each visible row:
     `const { albums_circles, photo_count, cover, ...album } = row`.
     Set `photoCount = photo_count[0]?.count ?? 0` and `coverUrl = cover[0] ? toStorageUrl(babyId, cover[0].thumbnail_path ?? cover[0].storage_path) : null`.
     Leave `photo_count` and `cover` out of the returned object, so the `AlbumSummary` shape stays exactly the same.
   - The function becomes synchronous after the query: no `await` per album.
   - `pnpm typecheck && pnpm lint`.
2. **`docs(albums): note single-query album covers`**. Files: `docs/features/Albums.md`. Add one sentence saying the grid loads covers and counts in the album-list query.

## Translations
- None.

## Design
No UI change.

## Risks and open questions
- **Embedded `order`/`limit` support.** `referencedTable` limits are not used anywhere in the codebase yet, while embedded `(count)` is. If the deployed PostgREST ignores `cover.limit`, every photo row comes back in `cover`. The result is still correct (take `[0]` after ordering) but heavier. The builder should check on the real stack that `cover` has at most one element (step in "How to verify"). If it has more, fall back to the RPC alternative.
- **Pre-existing, not fixed here.** `getAllAlbumPhotos` (albums.ts:546) has no `limit` and is subject to PostgREST `max_rows`. Once a baby has more than about 1000 album photos, the "all photos" grid would silently stop at 1000. Worth its own issue.
- **Index.** There is no index on `album_photos(album_id, position)`. With today's data size this doesn't matter. Add one only if the query shows up as slow.

## Decisions needed from Baptiste
- None. (Using a batched query instead of an RPC is the default here. Say so if you'd rather have the RPC with a migration.)

## How to verify
1. `pnpm typecheck && pnpm lint` pass.
2. As an admin, open `/baby/<id>/albums`. Every album shows the same cover and photo count as before the change. Compare with production `:latest` or a screenshot taken beforehand.
3. Add a photo to an album and reorder it to position 0. The grid cover changes to it and the count goes up by 1.
4. An empty album shows the placeholder cover and "0 photos".
5. With `LOG_LEVEL=debug` (or by watching Supabase/Kong logs), one albums page load issues a single `albums` request, not one `album_photos` request per album. Check that each `cover` array has at most 1 element, for example with a temporary `contextLogger.debug` that is removed before commit.
6. **User without access:** a member who belongs only to circle A sees only the albums shared with A (or with an ancestor of A), with correct covers. A signed-in user who is not a member of the baby gets an empty grid, unchanged.
7. The admin page `/baby/<id>/admin` circle-access section still shows album covers.
