# Account deletion (GDPR erasure)

Status: draft — needs design
Approved by:

Supersedes `saas-polish.md` #13 (account deletion) and the `users.deletion_requested_at`
item of its "Data and migrations". Depends on `abuse-protection.md` step 6 (the
`disableAccess` primitive and token-resolver check); if that step hasn't landed, build it
first exactly as specified there. Uses `billing.md` (`babies.owner_id`, `subscriptions`,
`billing_customers`, `storage_usage`), `gift-pro.md` (`pro_gifts`, `payer_user_id`),
`s3-storage.md` (`removePrefix`), `backups.md` (deletion register) and `onboarding.md` (`isInstanceAdmin`) when they exist;
each step says what to do if they don't yet.


## Decisions (2026-12-07, Baptiste)

- Posts, stories and anecdotes the user wrote in other families are deleted with their media (default kept).
- The purge stays a manual instance-admin button at `/settings/deletions`; no timer.
- No prorated refund: subscriptions cancel at period end; say so in the terms.
- Backup register: the app writes it to the main bucket and the nightly job copies it (default kept).

## Goal
Any user can delete their account from Settings. After a 30-day grace period during which
they can still log in and cancel, everything that is theirs is erased for good: their
account, the babies they own and nobody takes over, their posts and stories in other
families, their media, their Stripe customer. Other families keep their shared records.
The erasure also survives a backup restore. This is GDPR Art. 17 for the SaaS, and the
same feature for self-hosted families.

## Out of scope
- Ownership transfer outside deletion (a "give this baby to another admin" button). Only
  the transfer that deletion needs is built here.
- A background job runner. Purges are run by an instance admin from a page (see
  Approach); an automatic timer is open question 2.
- Deleting another person's account on request (support case): the instance admin can
  use the same purge, but there is no UI to request it for someone else.
- Illegal-content takedown and reporting to authorities (`abuse-protection.md` out of
  scope too).
- Backup retention, delete propagation to the backup bucket and the restore runbook:
  `backups.md`. This plan writes the deletion register entries that plan defines and
  replays.
- Pino/container log retention (privacy policy topic, `public-pages.md`).

## Current state
- No deletion path. `saas-polish.md` #13 planned a soft delete that bans the user and an
  admin restore on request; it was never built.
- Settings (`src/app/settings/page.tsx`) composes `AccountCard`, `DataExportCard`,
  `BabySettingsCard`, `ApiTokensCard`, notifications, theme. The settings password change
  (`changePassword` in `src/utils/actions/reset-password.ts`) re-checks the current
  password with `signInWithPassword` behind `hitLoginLimiters`: the pattern to copy for
  confirmation.
- Data export ships (`docs/features/Data export.md`, `src/utils/actions/export.ts`,
  `src/utils/export/collect.ts`). Its member scope ("rows they created or authored", with
  the media paths taken from those rows) is the model for "your contributions" here.
- Foreign keys to the user (from migrations and `database.types.ts`):
  - `ON DELETE CASCADE` from `public.users` / `auth.users`: comments, comment/post/story
    reactions, poll votes, post/story views, notifications, notification preferences and
    settings, data exports, `circles_access`, `api_tokens`, `oauth_grants`,
    `project_access`, `public.users` itself (from `auth.users`).
  - `ON DELETE SET NULL`: `posts`, `stories`, `story_highlights`, `anecdotes`, `albums`,
    `album_shares`, `polls`, `events`, `guess_questions`, `care_events`, health tables,
    `inventory_items`, `todo_lists`, `todo_items`, `baby_recaps`, `bug_reports`,
    `invitations.used_by`.
  - **No action (blocks `auth.admin.deleteUser`)**: `baby_access.user_id`,
    `push_subscriptions.user_id` (both to `public.users`), `guesses.user_id` (to
    `auth.users`).
- Foreign keys to `babies` without cascade (block deleting a baby): `circles.baby_id`,
  `circles_access.baby_id`, `invitations.baby_id` (baseline). Everything else cascades.
- Storage: one bucket per baby (name = baby id), service role only; deletes through
  `removeStorageObjects` (`src/utils/actions/storage.ts`). Bug-report screenshots are
  served by `src/app/api/bug-reports/[...path]`. `s3-storage.md` adds a backend with
  `remove()` and `removePrefix(bucket)`.
- `src/utils/supabase/auth.ts` `getAuthUser()` caches the verified user 5 s per access
  token; the proxy (`src/utils/supabase/middleware.ts`) calls `getUser()`.
- `20261027090000_create_api_tokens.sql` has a trigger that revokes a user's API tokens
  when their `baby_access` rows go away.
- Planned but not built: `babies.owner_id` (`billing.md` migration 1, `ON DELETE
  RESTRICT`; `onboarding.md` also adds it), `subscriptions` (`owner_user_id` cascade,
  `payer_user_id` set null), `billing_customers` (cascade), `pro_gifts` (`owner_id`
  cascade, `giver_user_id` set null), `storage_usage` (cascade from `babies`).
- `backups.md` (draft, supersedes `saas-pre-launch.md` #3) defines the deletion register
  (`registers/deletions/<date>-<userId>.json`), propagates `remove()` / `removePrefix()`
  to the backup bucket, and replays the register after a DB restore. It expects this
  feature to write the register.
- CLAUDE.md drift: actions live in `src/utils/actions/`; no `@/utils/supabase/client`.

## Approach
Two phases. **Request** (user, in Settings): after offering the export, the user reviews
what will happen to each baby they own, picks a new owner where another admin exists,
confirms with their password, and the server immediately cuts their access: it snapshots
and removes their `baby_access` / `circles_access` rows, revokes API and OAuth tokens,
deletes push subscriptions, sets Stripe subscriptions they pay to cancel at period end,
signs out every session and writes `app_metadata.deletion_scheduled_for`. They can still
log in, but the proxy sends them to one page: "your account will be deleted on <date>"
with **Cancel deletion**, which restores the snapshot. **Purge** (instance admin, from a
small page listing due requests): transfer or delete each owned baby, delete the user's
expression content in other families with its media, cancel and delete Stripe data,
append to the deletion register, then `auth.admin.deleteUser`. Each purge step is
idempotent so a failed purge can be re-run.

What is deleted vs kept in families the user doesn't own (default, open question 1):
- **Deleted**: posts (with polls and media), stories and highlights (with media),
  anecdotes (with media), comments, reactions, poll votes, guesses, views,
  notifications, push subscriptions, bug reports and screenshots. This is the user's own
  expression.
- **Kept, author removed** (FK `SET NULL`, already in place): tracker entries, health
  rows, inventory, to-dos, calendar events, albums and their photos, recaps, guess
  questions, share links. These are the baby's records; deleting them would break the
  family's history (a feeding log with holes). The confirmation screen says so.

Alternatives not chosen: the old "ban + admin restores on request" (support load, and a
hijacked account can't be rescued by its owner); deleting at once with no grace
(irreversible on a mis-click; the export is offered but not everyone takes it); keeping
access during the grace period (every notification, email and member list would need a
"pending deletion" filter).

## What happens to babies the user owns
Decided at request time, stored in the request, re-checked at purge.

| Situation | Choice offered | At purge |
|---|---|---|
| Another admin exists | New owner among the other admins (default: the oldest admin), or delete the baby | `babies.owner_id` = new owner; unexpired `pro_gifts` with this `baby_id` move to the new owner; new owner emailed |
| No other admin | None: the baby will be deleted. UI suggests promoting someone to admin first (link to `/baby/[babyId]/admin`) and cancelling | Baby deleted with its storage |
| Billing off (self-hosted) | Same rules | Same; no Stripe or gift steps |

Re-check at purge: if the chosen owner is no longer an admin of that baby, take the
oldest remaining admin; if there is none, do **not** delete a baby the user wanted
transferred: mark the request `needs_review` and stop (instance admin decides).

The new owner becomes responsible for the plan: the deleting user's subscription ends,
so with billing on the baby falls to the new owner's plan (Free unless they pay). Per
`billing.md` downgrade rules nothing is removed; uploads stop if over quota. The new
owner's email says so.

During the grace period the owner has no `baby_access` row; `owner_id` is unchanged, so
the baby keeps the owner's plan until purge. A baby with no other admin has no admin for
up to 30 days; members can still read and post per their role.

Emails at request time (all through Resend, `src/utils/email.ts`):
- the user: deletion scheduled for <date>, log in to cancel, export your data first;
- each chosen new owner: "you will become the owner of <baby> on <date>";
- every member of a baby that will be deleted: "<baby>'s journal will be deleted on
  <date>; export your contributions from Settings before then." This is a broadcast to
  the user's own baby members only (risk noted below).

## Stripe and gifts (only when `getFeatures().billing`)
- **Request**: every `subscriptions` row with `payer_user_id = user` and an active
  status → `cancel_at_period_end = true` in Stripe (webhook syncs our row). Store the ids
  in the request. Covers the user's own Pro and recurring gifts they pay for other
  owners.
- **Cancel deletion**: for those ids, if still `active` and before period end, set
  `cancel_at_period_end = false`.
- **Purge**: cancel immediately any subscription still active where the user is payer or
  owner (`stripe.subscriptions.cancel`, no proration refund by default, open question 3);
  then `stripe.customers.del(stripe_customer_id)` from `billing_customers`. Stripe keeps
  invoices and payments under its own legal retention; our accounting reads them from
  Stripe. `billing_customers`, `subscriptions` (owner) cascade with the user;
  `payer_user_id` / `giver_user_id` set null, so a gift the user gave stays with its
  beneficiary.
- **Gifts received**: unexpired `pro_gifts` for transferred babies move to the new owner
  (`gift-pro.md` risk "ownership transfer would need to move gift periods"); the rest
  cascade.
- Stripe failures make the purge stop before `deleteUser` (retry later), never skip.

## Deletion register (for backups)
Shape and location come from `backups.md` ("Deletion register"): one object per
hard-deleted account, `registers/deletions/<yyyy-mm-dd>-<userId>.json`, holding
`{ userId, babyIds, deletedAt }` where `babyIds` are the babies deleted. This plan adds
one optional field, `transfers: [{ babyId, newOwnerId }]`, so a replay against a backup
older than the request still knows the transfers. Ids only: no names, emails or
content. It lives outside the database, so a
DB restore can't roll it back, and `backups.md`'s runbook replays it after any restore
by re-running this plan's purge ("purge now") for each listed user. Replay takes the
baby decisions from the register entry, not from the restored request row (which may
not exist in an older backup); any other baby the restored user owns goes to
`needs_review`. Already-deleted storage and an already-deleted Stripe customer count as
done.

Writing it from the app (coordination with `backups.md`, see open question 4):
- `backups.md` gives the app's S3 user only `DeleteObject` + `ListBucket` on the backup
  bucket, excluding `registers/*`. So the purge writes the entry to the **primary**
  bucket under `registers/deletions/` with the storage backend's `put`, and the
  nightly backup job must copy `registers/` to the backup bucket like any other key.
  `backups.md` step 4 needs that one line.
- Before the S3 switch (Supabase Storage), the primary is not independent of a DB
  restore, so the purge also emails the JSON to `INSTANCE_ADMIN_EMAILS` (always, as a
  second copy; one short email per purged account).

Media deleted one by one (the user's posts in other families) needs no register line:
`backups.md` propagates `remove()` to the backup bucket, and a replayed purge deletes
the restored rows again.

## Data and migrations
Pattern for new tables: RLS on, no policy, `REVOKE ALL ... FROM anon, authenticated`,
`GRANT ALL ... TO service_role` (as `20261206150000_data_exports.sql`). Regenerate
`src/utils/supabase/database.types.ts` after each migration (`mise run update_types`).

1. `<ts>_deletion_foreign_keys.sql` (safe on today's data, no rows change):
   - `baby_access.user_id`, `push_subscriptions.user_id` → `ON DELETE CASCADE`;
     `guesses.user_id` → `ON DELETE CASCADE`.
   - `circles.baby_id`, `circles_access.baby_id`, `invitations.baby_id` →
     `ON DELETE CASCADE`.
   - `babies.owner_id` stays `ON DELETE RESTRICT` (`billing.md`): the purge must
     transfer or delete every owned baby first, and the database enforces it.
2. `<ts>_account_deletion.sql`:
   - `account_deletion_requests`: `user_id uuid PK REFERENCES public.users ON DELETE
     CASCADE`, `requested_at timestamptz NOT NULL DEFAULT now()`, `scheduled_for
     timestamptz NOT NULL`, `status text NOT NULL CHECK (status in ('pending',
     'purging','needs_review'))`, `baby_decisions jsonb NOT NULL` (`[{ baby_id, action:
     'transfer'|'delete', new_owner_id }]`), `access_snapshot jsonb NOT NULL` (the
     removed `baby_access` and `circles_access` rows), `stripe_subscription_ids text[]
     NOT NULL DEFAULT '{}'`, `last_error text`, `updated_at`. Index on `scheduled_for`.
   - Service role only. No register table: the register lives outside the database
     (see Deletion register).
- No change to `users` (the old `users.deletion_requested_at` idea is replaced by the
  request table plus `app_metadata`, because `users` has `GRANT ALL` for `authenticated`
  without RLS until `rls.md` lands, so a user could clear their own flag).

## Access and security
- **`getDeletionPreview()`** (Server Action, `src/utils/actions/account_deletion.ts`):
  `getUser()`; service-role reads scoped to `user.id`: babies where `owner_id = user.id`
  with their other admins (names only) and member counts; counts of the user's posts,
  stories, anecdotes in other babies; whether they pay a subscription. Before
  `owner_id` exists, "owned" = babies where the user is the only admin, and babies with
  other admins get the transfer choice among those admins.
- **`requestAccountDeletion(formData)`**: `getUser()`; current password re-check exactly
  like `changePassword` (same `hitLoginLimiters`; social-only users when social login
  exists: `last_sign_in_at` within 5 minutes, else "sign in again"); typed confirmation
  (the word shown on screen); per-user limiter 3/day (`createRateLimiter`). Decisions
  validated server-side: every owned baby must have a decision, `new_owner_id` must be a
  current admin of that baby and not the user. Then, service role: insert the request
  (`ON CONFLICT DO NOTHING`, a second request is a no-op), snapshot and delete the
  user's `baby_access` and `circles_access` rows (the existing trigger revokes API
  tokens), call `disableAccess(user.id)` from `abuse-protection.md` step 6 without the
  ban (revoke OAuth grants, delete push subscriptions, end all sessions), Stripe
  cancel-at-period-end, set `app_metadata.deletion_scheduled_for` with
  `auth.admin.updateUserById`, send the emails, sign out the current session, redirect
  to `/login?message=deletionScheduled`.
- **Pending state**: the proxy reads `user.app_metadata.deletion_scheduled_for` from the
  `getUser()` it already does (no extra query; app metadata is not user-writable) and
  redirects every page except `/account/deletion`, `/auth/*` and logout to
  `/account/deletion`. Server Actions need no new check: with no `baby_access` row every
  baby-scoped check already fails, and `createApiToken` / OAuth consent require admin
  of a baby. The export card is not offered there (it would contain the account only).
- **`cancelAccountDeletion()`**: `getUser()`; request must exist with status `pending`;
  re-insert the snapshot rows (`ON CONFLICT DO NOTHING`, skipping babies or circles that
  no longer exist), revert Stripe cancel flags, clear `app_metadata`, delete the request,
  email "deletion cancelled", `revalidatePath('/', 'layout')`. Owner status was never
  removed, so it comes back as it was. API tokens stay revoked (the user creates new
  ones).
- **Purge page `/settings/deletions`** and actions `listDeletionRequests()` /
  `purgeAccount(userId)` / `purgeDueAccounts()`: `getUser()` then `isInstanceAdmin(user)`
  (`onboarding.md` step 1: verified email listed in `INSTANCE_ADMIN_EMAILS`; build it
  here if not landed), otherwise `notFound()` / `unauthorized`. Lists user id, request
  date, scheduled date, status, last error, number of babies to delete or transfer (no
  content). `purgeAccount` refuses requests not yet due unless the admin ticks "purge
  now" (for a support request with identity verified out of band).
- **Purge** (`src/utils/account-purge.ts`, server-only, service role, not a
  `'use server'` module): claim with `UPDATE ... SET status = 'purging' WHERE status =
  'pending' AND scheduled_for <= now() RETURNING` (or `needs_review` re-run by the
  admin), so two clicks can't run it twice. Steps, each idempotent:
  0. Write the register entry (babies to delete, transfers) before anything is
     deleted; rewriting it on a re-run is harmless.
  1. Owned babies: re-check and transfer (`owner_id` update through the service role,
     allowed by `billing.md`'s guard trigger; gifts moved) or delete: storage (`removePrefix(babyId)`, or on Supabase Storage list + remove
     + `deleteBucket`), then `DELETE FROM babies` (cascades, `storage_usage` included).
  2. Expression content in other babies: select the user's `posts`, `stories`,
     `story_highlights`, `anecdotes`, `bug_reports`; collect media paths the same way
     the export does for those tables; remove the objects
     with `removeStorageObjects` (and forget them in `storage_usage`); delete the rows.
     Reuse the existing core delete code in `posts.ts`, `stories.ts`, `anecdotes.ts`
     where it is separable from its session check; otherwise add service-role
     `*-core` helpers next to them rather than duplicating path logic.
  3. Stripe (billing on): cancel remaining subscriptions, delete the customer.
  4. Capture the email for the final message, then `auth.admin.deleteUser(userId)` (hard delete,
     `shouldSoftDelete` false). The cascades remove everything else, the request row
     included.
  5. Email "your account has been deleted" to the captured address; nothing about the
     user stays except the register ids.
  Any failure: status `needs_review`, `last_error` (message only, no content), log with
  `userId`; nothing after the failing step runs.
- **Service-role use**: preview reads, request, cancel, purge and the admin page.
  Needed because the new tables are service-role only, storage is service-role only,
  and deleting an auth user is an admin API call. Every query is scoped by the session
  user's id or, on the admin page, gated by `isInstanceAdmin`.
- **Irreversible**: step 1 deletes and step 4 hard-deletes. Mitigations: 30-day grace,
  export offered first, emails to everyone who loses something, purge is a manual
  click, register kept.

## Steps
Each step is one Conventional Commit plus the `CHANGELOG.md` follow-up, and leaves the
app working.

1. **FK migration** — migration 1; regenerate types. — files:
   `supabase/migrations/<ts>_deletion_foreign_keys.sql`,
   `src/utils/supabase/database.types.ts`
2. **Request table** — migration 2; regenerate types. — files:
   `supabase/migrations/<ts>_account_deletion.sql`, `database.types.ts`
3. **Purge core** — `src/utils/account-purge.ts` with the five purge steps; separable
   service-role delete helpers for posts, stories, anecdotes and bug reports if the
   existing actions don't expose one; register writer (`src/utils/deletion-register.ts`:
   `put` to `registers/deletions/` in the primary bucket plus the email copy). Billing and gift parts are no-ops when
   `billing` is off or the tables don't exist yet; with no `owner_id` column yet, owned =
   sole-admin babies. — files: `src/utils/account-purge.ts`,
   `src/utils/deletion-register.ts`, `src/utils/actions/posts.ts`, `stories.ts`,
   `anecdotes.ts`, `bug_reports.ts` (core extraction only), `src/utils/email.ts`
4. **Request / cancel actions and pending redirect** — `getDeletionPreview`,
   `requestAccountDeletion`, `cancelAccountDeletion`; proxy redirect on
   `app_metadata.deletion_scheduled_for`; `/account/deletion` page (server component
   loading the request; cancel button); emails (scheduled, new owner, members of a
   deleted baby, cancelled). — files: `src/utils/actions/account_deletion.ts`,
   `src/utils/supabase/middleware.ts`, `src/app/account/deletion/page.tsx`,
   `src/utils/email.ts`
5. **Settings UI (after design)** — "Delete my account" card in Settings: step 1 export
   (links to the existing `DataExportCard` flow), step 2 per-baby review and owner pick,
   step 3 consequences list, password and typed confirmation. — files:
   `src/app/settings/page.tsx`, `src/app/settings/_components/delete_account_card.tsx`
6. **Instance admin purge page** — `/settings/deletions` list and purge buttons. —
   files: `src/app/settings/deletions/page.tsx`, `src/utils/actions/account_deletion.ts`
7. **Docs and plan hygiene** — new `docs/features/Account deletion.md` (flow, what is
   deleted vs kept, grace period, purge procedure, register and restore replay, support
   case) linked from `docs/Le petit monde.md` and `docs/features/Settings and
   profile.md`; `docs/architecture/Data model.md` (FK changes); privacy policy inventory
   in `public-pages.md` gets the request table and the register. `saas-polish.md` #13
   already points here. In `backups.md`: nightly job copies `registers/` from the
   primary, the optional `transfers` field, and a pointer to this plan from its
   "account-deletion feature" out-of-scope line.
8. Manual verification (below), then `## Status: implemented` and move to `done/`.

## Translations
`messages/en.json` and `messages/fr.json`:
- `settingsPage.deleteAccount.*`: title, intro, exportFirst, exportCta, babiesTitle,
  transferTo, deleteBaby, noOtherAdmin, promoteHint, keptTitle, keptList, deletedTitle,
  deletedList, billingNotice, passwordLabel, typeToConfirm, confirmWord, submit,
  scheduled.
- `accountDeletion.*` (pending page): title, body (`{date}`), cancel, cancelled,
  logout.
- `auth.deletionScheduled` (login message).
- `instanceAdmin.deletions.*`: title, empty, columns, purge, purgeNow, needsReview,
  lastError, purged.
- `serverErrors.deletionDecisionInvalid`, `serverErrors.deletionAlreadyRequested`,
  `serverErrors.deletionNotDue`.
- Email subjects and bodies: `emails.deletionScheduled`, `emails.deletionCancelled`,
  `emails.deletionDone`, `emails.newOwner`, `emails.babyWillBeDeleted` (whatever
  namespace `src/utils/email.ts` uses today).

## Design
To be completed by the designer subagent.

Screens and the data they need:
- Settings "Delete my account" entry and multi-step flow: export offer; list of owned
  babies with other admins (name, role) and member counts, owner picker or "will be
  deleted"; what is deleted vs kept elsewhere (counts of posts/stories/anecdotes);
  billing notice when the user pays; password + typed confirmation.
- `/account/deletion` pending page: date, cancel, log out.
- Instance admin `/settings/deletions` list.

## Risks and open questions
Risks:
- Irreversible deletion (purge steps 1 and 4); see mitigations above.
- Emails to all members of a baby that will be deleted: one message per member, from a
  user action, at most once per request (limiter 3/day).
- Session end at request: relies on `abuse-protection.md` step 6 (spike on how GoTrue
  ends another user's sessions). Until verified, the 5 s `getAuthUser` cache and the
  JWT lifetime bound how long an old tab keeps working; it has no `baby_access` anyway.
- Before `rls.md` lands, an authenticated user could re-insert their own `baby_access`
  through PostgREST during the grace period (existing launch gate; the purge deletes it
  anyway).
- Content kept "author removed" still contains what the user typed in tracker notes,
  events, to-dos. Stated on the confirmation screen and in the privacy policy.
- Backups taken before the purge hold the data until they expire; the register replay
  in `backups.md` is what keeps a restore compliant.

Open questions:
1. **Posts, stories and anecdotes in other families**: delete them (default, erasure) or
   keep them anonymised as family memories ("Former member")? Or let the user choose
   per family?
2. **Purge trigger**: manual button for the instance admin (default, matches the
   "no job runner" decision), or an in-process daily timer (`instrumentation.ts`) that
   purges due requests automatically?
3. **Refunds**: immediate cancel at purge with no prorated refund (default; the
   subscription was already set to end at period end, so normally nothing is left), or
   refund unused time?
4. **Register location**: write it to the primary bucket and have `backups.md`'s nightly
   job copy `registers/` (default), or give the app's S3 user `PutObject` on the backup
   bucket's `registers/deletions/` only?

## How to verify
1. User with no owned baby (viewer elsewhere): export, then request deletion → logged
   out; login lands on `/account/deletion`; any other URL redirects there; their API
   token gets 401 on `/api/mcp`; no push arrives; other members no longer see them in
   member lists.
2. Cancel → back on `/`, same babies, same roles, same circles; Stripe subscription (test
   mode) no longer set to cancel.
3. Owner with another admin, picks that admin: new owner gets the email; after purge
   `babies.owner_id` = new owner, baby and media intact, gifts moved, deleting user's
   posts in that baby gone, tracker entries kept with no author.
4. Owner, sole admin, viewers present: viewers get the "will be deleted" email; after
   purge the baby rows, bucket (or S3 prefix) and `storage_usage` rows are gone.
5. Chosen new owner demoted before purge with no other admin → request `needs_review`,
   nothing deleted.
6. Purge twice in parallel (two tabs) → one runs, the other is a no-op. Fail Stripe
   (bad key) → `needs_review`, user still exists, re-run works.
7. After purge: no `auth.users` / `public.users` row; the register object exists in
   `registers/deletions/` and the instance admin got its email copy; Stripe customer deleted; login says
   invalid credentials.
8. User without access: a non-instance-admin calling `purgeAccount` or opening
   `/settings/deletions` gets 404 / `unauthorized`; `requestAccountDeletion` with a
   `new_owner_id` who is a viewer, or a baby the user doesn't own, is refused; wrong
   password → `currentPasswordWrong`, 6th try throttled; via PostgREST with an
   authenticated JWT, `select` on `account_deletion_requests` is denied.
9. Billing off (self-hosted): whole flow works, no Stripe calls.
10. `pnpm typecheck` and `pnpm lint` pass.

## Note from photo-submissions.md (2026-12-09)
Deleting a user cascades their pending `photo_submissions` rows, but not their files in Storage. The purge must also remove the `submissions/<userId>/` folder in each baby bucket. Approved items stay in `album_photos` and their `submitted_by` becomes null (`ON DELETE SET NULL`), so the credit disappears.
