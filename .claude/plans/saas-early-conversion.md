# Early Pro Conversion

Status: planning

## Goal

Get families onto Pro in the first weeks (ideally before birth), instead of waiting
for the storage wall around month 3. Today the only strong trigger is storage full;
everything else in Pro is a bonus (see the free vs paid review, 2026-12-06).

Constraints already decided: no free trial (`saas-polish.md`), billing only when
`ENABLE_BILLING=true`, limits evaluated against `babies.owner_id`, memories never
paywalled, tracker / health / text posts never blocked.

Depends on: Stripe billing + `subscriptions` table + `plan-limits.ts`
(`saas-polish.md` → Billing). The free vs paid split must be settled in
`saas-pricing.md` first (open question 1 below).

## Why "early" is the window

Families sign up during pregnancy: guess game, buy-list, inventory, todo, calendar.
That is when they are planning, spending money on baby gear, and grandparents are
asking how to help. After birth they are tired, and a payment step falls to the
bottom of the list until something breaks. So the levers below target pregnancy
and the first 4–6 weeks.

## Levers (ranked by expected impact / effort)

### 1. Any circle member can pay (high impact, medium effort)

Grandparents and friends already in the circle want to give something. Let any
circle member (including viewers) be the payer of the baby's Pro, and the whole
circle benefits. FamilyAlbum does exactly this ("Famille" plan: any album member
subscribes, all members benefit), so families already understand it.

- [ ] Subscription is attached to the baby (or its owner), not to whoever pays:
      `subscriptions` gains `payer_user_id`; limits still read the owner's plan.
      Revisit the `user_id` PK in `saas-polish.md` → Data and migrations.
- [ ] Two ways to pay: a recurring subscription (monthly / annual) paid by the
      member, or a one-off 1-year gift ($49, Stripe Checkout `payment` mode)
      that extends `current_period_end` by a year
- [ ] Entry points for viewers: "Offrir Pro / Gift Pro" on the buy-list, guess
      page and settings, plus a line in the invite email after acceptance
- [ ] Thank-you card in the feed ("Mamie offre Pro à Léa") only if the payer
      opts in
- [ ] Add Pro to the buy-list as a suggested item ("Abonnement Pro — 49 €") so it
      sits next to the stroller and the car seat
- [ ] Payer leaves the circle or cancels: plan runs to `current_period_end`, then
      the owner gets a renewal prompt (no silent loss of Pro mid-period)
- Data: `gift_subscriptions` (id, baby_id, giver_user_id, stripe_payment_intent,
  months, redeemed_at). RLS + full revoke per `saas-polish.md` pattern.

### 2. Pre-birth founding offer (high impact, low effort)

A price that only exists before the due date: first year of Pro at $39 (instead
of $49) if bought before birth or within 14 days after.

- [ ] Stripe coupon applied to the annual price, eligibility checked server side
      from `baby_health_profiles.birth_date` / due date (not from the client)
- [ ] Shown at onboarding step 4 (choose plan) and as a banner on the guess and
      buy-list pages while pregnant
- [ ] Countdown copy ties it to the birth, not to an arbitrary date ("Offre
      valable jusqu'à l'arrivée de bébé")
- Abuse: due date is editable; cap with "baby created ≤ 9 months ago" and one
  coupon per owner.

### 3. A Pro feature that matters in week 1 (high impact, high effort)

Nothing in Pro helps the first month today. Build one thing that does, and put it
in front of new parents from the first tracker entry.

- [ ] **Sleep window / next feed estimate** from the last 3 days of tracker data
      (age-based wake windows + the baby's own averages). Pure SQL/TS, no LLM.
      Free sees "Prochaine sieste estimée : 🔒 Pro" on the tracker card.
- [ ] **"Est-ce normal ?" ranges**: feeds/day, diapers/day, sleep/day compared to
      published age ranges, shown on analytics. Free sees today only.
- Requires reviewer sign-off on medical wording: ranges are informational, link
  to sources, never a diagnosis. Needs its own plan before building.

### 4. Upgrade prompts at the right moments (medium impact, low effort)

Replace a single "upgrade" page with prompts at moments of intent. Each prompt is
dismissible and shown at most once a week.

| Moment | Prompt |
|---|---|
| Storage at 70% | "Encore ~N photos avant la limite" + annual plan first |
| Tracker analytics opened, range > 7 days picked | blurred 30/90-day chart preview |
| Third caregiver invited as admin | explain Pro seats (or `contributor` role) |
| Second baby created | Pro required, explained before the form, not after |
| 1-month birthday | monthly recap preview (lever 5) |

- [ ] `upgrade_prompts_seen` (user_id, kind, seen_at) to throttle
- [ ] Prompts default to the annual plan; monthly is the secondary link

### 5. Monthly recap keepsake (medium impact, medium effort)

On each month birthday, generate "Léa — 1 mois": best photos, growth, first
times from anecdotes, tracker totals. Free gets a preview card in the feed; Pro
gets the full shareable recap (web page, later PDF). Grandparents see the
preview too, which feeds lever 1.

- [ ] Server-generated from existing data (posts, anecdotes, growth, care_events)
- [ ] Shareable via existing share links (30-day cap still applies)
- [ ] **Yearly recap** ("L'année de Léa"), sent December to January to every
      Pro family: lands just before Christmas gifting and annual renewals.
      Free gets the preview card plus a gift link (lever 1). FamilyAlbum sends
      theirs in the same window, only to subscribers.
- [ ] **"Ce jour-là / On this day"**: posts and anecdotes from the same date in
      past months/years, as a feed card. Free sees up to 3 items, Pro sees all
      (same split as FamilyAlbum). Cheap: a date query on existing posts.
- [ ] Content keeps the status it got while paying: anything created on Pro
      (long videos, nested circles, recaps) stays visible after a downgrade.

### 6. Onboarding plan step (low impact, low effort)

Already planned (`saas-polish.md` step 4). Adjust it:

- [ ] Show Free as the default choice, Pro annual with the pre-birth price, and
      "Ask family to gift it" (lever 1) as a third button that sends a gift link
- [ ] Never block onboarding on payment

## Side revenue

### Affiliate links on the buy-list and inventory (approved 2026-12-06)

Families buy most of their gear before birth, from the buy-list. Earn a
commission at that moment instead of showing ads. A family spending ~1,500 € on
gear ≈ 30–45 € once, about 6–9 months of Pro.

- [ ] Programs: Amazon.fr Partenaires (~3% on baby), plus French baby retailers
      with affiliate programs (e.g. Aubert, Vertbaudet; check terms per program)
- [ ] Links rewritten server side at click time (`/go/[itemId]` redirect that
      appends the affiliate tag), so no third-party script, no tracking cookie of
      ours, no consent banner, CSP unchanged
- [ ] Only on items whose URL points to a partner retailer; never rewrite a link
      a user pasted to another shop
- [ ] Clearly labelled ("lien affilié") and a setting to turn it off per family
- [ ] SaaS only, behind a runtime flag (off on self-hosted)
- [ ] Legal: affiliate disclosure in the ToS / privacy policy

### Ads for viewers (noted, not planned)

Possible later, not to be built now: ads shown only to view-only circle members
(grandparents, friends), never to parents, never on tracker or health pages,
no targeting from pregnancy or health data (GDPR Art. 9). First-party sponsored
slots (buy-list, feed) rather than a programmatic network. Pro removes them for
the whole circle. Revisit around 5K free users, when direct baby-brand deals
become realistic.

## Competitor reference: FamilyAlbum (fr/premium, read 2026-12-06)

| | Price | Adds |
|---|---|---|
| Free | 0 € | Unlimited storage, videos ≤ 2 min, ads, "On this day" limited to 3 items |
| Individuel | 2,99 €/mo | No ads, monthly + yearly recap clips, unlimited slideshows (subscriber only) |
| Famille | 5,49 €/mo, 54,99 €/yr | All the above for every album member, 10-min videos, sharing groups, per-child pages + monthly journal, posting from a computer, free shipping on prints |
| Famille Pro | 10,49 €/mo, 104,99 €/yr | 1080p video (Famille is 720p), bulk download, tags, search, editing recap clips, TV casting |

One-month free trial per member. Revenue leans on prints and photobooks.

What it means for us:
- Don't compete on storage; compete on what they charge for and we give free:
  the journal itself, the web app, export, no ads. Say so on `/pricing`.
- Pro at 4,99 € sits under their Famille at 5,49 € with more features: keep it.
- Their paywall is about looking back (recaps, "On this day"): lever 5.
- Sharing groups are paid there: supports circle hierarchy on Pro.
- Video quality is their tier lever; our server does not transcode, so we keep
  a size cap (50 MB on Free) instead of a resolution cap.

## Measuring

PostHog (if enabled): signup → plan step viewed → checkout started → paid, split
by pregnant vs born at signup, and by trigger (gift, founding offer, prompt kind).
Target: 10% of families paying by day 30 after birth (vs ~month 3 today).

## Order

1. Settle the free vs paid split (open question 1)
2. Billing foundation (`saas-polish.md`)
3. Lever 2 (founding offer) + lever 6 (onboarding) — ship with billing
4. Lever 4 (prompts) — ship with billing
5. Lever 1 (any circle member can pay)
6. Lever 5 (monthly recap)
7. Lever 3 (week-1 feature) — separate plan: `sleep-window.md` (implemented on dev, medical review pending). It gates through `hasFeature(babyId, 'sleep_prediction' | 'tracker_norms_history')` in `src/utils/plan-limits.ts`, a stub that returns true until billing lands; the typical ranges stay off on SaaS via `ENABLE_CARE_RANGES`.

## Open questions

1. Free vs paid split: adopt the reviewer's revised split (1–2 GB full quality,
   2 admins, JSON + media export, 7-day links on Free)? Editors = admins, or a new
   `contributor` role?
2. When a member pays: is the subscription tied to the baby or to the owner
   (matters when the owner has 2 babies and grandma pays for one)? Should a
   one-off gift be redeemable with no card on file (simplest)?
3. Founding offer: before birth only, or also first 14 days after?
4. Medical wording for lever 3: who reviews it?
