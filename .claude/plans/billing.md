# Billing: Stripe, plan limits, storage usage

Status: draft — needs design
Approved by:

## Goal
Turn the SaaS free/paid split into real behaviour: families pay for Pro with Stripe (Checkout + Customer Portal), the owner's plan is read from webhook state, and the Free limits (1 baby, 2 admins per baby, 2 circles per baby, no contributors, storage quota) plus the Pro-only features already behind `hasFeature()` are enforced. All of it only when `ENABLE_BILLING=true`. Self-hosted installs (billing off) keep everything unlimited.

This plan **supersedes** `saas-polish.md` → "Data and migrations" (the `owner_id`, `subscriptions`, `stripe_events`, storage-usage and limit-check items) and `saas-polish.md` #6 "Stripe billing". The rest of `saas-polish.md` (signup, onboarding wizard with `createBaby`, `/pricing`, landing, legal, account deletion) stays there.

## Decisions (2026-12-07)
Answers to this plan's open questions (Baptiste, 2026-12-07); all closed:
- **Prices**: USD $4.99/mo or $49/yr; CAD CA$6.99/mo or CA$69/yr; founding $39 / CA$55.
- Storage: **1 GB Free, 50 GB Pro**, summed over all the owner's babies.
- **Single Pro tier, no Family**: 4.99 €/mo or 49 €/yr (USD and CAD price points under Currency below).
- **Stripe Tax on** (`automatic_tax`, billing address collected in Checkout).
- **1 baby on Free; a 2nd baby requires Pro** (`canCreateBaby`).
- **Currency**: Canada pays in **CAD** (country detection); elsewhere `fr` → **EUR**, `en` → **USD**.
- **Founding offer**: 39 € first year (annual), before birth + 14 days; it also applies to gifts. Rules and eligibility live in `founding-offer.md`; this plan only provides the Checkout `offer` option and the webhook hook.
- **Owner subscribes while a gift is active**: the subscription is created now but billing starts when the gift period ends (`subscription_data.trial_end` = end of the latest gift period). This is a deferred start, not a free trial.
- **Onboarding may invite the partner as admin**; that admin counts toward Free's 2 admins.

### Earlier decisions baked in (Baptiste, 2026-12-07, also in vault `Decisions.md`)
- Free: 2 admins per baby, unlimited viewers, at most 2 circles per baby, no contributor role. Pro: unlimited admins, circles and contributors.
- Data export (JSON + media) is identical on every plan (`data-export.md`, already shipped that way).
- Pro attaches to the baby's **owner** and covers all their babies. A second baby needs Pro. A gift from a circle member will later extend the owner's Pro (separate plan; this one only leaves room: `payer_user_id`, `source`).
- No free trial. Memories never paywalled; tracker, health and text posts never blocked. After a downgrade, everything created on Pro stays visible and usable; only new creates past a limit are blocked.
- New tables: RLS on + full revoke + service-role grants only. The general RLS rollout stays with `rls.md` (someone else).
- MCP / API access is Pro on the SaaS, free self-hosted (2026-12-06 decision).

## Out of scope
- Gift Pro (`gift-pro.md`, `pro_gifts` table), founding offer (`founding-offer.md`), upgrade prompts (`saas-early-conversion.md` lever 4). This plan only gives them the hooks: `payer_user_id`, the `offer` option on `startCheckout`, a post-`checkout.session.completed` hook in the webhook, `trial_end` deferral when a gift is active, and `getOwnerPlan` reading gift periods once `pro_gifts` exists.
- The onboarding wizard's admin invite itself (`invitations.role = 'admin'`, `saas-polish.md` #7). This plan only makes sure the admin limit applies to it.
- `createBaby`, the `/onboarding` wizard and its plan step (`saas-polish.md` #7). This plan provides `canCreateBaby(ownerId)` for it to call.
- `/pricing`, landing CTAs (`saas-polish.md` #8–9). Until `/pricing` exists, upgrade links go to the billing card in `/settings`.
- Per-request locale (`saas-polish.md` #3). Checkout currency uses the country header first, then whatever `resolveLocale()` returns.
- S3/OVH storage backend switch (`saas-pre-launch.md` #10). The usage ledger here is backend-agnostic; that plan must keep calling the same record/remove helpers.
- Ownership transfer UI. Transfers are a manual service-role SQL task (as in `saas-polish.md` #13).
- Video size/length caps per plan. The storage quota is the only media limit.
- Apple IAP.

## Current state
- `src/utils/plan-limits.ts`: `hasFeature(babyId, feature)` stub, always `true`; `DEV_FORCE_FREE_PLAN=true` (non-production only) makes it `false`. Keys: `on_this_day_full`, `recap_full`, `recap_yearly`, `sleep_prediction`, `tracker_norms_history`, `pediatrician_pdf`. Callers: `care-forecast-core.ts`, `recaps-core.ts`, `actions/recaps.ts`, `actions/on_this_day.ts`, `actions/report.ts`, `api/report/[babyId]/route.tsx`, `baby/[babyId]/health/page.tsx`. Recaps already persist `baby_recaps.full_access` so a recap unlocked on Pro stays unlocked.
- `src/utils/features.ts`: `billing = ENABLE_BILLING === 'true'` only; `careRanges` defaults off when that env is true.
- `src/utils/seats.ts`: `countEditorSeats` (admin + contributor per baby) and `checkSeatLimit` (always allows). Used by `actions/invite.ts` (contributor invites), `invitations.ts` `grantInvitationAccess` (contributor redemption falls back to viewer, `downgradedToViewer` → `join.joinedAsViewer` toast), `actions/users.ts` `updateUserAccessLevel` (promotion). Admin is never granted by invitation, only by promotion. There is no "remove member" action.
- Circles: `insertCircle` in `src/utils/actions/circles.ts` (behind `createCircle` and `createSubCircle`), admin-only. Sub-circles are rows in the same `circles` table.
- `babies` (baseline): `id`, `created_at`, `baby_surname`, plus affiliate columns. No owner. No RLS, `authenticated` has `GRANT ALL` (the `rls.md` launch gate). No baby-creation path in the app; babies are created by hand.
- Storage: one bucket per baby (bucket name = baby id), service role only. Writes: `src/app/api/upload/route.ts` (original + generated thumbnail; images buffered, videos streamed with `limitStream`, 500 MB cap), `copyStorageObject` in `src/utils/actions/storage.ts` (called by `copyStoryPhotoToLibrary` in `albums-internal.ts`). Deletes: `removeStorageObjects` (called from `posts.ts`, `stories.ts`, `anecdotes.ts`, `albums.ts`). Nothing records sizes.
- MCP: `resolveApiToken` / OAuth tokens in `src/utils/mcp-auth.ts`; every tool goes through `run(tool, { userId, tokenId, babyId? }, fn)` in `src/app/api/mcp/tools/shared.ts`. Token creation (`actions/api_tokens.ts`) and OAuth eligibility (`oauth/eligibility.ts` `isAdminOfAnyBaby`) require admin of any baby.
- `src/components/upgrade_note.tsx` renders the CTA only when `href` is passed; no caller passes one yet.
- No `stripe` dependency. `src/proxy.ts` matcher already excludes `/api`, so a webhook route is reached without a session.
- CLAUDE.md drift (code wins): actions live in `src/utils/actions/`, there is no `@/utils/supabase/client`.

## Approach
One server-only module decides everything: `plan-limits.ts` resolves `babyId → babies.owner_id → plan` (cached per request with React `cache`), and exposes `hasFeature`, `checkLimit` and `canCreateBaby`. With billing off it short-circuits to "unlimited" before touching the DB, so self-hosted behaviour is unchanged. The plan comes only from the `subscriptions` table, which only the Stripe webhook (and a server-side return-from-Checkout sync that re-reads Stripe's API) writes. Storage usage is a per-object ledger (`storage_usage`, one row per stored path with its byte size) written by the three storage chokepoints, so deletes don't need to know sizes and it works for any backend. Limits are checked in the app before the write; a concurrent double-create can at worst exceed a Free row limit by one, which is acceptable here and avoids a locked SQL function per limit (the `saas-polish.md` idea is dropped).

Alternative not chosen: summing `storage.objects` metadata — impossible once photos move to OVH S3 (`saas-pre-launch.md` #10).

## Plan limits (constants in `plan-limits.ts`)
| | Free | Pro |
|---|---|---|
| Babies owned | 1 | unlimited |
| Admins per baby (owner included) | 2 | unlimited |
| Contributors | not allowed | unlimited |
| Circles per baby (sub-circles included) | 2 | unlimited |
| Viewers | unlimited | unlimited |
| Storage, summed over all the owner's babies | 1 GB | 50 GB |
| `hasFeature` keys (existing 6 + `contributor_role` + `mcp`) | false | true |

Plan resolution: Pro when the owner has at least one `subscriptions` row with `status in ('active','trialing','past_due')` and (`current_period_end` is null for `source='manual'`, else `> now()`), **or** (once `gift-pro.md` ships) a `pro_gifts` row with `now()` inside `[covers_from, covers_until)`. `trialing` only ever means "deferred start behind a gift" (no free trial is offered), and the gift covers that window anyway. `past_due` keeps Pro during Stripe's dunning retries; Stripe moves it to `canceled`/`unpaid` when it gives up, and the webhook drops Pro then.

Downgrade rules: nothing is deleted, demoted or hidden. Existing contributors keep their role and rights; existing extra admins, circles and babies stay. Only new grants/creates are checked. Over quota: uploads are blocked, everything else works. Pro-only views (recaps, On this day, etc.) fall back to the Free subset, except recaps already unlocked (`full_access`).

## Data and migrations
Pattern for every new table: `ENABLE ROW LEVEL SECURITY`, no policies unless stated, `REVOKE ALL ... FROM anon, authenticated`, `GRANT ALL ... TO service_role` (as `20261206150000_data_exports.sql`). New functions: `SECURITY DEFINER`, `SET search_path = ''`, `REVOKE ALL ON FUNCTION ... FROM PUBLIC, anon, authenticated`, `GRANT EXECUTE ... TO service_role`. Regenerate `src/utils/supabase/database.types.ts` after each migration (`mise exec -- supabase gen types ...`).

1. `<ts>_babies_owner_id.sql`
   - `babies.owner_id uuid REFERENCES public.users(id) ON DELETE RESTRICT` (RESTRICT forces an ownership transfer before a user hard-delete, matching `saas-polish.md` #13).
   - Backfill: the `user_id` of the oldest `admin` `baby_access` row per baby (`ORDER BY created_at, id`). Then `RAISE EXCEPTION` if any `owner_id` is still null (baby with no admin, or admin with no `public.users` row) so it fails loudly instead of half-applying; then `SET NOT NULL`. Index on `owner_id`.
   - Trigger `babies_guard_owner_id` (BEFORE INSERT OR UPDATE): unless `current_user` is `service_role`/`postgres`/`supabase_admin`, reject an UPDATE that changes `owner_id`, and on INSERT force `owner_id = auth.uid()`. Needed because `authenticated` still has `GRANT ALL` on `babies` with no RLS; column grants can't override a table grant.
   - Babies created by hand (SQL) must set `owner_id`. Document it.
2. `<ts>_billing.sql`
   - `billing_customers`: `user_id uuid PK REFERENCES public.users ON DELETE CASCADE`, `stripe_customer_id text UNIQUE NOT NULL`, `created_at`. One Stripe customer per paying user (payer, not owner, so gifts reuse it).
   - `subscriptions`: `id uuid PK`, `owner_user_id uuid NOT NULL REFERENCES public.users ON DELETE CASCADE` (who gets Pro), `payer_user_id uuid REFERENCES public.users ON DELETE SET NULL` (who pays; equals owner for now), `source text NOT NULL CHECK (source in ('stripe','manual','gift'))`, `plan text NOT NULL DEFAULT 'pro' CHECK (plan in ('pro'))`, `stripe_subscription_id text UNIQUE` (null for manual), `stripe_price_id text`, `billing_interval text CHECK (in ('month','year'))`, `status text NOT NULL` (Stripe status verbatim, or `active` for manual), `current_period_end timestamptz`, `cancel_at_period_end boolean NOT NULL DEFAULT false`, `created_at`, `updated_at`. Index on `owner_user_id`. Not keyed by user: an owner can have their own subscription and, later, gifts. `source='manual'` lets Baptiste comp a family by SQL.
   - `stripe_events`: `id text PK` (Stripe event id), `type text NOT NULL`, `stripe_created_at timestamptz`, `received_at timestamptz DEFAULT now()`, `processed_at timestamptz`. Rows older than 90 days deleted by hand.
   - All three: service role only (no `authenticated` SELECT; the app reads them server-side after its own session check).
3. `<ts>_storage_usage.sql`
   - `storage_usage`: `baby_id uuid REFERENCES babies ON DELETE CASCADE`, `path text`, `bytes bigint NOT NULL CHECK (bytes >= 0)`, `created_at`, `PRIMARY KEY (baby_id, path)`. Service role only.
   - `get_owner_storage_bytes(p_owner uuid) RETURNS bigint`: `SUM(bytes)` over `storage_usage` joined to `babies` on `owner_id = p_owner`, `COALESCE 0`. Service role only (otherwise a usage oracle; baseline default privileges would grant anon EXECUTE).
   - Backfill from Supabase Storage: `INSERT ... SELECT bucket_id::uuid, name, COALESCE((metadata->>'size')::bigint, 0) FROM storage.objects WHERE bucket_id IN (SELECT id::text FROM public.babies) ON CONFLICT DO NOTHING`.
- No change to `baby_recaps`, `invitations`, `baby_access`.

## Access and security
- `plan-limits.ts`: `import 'server-only'`, uses the service-role client to read `babies.owner_id`, `subscriptions` and `get_owner_storage_bytes`. Every caller must already have checked the session user's membership of `babyId` (same contract as today's `hasFeature`). It never takes an owner id or plan from the client.
- `startCheckout(interval: 'month' | 'year', offer?: 'founding')` (Server Action, `src/utils/actions/billing.ts`): `getUser()`; billing on or `unauthorized`; the user must own at least one baby (non-owners use `gift-pro.md`); if they already have an active recurring Stripe subscription, return the Portal URL instead. `offer` is only a request: eligibility and the coupon are decided server side by `founding-offer.md`'s `getFoundingOffer(ownerId)`; the client never sends a price, coupon or currency. Price id from env by interval key, never from the client. `client_reference_id` and `subscription_data.metadata` = `{ owner_user_id, payer_user_id }` (both the session user). Customer created lazily (`billing_customers`), with a Stripe idempotency key `customer-<userId>`. `success_url` = `SITE_URL/settings?billing=success&session_id={CHECKOUT_SESSION_ID}`, `cancel_url` = `SITE_URL/settings#billing` (never the request origin).
- `openBillingPortal()` (Server Action): `getUser()`; looks up the session user's own `billing_customers` row; portal `return_url` = `SITE_URL/settings#billing`.
- `syncCheckoutSession(sessionId)` (called by the settings page on `?billing=success`): retrieves the session from Stripe's API, proceeds only if `client_reference_id === user.id` and `mode === 'subscription'`, then runs the same `syncSubscription` as the webhook. The query string only says "go check"; the plan still comes from Stripe's API.
- `POST /api/stripe/webhook` (new public endpoint): 404 when billing off; `stripe.webhooks.constructEvent(await request.text(), signature, STRIPE_WEBHOOK_SECRET)` (default 5 min tolerance), 400 on failure. Service role for writes. Users are resolved only from stored `stripe_customer_id` / subscription metadata ids set by our server, never by email. Unknown customer or owner ids → log + 200 (no retry storm).
- Seat/circle checks run in the existing admin-gated actions with the session user; redemption runs in `grantInvitationAccess` (service role, already token-gated).
- Owner protection: `updateUserAccessLevel` refuses to demote the baby's owner (new `ownerCannotBeDemoted` error), so another admin can't strip the payer. The DB trigger above stops `owner_id` changes from the client.
- MCP: when billing is on, `run()` rejects a call whose `babyId` belongs to an owner without Pro (`hasFeature(babyId, 'mcp')`); `createApiToken` and `isAdminOfAnyBaby` (OAuth consent) additionally require at least one admin baby with `mcp`. Tokens are not deleted on downgrade.
- Service-role use: `plan-limits.ts`, billing actions, webhook, usage ledger writes. Needed because the new tables are service-role only by design.
- Known gap, not fixed here: until `rls.md` lands, an authenticated user can bypass app-level limits through PostgREST (`baby_access`, `circles` have `GRANT ALL`). `ENABLE_BILLING` must not be turned on publicly before the full RLS rollout (existing launch gate in `saas-polish.md`).

## Steps
Each step is one commit (plus the CHANGELOG commit) and leaves the app working with billing off.

1. **`babies.owner_id`** — migration 1, regenerate types, document "set owner_id when creating a baby by hand" in `docs/features/Billing.md` (stub) — files: `supabase/migrations/<ts>_babies_owner_id.sql`, `src/utils/supabase/database.types.ts`.
2. **Billing tables** — migration 2, regenerate types — files: `supabase/migrations/<ts>_billing.sql`, `database.types.ts`.
3. **Storage usage ledger** — migration 3, regenerate types; new `src/utils/storage-usage.ts` (server-only, service role): `recordStoredObject(babyId, path, bytes)` (upsert), `recordCopiedObject(babyId, fromPath, toPath)` (copies the source row's bytes; if the source has no row, log and skip), `forgetStoredObjects(babyId, paths)`, `getOwnerStorageBytes(ownerId)`. Wire in: upload route after a successful original upload (images: `uploadBody.length`; videos: make `limitStream` expose its `bytesRead`) and after the thumbnail upload; `copyStorageObject`; `removeStorageObjects`. Ledger failures are logged and never fail the user's action. Always on, even with billing off (keeps data ready if billing is turned on) — files: `src/utils/storage-usage.ts`, `src/app/api/upload/route.ts`, `src/utils/actions/storage.ts`.
4. **`features.ts`** — `billing` true only when `ENABLE_BILLING=true` and `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_PRO_MONTHLY`, `STRIPE_PRICE_PRO_ANNUAL` are all set; otherwise log one warning and treat as off. `careRanges` keeps reading the raw `ENABLE_BILLING` so a missing secret can't switch ranges on for a public stack. Add the vars to `.env.local.example` and `docker-compose.portainer.yml` — files: `src/utils/features.ts`, `.env.local.example`, `docker-compose.portainer.yml`.
5. **`plan-limits.ts` rewrite** — `PLAN_LIMITS` constants (table above); `getOwnerPlan(ownerId)` and `getBabyPlan(babyId)` (React `cache`, service role) returning `'free' | 'pro' | 'unlimited'` (`unlimited` = billing off). `DEV_FORCE_FREE_PLAN` (non-production only) now forces `'free'` even with billing off, so limits and locks are testable without Stripe. `hasFeature(babyId, feature)` = plan !== 'free'; add `contributor_role` and `mcp` keys. `checkLimit(babyId, kind: 'admin' | 'circle' | 'storage', incomingBytes?)` → `{ allowed: true } | { allowed: false, reason, limit, used }`. `canCreateBaby(ownerId)` for `saas-polish.md` #7. `getUpgradeTarget(babyId, userId)` → `'/settings#billing'` when billing is on and the user is the owner, else `null` (non-owners get text only). No call-site changes needed for existing `hasFeature` callers — files: `src/utils/plan-limits.ts`.
6. **Roles and circles enforcement** — replace `checkSeatLimit`/`isEditorSeatAvailable` in `seats.ts` with `checkRoleGrant(babyId, { from, to })`: to `contributor` needs `hasFeature('contributor_role')`; becoming `admin` (from anything else, including an admin invitation from the onboarding wizard once `invitations.role` accepts `admin`, checked at send **and** at redemption, falling back to viewer at redemption like contributors) needs `checkLimit('admin')` (admins per baby, owner included); demotions and admin→contributor on Pro are always allowed. Errors: `contributorRequiresPro`, `adminLimitReached` (replace `seatLimitReached`). Keep the viewer fallback at redemption (`downgradedToViewer`). Add the owner-demotion guard in `updateUserAccessLevel`. In `insertCircle`, `checkLimit('circle')` before insert → `circleLimitReached`. Update the comments in `seats.ts` (per-baby admin count supersedes the per-owner seat pooling in `contributor-role.md`) — files: `src/utils/seats.ts`, `src/utils/actions/invite.ts`, `src/utils/invitations.ts`, `src/utils/actions/users.ts`, `src/utils/actions/circles.ts`, `messages/en.json`, `messages/fr.json`.
7. **Storage enforcement** — in the upload route, after auth and before reading the body: `checkLimit('storage', min(Content-Length ?? cap, cap))`; when blocked return `402 { error: t('storageFull'), code: 'storage_limit' }`. In `copyStoryPhotoToLibrary`, check the source size before copying; when over quota skip the library copy with a log line (the story itself still posts — a copy must never break story creation). Make sure the upload clients (`use-supabase-upload.ts`, the create modals) show the server's `error` text — files: `src/app/api/upload/route.ts`, `src/utils/albums-internal.ts`, upload client(s), messages.
8. **MCP gate** — `run()` checks `hasFeature(babyId, 'mcp')` when `ctx.babyId` is set (tool error with a translated `mcpRequiresPro` message); `createApiToken` and `isAdminOfAnyBaby` require an admin baby with `mcp` when billing is on — files: `src/app/api/mcp/tools/shared.ts`, `src/utils/actions/api_tokens.ts`, `src/utils/oauth/eligibility.ts`.
9. **Stripe plumbing** — add `stripe` dependency; `src/utils/stripe.ts` (server-only, lazy client, pinned `apiVersion`); `syncSubscription(subscriptionId)` in `src/utils/billing-core.ts`: retrieve the subscription from Stripe, read owner/payer ids from its metadata, upsert by `stripe_subscription_id` (`status`, price, interval, `cancel_at_period_end`, and `current_period_end` from `items.data[0].current_period_end` — it moved off the subscription object in recent API versions). Server Actions `startCheckout`, `openBillingPortal`, `syncCheckoutSession`. Checkout: `mode: 'subscription'`, one line item, `automatic_tax: { enabled: true }` with `billing_address_collection: 'required'` and `customer_update: { address: 'auto', name: 'auto' }`, `allow_promotion_codes: false`.
   - **Currency** (`getCheckoutCurrency()` in `billing-core.ts`, also used to show prices in the UI): `CF-IPCountry` request header (Cloudflare sits in front of the SaaS) = `CA` → `cad`; otherwise locale `fr` → `eur`, else `usd`. Each Stripe price carries EUR, USD and CAD `currency_options`. The header is only a convenience (a spoofed value just picks another currency; Stripe Tax still taxes from the billing address).
   - **Gift active** (once `gift-pro.md` ships): if the owner's latest gift period ends in the future, set `subscription_data.trial_end` to that end (Stripe needs it at least 48 h ahead; if it ends sooner, start billing now). The UI says "billing starts on <date>", never "trial".
   - **Founding offer**: when `founding-offer.md` reports the owner eligible and `interval === 'year'`, add `discounts: [{ coupon: STRIPE_COUPON_FOUNDING }]` and `metadata.offer = 'founding'`; the webhook exposes an `onCheckoutCompleted(session)` hook where that plan records the redemption in the same idempotent handler — files: `package.json`, `src/utils/stripe.ts`, `src/utils/billing-core.ts`, `src/utils/actions/billing.ts`.
10. **Webhook** — `src/app/api/stripe/webhook/route.ts` (`runtime = 'nodejs'`, `dynamic = 'force-dynamic'`). Idempotency: `INSERT INTO stripe_events ... ON CONFLICT DO NOTHING`; if the row exists with `processed_at` set → 200 no-op; otherwise handle, then set `processed_at`. Handler failure → 500 so Stripe retries (handlers are idempotent because they re-fetch from Stripe). Handled: `checkout.session.completed` (customer row + `syncSubscription(session.subscription)`), `customer.subscription.created|updated|deleted`, `invoice.paid`, `invoice.payment_failed` (all → `syncSubscription`). Everything else → mark processed, 200 — files: route above.
11. **UI (after design)** — settings billing card (only when billing on); `UpgradeNote` callers pass `href` from `getUpgradeTarget`; role picker and invite form show the Free state for contributor/admin; circle create shows the Free state; upload error shows `storageFull` with the upgrade link for owners — files: `src/app/settings/page.tsx`, new `src/app/settings/_components/billing_card.tsx`, the existing `UpgradeNote` callers, `admin/_components/display_users.tsx`, invite form, circle create card.
12. **Docs and plan hygiene** — `docs/features/Billing.md` (how plans resolve, limits table, downgrade rules, env vars, Stripe dashboard setup: product, 2 prices with currency options, Portal config allowing cancel/switch interval/payment method, webhook endpoint + events, comping a family with a `source='manual'` row, setting `owner_id` by hand), linked from `docs/Le petit monde.md`; update `docs/features/Contributor role.md` (Pro-only), `Circles.md` (Free limit), `Settings and profile.md`. In `.claude/plans/`: replace `saas-polish.md` #6 and the billing rows of its "Data and migrations" with a pointer to `billing.md`; update the `saas-pricing.md` tier table to the 2026-12-07 split (export same on all plans, Free/Pro limits above); point `saas-early-conversion.md` "Depends on" at `billing.md`.
13. Manual verification (below), then `## Status: implemented` and move to `done/`.

## Translations
`en.json` and `fr.json`:
- `serverErrors.contributorRequiresPro`, `serverErrors.adminLimitReached`, `serverErrors.circleLimitReached`, `serverErrors.ownerCannotBeDemoted`, `serverErrors.billingUnavailable`; remove `serverErrors.seatLimitReached` once unused.
- `uploadApi.storageFull`.
- `mcp` error text `mcpRequiresPro` (in the namespace the MCP tools already use for translated errors).
- `settingsPage.billing.*`: title, plan names (`free`, `pro`), `renewsOn`, `endsOn` (cancel at period end), `pastDue`, `storageUsage` (`{used} of {limit}`), `upgradeMonthly`, `upgradeAnnual`, `manage`, `processing` (after Checkout, before the webhook lands), `managedByOwner` (for non-owners).
- Final key list and copy are the designer's call; the above is the minimum the code paths need.

## Design
To be completed by the designer subagent.

Screens and data they need:
- Settings billing card (owner): current plan, status (active / renews on / ends on / payment problem), storage used vs quota across their babies, number of babies owned, Upgrade (monthly, annual — annual first per `saas-early-conversion.md`; prices in the detected currency; founding price when eligible) or Manage (Portal). When a gift is active, the upgrade says billing starts when the gift ends. After return from Checkout: a "processing" state until the row appears.
- Settings, non-owner member: each baby's plan and "managed by <owner>"; no upgrade button (gift flow later).
- Members admin: role picker and invite form on Free — contributor unavailable with an explanation; promote-to-admin unavailable when 2 admins exist. The owner row can't be demoted.
- Circles admin: create disabled/explained at 2 circles on Free.
- Upload: storage-full error in the post/story/album/anecdote upload flows, with upgrade link for the owner, text-only for others.
- Existing `UpgradeNote` placements gain a CTA for owners.

## Risks and open questions
Risks:
- Turning billing on for a stack with existing families makes them Free immediately. Before enabling, insert `source='manual'` Pro rows for families to comp (documented in step 12).
- Migration 1 fails if a baby has no admin or an admin without a `public.users` row; run the pre-check query in "How to verify" against prod first.
- Limits are app-level only until `rls.md` ships; billing must stay off publicly until then (existing launch gate).
- A family could take Pro for one month, create several babies/admins/contributors, then downgrade and keep them. Accepted under "content created on Pro stays".
- New public endpoint `/api/stripe/webhook`: signature-verified, 404 when billing off, no session.
- Stripe Tax needs registrations configured in the Stripe dashboard before launch (Canada GST/HST + Québec QST, EU VAT OSS); without them Stripe computes no tax for those regions.
- Stripe API version drift (`current_period_end` location): pin `apiVersion` in `src/utils/stripe.ts` and match the webhook endpoint's version in the dashboard.

No open questions. CAD/USD price points confirmed by Baptiste 2026-12-07: USD $4.99/mo or $49/yr, CAD CA$6.99/mo or CA$69/yr, founding offer $39 / CA$55 (`currency_options` in Stripe).

Closed 2026-12-07 (see Decisions): storage quotas, Family tier, Stripe Tax.

## How to verify
Pre-check on each database before migration 1:
`select b.id from babies b where not exists (select 1 from baby_access a join users u on u.id = a.user_id where a.baby_id = b.id and a.access_level = 'admin');` must return no rows.

With billing off (self-hosted default):
1. Everything behaves as today: contributors can be invited, 3+ admins, 3+ circles, uploads of any size up to the existing caps, all `hasFeature` content full, MCP works. `/api/stripe/webhook` returns 404. No billing card in settings.
2. Upload, copy a story photo to the library, delete a post: `storage_usage` rows appear and disappear with correct byte sizes.

With `DEV_FORCE_FREE_PLAN=true` (dev, billing off):
3. Invite as contributor → `contributorRequiresPro`. Promote a third member to admin → `adminLimitReached`. Create a third circle (or a sub-circle when 2 exist) → `circleLimitReached`. Redeem an old contributor invite → joins as viewer with the toast. Existing contributors still post.
4. Set the quota low locally: upload is refused with `storageFull` (402); story with a photo still posts while its library copy is skipped.
5. Tracker, health and text-only posts still work; recaps already unlocked stay full.

With billing on (Stripe test mode, `stripe listen --forward-to localhost:3000/api/stripe/webhook`):
6. Owner on Free: Upgrade (annual) → Checkout → back to settings shows "processing" then Pro; `subscriptions` row has status `active`, owner = payer = user. Limits lifted on all their babies; MCP works.
7. Replay the same event (`stripe events resend <id>`): 200, no duplicate work (`stripe_events.processed_at` unchanged).
8. Portal: cancel at period end → card shows the end date, still Pro. `stripe trigger` / test clock past period end → `deleted` → Free; content created while on Pro (contributors, 3rd circle, recaps) still visible and usable; new contributor invite blocked; MCP call on that baby returns `mcpRequiresPro`, token not deleted.
9. Currency: with `CF-IPCountry: CA` Checkout opens in CAD; without it, `fr` → EUR and `en` → USD. Tax line appears for a Québec address.
10. Gift active (after `gift-pro.md`): owner subscribes → Stripe subscription `trialing` with `trial_end` = gift end, no charge today.
11. Failed payment test card → `past_due`, still Pro, card shows payment problem.
12. Tampered webhook (bad signature) → 400, nothing written.
13. User without access: a non-owner admin sees no Upgrade/Manage buttons, `openBillingPortal` returns nothing for them, and `syncCheckoutSession` with someone else's session id does nothing. A user with no owned baby calling `startCheckout` gets `billingUnavailable`. Via PostgREST with an authenticated JWT: `update babies set owner_id = ...` is rejected by the trigger; `select` on `subscriptions`, `billing_customers`, `stripe_events`, `storage_usage` returns permission denied; `rpc('get_owner_storage_bytes')` is denied.
14. Another admin trying to demote the owner → `ownerCannotBeDemoted`.
