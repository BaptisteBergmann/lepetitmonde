# Gift Pro (any circle member can pay)

Status: draft — needs design
Approved by:

## Decisions (2026-12-07, Baptiste)
- A one-off gift bought while the baby is in the founding window (before birth, up to
  14 days after) costs the founding price, 39 € instead of 49 €. The window check is the
  one from `founding-offer.md`. At most one founding-price gift per owner, so families
  can't stack cheap years.
- If the owner subscribes while a gift is active, billing starts when the gift ends
  (billing.md sets `subscription_data.trial_end` to the gift end). This is a deferred
  start, not a free trial.
- Canada pays in CAD: the gift price has EUR, USD and CAD `currency_options`, like the
  other prices.

## Goal
Grandparents and friends already in a baby's circle want to give something. Let any
member of a baby (viewer, contributor or admin) pay for the owner's Pro, either as a
recurring subscription they pay, or as a one-off 1-year gift. The whole family benefits.
This is lever 1 of `saas-early-conversion.md`.

## Decisions already made
- 2026-12-07 (vault `Decisions.md`): Pro attaches to the baby's **owner** and covers all
  of their babies. A gift from a circle member extends the owner's Pro.
- No free trial (`saas-polish.md`). Billing only when `getFeatures().billing` is on.
  Self-hosted (billing off): nothing in this plan renders, every action returns
  `unauthorized`, the webhook branch is unreachable (the route 404s).

## Depends on
- **`billing.md`** (being written in parallel) and `saas-polish.md` #6: Stripe client,
  `subscriptions`, `stripe_events`, webhook route, Checkout + Customer Portal actions,
  `babies.owner_id`, and the owner -> plan lookup inside `src/utils/plan-limits.ts`.
  This plan does not redesign any of that. It needs four things from it, listed here so
  the billing plan can include them or this plan can adapt to its names:
  1. **Payer and beneficiary are separate.** The entitlement row is keyed by the owner
     who benefits; the Stripe customer belongs to whoever pays. Concretely: a Stripe
     customer per *payer* (e.g. `billing_customers (user_id PK, stripe_customer_id)` or
     equivalent), and `subscriptions` gains `payer_user_id` (equal to `user_id` when the
     owner pays). This is the "revisit the `user_id` PK" item from
     `saas-early-conversion.md`.
  2. **One plan-resolution function** (`getOwnerPlan(ownerId)` or similar) that every
     check goes through, so this plan can add "or an active gift period" in one place.
  3. The webhook dispatches `checkout.session.completed` by `session.mode`
     (`subscription` vs `payment`) and by a server-set `metadata.kind`, so the gift
     branch plugs in without touching the subscription branch.
  4. Checkout success/cancel URLs can be passed per call (gift returns to
     `/baby/[babyId]/gift`, not to settings).
- **`upgrade-prompts.md`**: the `UpgradeCta` target for non-owners and the owner's
  "Pro is ending" prompt reuse its component and `upgrade_prompts_seen` throttle.
- **`founding-offer.md`**: the founding-window check (`isInFoundingWindow(babyId)`) and
  the `STRIPE_COUPON_FOUNDING` coupon. Gifts reuse both (see Decisions).

## Out of scope
- Gifting to someone outside the app (gift codes, printable cards, gifting by email to a
  non-member). The giver must be a member of the baby.
- Gifting Family tier. Gifts are Pro only (Family on a gift is an open question in billing).
- Splitting a payment between several members.
- A gift message / note shown to the family (only the opt-in thank-you card).
- Proration or refunds UI. Refunds are a manual Stripe dashboard task; the webhook only
  reacts to them.
- Email reminders before a gift ends (no job runner). In-app prompt only.
- The buy-list as a real `inventory_items` row (see Approach).

## Current state
- **No billing code yet.** `src/utils/plan-limits.ts` is a stub (`hasFeature` returns
  true); `src/utils/features.ts` exposes `billing` from `ENABLE_BILLING`. No `stripe`
  dependency, no `subscriptions` table, no `babies.owner_id`
  (`database.types.ts`: `babies` = `id, baby_surname, created_at, affiliate_links_enabled`).
- **Members**: `baby_access (baby_id, user_id, access_level admin|contributor|viewer,
  nickname, relation_to_baby)`. Display names come from `baby_access.nickname` then
  `users.first_name` (`getNicknamesByBaby` in `src/utils/actions/users.ts`).
- **Entry-point pages**: buy-list `src/app/baby/[babyId]/buy-list/page.tsx` (+
  `_components/buy_list.tsx`, client); guess `src/app/baby/[babyId]/guess/page.tsx`;
  settings `src/app/settings/page.tsx` (lists the user's babies with their level, has
  `baby_settings_card.tsx`); invitee onboarding `src/app/baby/[babyId]/onboarding`.
- **Emails**: `sendWelcomeEmail` (`src/utils/email.ts`) is sent from `signup.ts` when an
  invitee creates an account. Existing users joining with `join-baby.ts` get no email.
  `sendInviteEmail` goes out *before* acceptance, so it is not the right place for a
  "gift Pro" line.
- **Feed cards**: the recap card (`getFeedRecapCard` in `src/utils/actions/recaps.ts`,
  rendered by `feed/_components/recap_section.tsx` / `recap_card.tsx`) is the pattern for
  a time-windowed, server-computed card at the top of the feed.
- **Member removal**: no app path deletes a `baby_access` row today (removals are done by
  hand; account hard delete is a manual admin task per `saas-polish.md`). So "payer left
  the circle" must be detected at renewal time, not on a removal event.
- **CLAUDE.md drift**: actions live in `src/utils/actions/`, not `app/actions/`.

## Approach
Two ways to pay, both started from one member-only page `/baby/[babyId]/gift`:

1. **Recurring, paid by a member.** Same Stripe Checkout (`subscription` mode) as the
   owner's own upgrade, but the server sets `metadata.beneficiary_owner_id` to the baby's
   owner and the customer to the payer's own Stripe customer. The webhook writes the
   `subscriptions` row for the owner with `payer_user_id` = the member. Allowed only when
   the owner has no active recurring subscription (one recurring subscription per owner).
2. **One-off 1-year gift.** Stripe Checkout in `payment` mode with a fixed gift price
   (49 € / $49 / CAD amount from billing.md), or the founding price (39 €) with the
   founding coupon when the baby is in the founding window and the owner has no
   founding-price gift yet. No card on file for the owner, nothing to redeem: on
   `checkout.session.completed` the webhook records a `pro_gifts` row and the gift applies
   at once:
   - Owner on Free, or on a subscription already set to cancel: a **gift period** of 12
     months starting at `greatest(now, end of the current subscription period if it is
     cancelling, end of the latest gift period)`. Gifts stack.
   - Owner with an active, renewing paid subscription: the amount is added as a **Stripe
     customer balance credit** on the *subscription payer's* customer, so the next
     renewals are covered. No double coverage, no proration logic of ours.

`getOwnerPlan(ownerId)` (billing.md) returns Pro when there is an active subscription
**or** a `pro_gifts` row with `now()` inside `[covers_from, covers_until)`.

If the owner later subscribes while a gift period is active, their Checkout sets
`subscription_data.trial_end` to the gift's `covers_until`, so the first charge happens
when the gift ends.

When Pro is about to end with nothing renewing it (gift period ending, or a member-paid
subscription set to cancel), the owner gets a "Pro ends on <date>" prompt with the normal
upgrade CTA. Nobody loses Pro mid-period.

Alternative not chosen: redeemable gift codes (more UI, a code table, abuse surface, and
the giver is already in the circle so the target is known). Another: always applying gifts
as Stripe credit (needs a Stripe customer and subscription for an owner who may never have
entered a card, which breaks "no card on file").

## Data and migrations
Migration `supabase/migrations/<timestamp>_pro_gifts.sql` (after billing's migrations):

- `public.pro_gifts`
  - `id uuid PK default gen_random_uuid()`
  - `owner_id uuid not null references auth.users on delete cascade` — beneficiary
  - `baby_id uuid not null references babies on delete cascade` — where it was given
    (for the thank-you card only)
  - `giver_user_id uuid references auth.users on delete set null`
  - `stripe_checkout_session_id text not null unique` — idempotency
  - `stripe_payment_intent_id text unique`
  - `amount integer not null`, `currency text not null`
  - `applied_as text not null check (applied_as in ('period','credit'))`
  - `covers_from timestamptz`, `covers_until timestamptz` — null when `credit`
  - `show_in_feed boolean not null default false`
  - `founding boolean not null default false` — bought at the founding price
  - `refunded_at timestamptz`
  - `created_at timestamptz not null default now()`
  - index `(owner_id, covers_until)`
  - unique partial index `(owner_id) where founding and refunded_at is null` — one
    founding-price gift per owner
- `subscriptions.payer_user_id uuid references auth.users on delete set null` and
  `subscriptions.show_in_feed boolean not null default false` — **only if billing.md has
  not already added a payer column** (see Depends on, point 1).
- SQL function `apply_pro_gift(...)` — `SECURITY DEFINER`, `SET search_path = ''`, takes
  an advisory/row lock per owner, computes `covers_from` / `covers_until` from existing
  gifts and the subscription row, inserts the gift, returns it. Prevents two concurrent
  webhook deliveries from computing overlapping periods. `REVOKE ALL ... FROM PUBLIC, anon,
  authenticated`; `GRANT EXECUTE` to `service_role` only.
- RLS: enable on `pro_gifts`; `REVOKE ALL ON pro_gifts FROM anon, authenticated`; then
  `GRANT SELECT` to `authenticated` with policy
  `giver_user_id = auth.uid() OR owner_id = auth.uid()`. Writes: service role only (the
  webhook). Column-level `GRANT UPDATE (show_in_feed)` to `authenticated` with policy
  `giver_user_id = auth.uid()` so a giver can hide their card later.
  Pattern: `20261023120000_harden_care_events_grants.sql`.
- Regenerate `src/utils/supabase/database.types.ts`.
- New env: `STRIPE_PRICE_PRO_GIFT_YEAR` (one-time price with EUR, USD and CAD
  `currency_options`, like the other prices). The founding discount reuses
  `STRIPE_COUPON_FOUNDING` from `founding-offer.md`. Read at runtime; never sent from the client.
- Stripe dashboard: enable the `invoice.upcoming` webhook event (sent before each renewal;
  set the lead time to 7 days) and `charge.refunded`.

## Access and security
- **`/baby/[babyId]/gift` page**: `notFound()` when billing is off; `getUserAccess(babyId)`
  must return a membership (any level), otherwise the same not-found as other baby pages.
  The page shows the owner's first name and whether the family is already on Pro and until
  when (date only). It never shows who pays, the amount, the plan interval or anything
  from Stripe to non-owners.
- **`startGiftCheckout(babyId, { kind: 'gift_year' | 'subscribe_monthly' |
  'subscribe_annual', showInFeed })`** (Server Action, `src/utils/actions/gift.ts`):
  `getUser()`; billing on; validate `babyId` (UUID) and `kind` against a fixed map;
  membership check; owner resolved **server side** from `babies.owner_id` (service role
  read after the membership check); reject when the caller is the owner (they use the
  normal upgrade flow); reject `subscribe_*` when the owner already has an active
  recurring subscription; price ID from env only. Sets `client_reference_id` = caller id
  and server-written `metadata` (`kind`, `beneficiary_owner_id`, `baby_id`,
  `show_in_feed`). For `gift_year`, adds the founding coupon only when
  `isInFoundingWindow(babyId)` is true and the owner has no founding-price gift (both
  checked server side; metadata `founding = '1'`). Rate-limit with the existing `rate-limit.ts` helper (e.g. 10 sessions
  per user per hour) since any viewer can call it.
- **Webhook gift branch** (in billing's `src/app/api/stripe/webhook/route.ts`): trusts only
  the signed event; re-reads `owner_id` from metadata and checks it still equals
  `babies.owner_id` for `baby_id` (if ownership changed, applies to the current owner and
  logs a warning); checks `payment_status === 'paid'`; inserts through `apply_pro_gift`
  (unique session id makes retries a no-op). Service role here is required: Stripe calls
  the webhook with no user session.
- **`setGiftShowInFeed(giftId, show)`**: `getUser()`; cookie client, so the RLS policy
  (giver only) does the check; `revalidatePath` of the feed.
- **Thank-you card loader `getFeedGiftCard(babyId)`**: membership check first (same
  `openViewer` style as `getFeedRecapCard`), then a service-role read of `pro_gifts` /
  `subscriptions` rows for that `baby_id` with `show_in_feed = true` in the last 7 days.
  Returns only the giver's display name for *this* baby (nickname or first name) and the
  baby name. Never the amount or the kind.
- **Payer left / account removed**: on `invoice.upcoming` for a subscription whose
  `payer_user_id <> user_id`, if the payer has no `baby_access` row on any baby of the
  owner (service-role read), set `cancel_at_period_end = true` in Stripe and log it. The
  payer can also cancel at any time from the Customer Portal on their own customer.
- **Owner's view** (settings, owner only): "Pro paid by <name> until <date>" or "Gift from
  <name> until <date>". Only the owner sees who pays; other admins see "Pro until <date>".
- **Risky bits**: a new money path that any viewer can start (mitigated by server-side
  price map, rate limit, webhook-only state); service-role use in the webhook and the
  feed-card loader only.

## Steps
1. **Migration and types**: `pro_gifts`, `apply_pro_gift`, payer columns if needed, RLS +
   revoke + minimal grants; regenerate types. — files:
   `supabase/migrations/<ts>_pro_gifts.sql`, `src/utils/supabase/database.types.ts`
2. **Plan resolution counts gifts**: extend billing's `getOwnerPlan` so an active gift
   period means Pro. Unit-test the period math (stacking, cancelling subscription, refunded
   gift ignored). — files: `src/utils/plan-limits.ts` (or billing's plan module),
   `src/utils/pro-gifts.ts` (pure period helpers)
3. **Webhook gift branch**: `checkout.session.completed` with `mode = 'payment'` and
   `metadata.kind = 'gift_year'` -> `apply_pro_gift` or Stripe customer balance credit;
   `mode = 'subscription'` with `beneficiary_owner_id` -> subscription row for the owner
   with `payer_user_id`; `charge.refunded` -> set `refunded_at` (period gifts stop counting;
   credit gifts: reverse the balance credit); `invoice.upcoming` -> payer-left check. —
   files: `src/app/api/stripe/webhook/route.ts` (billing's), `src/utils/pro-gifts-webhook.ts`
4. **Gift checkout action**: `startGiftCheckout`, `setGiftShowInFeed`,
   `getGiftPageData(babyId)`. — files: `src/utils/actions/gift.ts`
5. **Gift page**: `/baby/[babyId]/gift` with the two options, the thank-you opt-in, and the
   post-checkout "thank you, it may take a minute" state (`?status=success`; the plan is
   read from the DB, never from the query string). — files:
   `src/app/baby/[babyId]/gift/page.tsx`, `src/app/baby/[babyId]/gift/_components/*`
6. **Entry points**: buy-list (a synthetic "Pro — 1 year" suggestion row rendered by the
   page, not stored in `inventory_items`, so it never reaches export, MCP or inventory
   counts), guess page, settings (per baby where the user is not the owner), invitee
   onboarding page after `completeOnboarding`, and one line + link in `sendWelcomeEmail`
   when the signup came from an invitation. All hidden when billing is off. — files:
   `src/app/baby/[babyId]/buy-list/page.tsx`, `.../buy-list/_components/buy_list.tsx`,
   `src/app/baby/[babyId]/guess/page.tsx`, `src/app/settings/page.tsx`,
   `src/app/settings/_components/baby_settings_card.tsx`,
   `src/app/baby/[babyId]/onboarding/*`, `src/utils/email.ts`, `src/utils/actions/signup.ts`
7. **Thank-you card in the feed**: `getFeedGiftCard` + a card in the feed list above the
   recap card, 7-day window, giver can hide it. — files: `src/utils/actions/gift.ts`,
   `src/app/baby/[babyId]/feed/page.tsx`, `src/app/baby/[babyId]/feed/_components/gift_card.tsx`
8. **Owner status and "Pro is ending" prompt**: owner's settings line (who pays / gift
   until); prompt kind `pro_ending` from `upgrade-prompts.md` shown to the owner in the
   last 14 days of a period with nothing renewing. — files: billing's settings subscription
   section, `src/utils/upgrade-prompts.ts`
9. **Docs**: `docs/features/Gift Pro.md`, linked from the docs hub; update the billing doc
   with the payer/beneficiary split. — files: `docs/features/Gift Pro.md`, docs hub note

## Translations
New namespace `gift` in `messages/en.json` and `messages/fr.json`:
- `gift.entry.cta` ("Gift Pro" / "Offrir Pro"), `gift.entry.buyListItem`,
  `gift.entry.buyListPrice`, `gift.entry.guessBanner`, `gift.entry.settings`,
  `gift.entry.onboarding`
- `gift.page.title`, `gift.page.intro`, `gift.page.alreadyPro` (`{date}`),
  `gift.page.optionYear`, `gift.page.optionYearDetail`, `gift.page.foundingPrice`
  (`{price}`, `{regular}`), `gift.page.optionMonthly`,
  `gift.page.optionAnnual`, `gift.page.recurringUnavailable`, `gift.page.showInFeed`,
  `gift.page.showInFeedHint`, `gift.page.success`, `gift.page.processing`,
  `gift.page.cancelled`
- `gift.card.title` (`{giver}`, `{baby}`: "Mamie offre Pro à Léa"), `gift.card.hide`
- `gift.owner.paidBy` (`{name}`, `{date}`), `gift.owner.giftFrom`, `gift.owner.proUntil`
- `gift.ending.title`, `gift.ending.body` (`{date}`)
- `email.welcomeGiftLine`
- `serverErrors.giftOwnSubscription`, `serverErrors.giftAlreadySubscribed`

## Design
To be completed by the designer subagent.

Screens and states the designer needs to cover:
- Gift page: owner on Free / already Pro until a date / owner already has a recurring
  subscription (only the 1-year gift is offered); success and processing states.
- Buy-list suggestion row, guess-page banner, settings entry, invitee onboarding line.
- Feed thank-you card (with "hide" for the giver).
- Owner's settings line and the "Pro ends on <date>" prompt.

## Risks and open questions
1. **Family tier**: gifts cover Pro only. If the owner is on Family with a renewing
   subscription, the gift becomes a credit of the amount paid on that subscription. OK?
- Risk: a member-paid recurring subscription keeps charging a grandparent who was removed
  from the circle until the next `invoice.upcoming` (at most one period). Acceptable given
  no removal path exists in the app today; account deletion in `saas-polish.md` must
  cancel the payer's subscriptions.
- Risk: ownership transfer (not planned anywhere yet) would need to move gift periods.

## How to verify
1. Billing off (self-hosted): no gift entry points anywhere; `/baby/[babyId]/gift` 404s.
2. Billing on, Stripe test mode, viewer account on a Free family: buy the 1-year gift ->
   owner becomes Pro on all their babies; `covers_until` = now + 12 months.
3. Second gift from another member -> stacks to +24 months.
4. Owner with a renewing paid subscription receives a gift -> balance credit on the payer's
   Stripe customer, plan unchanged, next invoice is 0.
5. Viewer starts a monthly subscription for the owner -> `subscriptions` row for the owner
   with `payer_user_id` = viewer; the viewer's Customer Portal shows it; the owner's
   settings show "paid by".
6. Opt-in thank-you card appears in that baby's feed for every member for 7 days; giver
   hides it; without opt-in nothing appears.
7. Remove the paying viewer's `baby_access` by hand, trigger `invoice.upcoming` with the
   Stripe CLI -> subscription set to cancel at period end; owner sees "Pro ends on <date>"
   in the last 14 days.
8. Replay the same `checkout.session.completed` event -> no second gift row.
9. **User without access**: a signed-in user who is not a member of the baby calls
   `startGiftCheckout` with that `babyId` and opens `/baby/[babyId]/gift` -> both refused
   with the generic not-found / unauthorized; no Checkout session is created.
10. Baby due in 2 months: the gift page shows 39 €; a second founding-price gift for the
    same owner is offered at 49 €. Baby born 15 days ago: 49 €.
11. Owner on an active gift period subscribes: Checkout shows no charge today; the first
    invoice is dated at the gift end.
12. Refund the gift in the Stripe dashboard -> gift stops counting; owner back to Free if
    nothing else covers them.
