---
tags: [lepetitmonde/feature]
---

# On this day

Up: [[Feed]] · Routes: card on `/baby/[babyId]/feed`, full page `/baby/[babyId]/feed/on-this-day?date=yyyy-MM-dd` · Code: `src/utils/actions/on_this_day.ts`, `src/utils/on-this-day.ts`, `feed/_components/on_this_day_*.tsx`, `feed/on-this-day/`

Shows the posts, anecdotes, highlighted stories and album photos from the same date in earlier months (baby under one year) or earlier years. A card sits under the [[Stories]] tray; it renders nothing when there is nothing to show.

## Which dates match

- Yearly: same month and day in every previous year, back to the oldest post or the birth date (20 years max).
- Monthly: same day in each of the last 11 months, only while the baby is under a year old (birth date from [[Health]], else the oldest post date). Never after the first year.
- On the last day of a month it also matches the later days that month doesn't have (Feb 28 matches the 29th to 31st), so items from the 31st come back.
- "Today" and the day windows for anecdotes and stories use the viewer's time zone (`tz` cookie, see [[Tracker time zones]]). Posts and album photos match on their plain date.

## What is shown

- Posts by `taken_at`, anecdotes by `happened_at` (only when the viewer can open the [[Anecdotes]] page), stories that were highlighted (`expires_at` is null), and photos uploaded straight to an [[Albums|album]] (one item per album and day) matched on `album_photos.taken_at` (only when the viewer can open the [[Albums]] page).
- Every item must pass the feed visibility rule (`isVisibleTo` in `feed-access.ts`): admins see everything, others need a shared circle. Media goes through the `/api/storage` proxy, which re-checks each object. Non-members and members without a circle get nothing.
- Photos mirrored from posts or stories are skipped (the post's own date covers them).

## Photo capture date

`/api/upload` reads the EXIF `DateTimeOriginal` (falling back to `DateTimeDigitized`, then `DateTime`) before stripping the metadata and returns it as `takenAt`. The album modals pass it to `attachAlbumPhotos` / `attachUnsortedPhotos`, which re-validate it and store `album_photos.taken_at` (a plain date). Photos uploaded before this existed, or without EXIF, have no date and never appear here.

## Plans

`hasFeature(babyId, 'on_this_day_full')` in `src/utils/plan-limits.ts` decides. Full: the card shows 4 rows plus "See all (N)" and the page browses any day. Free: 3 items (one per distinct date first), an "N more memories" line and an `UpgradeNote`, and the page shows only today. The limit is on browsing, nothing is hidden elsewhere. Today `hasFeature` always returns true; set `DEV_FORCE_FREE_PLAN=true` (non-production only) to see the locked state.

Database: indexes on `posts`, `anecdotes`, highlighted `stories` and `album_photos`, plus the `album_photos.taken_at` column.
