# Family onboarding wizard and new-family empty states

Status: draft — needs design
Approved by:

Supersedes `saas-polish.md` #7 (guided onboarding wizard), #17 (empty states) and
its open question 4. Adjusts `saas-early-conversion.md` lever 6 only by fixing where
the plan step sits. Companion plan: `open-signup.md` (signup, verification, social
login, default quota table).

## Decisions (2026-12-07)

From Baptiste:

- Self-hosted with open signup **off**: only **instance admins** can create babies.
  Invited users only join existing babies.
- SaaS (open signup **on**): any verified user can create their first baby. More
  babies follow the quota (`open-signup.md` → Default quota) or the plan once billing
  exists.
- Instance admin = a verified user whose email is listed in the runtime env var
  `INSTANCE_ADMIN_EMAILS` (comma-separated, compared trimmed and lower-cased).
  Nothing in the database, no UI to manage it.
- **Partner can be invited as admin** (closes former open question 1). The DB rule
  `invitations_role_not_admin` is relaxed to allow `admin`. Only admins create
  invitations (already true: `assertIsAdmin` in `sendInvite` /
  `generateShortLivedLink`), and an admin invite counts against the Free limit of 2
  admins: it goes through the existing editor-seat check (`src/utils/seats.ts`,
  admins + contributors) both when the invite is created and when it is redeemed.
  This reverses "admin is never granted by invitation" from `contributor-role.md`.
- **Instance admins do not skip the quota** (closes former open question 2). When open
  signup is on, the baby quota applies to them like everyone else.
- Quota numbers with open signup on and billing off are the Free limits, recorded in
  `open-signup.md` → Default quota.

## Goal

Let a new family (a SaaS signup, or an instance admin on a self-hosted install) create
their baby, invite their partner and, on the SaaS, pick a plan, without ever being
blocked by payment. A brand-new family sees useful empty states instead of blank pages.
Today the app has no way to create a baby at all (it is done by hand in the database).

## Out of scope

- Signup, email verification, social login: `open-signup.md`.
- The plan step's content (Stripe Checkout, founding offer, "ask family to gift it"):
  built with billing (`saas-polish.md` #6, `saas-early-conversion.md` levers 2 and 6).
  This plan only reserves its place in the flow.
- First-photo step (was step 2 in `saas-polish.md` #7): dropped. The first post is
  one tap away from the hub's first-steps card.
- Due date for expecting families (no column exists; `saas-early-conversion.md`
  lever 2 will need one). Birth date stays optional.
- An "admin" option in the admin console's invite form. The server accepts it from
  any admin; only the onboarding step offers it in the UI for now.
- Deleting or transferring babies, account deletion (`saas-polish.md` #13).
- Changing the invitee onboarding page `src/app/baby/[babyId]/onboarding` (nickname +
  relation, used by `signup.ts` and `join-baby.ts`). It stays as is.

## Current state

- `src/utils/actions/baby.ts`: `getBabiesList`, `getBaby`, `setAffiliateLinksEnabled`.
  No create path.
- `babies` has `id, created_at, baby_surname, affiliate_links_enabled`; no owner.
  `baby_access` (`user_id, baby_id, access_level, nickname, relation_to_baby`)
  holds roles (`admin | contributor | viewer`). Birth date and sex live in
  `baby_health_profiles`.
- `src/app/page.tsx`: signed-out → `Landing`; signed-in with zero babies → a static
  "No baby yet / You don't have access to any baby profile yet" card.
- `src/app/baby/[babyId]/page.tsx` (hub): grid of enabled pages; no first-run help.
- Invitations (`src/utils/actions/invite.ts`): `sendInvite` (email) and
  `generateShortLivedLink`; `parseInviteRole` accepts `viewer | contributor` only,
  DB CHECK `invitations_role_not_admin` (`20261206170100_contributor_access.sql`).
  `findValidInvitation` (`src/utils/invitations.ts`) maps anything but `contributor`
  to `viewer`; `grantInvitationAccess` re-checks the editor seat and falls back to
  viewer when seats are full.
- `src/utils/features.ts`: `billing`, `affiliateLinks`, `careRanges`. No `openSignup`.
- `src/utils/plan-limits.ts`: `hasFeature` stub only; `checkLimit` doesn't exist.
- `src/utils/seats.ts`: editor seats (admin + contributor), `checkSeatLimit` always
  allows until billing.
- `src/utils/actions/circles.ts`: `insertCircle` (used by `createCircle` /
  `createSubCircle`) has no count limit.
- `ensureBabyBucket` (`src/utils/actions/storage.ts`, service role, not a
  `'use server'` module) is called lazily by posts, albums and anecdotes.
- Empty states: many pages already have `empty` / `emptyHint` keys and the feed has
  `emptyAdminCta`; coverage and CTAs are uneven.
- Drift vs `CLAUDE.md`: Server Actions live in `src/utils/actions/`, not
  `app/actions/`.

## Approach

Add a privileged `createBaby` Server Action that calls one locked SQL function
(service role only) which checks the baby quota and inserts the baby, its owner, the
creator's admin access and the health profile in a single transaction. Who may call it
is decided by `canCreateBaby(user)`: open signup on → any verified user; off → only
instance admins. The wizard is three small routes: `/onboarding` (create) →
`/onboarding/[babyId]/invite` → `/onboarding/[babyId]/plan` (billing only, built
later), ending at the hub. The baby id after step 1 is a URL slug, per the URL
architecture rule. Admin invitations reuse the invite flow with one more role, gated by
the existing seat check, which reads the default quota from `plan-limits.ts`. Empty
states are an audit of existing pages plus a first-steps card on the hub, all derived
from existing data (no new table).

Alternative rejected: a self-insert RLS policy on `babies` + `baby_access` (flagged
unsafe in `rls.md`; would also let any user bypass the quota through PostgREST).

## Data and migrations

Migration 1, `supabase/migrations/<ts>_babies_owner_and_create_baby.sql`:

- **Pre-check** (run read-only before writing the migration): every baby has at least
  one `admin` row in `baby_access`. If not, Baptiste picks an owner by hand first.
- `babies.owner_id uuid REFERENCES auth.users(id) ON DELETE RESTRICT`, backfilled
  from the oldest `admin` `baby_access` row per baby, then `SET NOT NULL`. Index on
  `owner_id`. RESTRICT because account deletion is a manual admin procedure that
  transfers ownership first (`saas-polish.md` #13).
- Column privileges so only the service role sets ownership:
  `REVOKE INSERT, UPDATE ON public.babies FROM anon, authenticated;`
  `GRANT UPDATE (baby_surname, affiliate_links_enabled) ON public.babies TO authenticated;`
  (the only user-client write today is `setAffiliateLinksEnabled`). Tell the
  `rls.md` owner (batch B3 touches `babies`), see memory "RLS rollout owned elsewhere".
- Function `public.create_baby(p_owner uuid, p_name text, p_relation text,
  p_birth_date date, p_sex public.baby_sex, p_max_babies int) RETURNS uuid`:
  `SECURITY DEFINER`, `SET search_path = ''`. In one transaction:
  `pg_advisory_xact_lock(hashtext('create_baby:' || p_owner))`; count babies with
  `owner_id = p_owner`; if `p_max_babies IS NOT NULL` and count ≥ max, `RAISE
  EXCEPTION 'baby_limit_reached' USING ERRCODE = 'P0001'`; insert `public.users (id)`
  `ON CONFLICT DO NOTHING` (legacy accounts without a profile row); insert `babies
  (baby_surname, owner_id)`; insert `baby_access (user_id, baby_id, access_level
  'admin', relation_to_baby)`; insert `baby_health_profiles (baby_id, birth_date,
  sex, updated_by)`. Returns the new id.
  `REVOKE ALL ON FUNCTION ... FROM PUBLIC, anon, authenticated; GRANT EXECUTE ... TO
  service_role;` (the baseline default privileges grant anon EXECUTE on new functions).

Migration 2, `supabase/migrations/<ts>_invitations_allow_admin.sql`:

- `ALTER TABLE public.invitations DROP CONSTRAINT invitations_role_not_admin;` The
  column is the `role` enum, so `admin | contributor | viewer` are all valid.
  Who may create which role is enforced in the actions (admins only, seat check), and
  `invitations` writes are admin-only in `rls.md`.

Both: no new table, no storage policy change. Regenerate
`src/utils/supabase/database.types.ts`.

## Access and security

- **`createBaby` (new privileged path)**: user from `supabase.auth.getUser()`; never
  accepts an owner, a user id or a baby id from the client. Checks
  `canCreateBaby(user)` then `checkLimit(user.id, 'baby')` (instance admins included),
  then calls `create_baby` through `createAdminClient()`. Service role is required:
  `babies` INSERT is now revoked for `authenticated` and `rls.md` makes `baby_access`
  INSERT service-role only. Per-user in-memory limiter (`src/utils/rate-limit.ts`,
  e.g. 10 per hour).
- **`canCreateBaby(user)`** (`src/utils/instance-admin.ts`, `server-only`): requires
  `user.email_confirmed_at` (always set on autoconfirm self-hosted, meaningful on the
  SaaS), then `openSignup` → true, else `isInstanceAdmin(user)`.
- **`isInstanceAdmin(user)`**: reads `process.env.INSTANCE_ADMIN_EMAILS` at call time
  (same reason as `features.ts`), compares with `user.email` from the verified
  `getUser()`. The list never reaches the client; Server Components pass a boolean.
- **Admin invitations**: `parseInviteRole` accepts `admin`; the caller is already
  checked by `assertIsAdmin`; `assertEditorSeatAvailable` runs for `admin` as for
  `contributor` (both are editor seats). `findValidInvitation` returns `admin` from the
  row (service role read, never from the client). `grantInvitationAccess` re-checks the
  seat at redemption; seats full → joins as viewer, as contributors do today. A
  privilege escalation path would need a non-admin to create an invitation row, which
  the actions and `rls.md` already forbid.
- **Seat and circle limits**: `checkSeatLimit` (`seats.ts`) and the new circle check
  read their maximum from `plan-limits.ts`: unlimited when open signup and billing are
  off (self-hosted unchanged), Free values when open signup is on.
- **`/onboarding`**: authenticated (proxy default); redirects to `/` when
  `canCreateBaby` is false.
- **`/onboarding/[babyId]/invite` and `/plan`**: `getUserAccess(babyId)` must be
  `admin`, else `notFound()` (same "not found" as other baby pages for non-members).
- **Hub first-steps card**: read with the user client after the hub's existing access
  checks; counts only (members, posts), no other family's data.
- Risk to note: the instance-admin role is email based. If a listed email has no
  account yet on an invite-only install with confirmations off, any invitee could
  register with it. Mitigation: create the admin account first (see step 12 docs).

## Steps

1. **Flags and instance admin helper** — add `openSignup` (`ENABLE_OPEN_SIGNUP ===
   'true'`) to `Features`; create `isInstanceAdmin` and `canCreateBaby`; document
   `ENABLE_OPEN_SIGNUP` and `INSTANCE_ADMIN_EMAILS` in `.env.local.example` and add
   both by name to `docker-compose.portainer.yml`. Nothing uses them yet. — files:
   `src/utils/features.ts`, `src/utils/instance-admin.ts`, `.env.local.example`,
   `docker-compose.portainer.yml`
2. **Migration 1** — owner, grants, `create_baby`; regenerate types. — files:
   `supabase/migrations/<ts>_babies_owner_and_create_baby.sql`,
   `src/utils/supabase/database.types.ts`
3. **Default quota in `plan-limits.ts`** — `checkLimit(ownerId, kind)` returning
   `{ max: number | null }` for `baby`, `editor_seat` and `circle`: billing off + open
   signup off → `null` (unlimited); billing off + open signup on → the Free values in
   `open-signup.md` → Default quota (1 baby, 2 admins, 2 circles); billing on → Free
   values until `saas-polish.md` #6 replaces them with the owner's plan. Wire
   `checkSeatLimit` in `seats.ts` to it (owner looked up from `babies.owner_id`) and add
   the circle check in `insertCircle`. Update both files' header comments. — files:
   `src/utils/plan-limits.ts`, `src/utils/seats.ts`, `src/utils/actions/circles.ts`
4. **`createBaby` action** — validate name (`normalizeText`, new
   `INPUT_LIMITS.babyName`), relation (`INPUT_LIMITS.relationToBaby`), optional birth
   date (`isValidDay`, not in the future), optional sex (`baby_sex` enum); call the
   RPC with `checkLimit(user.id, 'baby').max`; map `baby_limit_reached` to
   `actionError('babyLimitReached')`; then `ensureBabyBucket(babyId)` (log and continue
   on failure: posts, albums and anecdotes re-ensure it; builder confirms `/api/upload`
   copes with a fresh baby); `revalidatePath('/', 'layout')`; redirect to
   `/onboarding/${babyId}/invite`. Pino child logger with `userId`, then `babyId`. —
   files: `src/utils/actions/baby.ts`, `src/utils/input-limits.ts`,
   `src/utils/actions/errors.ts` (if keys are registered there)
5. **Admin invitations** — migration 2; `INVITE_ROLES` gains `admin` (update the
   comment); `findValidInvitation` and `ValidInvitation.role` carry `admin`;
   `grantInvitationAccess` treats `admin` like `contributor` for the seat re-check and
   the viewer fallback. Admin console UI unchanged. — files:
   `supabase/migrations/<ts>_invitations_allow_admin.sql`, `database.types.ts`,
   `src/utils/actions/invite.ts`, `src/utils/invitations.ts`
6. **`/onboarding` (step 1)** — Server Component: `getAuthUser`, `canCreateBaby` else
   redirect `/`; if the quota is already reached, show the limit message instead of
   the form (upgrade prompt comes with billing). Client form posts to `createBaby`:
   baby name, birth date (optional), sex (optional), creator's relation to the baby.
   Progress indicator shows 2 or 3 steps depending on `billing`. — files:
   `src/app/onboarding/page.tsx`, `src/app/onboarding/_components/create_baby_form.tsx`,
   `src/app/onboarding/loading.tsx`, `src/app/onboarding/error.tsx`
7. **`/onboarding/[babyId]/invite` (step 2)** — admin check; invite the partner by
   email (`sendInvite`) or copy a link (`generateShortLivedLink`, 72 h), role `admin`
   by default with `contributor` as the alternative. When the seat limit is reached,
   say so and offer viewer. "Skip" and "Continue" both go to `nextStepAfterInvite`. —
   files: `src/app/onboarding/[babyId]/invite/page.tsx`,
   `src/app/onboarding/[babyId]/invite/_components/*`
8. **Plan step slot** — no page yet. Add a single helper `nextStepAfterInvite(babyId)`
   returning the hub URL, with a comment pointing at `saas-polish.md` #6. Rule for
   when it is built: only when `billing` is on; Free preselected; "Continue with Free"
   always available; never blocks on payment (`saas-early-conversion.md` lever 6). —
   files: `src/app/onboarding/[babyId]/_lib/next-step.ts`
9. **Home** — zero babies: `canCreateBaby` → `redirect('/onboarding')`; otherwise the
   empty card says to ask the family for an invite link. With babies and
   `canCreateBaby`: an "Add a baby" entry linking to `/onboarding`. — files:
   `src/app/page.tsx`
10. **Hub first-steps card** — shown to admins while the baby has only one member or no
    posts; items: invite family (admin page), first post (feed), add birth date (health)
    when missing. Each item disappears when done; the card disappears when all are done.
    No new table. — files: `src/app/baby/[babyId]/page.tsx`, a small loader next to it
    (counts via the user client)
11. **Empty-state audit** — feed, albums, anecdotes, calendar, buy-list, inventory,
    todo, tracker, guess, health, recaps: each empty list shows text plus a primary
    CTA for members who can write (admin, or contributor where the page allows it) and
    a passive hint for viewers. Reuse the existing `empty` / `emptyHint` /
    `emptyAdminCta` keys; only fill gaps. — files: the `*_view.tsx` / page components
    of those routes
12. **Docs** — update `docs/features/Onboarding.md` (family creation wizard next to the
    invitee step), `docs/features/Contributor role.md` (admin invitations now allowed,
    seat-checked), `docs/architecture/Authentication.md` ("invitations only" →
    instance admins create babies), `docs/guides/Deploying.md` (setting
    `INSTANCE_ADMIN_EMAILS`, bootstrapping the first account in Supabase Studio "Add
    user" before listing it), `docs/architecture/Data model.md` (`owner_id`). Link from
    the docs hub if a new note is added. — files: listed

Each step is one Conventional Commit plus the `CHANGELOG.md` follow-up. Steps 1–5 have
no UI and can land before the design is done.

## Translations

New keys in `messages/en.json` and `messages/fr.json`:
- `onboarding.progress`, `onboarding.create.{title,description,babyName,birthDate,birthDateHint,sex,sexFemale,sexMale,sexUnset,relation,relationPlaceholder,submit,limitReached}`
- `onboarding.invite.{title,description,email,send,sent,copyLink,copied,roleAdmin,roleContributor,seatsFull,skip,continue}`
- `home.{noBabiesInviteOnly,addBaby}` (replace `noBabiesDescription` text)
- `babyHub.firstSteps.{title,invite,firstPost,birthDate}`
- `serverErrors.{babyLimitReached,cannotCreateBaby,circleLimitReached}`
- Empty-state gaps found in step 11 (listed by the builder in the commit).

## Design

To be completed by the designer subagent.

Screens: `/onboarding` (create form + progress), `/onboarding/[babyId]/invite`
(role choice, seats-full state), home zero-babies card and "Add a baby" entry, hub
first-steps card, empty-state pattern (icon + text + CTA) applied across pages. Wait
for Baptiste's redesign direction (`saas-polish.md` → Design).

## Risks and open questions

- **Owner backfill**: a baby with no admin makes `SET NOT NULL` fail. The pre-check in
  Data and migrations catches it before the migration is written.
- **Column grants on `babies`** overlap `rls.md` B3 (owned by someone else).
  Coordinate before applying.
- **Email-based instance admin** (see Access and security). Accepted per the decision;
  documented bootstrap order.
- **"2 admins" is the editor-seat limit**: `seats.ts` counts admins and contributors
  together, so on the Free quota an admin partner uses the last editor seat and no
  contributor can be added. That matches the existing seat model; flag it if Baptiste
  meant admins only.
- **Advisory lock key** uses `hashtext`, so two owners can collide and wait on each
  other briefly. Harmless at this scale.

No open questions left; all closed in Decisions (2026-12-07).

## How to verify

1. Self-hosted mode (`ENABLE_OPEN_SIGNUP` unset): a user listed in
   `INSTANCE_ADMIN_EMAILS` with zero babies lands on `/onboarding`, creates a baby, is
   admin on it, `babies.owner_id` is their id, the health profile has the birth date.
   Seats and circles stay unlimited.
2. Same mode, a user **not** listed: home shows the "ask for an invite" card;
   `/onboarding` redirects to `/`; calling `createBaby` from the console returns
   `cannotCreateBaby`.
3. Open signup on, billing off: a verified user (instance admin or not) creates one
   baby; a second attempt shows `babyLimitReached`. Two parallel submits create only
   one baby. A third circle is refused.
4. Invite step: a non-admin of the baby (and a non-member) opening
   `/onboarding/<babyId>/invite` gets 404. The partner's admin invite arrives and they
   join as admin. With open signup on and 2 editor seats taken, creating another admin
   invite is refused, and an admin link minted earlier joins as viewer.
5. A contributor or viewer calling `sendInvite` / `generateShortLivedLink` with role
   `admin` is refused.
6. PostgREST with a user JWT: `INSERT` into `babies` and `UPDATE babies SET owner_id`
   are refused; `rpc/create_baby` is refused for `anon` and `authenticated`.
7. Billing off: the wizard ends at the hub after the invite step; nothing mentions
   plans.
8. Hub: a new baby shows the first-steps card to its admin only; items disappear as
   they are done. Each audited page shows its empty state with the right CTA for
   admin, contributor and viewer.
9. Existing families: home, hub, invites and invitee onboarding behave as before.
10. `pnpm typecheck` and `pnpm lint` pass.
