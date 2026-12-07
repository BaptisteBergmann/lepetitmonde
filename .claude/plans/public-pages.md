# Public pages: landing, pricing, privacy, terms

Status: draft — needs design
Approved by:

## Decisions (2026-12-07, answers from Baptiste)

- One paid tier, Pro: 4,99 €/mo or 49 €/yr. The Family tier is dropped.
- Free: 1 GB storage, 1 baby. Pro: 50 GB.
- Founding offer: 39 € for the first year of Pro, available before the birth and up to 14 days
  after (`saas-early-conversion.md` lever 2).
- Stripe Tax is on.
- Currency: CAD for visitors in Canada, detected by country (`fr-CA` / `en-CA` in
  `Accept-Language`, Stripe's own detection at Checkout). Elsewhere French → EUR, English →
  USD. Logic lives in `per-user-locale.md` (`pricingCurrency`).
- Legal pages get their own flag, `ENABLE_LEGAL_PAGES`.
- Existing accounts are not asked to accept the terms; `terms_accepted_at` stays empty for
  them.

Supersedes `saas-polish.md` #8 (landing), #9 (`/pricing`), #10 (privacy policy), #11 (terms),
the `users.terms_accepted_at` bullet in its "Data and migrations", and the public-route bullets
of #2 that concern these pages. Also supersedes `saas-roadmap.md` 1.1 (except the SEO pages
bullet) and the privacy/terms bullets of 1.4. Those sections now point here.

## Goal

Give logged-out visitors of the hosted SaaS something to read before they have an account: a
landing page at `/`, a `/pricing` page that states the Free / Pro split honestly (including what
we give for free that other family apps charge for), and the `/privacy` and `/terms` pages the
law requires for an app that stores children's photos and health data. Record when each account
accepted the terms. Self-hosted installs keep today's behavior (`/` goes to `/login`) unless they
turn the flags on.

## Out of scope

- Public `/signup` form, email confirmation, social login (`saas-polish.md` #4, #5). This plan
  only makes sure those flows have a `terms_accepted_at` to write and a page to link to.
- Stripe Checkout, the Customer Portal, `checkLimit` and any enforcement of the limits shown on
  `/pricing` (`saas-polish.md` #6). `/pricing` only displays them.
- Cookie consent banner and analytics (`saas-polish.md` #12). The privacy policy describes the
  analytics section as "only if enabled", so it does not block on #12.
- Account deletion flow (`saas-polish.md` #13). The policy describes it; it does not build it.
- SEO landing pages ("best baby tracker app"), sitemap, robots rules (`saas-roadmap.md` 1.1
  keeps that bullet).
- Per-user language and currency selection: `per-user-locale.md`. This plan consumes its
  `pricingCurrency(locale)` helper.
- The final legal wording. Claude drafts the structure and a first text; a lawyer signs off
  before the `legalPages` flag goes on in production (see Risks).
- Re-asking existing accounts to accept the terms (decided 2026-12-07: not asked).

## Current state

- **Root page**: `src/app/page.tsx` already renders `<Landing />` (`src/app/_home/landing.tsx`,
  190 lines, hero + feature grid, CTA to `/login`, copy in `landing.*` keys) when there is no
  user. It is unreachable: `src/utils/supabase/middleware.ts` does not list `/` in
  `PUBLIC_PAGES`, so a signed-out `/` is redirected to `/login` before the page runs.
- **Auth routing**: `PUBLIC_PAGES = ['/login', '/signup', '/forgot-password', '/invite']`,
  matched with `startsWith`. `ALWAYS_PUBLIC_PATHS = ['/auth', '/emails']`. `/share` uses an
  exact-segment helper (`isSharePath`) to avoid accidental prefix matches; reuse that style.
  Matcher in `src/proxy.ts` (Next 16 `proxy`, not `middleware.ts`).
- **Flags**: `src/utils/features.ts` has `billing`, `affiliateLinks`, `careRanges`, read at
  call time after `await connection()`. There is no `landing` flag yet, although
  `saas-polish.md` #1 lists `ENABLE_LANDING`.
- **Signup**: the only account creation path is the invite flow: `/invite` page →
  `signup()` in `src/utils/actions/signup.ts` → `createUserProfile()` in
  `src/utils/invitations.ts` (service role). `/signup` just forwards to `/invite`.
- **`users` table**: columns `id, first_name, last_name, created_at`. Baseline still has
  `GRANT ALL ... TO anon, authenticated` and no RLS; that is owned by `rls.md`.
- **Plan gating**: `src/utils/plan-limits.ts` `PlanFeature` = `on_this_day_full`,
  `recap_full`, `recap_yearly`, `sleep_prediction`, `tracker_norms_history`,
  `pediatrician_pdf` (stub, always true). MCP / API tokens are Pro on the SaaS (decided
  2026-12-06, `saas-polish.md` #6 `api_token`). `ENABLE_CARE_RANGES` keeps the "typical
  ranges" off wherever billing is on until the medical review (`sleep-window.md`).
- **Root layout** (`src/app/layout.tsx`) sends the whole message catalogue to the client via
  `getMessages()` → `NextIntlClientProvider`. Long legal text in `messages/*.json` would ship
  to every page load, so it should not live there.
- **Drift to note**:
  - `saas-pricing.md` and `saas-roadmap.md` (Strategy table) still show the old limits
    (Free 3 circle members, Pro 10, Family tier). The 2026-12-07 decision (vault
    `Decisions.md`) is: Free = 2 admins per baby, unlimited viewers, 2 circles, no contributor
    role; Pro = unlimited admins, circles and contributors, attached to the owner and covering
    all their babies; export identical on every plan.
  - `src/utils/seats.ts` comment says "Free 2, Pro 6, Family unlimited" editor seats, and
    `contributor-role.md` says the same. That conflicts with "no contributor on Free, Pro
    unlimited". Not fixed here (it is the billing plan's job), but `/pricing` follows the
    2026-12-07 decision.

## Approach

Add two runtime flags: `landing` (`ENABLE_LANDING`) and `legalPages` (`ENABLE_LEGAL_PAGES`);
`/pricing` stays on the existing `billing` flag. The proxy lets exactly `/` through for
signed-out users when `landing` is on, and treats `/pricing`, `/privacy`, `/terms` as always
public (each page calls `notFound()` when its flag is off, so nothing leaks and the proxy needs
no flag for them). Pricing data comes from one display catalogue (`src/utils/plan-catalog.ts`)
so the page, the landing teaser and later the upgrade prompts read the same rows. Legal pages
are Server Components with one content component per locale (no new dependency, not in the
message catalogue), plus a shared `src/utils/legal.ts` for the version date and the processor
list. The invite signup form gets a required terms checkbox when `legalPages` is on, and
`createUserProfile` stores `terms_accepted_at` and `terms_version`.

Alternatives not chosen: MDX for legal text (new dependency and build config for two pages);
legal text in `messages/*.json` (shipped to every client); gating legal pages on `landing`
(a self-hoster who turns the landing on would publish our operator's legal text; own flag
decided 2026-12-07).

## Data and migrations

- New migration `supabase/migrations/<ts>_users_terms_accepted.sql`:
  - `ALTER TABLE public.users ADD COLUMN terms_accepted_at timestamptz;`
  - `ALTER TABLE public.users ADD COLUMN terms_version text;` (the `LEGAL_VERSION` date
    string the person accepted; tells who accepted which version when the terms change,
    without a separate table)
  - Both nullable, no backfill (existing accounts never accepted anything; decided 2026-12-07).
  - No new table, so no new RLS policy. `users` RLS and the anon/authenticated revoke belong to
    `rls.md`; add a line to its hand-off note that these two columns must only be writable by
    the service role.
- Regenerate `src/utils/supabase/database.types.ts` (`mise run update_types`).
- No storage changes.

## Access and security

- **`/` (landing)**: public only when `landing` is on and only on the exact pathname `/`.
  Never add `'/'` to the `startsWith` list (it would make every route public). Signed-in users
  still get the home page (babies list). Reads no family data for signed-out visitors.
- **`/pricing`**: public in the proxy (exact match), `notFound()` when `billing` is off. Reads
  only the static catalogue and the request locale. No user data, no Stripe call.
- **`/privacy`, `/terms`**: public in the proxy (exact match), `notFound()` when `legalPages`
  is off. Static content only.
- **Proxy flag read**: the proxy should not use `getFeatures()` (it awaits `connection()`,
  meant for render scopes). Add a sync `isLandingEnabled()` in `features.ts` that reads
  `process.env.ENABLE_LANDING` at call time; the proxy runs per request, so no build-time
  inlining risk.
- **Terms acceptance**: written only server-side, inside `createUserProfile` (already service
  role, user id from `auth.signUp`, never from the form). The timestamp is `now()` on the
  server and the version is the server constant; the form only sends the checkbox, which
  `signup()` re-checks. Until `rls.md` lands, any authenticated user can still write `users`
  rows through PostgREST, so `terms_accepted_at` is a record, not a security control.
- **No new API endpoints, no new service-role use, no CSP change** (no third-party script or
  host; legal and pricing pages are first-party HTML).
- The privacy contact address comes from a new runtime env var `PRIVACY_CONTACT_EMAIL` read
  server-side (not hard-coded, so an EU stack can differ). The page renders without the
  contact line if unset and logs a warning.

## Pricing content (source for `plan-catalog.ts`)

From the 2026-12-07 decision, `plan-limits.ts` and `saas-pricing.md`. Numbers updated with the
2026-12-07 decisions above.

| Row | Free | Pro |
|---|---|---|
| Price | 0 | 4,99 €/mo or 49 €/yr ("2 months free"); USD and CAD amounts from the Stripe prices (see Risks); taxes per Stripe Tax |
| Admins per baby | 2 | Unlimited |
| Contributors (can post and log, not manage) | No | Unlimited |
| Viewers (family, friends) | Unlimited | Unlimited |
| Sharing circles | 2 | Unlimited, nested |
| Babies | 1 | All of the owner's babies |
| Storage | 1 GB | 50 GB |
| On this day | 3 memories a day | All memories |
| Monthly recaps | Preview card | Full page, shareable |
| Yearly recap | Preview card | Full |
| Next nap / next feed estimate (sleep window) | Locked | Yes |
| "Is this typical?" ranges | Yesterday only | Full history. **Row shown only when `careRanges` is on** (off on SaaS until medical review) |
| Pediatrician visit PDF | No | Yes |
| AI assistant access (MCP) | No | Yes |
| Journal, photos, stories, tracker, health, calendar, guess game, buy list, to-do, inventory, push notifications | Yes | Yes |
| Data export (JSON + original photos and videos) | Yes | Yes |
| Ads | None | None |

Single paid tier: the Family tier in `saas-pricing.md` is dropped (2026-12-07).

**Founding offer**: 39 € for the first year when Pro is bought before the birth or up to 14
days after. `/pricing` mentions it as a generic line ("first year at 39 € for families who
subscribe before birth or in the first two weeks"); eligibility is checked server-side at
Checkout from the baby's birth / due date (`saas-polish.md` #6 and
`saas-early-conversion.md` lever 2), never from the page. In CAD/USD the line shows the
equivalent Stripe coupon amount.

**"Free here, paid elsewhere" block** (from `saas-early-conversion.md`, FamilyAlbum reference
read 2026-12-06). Things FamilyAlbum's paid plans charge for that our Free plan includes:
- No ads (their Free plan shows ads)
- Full web app, post from a computer (their Famille plan)
- A page and a journal per child: milestones, anecdotes, tracker, health (their Famille plan
  has per-child pages and a monthly journal)
- Sharing groups: 2 circles on Free (their sharing groups are Famille)
- Download everything: full export with original files (their bulk download is Famille Pro)

Default wording names no competitor ("things other family photo apps charge for"); the
comparison data stays in this plan for the copywriter. Naming FamilyAlbum is a legal question
(comparative advertising must be accurate and kept current), flagged in Risks.

## Legal pages: structure and required content

Both pages: last-updated date and version (`LEGAL_VERSION`), table of contents, French and
English versions with the same structure, a contact line. Claude drafts the text from this
outline; **a lawyer reviews both languages before `ENABLE_LEGAL_PAGES=true` on any public
stack.** Until then the flag stays off in production.

### `/privacy`

1. **Who we are**: operator identity (individual or company, address), contact for privacy
   requests (`PRIVACY_CONTACT_EMAIL`), and the person in charge of personal information
   (Québec Law 25 requires the title and contact to be published).
2. **Whose data**: account holders (adults, 18+), the people they invite, and the children the
   journal is about. Children are not users; parents act for them.
3. **What we collect**, by category:
   - Account: name, email, password (hashed by the auth provider), sign-in sessions.
   - Family role data: relation to the baby, nickname, circles, role (admin, contributor,
     viewer).
   - Child profile: name, birth or due date, sex, gestational age.
   - **Health data** (GDPR Art. 9 special category): growth measurements, vaccinations, health
     profile, the pediatrician PDF built from them, tracker entries (feeds, sleep, diapers,
     reflux), and the parent's own health-related data (breastfeeding, pumping, pregnancy and
     due date, the guess game about the birth).
   - Content: photos and videos (state which file metadata is kept, e.g. capture date, and
     whether location is stripped; builder checks `src/utils/image-metadata.ts`), posts,
     stories, comments, reactions, anecdotes, polls, calendar events, buy list, inventory with
     prices, to-do lists.
   - Technical: IP address and user agent in server logs and rate limiting, bug reports,
     web-push subscription endpoints, API tokens and connected AI apps (OAuth grants),
     web-vitals timings if enabled.
   - Export log: `data_exports` (who exported when, no content; rows deleted after 30 days).
   - Billing (only when paid plans exist): Stripe customer and subscription IDs and plan
     status. Card data is held by Stripe only.
   - Affiliate links: anonymous per-day click counts per partner, with no user, family, item
     or IP; the retailer receives only the click itself (no referrer, no family or user data);
     no tracking cookie or third-party script (`affiliate-links.md`).
4. **Why and on what legal basis** (table: purpose, data, basis):
   - Running the journal for the family: contract (Art. 6(1)(b)).
   - Health and pregnancy data: **explicit consent** (Art. 9(2)(a)) given by the parent with
     parental responsibility, withdrawable by deleting the entries. Lawyer to confirm whether
     this needs a separate consent step in the app (see Risks).
   - Security, abuse prevention, logs: legitimate interest.
   - Billing records: legal obligation.
   - Analytics (only if enabled): consent via the banner (`saas-polish.md` #12).
   - Notification emails and push: contract; each type can be switched off in settings.
5. **Who can see what inside the family**: admins see everything about the baby; other members
   see what is shared with their circles; share links let anyone with the link see the shared
   items until they expire (30-day cap); an AI app the user connects acts with that user's
   rights.
6. **What we never do**: no ads, no sale or rental of data, no profiling or targeting from
   pregnancy or health data, no use of photos to train models, no automated decisions with
   legal effect. Sleep estimates and typical ranges are informational, not medical.
7. **Processors** (rendered from `PROCESSORS` in `src/utils/legal.ts`; one row per processor:
   name, purpose, data, location, transfer basis). SaaS stack at launch (`saas-roadmap.md` →
   Data residency, `saas-pricing.md` → Decision):
   - OVHcloud: app servers and photo/video storage, Beauharnois (Québec, Canada).
   - Supabase: database and authentication, `ca-central-1` (Montréal, Canada); US company.
   - Cloudflare: DNS, CDN and DDoS protection; traffic passes through its global edge network;
     media responses are `private, no-cache`, so they are not stored at the edge.
   - Resend: transactional email (United States).
   - Stripe: payments (row shown only when `billing` is on).
   - PostHog: analytics, EU host (row shown only when analytics is on).
   - Sentry: error tracking (row added only if adopted; not integrated today).
   - Web push services of the user's browser (Apple, Google, Mozilla): deliver push
     notifications; payloads are encrypted per the Web Push standard, the service sees
     delivery metadata.
   - Retail partners (Amazon and others): not processors; they receive a click when a user
     follows a partner link.
   Conditional rows read the flags so the list matches the running stack.
8. **International transfers**: data stored in Canada; EU users covered by the EU adequacy
   decision for Canada; US processors under the EU–US Data Privacy Framework or SCCs; Québec
   Law 25 assessment for transfers outside Québec.
9. **Retention**: while the account exists; a deletion request cuts access at once and data is
   erased within 30 days (manual procedure, `saas-polish.md` #13); backups kept N days (value
   from `saas-pre-launch.md` #3, builder fills it, lawyer checks); logs N days; export log
   30 days; billing records as tax law requires.
10. **Your rights**: access, rectification, erasure, portability (self-service export in
    Settings, `data-export.md`), restriction, objection, withdrawal of consent, and the child's
    own right to ask for erasure later. How to exercise them; response within one month (GDPR)
    / 30 days (Law 25). Right to complain to the CNIL (France), the Commission d'accès à
    l'information (Québec), the Office of the Privacy Commissioner (Canada) or the user's
    local authority.
11. **Security**: encryption in transit, access limited by role and circle, restricted admin
    access to production, incident notification commitment.
12. **Cookies and local storage**: strictly necessary only by default: Supabase session
    cookies, `tz` (time zone), `NEXT_LOCALE` (language, `per-user-locale.md`), theme in local
    storage. Analytics consent cookie and PostHog only when analytics is on.
13. **Children**: the service is not directed at children; account holders must be 18+;
    guidance to parents on sharing photos of their children with care.
14. **Changes**: how users are told about material changes (email and in-app notice), version
    history.

### `/terms`

1. **Operator and legal notice**: identity, address, publisher, host (OVHcloud, with address).
   Doubles as the French "mentions légales" (LCEN); lawyer confirms a separate page is not
   needed.
2. **Acceptance**: by creating an account (checkbox); we record the date and version.
3. **Eligibility**: 18+; one person per account; keep credentials safe.
4. **How the family space works**: the baby's admins decide who joins and what each circle
   sees, and are responsible for inviting only people they trust; roles explained.
5. **Your content**: you keep ownership; you grant only the licence needed to store, process
   and show it to the people you chose; you confirm you have the right to post it (other
   people's children need their parents' consent).
6. **Acceptable use**: no illegal content; zero tolerance for sexualised content involving
   children, with reporting to authorities; no harassment; no scraping; no attempts to reach
   other families' data. How to report content.
7. **Not medical advice**: tracker estimates, typical ranges, growth percentiles and the
   pediatrician PDF are informational; always consult a health professional.
8. **Plans and payment** (section shown when `billing` is on): Free and Pro as on `/pricing`;
   prices and taxes; automatic renewal; cancel any time from the billing portal, access runs to
   the end of the paid period; a downgrade keeps existing content readable and only blocks new
   creates over the limit; price changes announced in advance; gift subscriptions; the EU
   14-day withdrawal right for digital services and how it applies; Québec consumer protection
   rules on subscription contracts.
9. **Affiliate links**: partner links on the buy list and inventory earn Le petit monde a
   commission at no extra cost to the family; they are labelled; admins can turn them off on
   the Admin page; includes the exact Amazon Partner statement (`inventory.amazonDisclosure`
   wording in `affiliate-links.md`).
10. **Availability and backups**: best effort, no guaranteed uptime; backups exist but users
    should export important memories.
11. **Ending the service**: delete your account any time; we may suspend accounts that break
    these terms; what happens to a baby's space when its owner leaves.
12. **Liability**: limited within what consumer law allows in the user's country.
13. **Governing law and disputes**: lawyer to set (e.g. Québec law; consumers keep their home
    courts).
14. **Changes to the terms**: notice period, re-acceptance for material changes.
15. **Contact**.

The open-source licence of the self-hosted code is not part of these terms.

## Steps

1. **Flags** — add `landing` (`ENABLE_LANDING`) and `legalPages` (`ENABLE_LEGAL_PAGES`) to
   `Features`, plus a sync `isLandingEnabled()` for the proxy. Add `PRIVACY_CONTACT_EMAIL`.
   Document all three in `.env.local.example`, `.env.docker.example`, `mise.toml.example`, and
   add them by name to `docker-compose.portainer.yml`. — files: `src/utils/features.ts`, env
   example files, `docker-compose.portainer.yml`
2. **Proxy routing** — add an exact-path helper (same style as `isSharePath`) for `/pricing`,
   `/privacy`, `/terms` and treat them as public; when `isLandingEnabled()`, treat exact
   `pathname === '/'` as public for signed-out users. Keep the 503 branch and the
   `AUTH_ONLY_PAGES` bounce unchanged (signed-in users may read these pages). In `page.tsx`,
   signed-out + `landing` off → `redirect('/login')` (defense in depth). — files:
   `src/utils/supabase/middleware.ts`, `src/app/page.tsx`
3. **Migration** — `terms_accepted_at`, `terms_version` on `users`; regenerate types. Not
   applied until the reviewer is green. — files:
   `supabase/migrations/<ts>_users_terms_accepted.sql`, `src/utils/supabase/database.types.ts`
4. **Legal constants** — `LEGAL_VERSION` (ISO date), `PROCESSORS` (typed rows with
   `requires?: 'billing' | 'analytics'`), and `getVisibleProcessors(features)`. — files:
   `src/utils/legal.ts`
5. **`/privacy` and `/terms`** — pages call `getFeatures()`, `notFound()` when `legalPages` is
   off, pick the content component by `getLocale()`, add `generateMetadata`. Content
   components hold the drafted text from the outline above, with a short "draft, pending legal
   review" notice at the top, removed when the lawyer signs off. — files:
   `src/app/privacy/page.tsx`, `src/app/privacy/_content/{fr,en}.tsx`,
   `src/app/terms/page.tsx`, `src/app/terms/_content/{fr,en}.tsx`, a shared shell component if
   the design calls for one
6. **Terms acceptance at invite signup** — when `legalPages` is on, the `/invite` signup form
   shows a required checkbox linking to `/terms` and `/privacy` (new tab, so the form is
   kept). `signup()` re-checks it server-side (`formData.get('acceptTerms') === 'on'`, only
   when the flag is on) and redirects back with `auth.termsRequired` if missing.
   `createUserProfile()` gains an optional `termsVersion` argument and writes
   `terms_accepted_at = now()` and `terms_version`. — files: `src/app/(auth)/invite/page.tsx`
   (and its form component), `src/utils/actions/signup.ts`, `src/utils/invitations.ts`
7. **Plan catalogue** — typed display data from the "Pricing content" table: tiers, prices per
   currency and interval, feature rows with Free/Pro values and optional
   `requires: 'careRanges'`. Comment that Stripe price IDs stay in env (`saas-polish.md` #6)
   and that display prices must match them. — files: `src/utils/plan-catalog.ts`
8. **`/pricing`** — Server Component; `notFound()` when `billing` is off; currency from
   `pricingCurrency(await getLocale(), await getRequestRegion())` (`per-user-locale.md`: CAD
   for Canada, else `fr` → EUR, `en` → USD; if that plan has not shipped yet, map `fr` → EUR
   and `en` → USD inline and swap later); monthly/annual toggle as a small
   client component receiving both price sets as props; feature comparison; "free here" block;
   founding-offer line;
   FAQ (your data stays yours and exportable on every plan, cancel any time, what a downgrade
   does, who in the family can pay, is my data used for ads). CTA: signed-out → `/login`
   (switches to `/signup` when `saas-polish.md` #4 ships); signed-in → `/settings` until
   Checkout exists (#6 replaces it). Prices via `formatCurrency` with the chosen currency. —
   files: `src/app/pricing/page.tsx`, `src/app/pricing/_components/*`
9. **Landing updates** — CTA stays "Log in" (→ `/login`); add "See pricing" when `billing`;
   footer links to `/pricing` (billing), `/privacy` and `/terms` (legalPages); "Free to start"
   line only when `billing`; metadata for the signed-out home. `page.tsx` passes the flags as
   props. No social proof until there is real content. — files: `src/app/_home/landing.tsx`,
   `src/app/page.tsx`
10. **Docs** — new `docs/features/Public pages.md` (flags, routes, terms acceptance, where the
    legal text lives, how to bump `LEGAL_VERSION`), linked from the hub `docs/Le petit
    monde.md`; update the public-routes list in `docs/architecture/Authentication.md` and the
    env var list in `docs/architecture/Build and deploy.md`; add the `users.terms_*` line to
    the `rls.md` hand-off. Add a one-line reminder in `saas-polish.md` #4, #5 and #7 that public
    signup, social sign-up and onboarding must record acceptance through `createUserProfile`.
    — files: those docs, `.claude/plans/rls.md`, `.claude/plans/saas-polish.md`

Each step is its own commit and leaves the app working with every flag off.

## Translations

UI chrome only; legal body text lives in the per-locale content components.

- `landing.footer.{pricing,privacy,terms}`, `landing.hero.seePricing`, `landing.freeToStart`
- `pricing.{metaTitle,metaDescription,title,subtitle,monthly,annual,annualSaving,perMonth,perYear,free,pro,ctaStart,ctaUpgrade,unlimited,yes,no}`
- `pricing.features.<rowId>` for each catalogue row (labels only)
- `pricing.values.{threePerDay,preview,yesterdayOnly,full,locked}`
- `pricing.freeHere.{title,intro,noAds,webApp,childJournal,circles,export}`
- `pricing.faq.title` and `pricing.faq.<id>.{q,a}` for the 5 FAQ entries
- `legal.{lastUpdated,version,contents,draftNotice,contact}`,
  `legal.processors.{name,purpose,location,basis}` (column headers) and
  `legal.processors.<id>.{purpose,location}`
- `auth.acceptTerms` (rich text with `terms` and `privacy` link tags), `auth.termsRequired`

## Design

To be completed by the designer subagent.

Screens: landing updates (CTA row, footer links, "free to start"), `/pricing` (two-tier
comparison, interval toggle, "free here" block, FAQ, CTAs), `/privacy` and `/terms` (long-form
reading layout, table of contents, processor table, draft notice), terms checkbox on the
`/invite` signup form. The data each screen receives is listed in the steps.

## Risks and open questions

**Risks**
- **Legal review is mandatory.** The texts cover children's data and Art. 9 health data under
  GDPR, PIPEDA + Québec Law 25, and possibly COPPA. Questions for the lawyer: are we
  controller or processor for family content (and does the household exemption cover the
  parents)? Does Art. 9 explicit consent need its own step in the app (e.g. first use of
  health or tracker) rather than the signup checkbox? Does French HDS apply to the health
  section (would force EEA hosting for French families, `saas-roadmap.md` → Data residency)?
  Law 25 assessment for US processors. Québec Charter of the French language rules for the
  French version of a consumer contract. EU 14-day withdrawal wording for subscriptions. Can
  "mentions légales" sit inside `/terms`? COPPA exposure for US families. Amazon Partenaires
  terms (`affiliate-links.md` open item).
- **Pricing claims become promises.** `/pricing` shows limits before `checkLimit` exists. Keep
  `ENABLE_BILLING` off in production until `saas-polish.md` #6 enforces the same numbers.
  Display prices must match the Stripe prices, including the USD and CAD amounts, which are
  not set yet (only 4,99 € / 49 € is decided; `saas-pricing.md` had $5 / $49). Stripe Tax is
  on: EU visitors must see tax-inclusive prices, Canadian prices are usually shown before tax;
  the page copy states which applies per currency.
- **Comparative claims** about other apps must stay accurate; the default copy names no
  competitor.
- **`saas-pricing.md` is stale** (old limits, storage, Family tier). Update it to the 2026-12-07
  decision before the builder starts, so the catalogue has one source of truth.
- `users.terms_*` can be forged through PostgREST until `rls.md` covers `users`.

**Open questions**
- None left from planning; see Decisions (2026-12-07). Still to set outside this plan: the USD
  and CAD Pro prices and the founding-offer coupon amounts in Stripe.

## How to verify

1. All flags off: signed-out `/` → `/login`; `/pricing`, `/privacy`, `/terms` → 404; invite
   signup has no checkbox and still works; `pnpm typecheck` and `pnpm lint` pass.
2. `ENABLE_LANDING=true`: signed-out `/` shows the landing; signed-out `/baby/<id>`,
   `/settings`, `/privacy-x`, `/pricingfoo` still redirect to `/login`; signed-in `/` shows the
   babies list, not the landing.
3. `ENABLE_LEGAL_PAGES=true`: signed-out `/privacy` and `/terms` render; the processor list
   hides Stripe while billing is off and PostHog while analytics is off; landing footer links
   appear.
4. Invite signup with the flag on: submitting without the checkbox (also with the `required`
   attribute removed in devtools) is rejected with `auth.termsRequired`; with it, the new
   `users` row has `terms_accepted_at` set and `terms_version = LEGAL_VERSION`.
5. `ENABLE_BILLING=true`: `/pricing` shows Free and Pro, the toggle switches monthly/annual,
   EUR in French, USD in English, CAD with an `fr-CA` or `en-CA` browser; the storage row
   shows 1 GB / 50 GB; the founding-offer line is present; the "typical ranges" row is absent while `careRanges` is
   off and present with `ENABLE_CARE_RANGES=true`.
6. User without access: a signed-out visitor on `/`, `/pricing` or `/privacy` gets no family
   data; the HTML contains no baby or user names and the header shows the logged-out variant.
