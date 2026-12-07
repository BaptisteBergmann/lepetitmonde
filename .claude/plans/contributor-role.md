# Contributor role

Status: implemented on dev, manual role matrix pending (step 13). Migrations written, not applied.

Deviations from this plan:
- Migrations are `20261206170000_role_add_contributor.sql` and `20261206170100_contributor_access.sql` (not 12000x).
- Doc is `docs/features/Contributor role.md` (not `Roles.md`). The RLS hand-off note lives there; the vault `Decisions.md` was not edited.
- Server error keys are under `serverErrors`, and contributor hints on the real form namespaces. `feed.contributorNoCircle` and `admin.invitations.seatFullHint` were dropped (a member in no circle already gets the pending-access notice; the seat error shows its own message).
- Anecdotes and calendar events are contributor-editable (own only), per the 2026-12-06 decisions.
- Tracker own-only applies to contributors only; viewers' tracker rights are unchanged.
- Contributor writes also require access to the page (feed, calendar, anecdotes), checked server-side.
Approved by:

## Decisions (2026-12-06, approved by Baptiste)

- Contributors cannot create share links and cannot get API tokens / MCP in v1.
- Invite redeemed while seats are full: the person joins as viewer.
- Seats (admin + contributor) are counted per owner, across all their babies (matches billing: limits evaluated against `babies.owner_id`). Until `owner_id` exists, count per baby behind the same helper.
- Contributors can create and edit anecdotes and calendar events (own items only for edit/delete).
- Planner defaults kept for the rest (posts/stories must target at least one of the contributor's circles; viewers' tracker rights unchanged).
- Design follow-ups: anecdotes and calendar events are contributor-editable (create; edit/delete own only) — this overrides the plan body where it lists them admin-only; UI follows the posts pattern (no edit/delete controls on others' items). Invitees who join as viewer because seats were full see the `join.joinedAsViewer` message. New primitives `radio-group.tsx` and `switch.tsx` are approved.


## Goal
Add a third member role, `contributor`, between `viewer` and `admin`. A contributor (a nanny, a
grandparent who logs feeds) can post to the feed, post stories, upload media, and log tracker and
health entries. They can edit and delete only their own content. They do not get the admin powers:
members, roles, circles, page settings, share links, invites, broadcasts, and other people's
content. This prepares the SaaS seat limits (Free 2, Pro 6, Family unlimited admin + contributor
seats). Without this role, everyone who logs feeds would need a full admin seat.

## Out of scope
- Billing, Stripe and the real `plan-limits.ts` (`saas-polish.md` #6). This plan only adds the seat
  count and one check function, and every grant goes through that check. The check always allows
  until billing exists.
- Contributor rights on albums, anecdotes, calendar events, guess admin, inventory and to-do. These
  stay admin-only (see the call-site table). Opening any of them is a follow-up.
- API tokens / MCP OAuth for contributors. Tokens stay admin-only (decision below).
- "Who viewed" lists and post stats for contributors on their own posts. These stay admin-only.
- Inviting someone directly as admin. Admin is still granted by promotion on the members list.
- The RLS rollout in `rls.md` (on hold, owned by someone else). This plan changes only the
  policies that already exist (health) and adds one helper for that owner to reuse.
- Notifying the user when their role changes.

## Current state
- **Enum**: `public.role` = `('admin', 'viewer')` (`supabase/migrations/20260721132707_baseline.sql:26`).
  It is used by `baby_access.access_level` (default `viewer`) and `page_settings.required_role`
  (default `viewer`). The generated types are `Enums<'role'>` = `"admin" | "viewer"`.
- **Admin gate**: `assertIsAdmin` / `assertIsAdminForUser` (`src/utils/actions/access.ts`), plus
  `assertAdmin` (`src/utils/feed-access.ts:56`), which returns a `FeedViewer` with `isAdmin`. About 90
  call sites (table below).
- **Page rule**: `canAccessPage` (`src/utils/member-access.ts`) allows a member when
  `level === 'admin' || level === role`. This is an **exact match**, so a third level would be
  locked out of every `viewer` page. It must become a rank comparison.
  `PAGE_REGISTRY` (`src/utils/page_registry.ts`): tracker, health, inventory, todo and admin
  default to `admin`, all other pages to `viewer`.
- **Tracker**: `care_events` RLS is member-level (`20261023100000_create_care_events.sql`). The
  admin default is enforced only by the page rule (`assertTrackerAccessForUser`,
  `src/utils/care-core.ts:79`). Any member who passes the page rule can update or delete **any**
  entry.
- **Health**: `assertHealthAccessForUser` (`src/utils/health-core.ts:63`) requires `admin` for writes.
  RLS on `baby_health_profiles`, `growth_measurements` and `vaccinations` uses `is_baby_admin` for
  insert/update/delete (`20261031100000_create_health.sql`). These tables have had RLS since they were
  created, so changing their policies is ours, not part of the `rls.md` rollout.
- **SQL helpers**: `is_baby_member`, `is_baby_admin`, `is_circle_visible` (admin OR circle) in
  `20260727013047_baby_access_helper_functions.sql`. `is_baby_admin` is also used by the
  share-link, health and to-do policies, and by `is_circle_visible` (redefined in
  `20261117120000_circle_hierarchy.sql`).
- **Invites**: `invitations` has no role column. `grantViewerAccess` (`src/utils/invitations.ts:86`)
  always inserts `viewer`, and is called from `signup.ts:68` and `join-baby.ts:48`. `sendInvite`,
  `generateShortLivedLink`, `getInvitations` and `revokeInvitation` (`src/utils/actions/invite.ts`)
  are admin-only.
- **Role change**: `updateUserAccessLevel` (`src/utils/actions/users.ts:115`) is admin-only and has a
  last-admin guard. The UI is the `Select` in `admin/_components/display_users.tsx:172`, with labels
  from `ACCESS_LEVEL_LABELS` (`admin.users.accessAdmin` / `accessViewer`).
- **Tokens**: `createApiToken` (`src/utils/actions/api_tokens.ts:58`) and OAuth eligibility
  (`src/utils/oauth/eligibility.ts`) require admin of at least one baby. The DB trigger
  `revoke_api_tokens_on_admin_loss` revokes tokens and OAuth grants when `OLD.access_level = 'admin'`
  changes or is deleted. MCP tools call the same `*-core.ts` functions, using the service-role
  client and a user id from the token.
- **Notifications**: `ADMIN_ONLY_TYPES = ['new_member']` (`src/utils/notification-types.ts`). New
  comments notify `getBabyAdminIds` only (`src/utils/actions/comments.ts:38`), so the author of a post
  is never told unless they are an admin.
- **Feed visibility**: admins see everything. Everyone else sees an item only when one of its circles
  is among their effective circles (direct circles + ancestors). An item with no circle is
  admin-only.
- **Tests**: there is no test runner (`package.json` has only `typecheck`/`lint`). Verification is
  typecheck, lint and the manual matrix below.
- **Drift**: CLAUDE.md says actions live in `app/actions/`. They live in `src/utils/actions/`.
  There is no `@/utils/supabase/client`.

## Approach
Add `contributor` to `public.role`. Add one rank helper in TS (`viewer 0 < contributor 1 < admin 2`)
and use it in `canAccessPage`. Don't rely on Postgres enum order: the new value is appended after
`viewer`. Add `assertCanEditForUser` / `assertCanEdit` (admin or contributor) next to
`assertIsAdmin`. Add `assertEditor` to `feed-access.ts`, plus an "owner or admin" check for edits and
deletes. Then go through every call site and decide, per site, whether it stays admin-only or moves to
editor. "Editor" means admin or contributor. Contributors must share feed items with at least one of
their own effective circles. They can then always see what they posted, and no read path or
visibility function changes. Invites get an optional role (`viewer` | `contributor`). A new
`src/utils/seats.ts` counts admin + contributor seats per baby and runs the future plan-limit check on
every grant of an editor seat: invite creation, invite redemption, and promotion.

Alternative not chosen: author-always-sees (add `created_by = uid` to every visibility filter). This
needs about 12 read paths changed now, and every `can_see_*` function in `rls.md` later. The
own-circle rule gets the same result with checks only on create and update.

## Decisions (proposed; confirm in review)
| Area | Contributor can | Rationale |
|---|---|---|
| Feed posts + polls | create, publish, edit/delete **own** | core use case |
| Stories | create, publish, edit/delete **own** | same as posts |
| Story highlights | no | curation of everyone's stories |
| Upload (`/api/upload`) | yes, `posts/` and `stories/` paths only | needed to post; albums/anecdotes stay admin |
| Tracker | log, start/stop **any** running timer, edit/delete **own** entries | timers are shared (one per kind per baby). A nanny must be able to stop the parent's sleep timer |
| Health | add growth measurements and vaccinations, edit/delete **own**. Profile (birth date, sex, schedule) stays admin | the profile is baby identity data |
| Share links | **no** | they publish content outside the family; this is a privacy decision |
| Invites, members, roles, circles, page settings, broadcast email, bug reports, member devices | no | admin powers |
| Albums, anecdotes, calendar events, guess admin, inventory, to-do | no (v1) | out of scope; `album_photos` has no `created_by` for ownership |
| API tokens / MCP OAuth | no (v1) | tokens are user-wide. The trigger, OAuth eligibility and the Pro gate all assume admin. See open question 3 |
| Who viewed / post stats | no | unchanged |
| Visibility | same as viewer (circle-based) | contributors are not admins |

Tracker own-only rule: it applies to **every non-admin level** that can reach the tracker
(`viewer` when an admin set the page role to "Everyone", and `contributor`). This is a deliberate,
small tightening for viewers (see open question 2).

## Data and migrations
Two migrations, because `ALTER TYPE ... ADD VALUE` cannot be used in the same transaction that adds
it (Postgres raises "unsafe use of new value"). The migration runner wraps each file in a
transaction.

1. `supabase/migrations/20261206120000_role_add_contributor.sql`
   - `ALTER TYPE "public"."role" ADD VALUE IF NOT EXISTS 'contributor';`
   - This is additive and cannot be reversed (an enum value can't be dropped without recreating the
     type). Low risk: nothing uses the value until the app ships.
2. `supabase/migrations/20261206120100_contributor_access.sql`
   - `public.is_baby_editor(target_baby_id uuid)`: `SECURITY DEFINER`, `STABLE`,
     `SET search_path = ''`. Same shape as `is_baby_admin`, with `access_level IN ('admin','contributor')`.
     Grant `EXECUTE` to `authenticated`, `service_role`. Do **not** grant to `anon`: this is a new
     function, so it doesn't copy the old grant pattern that `rls.md` B1 is removing.
   - `is_baby_admin` and `is_circle_visible` are **not** changed. Admin-only policies (share links,
     to-do) and admin "see everything" visibility stay admin-only.
   - Health policies (drop and recreate, same names where meaning is unchanged):
     - `growth_measurements` / `vaccinations` INSERT: `is_baby_editor(baby_id) AND created_by = auth.uid()`
       (keep the rest of the existing `WITH CHECK`).
     - UPDATE: `USING (is_baby_admin(baby_id) OR (is_baby_editor(baby_id) AND created_by = auth.uid()))`,
       `WITH CHECK (<same> AND updated_by = auth.uid())`.
     - DELETE: `USING (is_baby_admin(baby_id) OR (is_baby_editor(baby_id) AND created_by = auth.uid()))`.
     - Rename `*_insert_admin` → `*_insert_editor` (and update/delete) so the names stay true.
     - `baby_health_profiles` is unchanged (admin).
   - `care_events` RLS is unchanged (member-level). The own-only rule is app-level, like the
     tracker page rule today. Note for the `rls.md` owner: the matching DB rule would be
     `UPDATE/DELETE USING (is_baby_admin(baby_id) OR created_by = auth.uid() OR ongoing)`.
   - `invitations.role public.role NOT NULL DEFAULT 'viewer'`, plus
     `CONSTRAINT invitations_role_not_admin CHECK (role IN ('viewer','contributor'))`. Existing rows
     become `viewer`, so behavior is unchanged.
   - `revoke_api_tokens_on_admin_loss` is unchanged. Admin → contributor still revokes tokens and
     OAuth grants, which is correct while tokens are admin-only.
   - `page_settings.required_role` needs no change. It already accepts the new value.
- **Regenerate** `src/utils/supabase/database.types.ts` after migration 2 (`mise exec -- supabase gen types ...`,
  same as the existing task). `Enums<'role'>` becomes `"admin" | "viewer" | "contributor"`. Every
  `Record<Enums<'role'>, …>` then fails typecheck until it's updated. That is intended: it is how the
  builder finds the label maps.
- **Coordination with `rls.md`** (on hold, owned elsewhere). Do not edit `rls.md`. Add a short
  "Contributor role" note to the hand-off (see Steps). It says that `my_admin_baby_ids()` stays
  admin-only, and that `posts`, `post_photos`, `posts_circles`, `polls`, `poll_options`, `stories`
  and `stories_circles` INSERT/UPDATE/DELETE need `ADMIN(b) OR (is_baby_editor(b) AND created_by = uid)`.
  It also says that `page_settings`, `invitations`, `circles`, `circles_access`, `baby_access` and
  `album_shares` stay admin.

## Access and security
- **Rank helper** (`src/utils/roles.ts`, new, pure): `ROLE_RANK`, `hasAtLeast(level, required)`, and
  `isEditor(level)`. Unknown or null values are treated as no access.
- `canAccessPage`: `entry.id === 'admin'` still means admin only. Otherwise the page must be enabled
  and `hasAtLeast(level, role)`. This is the same result for every existing (admin|viewer) setting.
- `assertCanEditForUser(supabase, userId, babyId)` / `assertCanEdit(supabase, babyId)` go in
  `src/utils/actions/access.ts`. They do the same lookup as `assertIsAdminForUser` and return the
  level, so callers can apply own-only rules. `getUser()` is used, never `getSession()`.
- `feed-access.ts`: add `isEditor` to `FeedViewer`. Add `assertEditor(babyId)`. Add
  `assertCanModify(viewer, createdBy)`: true if `viewer.isAdmin || createdBy === viewer.userId`. A
  failure throws the same `unauthorized` as a hidden item, so no ids can be probed.
- **Circle rule for contributors** (create and update of posts and stories): `circleIds.length >= 1`,
  and every id must be in `viewer.circleIds` (effective circles). Admins are unchanged.
- **Upload**: an editor is required. For a contributor, the path must start with `posts/` or
  `stories/`. For `posts/<id>/…`, the post row must exist with `created_by = user.id` (the post is
  created before the upload). For `stories/<id>/…`: the builder checks the order in the
  `createStory` flow. If the row exists first, apply the same owner check. If not, accept the
  prefix only: the file is orphaned unless `createStory`, which checks ownership, references it. The
  service-role upload is unchanged.
- **Seats** (`src/utils/seats.ts`, new, `server-only`):
  - `countEditorSeats(supabase, babyId)`: the count of `baby_access` rows with
    `access_level IN ('admin','contributor')`.
  - `assertEditorSeatAvailable(supabase, babyId, { from, to })` is a no-op unless the change **adds**
    a seat (`from` is `viewer`/none and `to` is `admin`/`contributor`). It then calls
    `checkSeatLimit(babyId, count)`, which today returns "allowed". Later it will delegate to
    `plan-limits.ts` `checkLimit(ownerId, 'editor_seat')`, evaluated against `babies.owner_id`.
    It throws `actionError('seatLimitReached')`.
  - Call sites: `updateUserAccessLevel` (viewer → contributor/admin), `sendInvite` and
    `generateShortLivedLink` when the role is `contributor`, and redemption in
    `grantInvitationAccess` when `invitation.role === 'contributor'`. The check runs again at
    redemption because single-use links can be created in advance.
  - On redemption over the limit: the invitee still joins, as **viewer**, and the link is consumed.
    The join is never blocked. Admins get the existing `new_member` notification. This is open
    question 4.
  - Contributor ↔ admin does not change the count. Demotion never checks.
  - **Downgrade**: nothing is demoted. Existing over-limit seats keep their rights. Only new grants
    are blocked. Nothing in this plan removes or changes rows when a plan changes.
- **Invites**: `sendInvite` / `generateShortLivedLink` stay admin-only and take `role`. Server-side
  validation allows only `'viewer' | 'contributor'`, and the DB CHECK backs this up. The role is read
  back from the invitation row (service role) at redemption, never from the client.
- **MCP**: tokens are still issued only to admins of at least one baby. Each tool already re-checks
  per baby through the core functions. A token holder who is admin of baby A and contributor of
  baby B therefore gets contributor rights on B (today: viewer rights). This follows the per-baby
  rules and is intended. `babies.ts`: the description says "admin, contributor or viewer", and the
  `todo` filter stays `level === 'admin'`.
- **Realtime**: `ADMIN_ONLY_TABLES` (to-do) stays admin. The `isAdmin` check in
  `api/realtime/[babyId]/route.ts` stays as is.
- **Service role**: no new use. `grantInvitationAccess` already uses it.

## Call-site audit
Legend: **A** = stays admin-only. **E** = editor (admin or contributor). **E-own** = editor; a
contributor may act only on rows they created.

### `assertIsAdmin` / `assertIsAdminForUser`
| File:line | Function | Decision |
|---|---|---|
| `src/app/api/upload/route.ts:248` | `POST` | **E**, contributor limited to `posts/`/`stories/` + ownership (see above) |
| `src/utils/actions/posts.ts:46` | `createPost` | **E** + contributor circle rule; `created_by` = user (check it is set server-side, not taken from `post`) |
| `src/utils/actions/stories.ts:58` | `createStory` | **E** + circle rule, same `created_by` check |
| `src/utils/actions/stories.ts:482` | `deleteStory` | **E-own** |
| `src/utils/actions/story_highlights.ts:208` | `renameHighlight` | A |
| `src/utils/actions/story_highlights.ts:228` | `deleteHighlight` | A |
| `src/utils/actions/users.ts:118` | `updateUserAccessLevel` | A + seat check on promotion + allow `contributor` value (Step 6) |
| `src/utils/actions/invite.ts:19` | `sendInvite` | A + role param + seat check |
| `src/utils/actions/invite.ts:58` | `generateShortLivedLink` | A + role param + seat check |
| `src/utils/actions/invite.ts:87` | `getInvitations` | A (select `role` too) |
| `src/utils/actions/invite.ts:103` | `revokeInvitation` | A |
| `src/utils/actions/shares.ts:51,120,201,220` | `createShare`, `getBabyShares`, `getShareAccesses`, `revokeShare` | A (decided) |
| `src/utils/actions/circles.ts:83,116,144,284,302,347,376` | `insertCircle`, `applyCircleParent`, `deleteCircle`, `getAllCirclesAccess`, `insertCircleMember`, `removeUserFromCircle`, `applyCircleMemberMove` | A |
| `src/utils/actions/page_settings.ts:90` | `updatePageSetting` | A; accept `contributor` as a role value |
| `src/utils/actions/broadcast_email.ts:18` | `sendBroadcast` | A |
| `src/utils/actions/notifications.ts:89` | `getMembersDevices` | A |
| `src/utils/actions/bug_reports.ts:95,120` | `getBugReports`, `updateBugReportStatus` | A |
| `src/utils/actions/albums.ts:57,148,180,211,243,274,333,380` | all album writes | A (v1) |
| `src/utils/actions/anecdotes.ts:57,92,184` | `attachAnecdotePhoto`, `updateAnecdote`, `deleteAnecdote` | A (v1) |
| `src/utils/anecdotes-core.ts:133` | `createAnecdoteCore` | A (v1) |
| `src/utils/actions/events.ts:48,119` | `updateEvent`, `deleteEvent` | A (v1) |
| `src/utils/events-core.ts:111` | `createEventCore` | A (v1) |
| `src/utils/circles-core.ts:15` | `listCirclesCore` (MCP) | A |
| `src/utils/actions/guesses.ts:77,94,121,162` | guess admin | A |
| `src/utils/actions/guesses_questions.ts:48,90,120,149,243,465,501` | question admin | A |
| `src/utils/actions/inventory.ts:54`, `src/utils/inventory-core.ts:64` | inventory admin | A |
| `src/utils/todo-core.ts:31` | `assertTodoAccess` | A |

### `assertAdmin` (feed-access)
| File:line | Function | Decision |
|---|---|---|
| `src/utils/actions/posts.ts:163` | `publishPost` | **E-own** |
| `src/utils/actions/posts.ts:219` | `updatePost` | **E-own** + circle rule |
| `src/utils/actions/posts.ts:288` | `attachPostPhotos` | **E-own** |
| `src/utils/actions/posts.ts:520` | `deletePost` | **E-own** |
| `src/utils/actions/polls.ts:27,91,131` | `createPoll`, `updatePoll`, `deletePoll` | **E-own** (ownership = the parent post's `created_by`) |
| `src/utils/actions/stories.ts:193` | `publishStory` | **E-own** |
| `src/utils/actions/stories.ts:225` | `updateStory` | **E-own** + circle rule |
| `src/utils/actions/story_highlights.ts:123,154,189` | `createHighlight`, `addStoryToHighlight`, `removeStoryFromHighlight` | A |

### Inline `access_level === 'admin'` / `isAdmin` checks (visibility, unchanged unless noted)
| File | Use | Decision |
|---|---|---|
| `src/utils/feed-access.ts:44` `getFeedViewer` | sets `isAdmin` | keep; add `isEditor` |
| `src/utils/actions/posts.ts:333`, `albums.ts:422`, `stories.ts:369`, `story_highlights.ts:41`, `events.ts:158`, `events-core.ts:73`, `anecdotes-core.ts:82`, `feed-loaders.ts:54,186`, `comments.ts:90,113` | "admin sees all" visibility | unchanged (contributor = circle-based) |
| `src/utils/actions/views.ts:38`, `post_stats.ts:23`, `stories.ts:455` | views/stats | A (unchanged) |
| `src/utils/actions/guesses_questions.ts:302` | auto-approve own question | unchanged (contributor proposes like a viewer) |
| `src/utils/health-core.ts:70` `assertHealthAccessForUser` | `write` needs admin | add `write: 'profile'` (admin) vs `write: 'entry'` (editor). The update/delete core functions load the row's `created_by` and enforce own-only for non-admins |
| `src/utils/care-core.ts:79` `assertTrackerAccessForUser` | page rule only | return the level. `updateCareEventCore` / `deleteCareEventCore` enforce own-only for non-admins. `stopCareTimerCore` / `stopCareTimerByKindCore` stay open to anyone with page access |
| `src/utils/digest-core.ts:61` `canUse(..., adminOnly)` | admin-only sections | unchanged |
| `src/app/api/realtime/[babyId]/route.ts:36` | to-do events | unchanged |
| `src/app/api/mcp/tools/babies.ts:55` | to-do listed for admins only | unchanged; update the description text |
| `src/utils/oauth/eligibility.ts:12`, `src/utils/actions/api_tokens.ts:61` | token eligibility | unchanged (admin) |
| `src/utils/actions/comments.ts:38` | comment recipients = admins | add the post author (`created_by`) when they are not the commenter |
| UI `isAdmin` props: `feed/page.tsx`, `feed_view.tsx`, `post_card.tsx`, `story_tray.tsx`, `story_viewer.tsx`, `calendar/day_detail_sheet.tsx` (renders `PostCard`) | composer, edit/delete buttons | pass `canPost` (editor) and `currentUserId`. Edit/delete show when `isAdmin \|\| created_by === currentUserId`. Highlight picker, views and stats stay behind `isAdmin` |
| UI `health/page.tsx:25`, tracker page/components | write controls | show add for editors, and edit/delete on own rows for non-admins |
| `admin/page.tsx`, `display_users.tsx`, `display_circles.tsx`, `display_page_settings.tsx` | admin console | admin only; the role pickers gain the third option |
| `settings/page.tsx:81`, `notification_bell.tsx` | `ADMIN_ONLY_TYPES` filter | unchanged |

## Files to touch
- `supabase/migrations/20261206120000_role_add_contributor.sql` (new)
- `supabase/migrations/20261206120100_contributor_access.sql` (new)
- `src/utils/supabase/database.types.ts` (regenerated)
- `src/utils/roles.ts` (new), `src/utils/seats.ts` (new)
- `src/utils/member-access.ts`, `src/utils/page_registry.ts`, `src/utils/actions/page_settings.ts`
- `src/utils/actions/access.ts`, `src/utils/feed-access.ts`
- `src/app/api/upload/route.ts`
- `src/utils/actions/posts.ts`, `polls.ts`, `stories.ts`, `comments.ts`
- `src/utils/care-core.ts`, `src/utils/health-core.ts`
- `src/utils/actions/users.ts`, `src/utils/actions/invite.ts`, `src/utils/invitations.ts`, `src/utils/actions/signup.ts`, `src/utils/actions/join-baby.ts`
- `src/app/api/mcp/tools/babies.ts` (description), `src/app/api/mcp/tools/health.ts` / `tracker.ts` (tool descriptions that say "admins only" for writes)
- UI: `src/app/baby/[babyId]/feed/page.tsx`, `feed_view.tsx`, `_components/post_card.tsx`, `story_tray.tsx`, `story_viewer.tsx`, the post/story composer modals (circle picker limited for contributors), `calendar/_components/day_detail_sheet.tsx`, `health/page.tsx` + its components, tracker components, `admin/_components/display_users.tsx`, `display_page_settings.tsx`, the invite UI on the admin page
- `messages/en.json`, `messages/fr.json`
- `docs/features/Admin console.md`, `docs/features/Circles.md`, new `docs/features/Roles.md` (linked from the docs hub `docs/Le petit monde.md`)

## Steps
Each step should leave the app working and be committed on its own, followed by the CHANGELOG commit.

- [x] 1. **Enum migration**: `20261206120000_role_add_contributor.sql`. Apply (`mise exec -- supabase db push --debug`) and regenerate the types. Fix the typecheck fallout by adding `contributor` entries to every `Record<Enums<'role'>, string>` (labels in Step 9; use the English string temporarily, or do Step 9's keys in the same commit). Nobody has the role yet, so nothing changes. — files: migration, `database.types.ts`, `display_users.tsx`, `display_page_settings.tsx`, `messages/*.json`
- [x] 2. **Rank helper + page rule**: `src/utils/roles.ts`. `canAccessPage` uses `hasAtLeast`. Page settings accept `contributor`. Change the `tracker` and `health` `defaultRole` to `contributor`. Babies with no override row get admin + contributor access, and no contributors exist yet. Stored overrides are untouched. — files: `roles.ts`, `member-access.ts`, `page_registry.ts`, `page_settings.ts`
- [x] 3. **Access helpers + seats**: `assertCanEditForUser`/`assertCanEdit` in `access.ts`, `isEditor`/`assertEditor`/`assertCanModify` and the contributor circle rule in `feed-access.ts`, and `src/utils/seats.ts` with the always-allow `checkSeatLimit`. Add `seatLimitReached` to the error keys. — files: `access.ts`, `feed-access.ts`, `seats.ts`, `errors.ts` (if keys are listed there), messages
- [x] 4. **DB helper + health policies + invitation role**: migration `20261206120100_contributor_access.sql`. Apply and regenerate the types. — files: migration, `database.types.ts`
- [x] 5. **Server actions, feed**: switch the posts, polls and stories call sites as listed in the table. Comment notifications include the post author. — files: `posts.ts`, `polls.ts`, `stories.ts`, `comments.ts`
- [x] 6. **Upload route**: editor + contributor path/ownership rule. — files: `api/upload/route.ts`
- [x] 7. **Tracker + health cores**: own-only edit/delete for non-admins, editor writes for health entries, profile stays admin. Update the MCP tool descriptions. — files: `care-core.ts`, `health-core.ts`, `api/mcp/tools/{health,tracker,babies}.ts`
- [x] 8. **Roles, invites, seats**: `updateUserAccessLevel` accepts the three values (validate the input against the enum list; it comes from the client). Seat check on promotion. The last-admin guard is unchanged (contributor counts as non-admin). Rename `grantViewerAccess` → `grantInvitationAccess`, read `role` in `findValidInvitation`, add a seat check at redemption with the viewer fallback, and update the callers in `signup.ts` and `join-baby.ts`. `sendInvite`/`generateShortLivedLink` take `role`, check it, and run the seat check. `getInvitations` returns `role`. — files: `users.ts`, `invite.ts`, `invitations.ts`, `signup.ts`, `join-baby.ts`
- [x] 9. **UI** (after the design is done): composer and edit/delete visibility for contributors, a circle picker limited to the contributor's effective circles, tracker/health controls, the role `Select` with three options, the page-settings `Select` with three options, a role picker in the invite UI, and a role badge on invitations. — files: the UI list above
- [x] 10. **i18n**: all keys below, in `en.json` and `fr.json`. — files: `messages/*.json`
- [x] 11. **Docs**: new `docs/features/Roles.md` (role matrix = the Decisions table). Link it from the hub. Update `Admin console.md` (role picker, invite role) and `Circles.md` (the contributor circle rule). — files: `docs/`
- [x] 12. **Hand-off to the `rls.md` owner**: add a short note to `Projects/lepetitmonde/Decisions.md` in the vault (via the decision entry), and/or a line in `CHANGELOG.md`, listing the policy deltas from "Data and migrations". Do not edit `rls.md`.
- [ ] 13. Run the manual matrix below. Then add `## Status: implemented` and move this plan to `done/`.

## Translations
- `roles.contributor`: en "Contributors and admins", fr "Contributeurs et admins". This is a page-settings option, read as "who can use this page". `roles.viewer` stays "Everyone"/"Tout le monde", and `roles.admin` stays "Admins only".
- `admin.users.accessContributor`: en "Contributor", fr "Contributeur".
- `admin.users.roleHint.viewer` / `.contributor` / `.admin`: one-line descriptions for the role picker. en: "Sees what's shared with their circles" / "Can also post, upload, and log tracker and health entries" / "Full control: members, circles, pages, sharing". fr to match.
- `admin.invitations.role` (label), `admin.invitations.roleViewer`, `admin.invitations.roleContributor`, `admin.invitations.roleBadge` (if the designer shows the role on each link).
- `errors.seatLimitReached`: en "This journal has no free contributor or admin seat left.", fr "Ce journal n'a plus de place de contributeur ou d'admin disponible."
- `errors.contributorCircleRequired`: en "Choose at least one of your circles.", fr "Choisissez au moins un de vos cercles."
- `feed.*.visibleByHintContributor` (post, story): "Only people in the circles you pick will see it." / fr.
- Check the existing strings that say "admins only" for writes (for example the health/tracker `askAdmin` hint at `messages/en.json:1931`), and reword them for contributors where they become inaccurate.

## Design

Existing patterns reused: admin cards are `Card` with `border-landing-border bg-landing-surface`, title `font-display text-base font-semibold` with a lucide icon in `text-primary`, description `text-xs text-landing-muted`. Row lists use `divide-y divide-landing-border`. All colors come from existing tokens (`primary`, `muted-foreground`, `landing-*`, which already have `.dark` overrides in `src/app/globals.css`), so dark mode needs no new values. Role names in French follow the existing strings: Administrateur, Lecteur, plus the new Contributeur. The French UI uses "vous", so all new French copy uses "vous".

### User flow
1. Admin opens Admin page, then Members → sees each member with a role `Select` (three options, each with a one-line hint).
2. Admin changes a viewer to Contributor → the select shows the new value at once (optimistic), a spinner appears. Success is silent as today, because the value is visible. If the seat check fails, the value rolls back and an error toast shows `errors.seatLimitReached`.
3. Admin opens the invite card → chooses who the link is for (Viewer by default, or Contributor) → taps "Generate link" → the link appears with a role badge. Changing the role is locked while a link is displayed; "New link" resets it.
4. Invitee redeems a contributor link → joins as contributor. If seats were full they join as viewer, and see a one-time info toast.
5. Contributor opens the feed → sees the composer, picks one or more of their circles, posts. Sees edit/delete only on their own posts, stories and polls.
6. Contributor opens tracker/health → logs entries, stops any running timer, edits/deletes only their own rows.
7. Viewer or contributor sees their own role as a read-only badge in the members list.

### Screens

#### Role picker in the members list (`display_users.tsx`)
Wireframe (mobile, admin view):
```
+-----------------------------------+
| (MD) Marie Dupont                 |
|      Member since 3 Nov 2026      |
|  [ Contributor            v ]     |
|  [ Bell Notify (2) ]              |
+-----------------------------------+
| (JP) Jean Petit  "Papi"           |
|      Member since 1 Oct 2026      |
|  [ Admin                  v ]     |
|  Can't remove the last admin.     |
+-----------------------------------+

Open select:
+-------------------------------+
| Viewer                        |
|  Sees what's shared with      |
|  their circles                |
|-------------------------------|
| Contributor              (check)
|  Can also post, upload, and   |
|  log tracker and health       |
|-------------------------------|
| Admin                         |
|  Full control: members, ...   |
+-------------------------------+
```
- Layout: below `sm` (640px) the row stacks: identity block on top, then a control row (`flex flex-wrap items-center gap-2 pl-12`, aligned under the name, past the 36px avatar) holding the select (`min-w-[11rem]`, `h-11`) and the notify button. From `sm` up it stays today's single row, with the select at `w-[170px]` (130px is too narrow for "Administrateur" and "Contributeur" with the chevron). Row padding unchanged (`py-3.5 px-6`).
- Components: existing `Select` (`src/components/ui/select.tsx`). Each `SelectItem` renders two lines: label (`text-sm font-medium`) and hint (`text-xs text-muted-foreground`, wraps, max 2 lines). `SelectValue` shows only the label (render the label explicitly, not the item children, so the hint doesn't leak into the trigger). Order: Viewer, Contributor, Admin (rank order). `ACCESS_LEVEL_LABELS` gains `contributor`; add a parallel `ACCESS_LEVEL_HINTS`.
- Typography and color: trigger as today. Read-only role badge for non-admins uses the existing `Badge` (`src/components/ui/badge.tsx`): `admin` = `variant="default"`-style `bg-primary/10 text-primary`, `contributor` = `variant="outline"` with `border-primary text-primary`, `viewer` = `variant="outline"` with `text-muted-foreground`. The text label always carries the meaning, so color is not the only cue.
- Interactions: optimistic update with rollback and error toast (already the pattern). While saving: the select is disabled and a `Loader2 animate-spin` h-4 w-4 sits to its right. Last admin: the select is disabled and a visible `text-xs text-landing-muted` line under it shows `admin.users.lastAdminNotice` (linked with `aria-describedby`). This replaces the `title` tooltip, which touch users never see. Seat limit: toast error `errors.seatLimitReached` (later replaced by an upgrade prompt, `saas-early-conversion.md` lever 4).
- Non-admin view: the badge replaces the select. No hint text.

#### Invite card with role choice (`create_invite.tsx`, and the email invite form on the same page)
Wireframe (mobile):
```
+-----------------------------------+
| (link) Invite someone             |
| Share a link, valid for 24 h      |
|                                   |
| Who is this invitation for?       |
| +-------------------------------+ |
| | (o) Viewer                    | |
| |     Sees what's shared with   | |
| |     their circles             | |
| +-------------------------------+ |
| | ( ) Contributor               | |
| |     Can also post, upload,    | |
| |     and log tracker and health| |
| +-------------------------------+ |
|                                   |
| [        Generate link         ]  |
+-----------------------------------+

After generation:
| Link for: [Contributor]           |
| [ https://.../invite?token=...  ] [Copy]
| (check) Copied                    |
| [ New link ]                      |
```
- Layout: the role choice sits above the existing generate button, inside `CardContent` (`space-y-3`). Two stacked option cards, each `min-h-14`, full width, `rounded-2xl border border-landing-border p-3`, 44px+ tall. Admin is not offered. Same on tablets and desktop (the card is already narrow); there the two options may sit side by side from `sm` (`sm:grid sm:grid-cols-2 gap-2`).
- Components: new `src/components/ui/radio-group.tsx` (Shadcn, built on `@base-ui/react` Radio and RadioGroup). Then a small shared `RoleChoice` component (`src/app/baby/[babyId]/admin/_components/role_choice.tsx`) used by both the link generator and the email invite form, so the copy and behavior stay identical. Wrap in a `fieldset` with a `legend` (`admin.invitations.roleQuestion`), using the existing `Field` primitives (`src/components/ui/field.tsx`).
- Typography and color: option title `text-sm font-semibold text-landing-foreground`, hint `text-xs text-landing-muted`. Selected option: `border-primary bg-primary/5` plus the filled radio dot, so selection is not color-only. Focus ring from the primitive.
- Interactions: choosing a role only changes local state. "Generate link" sends `role`. Once a link is shown, the role choice is replaced by a read-only line "Link for: [badge]" (the role is baked into the link, and a silent mismatch would be a trap). "New link" (outline button) clears the link and brings back the choice, with the last choice kept. Email invite: same choice above the email field; after sending, a success toast says which role was invited.
- Seat limit at creation: inline error text under the generate button (`role="alert"`) with `errors.seatLimitReached`, plus a hint to pick Viewer instead. The viewer option stays selectable.

#### Invitations list role badge (`display_invitations.tsx`)
- Each invitation row shows a small `Badge` (outline) with the role (`admin.invitations.roleBadge`: "Contributor" / "Viewer") next to the existing status badge. Hidden for revoked and expired rows (they are already muted), shown for active and used ones. On 375px the badges wrap onto a second line under the date. Use `flex-wrap gap-1.5`.

#### Page settings (`display_page_settings.tsx`)
- Same `Select`, now three options in rank order: "Everyone", "Contributors and admins", "Admins only". Labels are short, with no hint lines (the page name carries the context). Tracker and health show "Contributors and admins" by default. The trigger width grows to `min-w-[12rem]` so the French "Contributeurs et admins" fits on one line, otherwise it wraps to two lines (allowed, never truncate with an ellipsis).

#### Feed for a contributor (`feed_view.tsx`, `post_card.tsx`, `story_tray.tsx`, composer modals)
Wireframe (mobile, contributor with circles):
```
+-----------------------------------+
| [ + Share something ]             |  composer entry, same as admin
+-----------------------------------+
| Post by Marie (you)        [...]  |  menu only on own posts
| (photo)                           |
+-----------------------------------+
| Post by Papa                      |  no menu for contributor
| (photo)                           |
+-----------------------------------+

Composer, "Who can see it" block:
| Who can see it                    |
| [x] Family   [ ] Grandparents     |  only own circles
| Only people in the circles you    |
| pick will see it.                 |
```
- Layout: the composer entry and story "+" tile show for contributors exactly as for admins. In the composer's visibility block, only the contributor's effective circles are listed, and the "Admins only / hidden" choice is not rendered at all. At least one circle must be checked: the submit button is disabled while none is selected, with the hint `feed.*.visibleByHintContributor` below. If the server still rejects, show an inline error with `errors.contributorCircleRequired`.
- Contributor with no circle: no composer. In its place a dashed-border notice card, same look as the empty states (`border border-dashed border-landing-border rounded-2xl bg-landing-surface text-landing-muted text-sm text-center py-6 px-4`), text `feed.contributorNoCircle`. No button (they cannot fix it themselves).
- Edit/delete: the existing `...` menu shows on a post, story or poll only when `isAdmin || created_by === currentUserId`. No disabled state and no explanatory text on other people's posts, since nothing there is actionable. Highlight picker, "who viewed" and stats stay hidden for contributors. Menu items keep 44px touch height.
- Components: existing composer modals, `PostCard`, `story_tray.tsx`. No new component.

#### Tracker for a contributor
- Everything as today, except that the edit and delete actions on entries logged by someone else are not rendered (the entry row opens a read-only detail with "Logged by {name}" if that detail exists today, else nothing). The Stop button stays on every running timer, whoever started it. Start/log controls unchanged.

#### Health for a contributor
- Add buttons for measurements and vaccinations are visible. Edit/delete show only on rows the user created. The profile card (birth date, sex, schedule) loses its edit button and shows one muted line under its title, `health.profileAdminOnly`. For a viewer the line is the same text. This replaces the old `askAdmin` wording where that wording stops being accurate for a contributor.

### States
- Loading: members list, invitation list and feed keep their current `loading.tsx` skeletons. Role change in progress = disabled select + inline `Loader2`. Generate link = existing `Loader2` + "Generating…" button label.
- Empty: no change to the members and invitations empty states. Contributor with no circle = the dashed notice above (feed). Health/tracker with no rows: existing empty states, with the add button visible for contributors.
- Error: role change failure, toast with the server message (`errors.seatLimitReached` for seats) or `admin.users.updateAccessError`, and the select rolls back. Invite creation failure: inline `role="alert"` text. Contributor posting without a circle: inline `errors.contributorCircleRequired`. "Unauthorized" on a direct call (stale UI after a demotion): the existing generic error toast, then `router.refresh()` so the controls disappear.
- Disabled: role select while saving and for the last admin (with visible reason). Composer submit while no circle is picked. Role choice in the invite card while a link is shown.
- Success: role change is visible in the select (no toast, as today). Link generated: existing copy button and "Copied" text. Invitee who landed as viewer because seats were full: one-time info toast `join.joinedAsViewer`.
- Offline / slow: role change and invite calls show the existing error toast and roll back. No offline queue. Nothing new for uploads (the contributor path uses the existing upload states).
- Dark mode: only tokens above. The selected invite option uses `bg-primary/5`, which stays subtle on `landing-surface` in dark. Checked: `text-landing-muted` has a dark override at `--landing-muted`.

### Copy
| Key | English | French |
|-----|---------|--------|
| roles.contributor | Contributors and admins | Contributeurs et admins |
| admin.users.accessContributor | Contributor | Contributeur |
| admin.users.roleHint.viewer | Sees what's shared with their circles | Voit ce qui est partagé avec ses cercles |
| admin.users.roleHint.contributor | Can also post, upload, and log tracker and health entries | Peut aussi publier, ajouter des médias et saisir le suivi et la santé |
| admin.users.roleHint.admin | Full control: members, circles, pages, sharing | Contrôle total : membres, cercles, pages, partage |
| admin.invitations.roleQuestion | Who is this invitation for? | Pour qui est cette invitation ? |
| admin.invitations.roleViewer | Viewer | Lecteur |
| admin.invitations.roleContributor | Contributor | Contributeur |
| admin.invitations.roleBadge | {role} | {role} |
| admin.invitations.linkFor | Link for: | Lien pour : |
| admin.invitations.newLink | New link | Nouveau lien |
| admin.invitations.seatFullHint | No contributor seat left. You can still invite a viewer. | Plus de place de contributeur. Vous pouvez inviter un lecteur. |
| errors.seatLimitReached | This journal has no free contributor or admin seat left. | Ce journal n'a plus de place de contributeur ou d'admin disponible. |
| errors.contributorCircleRequired | Choose at least one of your circles. | Choisissez au moins un de vos cercles. |
| feed.post.visibleByHintContributor | Only people in the circles you pick will see it. | Seules les personnes des cercles que vous choisissez la verront. |
| feed.story.visibleByHintContributor | Only people in the circles you pick will see it. | Seules les personnes des cercles que vous choisissez la verront. |
| feed.contributorNoCircle | You are not in a circle yet, so you can't post. Ask an admin to add you to one. | Vous n'êtes dans aucun cercle pour le moment, vous ne pouvez donc pas publier. Demandez à un admin de vous ajouter à un cercle. |
| health.profileAdminOnly | Only admins can change the profile. | Seuls les admins peuvent modifier le profil. |
| join.joinedAsViewer | You joined as a viewer: the journal had no contributor seat left. Ask an admin if you need to post. | Vous avez rejoint en tant que lecteur : le journal n'avait plus de place de contributeur. Demandez à un admin si vous devez publier. |

`admin.users.lastAdminNotice` already exists and is now shown as visible text. The existing `accessViewer` is "Viewer" / "Lecteur" and `accessAdmin` is "Admin" / "Administrateur".

### Accessibility
- Role choice is a real radio group inside a `fieldset`/`legend`: arrow keys move, Space selects, the whole option card is the click target (min 56px tall).
- Each members-list select gets an accessible name: `aria-label` = "Role of {name}" (`admin.users.roleOf`), since the visible row text is not a label. The last-admin reason is tied by `aria-describedby`.
- Role change result is announced politely; errors via the toast (sonner already uses a live region) or `role="alert"` inline text.
- Badges: text always present, color only reinforces. Contrast of `text-primary` on `bg-primary/10` and of `text-muted-foreground` is the existing pairing used elsewhere.
- Focus order in the invite card: role group, then Generate, then link field, Copy, New link. After "New link", focus returns to the first radio. After generating, focus moves to the link field.
- The icon-only copy button needs `aria-label` (it only has `title` today): reuse `admin.createInvite.copyTitle`.
- Select popups are portaled at `z-[70]` as per `docs/z-index.md`; no new z-index.
- No motion added. The `Loader2` spinner is the only animation (already used, and covered by the global reduced-motion rule if present; builder to confirm).

### Questions
- The decision list says contributors can create and edit anecdotes and calendar events (own only), but the plan's call-site table, Out of scope section and Decisions table still say "A (v1)" for them. The design above does not cover anecdote/event screens. Planner: confirm and update the plan, then the designer adds the anecdote and calendar composer visibility (same pattern: composer visible, edit/delete on own items only, and the circle rule if circles apply).
- Should a member see their own role somewhere outside the admin page (for example a line "Your role: Contributor" in the per-baby settings card)? It would explain why they can or can't post. Not in this plan, so left out. Suggested as a small follow-up.
- Should admins see a seat counter ("3 of 6 seats") next to the role picker once billing exists? Not designed. Left for `saas-early-conversion.md`.
- The invitee message when joining as viewer (`join.joinedAsViewer`) is new copy outside the plan's translation list. Confirm you want the invitee told. The alternative is silence, which would leave them confused about why they cannot post.
- The plan Status line still says "needs design" because the task limited edits to this section. Change it to `draft` when you approve.

## Risks and open questions
1. **Share links for contributors**: proposed **no** (content leaves the family). Confirm.
2. **Tracker own-only for viewers**: viewers who were given tracker access via "Everyone" can now no longer edit or delete others' entries. Confirm this tightening, or limit the own-only rule to contributors.
3. **API tokens for contributors**: a nanny logging feeds by voice through MCP would be useful. It needs changes to the eligibility checks (2 files), to the revoke trigger (revoke on loss of the last *editor* seat), and to the Pro gate in `saas-polish.md`. Proposed as a follow-up.
4. **Redeeming a contributor invite when seats are full**: proposed: join as viewer and inform the admins. Alternative: refuse the join. Proposed fallback avoids a dead link for the invitee.
5. **Seats per baby or per owner**: this plan counts per baby. The SaaS plan evaluates limits against `babies.owner_id`'s subscription. If seats are pooled across an owner's babies, `countEditorSeats` changes to count distinct users over the owner's babies.
6. **Should anecdotes and calendar events be contributor-editable in v1?** Both have `created_by`, so they would follow the same pattern. They are left out to keep this change small.
7. **Irreversible**: the enum value cannot be dropped once added. The `invitations.role` column and the health policy changes are reversible.
8. **Coordination**: the `rls.md` batches B5–B10 will need the editor rules. Without the hand-off note, enabling RLS later would silently break contributor posting.
9. **Storage abuse**: a contributor can upload to `stories/<new-uuid>/` before a row exists (if that is the flow). These files are orphaned unless attached. The existing per-request caps apply. Future storage quotas will count them.

## How to verify
Run `pnpm typecheck` and `pnpm lint` after each step. Set up one baby with three accounts: A (admin), C (contributor, in circle "Family"), V (viewer, in "Family"), plus X (a member of another baby only).

| Check | Admin A | Contributor C | Viewer V | Outsider X |
|---|---|---|---|---|
| Feed: create post with photo | yes | yes, own circles only; empty circle list rejected | no composer; direct action call → unauthorized | unauthorized |
| Edit/delete A's post | yes | no button; direct call → unauthorized | no | unauthorized |
| Edit/delete C's post | yes | yes | no | unauthorized |
| Poll on own post | yes | yes | no | — |
| Story create/delete own | yes | yes | no | — |
| Highlights, who-viewed, stats | yes | no | no | — |
| `/api/upload` to `posts/<C's post>/` | yes | 200 | 403 | 403 |
| `/api/upload` to `albums/…` or `posts/<A's post>/` | yes | 403 | 403 | 403 |
| Tracker page (default settings) | yes | yes | redirected | redirected |
| Tracker: stop A's running timer | yes | yes | — | — |
| Tracker: edit/delete A's entry | yes | rejected | (if page set to Everyone) rejected | — |
| Health: add measurement/vaccination | yes | yes | no | — |
| Health: edit/delete A's row | yes | rejected by app and by RLS (try a direct PostgREST call with C's JWT) | rejected | rejected |
| Health profile edit | yes | no | no | — |
| Admin page, circles, page settings, invites, share links, broadcast | yes | redirected / unauthorized | same | same |
| Change roles | yes | unauthorized | unauthorized | unauthorized |
| Comment on C's post by V | C and admins notified | — | — | — |
| MCP `list_babies` with A's token | lists `accessLevel` incl. `contributor` where relevant | can't create a token | can't create a token | — |

Flows:
1. Promote V → contributor: works, and the seat count goes 2 → 3 (log line). Temporarily make `checkSeatLimit` return "blocked" (local only, not committed): the promotion fails with `seatLimitReached`, contributor → admin still works, demotion still works.
2. Generate a contributor invite link and redeem it with a new account: the account joins as contributor. With the seat check forced to "blocked": the account joins as viewer, and admins get the `new_member` notification.
3. Demote the last admin: still blocked. Demote an admin with an API token to contributor: their tokens and OAuth grants are revoked (trigger).
4. A page set to "Contributors and admins": V is redirected and C gets in. A page set to "Everyone": all three get in.
5. Existing data: every existing baby behaves exactly as before for admins and viewers (spot-check feed, tracker and health with existing accounts).
