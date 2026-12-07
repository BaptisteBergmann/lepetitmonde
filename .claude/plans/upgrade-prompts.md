# Upgrade prompts at moments of intent

Status: draft — needs design
Approved by:

## Decisions (2026-12-07, Baptiste)
- The admin limit is per baby (billing.md replaces the per-owner pooling in `seats.ts`).
- Free = 1 baby: the `baby_limit` prompt (step 8) stays.
- Storage: Free 1 GB, Pro 50 GB per owner. `storage_70` fires at 700 MB on Free.
- Canada pays in CAD: displayed prices come from the user's billing currency (EUR, USD or
  CAD), from billing.md's price constants.

## Goal
Show a short Pro prompt at the moment a family actually wants something Pro gives (the limit they just hit, the feature they just opened), instead of one upgrade page nobody visits. Proactive prompts are dismissible and throttled per user; the annual plan is always the primary choice. This is lever 4 of `saas-early-conversion.md`.

## Free vs Pro limits this plan reacts to
From the 2026-12-07 decision (vault `Decisions.md`):
- Free = **1 baby**, **2 admins** per baby, **unlimited viewers**, **2 circles**, **no contributor role**, **1 GB** storage. Pro = unlimited admins, circles and contributors, **50 GB** storage. Storage is counted per owner.
- Feature splits already behind `hasFeature` (`src/utils/plan-limits.ts`): On this day, recaps, sleep prediction, norms history, pediatrician PDF.

## Depends on
- **`billing.md`** (being written in parallel) and `saas-polish.md` #6. This plan only consumes, it does not redesign:
  1. `checkLimit(ownerId, kind)` with kinds for **admin seats**, **contributor role**, **circles**, **storage** and **babies**, returning `{ allowed, used, limit }`, unlimited when billing is off.
  2. Stable server error keys when a limit blocks an action (assumed: `seatLimitReached` (exists), `contributorRequiresPro`, `circleLimitReached`, and the upload route's `402 limit_reached` JSON). Rename here if billing.md picks others.
  3. `getOwnerPlan(ownerId)` and the owner Checkout Server Action (`plan`, `interval`).
  4. `get_owner_storage_bytes(owner)` (service role) for the 70% prompt.
- **`founding-offer.md`**: when the owner is eligible, the annual option shows the founding price.
- **`gift-pro.md`**: non-owners get "Gift Pro" instead of "Upgrade". Until it ships, they get text only ("Ask <owner> to switch to Pro"), never a dead button.

## Out of scope
- A blurred 30/90-day analytics preview: tracker analytics ranges are not gated today (only the norms history average is, `tracker_norms_history`). Revisit only if billing gates it.
- Prompts in emails or push notifications.
- A/B testing and PostHog funnels. This plan logs prompt shows and clicks with Pino only.
- Changing any limit or what Free includes.
- Removing rights from existing over-limit members after a downgrade (billing rule: over-limit data stays, only new grants are blocked).

## Current state
- **`src/components/upgrade_note.tsx`**: server-compatible teaser; renders a button only when `cta` + `href` are both passed. Used without `href` (text only) by `feed/_components/on_this_day_card.tsx`, `feed/_components/recap_card.tsx`, `feed/on-this-day/page.tsx`, `recaps/_components/recap_view.tsx`. Sleep prediction, norms history and the pediatrician PDF have their own locked states (`tracker.*locked*`, `report.locked`, `plan.locked` keys).
- **`src/utils/plan-limits.ts`**: `hasFeature(babyId, feature)` stub (true; false with `DEV_FORCE_FREE_PLAN=true` in dev). No `checkLimit` yet.
- **Seats** (`src/utils/seats.ts`): admin + contributor counted together as "editor seats", per baby until `owner_id` exists; `checkSeatLimit` always allows. Checked in `sendInvite` / `generateShortLivedLink` (`src/utils/actions/invite.ts`), invitation redeem (`src/utils/invitations.ts`, joins as viewer when full) and `updateUserAccessLevel` (`src/utils/actions/users.ts`). Error key `seatLimitReached`. **Drift with the 2026-12-07 decision**: Free is now "2 admins per baby + no contributor role", not "2 editor seats" pooled per owner. Billing.md decides the replacement: an admin-seat limit counted per baby and a contributor-role gate, replacing the per-owner pooling in `seats.ts`; this plan only renders the result.
- **Contributor UI**: `admin/_components/role_choice.tsx` (invite role radio) and the role `Select` in `admin/_components/display_users.tsx`.
- **Circles**: `createCircle` / `createSubCircle` -> `insertCircle` (`src/utils/actions/circles.ts`); UI `admin/_components/create_circle.tsx` and `add_sub_circle_dialog.tsx`. No count limit today.
- **Storage**: upload route `src/app/api/upload/route.ts`; usage tracking is part of billing.
- **Baby creation** doesn't exist yet (`createBaby`, `saas-polish.md` #7).
- No `/pricing` page yet. `getFeatures().billing` gates everything billing-related.

## Approach
Two kinds of prompt, one component, one server helper.

**Blocking prompts** (the user tried something Free doesn't allow): always shown, never throttled, because they explain why the action did not happen. Shown inline where the action failed (for the contributor role, before the user picks it).

**Nudges** (no action failed): throttled with `upgrade_prompts_seen`, at most once per kind per 7 days per user, and at most one nudge per page.

| Kind | Type | Moment | Who sees it | Where |
|---|---|---|---|---|
| `admin_limit` | blocking | promoting a 3rd admin on Free | admins | members list, role select |
| `contributor_locked` | blocking | choosing "contributor" on Free (invite or role change) | admins | `role_choice.tsx`, role select (option shown with a Pro badge) |
| `circle_limit` | blocking | creating a 3rd circle on Free | admins | create-circle card, sub-circle dialog |
| `storage_full` | blocking | upload refused (402 `limit_reached`) | anyone uploading | upload error UI |
| `baby_limit` | blocking | creating a 2nd baby on Free | the creator | before the form, not after submit |
| `storage_70` | nudge | owner's usage >= 70% of quota | admins | feed and albums pages |
| `circle_last` | nudge | baby at 2 circles, admin opens circles | admins | create-circle card |
| `feature_locked` | not throttled | existing teasers (On this day, recaps, PDF, sleep, norms) | as today | unchanged places; only the CTA is added |
| `pro_ending` | nudge | owner's Pro ends in <= 14 days with nothing renewing (`gift-pro.md`) | owner | settings and feed |

**CTA target, resolved on the server per viewer** (`getUpgradeTarget(babyId)`):
- Owner -> primary: Pro **annual** (founding price if eligible); secondary link: monthly. Both call billing's Checkout action with a fixed `interval`; the client never picks a price.
- Any other member -> "Gift Pro" link to `/baby/[babyId]/gift` once `gift-pro.md` ships, else text only naming the owner.
- Billing off -> `null`: nothing renders.

Alternative not chosen: a global modal/toast system (intrusive; `UpgradeNote`'s rule is "never in a modal").

## Data and migrations
Migration `supabase/migrations/<timestamp>_upgrade_prompts_seen.sql`:
- `public.upgrade_prompts_seen`: `user_id uuid not null references auth.users on delete cascade`, `kind text not null check (kind in ('storage_70','circle_last','pro_ending'))` (nudge kinds only; extend when adding one), `seen_at timestamptz not null default now()`, `PRIMARY KEY (user_id, kind)`.
- RLS enabled; `REVOKE ALL ... FROM anon, authenticated`; `GRANT SELECT, INSERT, UPDATE (seen_at)` to `authenticated`; policies `user_id = auth.uid()`. Pattern: `20261023120000_harden_care_events_grants.sql`.
- Regenerate `src/utils/supabase/database.types.ts`.

## Access and security
- **`shouldShowNudge(kind)`** (`src/utils/upgrade-prompts.ts`, server-only): `getUser()`; billing on; reads own row via the cookie client (RLS).
- **`markUpgradePromptSeen(kind)`** (Server Action, `src/utils/actions/upgrade_prompts.ts`): `getUser()`; `kind` validated against the nudge list; upsert own row via cookie client. Called when a nudge is displayed and on dismiss.
- **`getUpgradeTarget(babyId)`**: membership check first (`getUserAccess`); owner from `babies.owner_id` on the server. Returns only `'checkout' | 'gift' | 'ask_owner'`, the owner's display name for this baby and display prices. No plan details to non-owners.
- **`storage_70`**: usage read with the service role through billing's `get_owner_storage_bytes`, only after checking the caller is an admin of `babyId`; returns a percentage and an approximate photo count only.
- **Blocking prompts** rely on the server actions' own checks (billing.md); the client only maps the returned error key to the prompt. The Pro badge on the contributor option is cosmetic; the server refuses.

## Steps
1. **Migration and types**. — files: `supabase/migrations/<ts>_upgrade_prompts_seen.sql`, `src/utils/supabase/database.types.ts`
2. **Server helpers** + price display constants shared with founding-offer. — files: `src/utils/upgrade-prompts.ts`, `src/utils/actions/upgrade_prompts.ts`
3. **CTA components**: `UpgradeCta` (server) and a client `UpgradeNudge` wrapper (dismiss, mark seen); `UpgradeNote` takes a CTA slot (keep "no dead button"). — files: `src/components/upgrade_note.tsx`, `src/components/upgrade_cta.tsx`, `src/components/upgrade_nudge.tsx`
4. **Wire existing teasers** (On this day card/page, recap card/view, PDF, sleep, norms locked states). — files: `src/app/baby/[babyId]/feed/_components/on_this_day_card.tsx`, `.../feed/_components/recap_card.tsx`, `.../feed/on-this-day/page.tsx`, `.../recaps/_components/recap_view.tsx`, tracker and report locked components
5. **Blocking prompts in admin** (`seatLimitReached` for admins, `contributorRequiresPro`, `circleLimitReached`; contributor Pro badge from a `checkLimit` boolean passed by the admin page). — files: `src/app/baby/[babyId]/admin/page.tsx`, `.../admin/_components/{role_choice,display_users,create_circle,add_sub_circle_dialog,create_invite,invite_by_email_form}.tsx`
6. **Storage prompts**: `storage_full` on 402 in the upload UI; `storage_70` nudge on feed and albums for admins. — files: `src/utils/actions/use-supabase-upload.ts`, dropzone component, `src/app/baby/[babyId]/feed/page.tsx`, `src/app/baby/[babyId]/albums/page.tsx`
7. **Circle nudge** `circle_last`. — files: `.../admin/_components/create_circle.tsx`
8. **Baby limit**: an owner on Free with one baby sees the prompt on the create-baby entry before the form; `createBaby` refuses server side. — files: create-baby route from `saas-polish.md` #7
9. **Docs**: `docs/features/Upgrade prompts.md`, linked from the docs hub.

## Translations
New namespace `upgrade` in `messages/en.json` and `messages/fr.json`:
- `upgrade.cta.annual` (`{price}`), `upgrade.cta.monthly` (`{price}`), `upgrade.cta.gift`, `upgrade.cta.askOwner` (`{owner}`), `upgrade.dismiss`
- `upgrade.adminLimit.{title,body}`, `upgrade.contributor.{badge,title,body}`, `upgrade.circleLimit.{title,body}`, `upgrade.circleLast.body`, `upgrade.storageFull.{title,body}`, `upgrade.storage70.{title,body}` (`{photos}`), `upgrade.babyLimit.{title,body}`, `upgrade.proEnding.{title,body}` (`{date}`, shared with `gift-pro.md`)
- `serverErrors.contributorRequiresPro`, `serverErrors.circleLimitReached`
- Existing `upgradeTitle` / `upgradeBody` keys are reused.

## Design
To be completed by the designer subagent.

Cover: shared CTA (annual primary, monthly secondary; gift and ask-owner variants), dismissible nudge, inline blocking prompt, contributor option with Pro badge, storage prompts in the upload flow.

## Risks and open questions
1. Existing contributors on Free after a downgrade keep their role: say so on the admin page, or stay silent?
- Risk: one upsert per nudge per user per week; negligible.

## How to verify
1. Billing off: no prompt or CTA anywhere; teasers as today.
2. Billing on, owner on Free: promote a 3rd admin -> admin prompt; pick "contributor" in the invite form -> prompt, no invitation created; create a 3rd circle -> circle prompt.
3. Owner at 70% storage: nudge once; reload -> gone; set `seen_at` 8 days back -> shown again; dismiss -> gone for 7 days.
4. Upload past the quota -> 402 and the storage prompt.
5. Owner on Free with one baby opens create-baby -> prompt before the form.
6. Owner sees annual first (founding price when eligible) and monthly as a link; a viewer sees "Gift Pro" (or ask-owner text before `gift-pro.md`).
7. Pro owner: no prompts; teasers not rendered.
8. **User without access**: a non-member calls `getUpgradeTarget` / the storage loader with another family's `babyId` -> not-found, no owner name or usage; `markUpgradePromptSeen` with an unknown kind -> rejected.
