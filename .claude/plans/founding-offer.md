# Pre-birth founding offer

Status: draft — needs design
Approved by:

## Decisions (2026-12-07, Baptiste)
- Window: before birth **and** up to 14 days after (closes the "before birth only?"
  question).
- Gifts from circle members bought in the window also get the founding price
  (`gift-pro.md`), at most one per owner. The window check below is shared for that.
- Canada pays in CAD: the coupon has EUR, USD and CAD `currency_options`.

## Goal
Families sign up during pregnancy, when they are planning and spending. Offer the first
year of Pro at 39 € / $39 (CAD amount from billing.md) instead of 49 € / $49 to owners who subscribe before the baby
is born or within 14 days after. Eligibility is decided on the server only and capped
against abuse. This is lever 2 of `saas-early-conversion.md`.

## Depends on
- **`billing.md`** (being written in parallel) and `saas-polish.md` #6: the owner Checkout
  Server Action (plan + interval mapped server side to env price IDs), the webhook,
  `subscriptions`, `babies.owner_id`. This plan adds one option to that action and one
  webhook side effect; it does not redesign billing. What it needs from billing.md:
  1. The Checkout action accepts a server-validated `offer?: 'founding'` flag (or this plan
     adds it) and can pass `discounts: [{ coupon }]` to the session.
  2. The webhook exposes a hook after `checkout.session.completed` (subscription mode) so
     the redemption can be recorded in the same idempotent handler.
- **`saas-polish.md` #7 (onboarding wizard)**: step 4 "choose plan" is one of the places
  the offer is shown. If the wizard ships later, the offer still works from the other
  entry points.
- **`upgrade-prompts.md`**: when the owner is eligible, the shared `UpgradeCta` shows the
  founding price as the primary (annual) option.

## Out of scope
- The offer on monthly plans or the Family tier (annual Pro only).
- The gift checkout itself (`gift-pro.md`); it reuses `isInFoundingWindow` and the coupon.
- Showing the offer on the public `/pricing` page (no eligibility there; at most a line
  saying a pre-birth price exists in the app).
- Any discount after the first year: the renewal is at the normal annual price.
- A separate due-date field (see Current state).

## Current state
- **No billing code** yet (`src/utils/plan-limits.ts` is a stub, `getFeatures().billing`
  reads `ENABLE_BILLING`).
- **Due date**: there is no due-date column. The birth date lives in
  `baby_health_profiles.birth_date` (`20261031100000_create_health.sql`), nullable, and
  the validation (`src/utils/health-validation.ts`) does not forbid a future date, so a
  future `birth_date` already means "expected". Admins (and contributors, per
  `20261206170100_contributor_access.sql` — confirm) can edit it via
  `GRANT UPDATE (birth_date, ...)`, which is why it can't be the only eligibility signal.
- `babies.created_at` exists and is not part of any client UPDATE path today (only
  `affiliate_links_enabled` is updated, in `setAffiliateLinksEnabled`,
  `src/utils/actions/baby.ts`). The migration must make sure it stays that way.
- **Entry pages**: guess `src/app/baby/[babyId]/guess/page.tsx`, buy-list
  `src/app/baby/[babyId]/buy-list/page.tsx`. Onboarding step 4 does not exist yet.
- **CLAUDE.md drift**: actions live in `src/utils/actions/`.

## Approach
One server-only function decides eligibility for an owner, and every place that shows or
applies the offer calls it:

`getFoundingOffer(ownerId)` -> `{ eligible: false } | { eligible: true, babyId, endsOn }`

An owner is eligible when **all** hold:
1. Billing is on.
2. The owner has never had a paid subscription and has no row in
   `founding_offer_redemptions` (one per owner, ever).
3. The owner has no active Pro (subscription or gift period).
4. At least one of the owner's babies has a `birth_date` that is `>= today - 14 days`
   and `<= babies.created_at + 10 months` (a due date pushed far into the future doesn't
   help), **and** was created `<= 9 months ago`.

`endsOn` = the earliest of `birth_date + 14 days` and `created_at + 9 months`, over the
eligible baby with the latest window. Rule 4 alone is exported as
`isInFoundingWindow(babyId)` for the gift path (`gift-pro.md`), which has its own
one-per-owner cap instead of rules 2 and 3. Copy is tied to the birth ("valid until baby
arrives", then "N days left" after birth), using `endsOn` only after the birth date.

Applying it: the existing owner Checkout action, called with `interval: 'annual'` and
`offer: 'founding'`, re-runs `getFoundingOffer` at session creation and only then adds the
Stripe coupon `STRIPE_COUPON_FOUNDING` (a once-duration `amount_off` coupon of 10 with EUR,
USD and CAD `currency_options`). The client never sends a price or coupon. The webhook records
the redemption when the subscription's first invoice is paid.

Alternative not chosen: a Stripe promotion code the user types (shareable, leaks outside
eligible families, and Stripe can't check our birth-date rule).

## Data and migrations
Migration `supabase/migrations/<timestamp>_founding_offer.sql` (after billing's):

- `public.founding_offer_redemptions`
  - `owner_id uuid PK references auth.users on delete cascade`
  - `baby_id uuid references babies on delete set null` — which baby made them eligible
  - `stripe_checkout_session_id text not null unique`
  - `redeemed_at timestamptz not null default now()`
- RLS enabled; `REVOKE ALL ON founding_offer_redemptions FROM anon, authenticated`; no
  grants (service role only: written by the webhook, read by `getFoundingOffer` with the
  service-role client after the caller's identity is known).
- Confirm in the same migration that `babies.created_at` has no UPDATE grant for
  `authenticated` (re-`REVOKE UPDATE (created_at)` if the baseline grants table-wide
  UPDATE).
- Regenerate `src/utils/supabase/database.types.ts`.
- New env: `STRIPE_COUPON_FOUNDING` (runtime, server-read). When unset, the offer is off
  even with billing on.

## Access and security
- **`getFoundingOffer(ownerId)`** (`src/utils/founding-offer.ts`, `server-only`): never
  takes eligibility input from the client. `ownerId` comes from `getUser()` at the call
  sites (the offer is only for the owner). Reads with the service role after that, because
  it spans all of the owner's babies and the redemption table.
- **Checkout action** (billing.md's): accepts `offer: 'founding'` only with
  `interval: 'annual'` and plan Pro; re-checks eligibility server side at session creation;
  if not eligible, creates the normal session (or returns an error: see open question 2).
  Adds metadata `offer = 'founding'` and `founding_baby_id`.
- **Webhook**: on `checkout.session.completed` with `metadata.offer = 'founding'`, insert
  the redemption (`owner_id` from `client_reference_id`, PK makes a second insert a no-op
  and logs it). Two sessions opened in parallel could both be paid; the second one is
  honoured (low cost) and logged.
- **Banners**: rendered only for the owner (`babies.owner_id = user.id`), never for other
  admins or viewers (viewers get the gift entry point from `gift-pro.md` instead). No
  pregnancy information leaves the server beyond what the owner already sees.

## Steps
1. **Migration and types**: `founding_offer_redemptions`, `created_at` grant check. —
   files: `supabase/migrations/<ts>_founding_offer.sql`,
   `src/utils/supabase/database.types.ts`
2. **Eligibility function** with unit tests for the window math (before birth, day 14
   after, day 15 after, due date pushed far ahead, baby created 10 months ago, already
   redeemed, already paid once). — files: `src/utils/founding-offer.ts`,
   `src/utils/founding-offer-window.ts` (pure), its test file
3. **Checkout + webhook wiring**: `offer: 'founding'` in billing's Checkout action, coupon
   from env, redemption insert in the webhook. — files: billing's checkout action in
   `src/utils/actions/`, `src/app/api/stripe/webhook/route.ts`
4. **Entry points**: onboarding step 4 (if the wizard exists), a banner on the guess and
   buy-list pages for an eligible owner, and the founding price as the primary option in
   `UpgradeCta` (`upgrade-prompts.md`). — files: `src/app/onboarding/*` (wizard),
   `src/app/baby/[babyId]/guess/page.tsx`, `src/app/baby/[babyId]/buy-list/page.tsx`,
   `src/components/founding_offer_banner.tsx`, `src/components/upgrade_cta.tsx`
5. **Docs**: section in the billing feature doc (eligibility rules, env var, coupon setup
   in Stripe). — files: `docs/features/Billing.md` (or billing.md's doc name)

## Translations
New namespace `foundingOffer` in `messages/en.json` and `messages/fr.json`:
- `foundingOffer.badge`, `foundingOffer.title`, `foundingOffer.price` (`{price}`,
  `{regular}`), `foundingOffer.untilBirth` ("Valid until baby arrives" / "Offre valable
  jusqu'à l'arrivée de bébé"), `foundingOffer.daysLeft` (`{days}`, ICU plural),
  `foundingOffer.cta`, `foundingOffer.firstYearOnly` (renewal at the normal price),
  `foundingOffer.dismiss`
- `serverErrors.foundingOfferUnavailable` (only if open question 2 picks "error")

## Design
To be completed by the designer subagent.

States: before birth (no countdown, "until baby arrives"), after birth (days left), not
eligible (nothing shown). Places: guess banner, buy-list banner, onboarding step 4, primary
option inside the shared upgrade CTA.

## Risks and open questions
1. **Not eligible at checkout time** (e.g. the window closed while the page was open):
   silently charge the normal price in Checkout (Stripe shows the amount before paying),
   or stop with an error? Default: normal price, Stripe's page shows it.
- Risk: an owner can delete and recreate a baby to reset `created_at`. Capped by "one
  redemption per owner, ever" and "never paid before"; a new account per baby is accepted
  as not worth 10 €.
- Risk: the price shown in the banner must match the coupon. Keep both amounts in one
  constants module, next to billing's price display.

## How to verify
1. Billing off or `STRIPE_COUPON_FOUNDING` unset: no banner anywhere.
2. Owner, baby with `birth_date` in 2 months, created today: banners show on guess and
   buy-list; Checkout shows 39 € for the first year.
3. Set `birth_date` to 15 days ago: no banner; calling Checkout with `offer: 'founding'`
   gives the normal price.
4. Set `birth_date` 2 years ahead: not eligible (beyond `created_at + 10 months`).
5. After paying, `founding_offer_redemptions` has one row; cancel, then try again: not
   eligible.
6. Canadian owner: Checkout shows the CAD price minus the CAD coupon amount.
7. **User without access / not owner**: another admin of the same baby and a viewer see no
   banner; a user calling the Checkout action with `offer: 'founding'` for themselves (no
   eligible baby of their own) gets the normal price.
