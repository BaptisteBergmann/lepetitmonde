---
tags: [lepetitmonde/feature]
---

# Sleep window

Up: [[Baby tracker]] · Also: [[Tracker analytics]], [[Health]] · Code: `src/utils/care-forecast.ts`, `care-forecast-core.ts`, `care-norms.ts`, `baby-age.ts`, `tracker/_components/forecast_card.tsx`, `tracker/analytics/_components/norms_section.tsx` · Plan: `.claude/plans/sleep-window.md`

Two read-only helpers built on entries the tracker already stores. No new service, no LLM, no notification.

## Next nap and next feed (Suivi)

A card between the diaper card and the last feed card shows a **window** (for example 10:40 - 11:05) for the next nap and the next feed. It is a rough guide, never a single minute, and past the window start it reads "Dès maintenant" with no counter and no warning colour.

- **Method** (`care-forecast.ts`, pure and client-safe): the baby's own rhythm over the last 3 days (wake windows before daytime sleeps, start-to-start feed intervals; a breastfeed and a bottle within 30 minutes count as one feed) blended with the reference values of the age band. The weight of the baby's data grows with the number of samples and is full from 6. Without a birth date only the baby's own data is used, from 3 samples.
- **Basis line**: "d'après les derniers jours", "... et son âge" or "son âge seulement", so parents know how solid it is.
- **States**: asleep now, feeding now, night time (outside 07:00-19:00 in the viewer's zone), not enough data, birth date missing (a link to Health only for members with Health access), waiting to sync (shown while the [[Offline tracker]] queue has entries, since the estimate is stale), unavailable (the read failed; logging is unaffected).
- **Time zones**: past rows are classified day or night in their own zone, "now" and the displayed clock times use the viewer's zone ([[Tracker time zones]]).
- **Live**: [[Realtime]] refreshes the route after any change, so the server recomputes the estimate.
- **Method dialog**: an "i" button opens the explanation, the sources and the disclaimer. The wake-window caveat is stated there: wake times come from common sleep guides, not a medical standard.

## Typical ranges (analytics)

A section under the stat cards compares feeds, wet diapers, dirty diapers and total sleep per day with published ranges for the baby's age. The title is "Repères habituels" / "Typical ranges"; no wording anywhere says "normal" or "abnormal".

- Each day is compared with the band for the baby's age **on that day**. A day counts for a metric only when it is complete: not today, logged, and the metric itself has entries (at least one feed, some sleep, at least one diaper). A missing log never reads as "below", and averages are taken over those days only.
- Results: within, below, above, no usual range for this age, not logged. Same colour for all, an icon and words carry the meaning.
- When anything is below or above, one disclaimer ("Chaque bébé est différent...") appears under the list. A "Sources" disclosure lists the sources with links.
- No birth date: one line asking for it, with a link to Health only for members with Health access.

## Free and Pro

`hasFeature(babyId, ...)` in `src/utils/plan-limits.ts` (keys `sleep_prediction` and `tracker_norms_history`). Self-hosted and billing-off get everything.

- **Free**: Suivi shows a static teaser ("Pro" badge, no button until a billing UI exists). Enforced on the server: the page receives `{ locked: true }` and no time, so there is nothing to blur. Analytics shows **yesterday** (the last complete day) plus a locked "average" row; the range comparison is not computed.
- **Pro**: the estimates, and the range average with "N days out of M within the range".
- Logging, the Suivi totals and the existing charts are never gated.
- Local test: `DEV_FORCE_FREE_PLAN=true` (ignored in production builds).

## Reference data and medical review

All numbers and sources live in `src/utils/care-norms.ts` so a reviewer signs off one file. They are marked TO REVIEW until a medical wording review (plan step 9). Until then the Typical ranges section is behind a runtime flag:

| Variable | Effect |
|----------|--------|
| `ENABLE_CARE_RANGES` | `true` or `false` forces the section on or off. Unset: on when billing is off (self-hosted, dev), off when `ENABLE_BILLING=true`. Read at request time via `getFeatures().careRanges`. |

The Suivi estimates are not behind this flag; they are labelled as rough guides.

## Age and privacy

- Age comes from `baby_health_profiles.birth_date`. A member with tracker access but no Health access sees only the age band ("pour 2 à 5 semaines"), never the exact or corrected age or the birth date; the exact age in the Typical ranges intro is shown to members with Health access only. `getBabyAgeForTrackerCore` returns a lookup, not the date.
- **Corrected age**: `gestational_age_weeks` (optional, admin-edited on [[Health]], 22 to 44). Under 37 weeks and under 24 months, the band is chosen from the age minus the weeks missing to 40. The preterm line ("Âge corrigé utilisé (naissance à 32 semaines)") is shown only to members with Health access.
- Reads use the user's session client, narrow columns (no note, no author). No service role.

## Not covered

Push reminders, the offline quick-log page, [[MCP server]] tools, pumping and reflux ranges, corrected age on the growth charts.
