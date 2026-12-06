---
tags: [lepetitmonde/feature]
---

# Recaps

Up: [[Feed]] · Routes: card on `/baby/[babyId]/feed`, list `/baby/[babyId]/recaps`, pages `/baby/[babyId]/recaps/m/[month]` and `/recaps/y/[year]` · Code: `src/utils/recaps-core.ts`, `recaps-content.ts`, `recap-periods.ts`, `recap-select.ts`, `src/utils/actions/recaps.ts`, `feed/_components/recap_*.tsx`, `recaps/`

A keepsake page built from what the family already recorded: "Léa — 1 mois" on each month birthday (first 24 months) and "L'année de Léa" for the calendar year (delivered December to January). No generated text: titles and section labels are fixed translations, everything else is selection and arithmetic.

## When recaps are created

There is no job runner, so creation is lazy. When an **admin** opens the feed or the baby home, `triggerDueRecaps` runs in the background (after the membership check, like the story pruning in [[Stories]]) and inserts the rows that are due and missing. It is skipped for 10 minutes per admin and baby.

- Monthly: month `n` covers `[birth + (n-1) months, birth + n months)`; due once today is on or after `birth + n months`. Needs the birth date from [[Health]]; without it the list page shows an admin hint.
- Yearly: calendar year, from Dec 1 through January; skipped when the year has fewer than 5 photos.
- A recap is identified by its month number (monthly) or its year (yearly), never by its dates (partial unique indexes on `baby_recaps`). If the birth date is corrected, the next admin visit moves the dates of the existing monthly rows silently (service role, no new notification) instead of creating duplicates.
- Existing babies get past months silently. Only a recap due within the last 7 days sends a `new_recap` notification, and only to the people who can see at least one photo (not video) of the period and can open the feed page (see [[Notifications pipeline]]). The push title has no baby name: `notifyUsers` adds it for people who follow several babies. Rows are inserted one by one, a unique violation is skipped, and only rows really inserted notify, so concurrent visits never double-notify.

## What a recap shows

The `baby_recaps` row stores the period, `full_access` and the admins' `pinned_photo_ids`. Everything else is computed when the page is viewed, **per viewer**, so a deleted post disappears and a grandparent never sees a photo shared only with parents. Every source checks its own page access and is left out when empty or not allowed:

1. **Best photos** (feed page): images of visible posts, plus photos of visible anecdotes when the anecdotes page is open to the viewer. Score = reactions + 2 x comments on the post; at most 2 per post; at least one per week (month) or per calendar month (year) when available; up to 9 / 24. Videos are left out. Admins can pin their own selection.
2. **First times** (anecdotes page and/or calendar page): up to 5 visible anecdotes of the period and calendar `life_stage` milestones.
3. **Growth** (health page): latest measurement of the period and the change since the last one before it.
4. **Day to day** (tracker page): per-day averages over the days with entries (feeds, bottle, sleep, diapers).
5. Yearly only: a month-by-month strip with one cover per month.

A viewer who sees no photo of a recap gets no card and a 404 on its page.

## Feed card

A Server Component above [[On this day]]: cover, title, photo count, firsts count, CTA. Monthly recaps show for 7 days after the month birthday, the yearly one from Dec 1 to Jan 31; a fresh monthly recap wins over the yearly one, and a recap the viewer sees no photo of is skipped for the next. After that a quiet "All recaps" link keeps the list reachable. The card is not dismissible in v1. The page has no entry in the page registry; it follows the feed page access.

## Admin controls

- Edit photos: pick up to 9 (month) or 24 (year) post photos of the period; `setRecapPhotos` checks every id belongs to a post of this baby dated inside the period. "Back to automatic selection" clears the pins.
- Share: the shared `ShareModal` (`src/components/share_modal.tsx`, [[Share links]]) with the recap's photos mapped to `album_photos` rows. The public page is a bare photo gallery: no title, text, growth or tracker data leaves the app. Photos of anecdotes aren't album photos and are left out.

## Plans

`hasFeature(babyId, 'recap_full' | 'recap_yearly')` in `plan-limits.ts` decides, once at creation (stored in `full_access`) and again at view time (`full_access || hasFeature`), so a recap made on a full plan stays full after a downgrade. Free (billing on only): the card, a preview page (cover, counts, what the full recap includes) and an `UpgradeNote`; no admin buttons. Today `hasFeature` always returns true; `DEV_FORCE_FREE_PLAN=true` (non-production) shows the locked state.

## Security

- Table `baby_recaps` has RLS (members read, admins insert and update) and a full revoke. `full_access` is not granted to `authenticated`: the server sets it with the **service role**, scoped by id and baby, right after the insert. The same client moves the dates of a monthly row after a birth date change. See [[Row Level Security]].
- `getRecap`, `listRecaps`, `getFeedRecapCard` and `setRecapPhotos` re-check session, membership and the feed page; a missing and a hidden recap both return null.
- Photos go through the `/api/storage` proxy, which re-checks each object.
