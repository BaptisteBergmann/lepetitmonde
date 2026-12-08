# Replace `select('*')` where it ships unneeded data (#16, remaining part)

Status: draft
Approved by:

## Goal
Finish #16. The image lazy-loading part shipped already. What's left are `select('*')` and `(*)` embeds that send columns nobody reads, either to the browser or through heavy feed queries. This plan narrows the ones that matter, in small batches, and explicitly leaves alone the ones where `*` is the right contract.

## Out of scope
- A blanket rewrite of all ~60 sites. Most return `Tables<'x'>` rows that edit forms and core functions take whole. Narrowing them changes types across many files for almost no gain.
- A lint rule that forbids `select('*')`. That would be a new guard for a ~20-user app. Revisit if `*` keeps coming back.
- Image lazy-loading (done).

## Current state
Inventory at HEAD (`grep -rnE "select\(\s*['\"\`][^'\"\`]*\*" src`): **61 matches in 26 files**. Two of them are `count: 'exact', head: true` (`users.ts:140`, `post_stats.ts:28`), which return no rows, so 59 actually return data.

Sensitive-column check:
- `users` has only `id, first_name, last_name, created_at` (`database.types.ts`; no migration has added columns since the baseline). **`users (*)` leaks nothing sensitive.** It does send every family member's account `created_at` to the browser, which no UI needs.
- `post_comments.*` includes `circle_ids`. The client never reads it (`comment_list.tsx` uses only `id, body, created_at, user_id, post_id, users, nickname, reactions`). The server needs it only for the visibility filter. Sending it shows each viewer the circle IDs (UUIDs, not names) a comment was scoped to. That's minor, but unneeded.
- `guess_questions.*` (`guesses_questions.ts:36, :364, :397`) includes `correct_answer`, and members get it. **Checked: not a leak.** `resolveQuestion` (`:463-497`) sets `correct_answer` and `resolved_at` together, `unresolveQuestion` clears both, and members are shown the answer only once a question is resolved (`question_wrapper.tsx:143`). Leave it.
- `oauth_clients.*` (`client_secret_hash`) and `oauth_grants.*` (token hashes) in `src/utils/oauth/*.ts`: `server-only` modules on the admin client that need the hashes. Leave them.
- `src/utils/export/collect.ts` (5 sites): a full data export, so `*` is intentional. Leave it.

Classification of all sites:

| Batch | Sites | Why |
|---|---|---|
| **A: user embeds** | `comments.ts:131`, `feed-loaders.ts:61`, `care-core.ts:123`, `health-core.ts:114` | `users (*)` only feeds `getDisplayName`, which takes `Pick<…,'first_name'\|'last_name'>` (`src/utils/users.ts:3`). The comment ones run for every feed page. |
| **B: feed photo embeds** | `posts.ts:424, :462, :483` (`post_photos (*)`) | The heaviest feed query. The client uses `id, storage_path, thumbnail_path, mime_type, position` plus the computed `url`/`thumbnailUrl`. `post_id` and `created_at` are unused. `recaps-content.ts:174` already selects exactly this column list. |
| C: optional | `stories.ts:379`, `story_highlights.ts:46` (`stories (*)`), `albums.ts:577` (`album_photos (*)`), `events-core.ts:79`, `anecdotes-core.ts:88` | Client-bound, but the parent rows are small and the types (`Tables<'stories'>`, `AlbumPhotoWithUrl`, …) are used widely. Do these only if A and B go smoothly. |
| Leave | `care-core.ts:152, 240-251` (care events typed `Tables<'care_events'>`/`CareEvent`, all columns used by the tracker and edit forms), `health-core.ts:151, :168`, `todo-core.ts` ×4, `inventory-core.ts` ×3, `recaps.ts` ×3, `recaps-core.ts:168`, `circles.ts` ×3, `guesses_questions.ts` ×5, `guesses.ts:81` (admin only), `notifications.ts:249` (own rows), `page_settings.ts:39`, `bug_reports.ts:100`, `baby.ts` ×2, `users.ts:29, :54` (own `baby_access` row), `albums.ts:487, :546`, `oauth/*` ×3, `export/collect.ts` ×5, the two `head: true` counts | Each returns rows whose whole `Tables<>` type is the contract with forms or callers, is server-only, or is the caller's own data. |

## Approach
Two required commits (A, B), one optional (C). Each narrows the select strings and then follows `pnpm typecheck` to fix the types that relied on the full row. No behaviour change, no migration.

## Data and migrations
- None.
- `database.types.ts` does not need regenerating.

## Access and security
- No new route, action or query. Every touched function keeps its existing checks (`getAuthUser`, `getUserAccess`/`findVisiblePost`, `assertTrackerAccessForUser`, `assertHealthAccess…`).
- Batches A and B only reduce what reaches the browser.

## Steps
1. **`perf(comments): select only display-name columns for user embeds`**. Files: `src/utils/actions/comments.ts`, `src/utils/feed-loaders.ts`, `src/utils/care-core.ts`, `src/utils/health-core.ts`.
   - `users (*)` → `users (first_name, last_name)` at `comments.ts:131`, `feed-loaders.ts:61`, `care-core.ts:123`, `health-core.ts:114`.
   - In `care-core.ts:128` and `health-core.ts:119`, change the local `Member` type from `Tables<'users'>` to `Pick<Tables<'users'>, 'first_name' | 'last_name'>`.
   - Comments, both sites: also replace the parent `*` with `id, post_id, user_id, body, created_at, circle_ids`. Then drop `circle_ids` from the returned objects after the visibility filter, for example by destructuring `{ circle_ids: _circleIds, ...comment }` in the `.map` / `push`. *Only if Baptiste agrees (see Decisions)*; otherwise keep the parent `*` and change only the embed.
   - `Comment` is `ReturnType`-derived (`comments.ts:151`), so typecheck will show any client code that read a dropped field. Expect none, based on the `comment_list.tsx` audit above. Also check optimistic or realtime code that builds `Comment` objects by hand (grep `nickname:` in `src/app/baby/[babyId]/feed/_components/`).
   - `pnpm typecheck && pnpm lint`.
2. **`perf(feed): select only rendered post photo columns`**. Files: `src/utils/actions/posts.ts`. Do this *after* `feed-visibility-in-sql.md`, which rewrites the same select strings.
   - `post_photos (*)` → `post_photos (id, storage_path, thumbnail_path, mime_type, position)` in every posts select (the helper from that plan plus `getPostById`).
   - `posts.ts:29`: `PostPhotoWithUrl = Pick<Tables<'post_photos'>, 'id' | 'storage_path' | 'thumbnail_path' | 'mime_type' | 'position'> & { url; thumbnailUrl }`. `toPostWithDetails` (`:346`): the same `Pick` for `post_photos`.
   - Fix whatever typecheck flags in feed components, the lightbox and the "add to album" flow. If a consumer genuinely needs `post_id`, add it back to the column list rather than working around it.
   - `pnpm typecheck && pnpm lint`.
3. *(Optional)* **`perf(stories): narrow story and album photo selects`**. Files: `stories.ts:379`, `story_highlights.ts:46`, `albums.ts:577`, `events-core.ts:79`, `anecdotes-core.ts:88`. Same method. Skip any site where typecheck fallout goes beyond the file and its direct view component.
4. **`docs: close out select('*') cleanup`**. Update `#16` with a comment listing what was narrowed and the "Leave" rationale above, then close it. No `docs/` page describes column selection, so no doc edit is needed.

## Translations
- None.

## Design
No UI change.

## Risks and open questions
- **Silent `undefined` at runtime.** Code that reads a dropped column through an `any`/`unknown` cast would compile and then misbehave. The `toPostWithDetails` signature uses `[key: string]: unknown`, so look for spreads or casts. Mitigation: the manual checks below.
- **Ordering with `feed-visibility-in-sql.md`.** Both edit `posts.ts` selects. Do that plan first, or rebase step 2 onto it.

## Decisions needed from Baptiste
1. **Strip `circle_ids` from comments sent to the browser (step 1)?** It's harmless today (UUIDs, never shown), and removing it changes the `Comment` type. Recommendation: yes. It's the one real "unneeded data to the client" case found.
2. **Do the optional batch C, or close #16 after A and B?** Recommendation: close after A and B.

## How to verify
1. `pnpm typecheck && pnpm lint` pass after each commit.
2. Feed as admin and as a circle-only member: post photos and videos render, the lightbox opens, the video thumbnail shows, and "add to album" from a post works.
3. Comments: names and nicknames display, a new comment appears immediately (optimistic or realtime), delete and reactions work. In the RSC/network payload, a comment object has no `circle_ids` (if decision 1 is yes) and `users` contains only `first_name`/`last_name`.
4. Tracker `/baby/<id>/tracker` and health `/baby/<id>/health`: the "by <name>" creator labels are unchanged.
5. **User without access:** a member outside a post's circles still doesn't get that post or its comments. A comment scoped to another circle is still hidden from a member who doesn't share it. This is unchanged and confirms the filter still has `circle_ids` on the server.
