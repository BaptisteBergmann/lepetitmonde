# Per-user locale

Status: draft — needs design
Approved by:

## Decisions (2026-12-07, answers from Baptiste)

- Currency: CAD for visitors in Canada, detected by country (`fr-CA` / `en-CA` region in
  `Accept-Language`; at Checkout Stripe's own location detection is the final word).
  Elsewhere French → EUR, English → USD.
- Per-recipient language for push, inbox and emails is a separate follow-up plan (needs
  `users.locale`); v1 pins those messages to `DEFAULT_LOCALE`.
- No switch to turn off browser language detection, including on self-hosted installs; the
  Settings choice overrides it.

Supersedes `saas-polish.md` #3 ("Per-request locale") and reverses `i18n.md` Decision 4
("locale fixed per deployment"), which was made when one deployment meant one family. On the
SaaS, one deployment serves families in France, Québec and elsewhere, so a single
`DEFAULT_LOCALE` cannot fit everyone.

## Goal

Each person sees the app in their language: chosen in Settings if they picked one, otherwise
their browser's language, otherwise the deployment default. Logged-out visitors (landing,
pricing, legal pages, invite) get their browser's language too. Prices on `/pricing` (and later
Stripe Checkout) use a currency that matches the locale.

## Out of scope

- Per-recipient language for messages sent to other people (push, inbox notifications, new-post
  and broadcast emails, recap notifications). In v1 these stay on the deployment default, as
  today (see Approach; follow-up plan per Decisions).
- A `users.locale` column / syncing the choice across devices (follow-up plan, Decisions).
- Supabase Auth email templates (`public/emails/*` fetched by GoTrue): GoTrue has no per-user
  locale; they stay in the deployment language.
- Static offline pages (`public/offline/`), the PWA manifest (fetched without cookies), MCP
  tool output (bearer clients, no browser): stay on the deployment default.
- Locale in the URL (`/fr/...`): still rejected, as in `i18n.md` Decision 3.
- New languages. Adding one stays "new message file + date-fns import".
- Currency of family-entered amounts (inventory prices). Those are not converted and must not
  follow the viewer's locale.

## Current state

- `src/i18n/config.ts`: `locales = ['fr', 'en']`, `defaultLocale = 'fr'`, `resolveLocale()`
  reads only `DEFAULT_LOCALE`.
- `src/i18n/request.ts`: `getRequestConfig` returns `resolveLocale()` for every request. So
  `getLocale()` / `useLocale()` / `getTranslations()` everywhere resolve to the deployment
  locale today.
- Direct `resolveLocale()` callers (bypass the request config): `src/utils/actions/errors.ts`,
  `src/utils/actions/notify.ts` (`formatBabyTitle`), `src/utils/recaps-core.ts`,
  `src/app/manifest.ts`, `src/app/api/export/[token]/route.ts`, `src/app/api/upload/route.ts`,
  `src/app/auth/confirm/route.ts`, `src/app/api/mcp/tools/{calendar,anecdotes,shared}.ts`.
- **Messages to other people composed with the actor's request locale**: callers of
  `notifyUsers` build `title` / `body` with `getTranslations('pushNotifications')` (no explicit
  locale) and store them in `notifications` rows and push payloads. Files:
  `src/utils/events-core.ts`, `src/utils/anecdotes-core.ts`, `src/utils/actions/{posts,stories,
  comments,reactions,comment_reactions,story_reactions,circles,guesses_questions,join-baby,
  signup,bug_reports}.ts`. Emails in `src/utils/email.ts` use `getLocale()` for the template
  folder: `sendBroadcastEmail` and `sendNewPostEmails` go to other members;
  `sendWelcomeEmail`, `sendDataExportEmail` go to the requester; `sendInviteEmail` goes to the
  invitee (unknown locale). Today all of this is consistent only because every request has the
  same locale. Once the request locale is per user, a French parent's post would notify an
  English grandparent in French, and vice versa.
- Settings: `src/app/settings/page.tsx` stacks cards; `ThemeCard`
  (`src/app/settings/_components/theme_card.tsx`) is the closest pattern (segmented choice,
  client component).
- Device-side preference pattern: `tz` cookie set by `src/components/tz_cookie.tsx` and read
  in `src/utils/care-timezone.ts` via `cookies()`.
- Currency: `formatCurrency(amount, locale, currency = 'EUR')` in `src/utils/formatting.ts`;
  only used by inventory (`src/app/baby/[babyId]/inventory/page.tsx`,
  `.../_components/inventory_list.tsx`), relying on the EUR default.
- No Cache Components / `'use cache'` in the app; pages are already dynamic (auth in the root
  layout), so reading cookies and headers in the request config costs nothing extra.
- Drift: `docs/architecture/Internationalization.md` says "per deployment, not per user"; to
  be updated.

## Approach

Resolve the locale per request in one server helper: `NEXT_LOCALE` cookie (if it holds a
supported locale) → best match from `Accept-Language` → `DEFAULT_LOCALE` → `'fr'`. The
next-intl request config and the route handlers that today call `resolveLocale()` for the
requester use it. A Server Action sets or clears the cookie from a Settings card ("Automatic",
"Français", "English"); "Automatic" deletes the cookie so the browser language applies again.
Messages fanned out to other members are pinned explicitly to the deployment default
(`resolveLocale()`) before the switch, so the change never makes notifications worse than
today. A `pricingCurrency(locale, region)` helper picks the billing currency for `/pricing` and
later Checkout: CAD when the request region is Canada, else `fr` → EUR, `en` → USD. The
region comes from the `Accept-Language` region subtag on each request (the cookie stores only
the language).

Alternative not chosen for v1: per-recipient rendering of notifications and emails (needs a
`users.locale` column, grouping recipients by locale in `notifyUsers`, and changing ~13 callers
to pass message keys instead of rendered text). Worth doing, but it is a separate plan once the
SaaS has mixed-language families (decided 2026-12-07).

## Data and migrations

- None. The preference lives in the `NEXT_LOCALE` cookie only; the region is read from
  `Accept-Language` per request and never stored.
- `database.types.ts` unchanged.

## Access and security

- **`getRequestLocale()`**: reads only the caller's own cookie and header; validates the cookie
  against `locales` (unknown values are ignored, never interpolated into an import path);
  caps the `Accept-Language` parse (e.g. first 1 KB, first 20 entries) so a huge header costs
  nothing. The message import in `request.ts` stays keyed by a validated `Locale`.
- **`setLocalePreference(value)` Server Action**: accepts only `'auto'` or a member of
  `locales` (anything else → error code, nothing written). It touches no database row and
  only sets the caller's own cookie, so it does not require a session; this is a deliberate
  exception to "every Server Action calls `getUser()`", and is allowed for signed-out visitors
  so the public pages can offer the same switch. Cookie: `path=/`, `max-age` 1 year,
  `SameSite=Lax`, `Secure` in production, `httpOnly` (only the server reads it). Logs with a
  child logger (no PII).
- No new routes, no service-role use, no public endpoint, no CSP change.
- Caching: HTML now varies by cookie and `Accept-Language`. Nothing caches HTML today
  (Cloudflare does not cache HTML by default, media is `private, no-cache`). Note in the docs
  that any future edge cache rule for public pages must vary on these.

## Steps

1. **Pin fan-out messages to the deployment locale** (no behavior change today; protects step
   2). In every `notifyUsers` caller listed in Current state, replace
   `getTranslations('pushNotifications')` with
   `getTranslations({ locale: resolveLocale(), namespace: 'pushNotifications' })` (same for
   any other namespace used to build the notification text). In `src/utils/email.ts`,
   `sendBroadcastEmail` and `sendNewPostEmails` use `resolveLocale()` for both the template
   folder and `getTranslations`. Leave `sendWelcomeEmail` and `sendDataExportEmail` on the
   request locale (the requester is the recipient) and `sendInviteEmail` on the inviter's
   locale (best guess for the invitee). Add a one-line comment on `resolveLocale()` saying
   when to use it. — files: those 13 caller files, `src/utils/email.ts`,
   `src/i18n/config.ts`
2. **Resolve the locale per request** — new pure `matchLocale(cookie, acceptLanguage,
   fallback)` (parses q-values, matches primary subtags against `locales`, ignores `q=0`,
   bounded parse) in `src/i18n/negotiate.ts`; new server-only `getRequestLocale()` in
   `src/i18n/request-locale.ts` that reads `cookies()` and `headers()` and calls it with
   `resolveLocale()` as fallback; export `LOCALE_COOKIE = 'NEXT_LOCALE'`. `request.ts` uses
   `getRequestLocale()`. — files: `src/i18n/negotiate.ts`, `src/i18n/request-locale.ts`,
   `src/i18n/request.ts`
3. **Requester-facing direct callers** — switch to `getRequestLocale()`:
   `src/utils/actions/errors.ts` (Server Action errors are read by the actor),
   `src/app/api/upload/route.ts`, `src/app/api/export/[token]/route.ts`,
   `src/app/auth/confirm/route.ts`. Keep `resolveLocale()` in `manifest.ts`, the MCP tools,
   `notify.ts` and `recaps-core.ts` (no browser requester or fan-out), with a short comment
   each. — files: those listed
4. **Server Action** — `setLocalePreference(value: Locale | 'auto')` as described in Access and
   security, then `revalidatePath('/', 'layout')`. — files: `src/utils/actions/locale.ts`
5. **Settings language card** — client card copying `ThemeCard`'s structure: "Automatic"
   (shows which language the browser gives, e.g. "Automatic (English)"), then one option per
   locale with its native name. Calls the action, then `router.refresh()`. Page passes the
   current cookie value (or `'auto'`) and the resolved locale as props. Native names live in
   `src/i18n/config.ts` as `localeNames: Record<Locale, string>` (`Français`, `English`),
   not translated. — files: `src/app/settings/_components/language_card.tsx`,
   `src/app/settings/page.tsx`, `src/i18n/config.ts`
6. **Currency** — `getRequestRegion()` in `src/i18n/request-locale.ts` returns the region
   subtag of the highest-weighted `Accept-Language` entry that has one (`fr-CA` → `CA`), or
   `null`; the parser from step 2 exposes it. `pricingCurrency(locale, region): 'EUR' | 'USD'
   | 'CAD'` next to `formatCurrency`: `region === 'CA'` → CAD, otherwise a
   `Record<Locale, 'EUR' | 'USD'>` (`fr` → EUR, `en` → USD) so a new locale must pick one.
   Checkout (`saas-polish.md` #6) passes this currency but lets Stripe's location detection
   override it where it is configured. Make the
   inventory calls pass `'EUR'` explicitly and add a comment that family-entered amounts never
   follow the viewer's locale. `/pricing` (`public-pages.md` step 8) consumes the helper. —
   files: `src/utils/formatting.ts`, `src/app/baby/[babyId]/inventory/page.tsx`,
   `src/app/baby/[babyId]/inventory/_components/inventory_list.tsx`
7. **Switcher on public pages** (after `public-pages.md` ships) — the same action from a
   compact control on the landing / legal / pricing footer and the auth pages, so a visitor
   whose browser language is wrong can change it before signing up. Placement is the
   designer's call. — files: per design (`src/app/_home/landing.tsx`, auth layout or shared
   footer)
8. **Docs** — rewrite the locale line of `docs/architecture/Internationalization.md` (order of
   resolution, cookie, which messages stay on `DEFAULT_LOCALE` and why, the caching note);
   `DEFAULT_LOCALE` in `docs/architecture/Build and deploy.md` becomes "fallback and language
   of messages to other members"; settings language card in
   `docs/features/Settings and profile.md`; add a "Superseded by `per-user-locale.md`" line
   under `i18n.md` Decision 4. — files: those docs, `.claude/plans/i18n.md`

Each step is its own commit; after step 1 nothing changes for users, after step 2 browsers in
English get English.

## Translations

- `settingsPage.languageCard.{title,description,auto,autoWithLocale}` (`autoWithLocale`:
  "Automatic ({language})")
- `serverErrors.invalidLocale`
- `common.language` (label for the compact public switcher, step 7)
- Locale display names are not translated (`localeNames` in config).

## Design

To be completed by the designer subagent.

Screens: language card on Settings (three choices, shows what "Automatic" resolves to);
compact language switch for public and auth pages (step 7). Data: current preference
(`'auto' | Locale`), resolved locale, `localeNames`.

## Risks and open questions

**Risks**
- **Mixed-language families get notifications in the deployment language**, not their own,
  until per-recipient rendering exists. Same as today, but more visible once the UI itself is
  in their language.
- **Self-hosted behavior changes**: a self-hosted family member with an English browser now
  sees English chrome on a French deployment (the concern behind `i18n.md` Decision 4). They
  can pick French in Settings. Accepted (no detection switch, 2026-12-07).
- **Region from `Accept-Language` is a guess**: a Canadian with an `fr-FR` browser sees EUR on
  `/pricing`. Stripe's detection at Checkout corrects the charge currency, so the risk is only
  a mismatch between the page and Checkout.
- CAD prices must exist in Stripe (`currency_options`) before `/pricing` can show CAD.
- Changing language mid-form loses unsaved input (full refresh); acceptable for a settings
  action.

**Open questions**
- None left; see Decisions (2026-12-07).

## How to verify

1. Before step 2 (after step 1): every page, push and email is still in `DEFAULT_LOCALE`;
   `pnpm typecheck` and `pnpm lint` pass.
2. Browser set to English, no cookie, `DEFAULT_LOCALE=fr`: login, landing and app pages are in
   English; `<html lang="en">`.
3. Browser set to German only: falls back to `DEFAULT_LOCALE`. Browser `de, en;q=0.5`: English.
4. Settings → "Français": cookie `NEXT_LOCALE=fr` (httpOnly), every page French, also after a
   restart; "Automatic" deletes the cookie and the browser language applies again.
5. Hand-set cookie `NEXT_LOCALE=../../x` or `de`: ignored, no error, browser language used.
   Calling the action with `'de'` returns `invalidLocale` and writes nothing.
6. Mixed family: user A (English UI) publishes a post; user B's push and inbox entry are in
   `DEFAULT_LOCALE`, not English. A's own Server Action error toasts are in English.
7. Signed-out visitor (user without access) on `/login` with an English browser sees English;
   using the public switcher sets only their own cookie and reveals no data.
8. Inventory totals still show `€` for an English user; `/pricing` shows USD for English,
   EUR for French, CAD for `fr-CA` or `en-CA` browsers (also with `NEXT_LOCALE=fr`).
