# Feed and anecdotes: filter circle visibility in SQL before the limit (#9)

## Status: implemented

Shipped in `0f47185` (posts: `selectPosts` helper, inner-join visibility for `getPosts`/`getPostsForRange`), `14eba3a` (anecdotes core, shared with MCP; tool description updated) and `891a92d` (docs). JS filter kept as a second check. Deviations: `selectPosts` takes the server client type; `eslint-disable` on the two lines dropping the `visible` alias.

Approved by: Baptiste ("work until you really need me", 2026-12-08)

## Goal
`getPosts` and `listAnecdotesPageCore` apply `.limit(n)` in SQL and then drop the rows the viewer can't see in JS. When a non-admin's page contains hidden rows, it comes back short. The views then set `hasMore = false` and the viewer can never load older posts or anecdotes. This plan moves the circle filter into the query for non-admins, so a page has `n` visible rows whenever `n` exist.

## Out of scope
- `stories.ts`, `story_highlights.ts`, `albums.ts`, `getPostById`. They have no limit, or they fetch a single row, so a JS filter can't cut a page short.
- `on_this_day.ts:143-168`. Its `ROW_LIMIT` is a safety cap, not pagination.
- Narrowing `post_photos (*)`. That belongs to `select-star-cleanup.md` (batch B). Land this plan first, because both touch the same select strings.
- Changing the `hasMore = next.length === pageSize` heuristic. Once pages are full it is correct again. The one remaining false positive is when exactly `pageSize` rows are left: the next click returns `[]` and hides the button. That happens today too.

## Current state
- `src/utils/actions/posts.ts:408-450` `getPosts`: selects `'*, posts_circles (circle_id), post_photos (*)'`, orders by `taken_at`/`created_at`, `.limit(safeLimit)` at 428, then runs the JS filter at 442-444.
- `src/app/baby/[babyId]/feed/page.tsx:92` sets `initialHasMore = posts.length === PAGE_SIZE`. `feed_view.tsx:99` sets `setHasMore(next.length === pageSize)`.
- `src/utils/actions/posts.ts:477-498` `getPostsForRange` (used by the calendar, `calendar/page.tsx:48`) uses the same select with no limit and the same JS filter at 490-492. There is no pagination bug here, but it can share the helper.
- `src/utils/actions/posts.ts:500-523` `getPostActivityBeyond` is the pattern to copy. For non-admins it uses `select('id, visible:posts_circles!inner(circle_id)').in('visible.circle_id', circleIds)`, and it returns early when a non-admin has no circles (506).
- `src/utils/anecdotes-core.ts:66-117` `listAnecdotesPageCore`:
  - selects `'*, anecdotes_circles (circle_id)'` with `.limit(limit)` at 92;
  - builds `nextCursor` from the last *raw* row at 104-105;
  - runs the JS filter at 112. Non-admin circles come from `getViewerCircleIds` (member-access.ts:110), which includes ancestors and is the same rule as `getUserCircleIds`.
- Callers of `listAnecdotesPageCore`:
  - web: `src/utils/actions/anecdotes.ts:179-198` `getAnecdotes`, through `listAnecdotesCore`, with the cookie client. `anecdotes_view.tsx:39` and `:50` derive `hasMore` from `length === pageSize`.
  - MCP: `src/app/api/mcp/tools/anecdotes.ts:41-59` with the service-role client. Its tool description (`:23-24`) tells agents that pages can be short while `nextCursor` is set.
- The `posts_circles` and `anecdotes_circles` embeds must keep returning *all* circles of the row. The UI and the MCP output (`circleIds`) show them, and admins' edit modals need them. That's why the filter uses a second, aliased `!inner` embed.

## Approach
For non-admins, add the aliased inner embed and the `.in()` filter, exactly as `getPostActivityBeyond` does. Admins keep today's query. A non-admin with no effective circles returns an empty page without querying. The existing JS filter stays as a cheap second check: after the change it should never drop anything. Strip the `visible` alias from rows before they're returned, so it never reaches the client or MCP output.

A `posts_circles!inner` embed filtered on several circle IDs returns each parent row once (PostgREST filters parents, it doesn't join-multiply them), so a post shared with two of the viewer's circles is neither duplicated nor counted twice against the limit.

Rejected alternative: deriving `hasMore` from the raw row count, the issue's second option. It fixes `hasMore`, but non-admins still get short or even empty pages and keep fetching hidden posts with their photos.

## Data and migrations
- None. The existing PK `posts_circles (post_id, circle_id)` serves the join. `anecdotes_circles` is a similar join table.
- `database.types.ts` does not need regenerating.

## Access and security
- No new route or action. Access checks are unchanged: `withVisibility` in posts.ts (`getAuthUser` + `getUserAccess` + `getUserCircleIds`), and `assertPageAccessForUser`/`getMemberAccess` + `getViewerCircleIds` in anecdotes-core.
- This change **tightens** what is fetched: hidden posts and anecdotes, with their photos, no longer leave the database for non-admins.
- The MCP path uses the service-role client, which bypasses RLS. Visibility there has always been enforced only by this code, and it still is, now in SQL plus JS.
- The no-circle rule is unchanged: a post or anecdote with no circle never matches the inner join, so only admins see it.

## Steps
1. **`fix(feed): filter post visibility in SQL before the page limit`**. Files: `src/utils/actions/posts.ts`.
   - Add a small private helper next to `withVisibility` (around line 341), for example `selectPosts(supabase, isAdmin, circleIds)`. It returns
     - for admins: `supabase.from('posts').select('*, posts_circles (circle_id), post_photos (*)')`;
     - for others: `supabase.from('posts').select('*, posts_circles (circle_id), post_photos (*), visible:posts_circles!inner(circle_id)').in('visible.circle_id', circleIds)`.
     Use literal select strings in both branches so the supabase-js select parser keeps the row types; a template string would lose them. Give it a two-line comment that points to `getPostActivityBeyond`.
   - `getPosts` (408-450): compute `const circleIds = [...userCircleIds]`. If `!isAdmin && circleIds.length === 0`, return `[]`, as at 506. Build the query from the helper, then chain `.eq('baby_id')`, both `.order`s and `.limit`. Leave the cursor `.or()` unchanged. Keep the JS filter (442-444).
   - `getPostsForRange` (477-498): use the same helper and the same early return. Keep the JS filter.
   - `toPostWithDetails` (343-370): destructure the alias away as well: `const { posts_circles, post_photos, visible: _visible, ...post } = row`. This pattern already appears in `care-analytics-chart.ts:325`. Without it, `visible` would end up in every `PostWithDetails` sent to the client.
   - Optional: `getPostActivityBeyond` could reuse the helper, but it selects only `id`. Leave it alone.
   - `pnpm typecheck && pnpm lint`. If TypeScript rejects chaining on the union of the two builder types, follow how `getPostActivityBeyond` (512-516) assigns the union and then chains.
2. **`fix(anecdotes): filter visibility in SQL before the page limit`**. Files: `src/utils/anecdotes-core.ts`, `src/app/api/mcp/tools/anecdotes.ts`.
   - In `listAnecdotesPageCore` (83-116): if `!isAdmin && userCircleIds.size === 0`, return `{ items: [], nextCursor: null }`. For non-admins, use the select `'*, anecdotes_circles (circle_id), visible:anecdotes_circles!inner(circle_id)'` plus `.in('visible.circle_id', [...userCircleIds])`. Admins keep the current select.
   - In the `.map` (107-111), destructure `visible` out together with `anecdotes_circles`, so it never reaches `AnecdoteRow` or the MCP output.
   - Keep `nextCursor` based on the last raw row (104-105). It is now also the last visible row. Update the comment at 63-65, which says the filter runs after the limit.
   - Keep the JS filter at 112.
   - MCP tool description (`tools/anecdotes.ts:23-24`): drop the sentence saying a page can hold fewer than `limit` items while `nextCursor` is set, or reword it to "keep paging until nextCursor is null". Keep the instruction to page until `null`.
   - `pnpm typecheck && pnpm lint`.
3. **`docs(feed): note SQL-side visibility for paginated lists`**. Files: `docs/features/Feed.md`, `docs/features/Anecdotes.md`. Add one sentence to each: for non-admins, circle visibility is applied in the query, so each page is full.

## Translations
- None.

## Design
No UI change.

## Risks and open questions
- **Union builder typing (low).** It already compiles in `getPostActivityBeyond`, but that has a smaller select. If the `post_photos (*)` select makes the union types incompatible, the builder can type the helper's return as the admin branch's type and cast the non-admin one. The `visible` field is extra and is removed anyway.
- **Ordering with an inner embed.** The `.order()`/`.limit()` calls apply to `posts`. The embed only filters, so the order and the cursor semantics don't change.
- **MCP clients** that relied on "short page but cursor set" still work, because they page until `null`.

## Decisions needed from Baptiste
- None.

## How to verify
Setup: a baby with circles A and B, and a member M who is only in A. Create about 25 posts with mixed visibility, for example every third one shared with B only, plus a few admin-only (no circle). Do the same for about 45 anecdotes (page size 20).
1. `pnpm typecheck && pnpm lint` pass.
2. As M, open `/baby/<id>/feed`. The first page shows 10 posts, all shared with A (or an ancestor of A). "Load more" keeps appearing and loading until M has seen every A-visible post, then disappears. No visible post is skipped: compare against an admin view filtered by eye.
3. Before the fix, the same setup stops early. This confirms the test actually covers the bug.
4. As admin, the feed shows every post, including admin-only ones, and pagination is unchanged.
5. Same checks on `/baby/<id>/anecdotes` as M and as admin (pages of 20).
6. The post card edit modal (as admin) still shows all of a post's circles, not only the viewer's. As M, the visibility badge, if any, still lists all circles.
7. In the browser network tab or the RSC payload, no post or anecdote object carries a `visible` key.
8. Calendar `/baby/<id>/calendar` as M shows the same posts as before.
9. MCP: `list_anecdotes` with `limit: 5` as a member token with circle A returns 5 items per page and `nextCursor: null` at the end. `circleIds` lists all circles of each anecdote.
10. **User without access:** a signed-in user who is in no circle of the baby (a pending member) sees `PendingCircleAccessNotice` on the feed. Calling `getPosts`/`getAnecdotes` directly returns `[]`. A non-member gets `[]`, unchanged.
