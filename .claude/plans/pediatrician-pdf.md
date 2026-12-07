# Pediatrician visit PDF

## Status: implemented

Shipped 2026-12-06 and reviewed green. Kept in `plans/` (not `done/`) until the medical wording review of the disclaimers and vaccine status labels is done. Deviations:
- Paper size is selectable in the dialog (A4 default, Letter) via a `paper` query parameter.
- `getReportDefaults` also returns `hasBirthDate`, `hasSex`, `reason`, `reasonDate` and `minFrom` (birth date). No "little data" line.
- Table headers do not repeat on page breaks: react-pdf's `fixed` repeats a node on every page, not only on continuation, and there is no per-table repeat; headers use `minPresenceAhead` so they are never alone at the bottom of a page.
- One short disclaimer under each section plus the footer; the "no overdue vaccine" line is dropped.
- The render is bounded to 30 s (503 on timeout, the slot stays held until it ends); the rate limit counts only valid requests that got a render slot.

Status (original): approved (2026-12-06)
Approved by:

## Decisions (2026-12-06, approved by Baptiste)

- `@react-pdf/renderer`, server side. Admins only. A4, DM Sans. Measurement and vaccination notes included.
- Medical wording reviewer: still open (user to name one).
- Design follow-ups: no teaser CTA until billing exists; `getReportDefaults` also returns `hasBirthDate`, `hasSex` and the default-period reason + date; paper size selectable (A4 default, Letter option, since the SaaS launches in Canada); drop the "no overdue vaccine" summary line; one disclaimer per section.


## Goal
Parents arrive at the pediatrician with the app on a phone and scroll through it. This plan generates a clean
one-to-few-page PDF (FR or EN) for a chosen period, containing:
- the health profile;
- growth measurements with WHO percentiles and charts;
- vaccinations given and upcoming;
- a tracker summary for the period: feeds, sleep and diapers, plus pumping and reflux when logged.

It is a Pro feature (`saas-pricing.md`: Pro data export = "JSON + PDF") and a conversion lever for
`saas-early-conversion.md` lever 3. It is also `saas-roadmap.md` §4.4 "Pediatrician export".

## Plan gating
- `hasFeature(supabase, babyId, 'pediatrician_pdf')` from `src/utils/plan-limits.ts`.
  - The file is created by `sleep-window.md` step 1. If that plan hasn't shipped yet, step 1 here creates the same
    stub.
  - The stub returns `true`, with a dev-only `DEV_FORCE_FREE_PLAN` override.
  - **Drift:** there is no `babies.owner_id` yet, so the helper takes `babyId` and resolves the owner later
    (`saas-polish.md` #6/#7).
- The check runs **in the route handler before any data is read**. Free gets `402` with `{ error: 'pro_required' }`
  and the UI shows the locked teaser instead of the download.
- **Free:** the "Préparer la visite" entry point stays visible, with a Pro lock and a short description of what's
  inside. There is no preview PDF.
- **Never gated:** viewing Health, logging measurements and vaccinations, growth percentile charts, and the tracker.

## Out of scope
- Emailing the PDF, sharing links, or storing generated PDFs (each one is generated on demand and streamed, never
  saved).
- A "visits" table or tracking visits. "Since last visit" is only a default for the date picker (see Approach).
- Photos and posts in the PDF. Care-event notes and member names are left out too (see Access and security).
- A full medical record (allergies, medications, illnesses). The app doesn't store these.
- MCP tool for the report.
- Corrected-age growth charts. These follow `sleep-window.md` open question 4.
- Photobook export (Family tier).

## Current state
- **Health data:** `supabase/migrations/20261031100000_create_health.sql`.
  - `baby_health_profiles` holds `birth_date`, `sex` and `vaccine_schedule` (`fr` | `ca_qc`). `growth_measurements`
    holds weight g, length mm, head mm and note. `vaccinations` holds code, label, dose, `given_on` and note.
  - RLS is on, with a full revoke. Reads: members. Writes: admins.
  - The app gates reads behind the `health` page (`assertHealthAccessForUser`, `src/utils/health-core.ts`).
  - `getHealthDataCore`, `listGrowthMeasurementsCore` (from/to), `listVaccinationsCore` and
    `getUpcomingVaccinesCore` (`computeVaccineStatus`) already exist.
- **Percentiles and charts:**
  - `src/utils/growth-who.ts`: `evaluateMeasurement` → z, percentile label, median.
  - `src/utils/growth-chart.ts`: `buildGrowthChart` is a pure builder that returns SVG `d` path strings, ticks and
    points. It can be reused as-is in a PDF `<Svg>`.
  - `defaultWindow` picks the age window.
- **Vaccines:** `src/utils/vaccine-schedule.ts` and `src/utils/vaccine-status.ts`. Slot status is one of `given`,
  `overdue`, `due`, `soon`, `upcoming` or `missed`.
- **Tracker summary:**
  - `getTrackerRangeCore` (`src/utils/care-core.ts`) returns narrow `CareAnalyticsRow`s, with no notes and no
    `created_by`. It is capped at `CARE_ANALYTICS_MAX_DAYS`.
  - `computeTrackerAnalytics` (`src/utils/care-analytics.ts`) returns `RangeSummary`:
    - sleep: `avgSleepMs`, `avgDaySleepMs`, `avgNightSleepMs`, `avgNapCount`, `avgLongestStretchMs`;
    - feeds: `avgFeedCount`, `sides`, `avgBreastfeedMs`, `avgBottleMl`, `avgMlPerBottle`, `medianIntervalMs`;
    - diapers: `avgWetCount`, `avgDirtyCount`;
    - pumping: `hasPumping`, `avgPumpCount`, `avgPumpMl`;
    - reflux: `hasReflux`, `avgRefluxCount`, plus per-day severity counts.
  - Each row is bucketed in its own `time_zone`.
- **"Last visit" signal:** the calendar has an `event_kind` `medical`
  (`20260726202029_rework_event_kinds.sql`), read through `listEventsCore` (`src/utils/events-core.ts`), which is
  circle-scoped and calendar-page gated. There is no visits table.
- **Server environment:**
  - The Dockerfile uses `node:24-alpine` (digest-pinned) with Next `output: "standalone"`, a non-root `nextjs` user
    and multi-arch amd64 + arm64 native builds in CI.
  - No PDF library is installed. `package.json` has `html2canvas-pro`, which is client-only and used for bug
    reports, plus `sharp` and `react-day-picker` (`src/components/ui/calendar.tsx`).
  - No Chromium in the image.
- **Patterns to copy:**
  - Authenticated binary route handler: `src/app/api/storage/[babyId]/[...path]/route.ts` (`getAuthUser`, access
    check, child logger, `Cache-Control: private`).
  - In-memory limiter: `createRateLimiter` in `src/utils/rate-limit.ts`, used by `src/utils/mcp-limiters.ts`.
  - Service worker: `public/sw.js` forwards `/api/*` untouched and never caches it.
- **i18n:** `src/i18n/request.ts` (`resolveLocale`), `messages/{en,fr}.json`. `getTranslations({ locale, namespace })`
  allows a locale different from the UI's.
- **Drift from CLAUDE.md:**
  - Mutations go through Server Actions, but this is a **GET that returns a binary file**. A Server Action can't
    stream a download, so a route handler is used, like `/api/storage` and `/api/tracker/sync`.
  - Server Actions live in `src/utils/actions/`.

## Approach
1. **Server-side rendering with `@react-pdf/renderer`** in a Node route handler:
   `GET /api/report/[babyId]?from=YYYY-MM-DD&to=YYYY-MM-DD&lang=fr|en`.
   - The report is a tree of React-PDF components in `src/utils/report/`, rendered with `renderToBuffer`.
   - The existing pure builders feed it: `buildGrowthChart` paths go straight into `<Svg><Path d=…/>`, plus
     `evaluateMeasurement`, `computeVaccineStatus` and `computeTrackerAnalytics`.
   - The library is pure JS (pdfkit fork + yoga layout as wasm/asm). There are no native binaries, so it works on
     both amd64 and arm64 alpine without Dockerfile changes.
   - It is listed in `serverExternalPackages` so Next doesn't bundle it, and standalone tracing copies it.
   - One bundled TTF font family is embedded, so names and accents render whatever they contain.
2. **The client** is a small dialog on the Health page:
   - a date range picker (existing `calendar.tsx` / react-day-picker);
   - a language select, defaulting to the UI locale;
   - **Télécharger**, which `fetch`es the route, turns the response into a blob and triggers a download. That way
     402/429/400 become toasts instead of a JSON page.
   - The default range is computed on the server (see below).

Alternatives considered:
- **Headless Chromium (Puppeteer/Playwright):** rejected.
  - It adds ~300–400 MB to the image (alpine `chromium` package).
  - It uses 150–300 MB RAM per render on a small shared container.
  - It needs sandbox workarounds as the non-root user and brings a large CVE surface to patch.
  - It makes the arm64 build slower.
- **`pdf-lib`:** smaller, but it has no layout engine. Tables, wrapping and pagination would all be hand-coded.
- **Print stylesheet + browser "Save as PDF":** needs zero dependencies, but iOS PWA print-to-PDF is hidden, the
  output varies by browser, and it can't be rate-limited or logged as one event. This is listed as open question 1 in
  case the smallest-change option is preferred.

### Default date range
- `to` = today (viewer `tz`).
- `from`, in order of preference:
  1. the latest **past** `medical` calendar event the viewer can see, via `listEventsCore` with the user's client
     and its normal circle visibility (skipped silently if the viewer has no calendar access);
  2. else the latest growth measurement before today;
  3. else today − 30 days.
- The result is clamped to ≥ `birth_date` and to a span of ≤ 366 days.
- The server computes this for the dialog, via a Server Action `getReportDefaults(babyId)`.

### PDF contents (order)
1. **Header:**
   - baby first name (`babies.baby_surname`), birth date;
   - age at report date, plus corrected age if `sleep-window.md` step 2 (gestational age) shipped;
   - sex, vaccine schedule (FR / QC);
   - period, generation date and time (viewer zone).
2. **Growth:**
   - A table of measurements in the period, plus the last one before the period for comparison: date, age, weight,
     length, head circumference, each with its percentile label and note.
   - One chart per indicator with data (weight, length, head), using the same window rule as the app.
   - Without a birth date or sex: values only, with a "percentiles need birth date and sex" note.
3. **Vaccinations:** given (the full record, not only the period) and upcoming / due / overdue from
   `computeVaccineStatus`, with the schedule name.
4. **Tracker summary for the period**, only if the requester also has tracker access and there is data:
   - Sleep: average total per day, day vs night, naps, longest stretch.
   - Feeds: per day, breast vs bottle, sides, average breastfeed duration, ml per day and per bottle, median
     interval.
   - Diapers: wet and dirty per day.
   - Pumping and reflux: included only when `hasPumping` / `hasReflux`; reflux includes severity counts.
   - A weekly table when the period is > 14 days.
   - A "moyennes sur N jours enregistrés" line, so gaps in logging are visible.
5. **Footer on every page:**
   - "Document établi à partir des saisies des parents — ne remplace pas un dossier médical";
   - page X / Y, app name.
   - If `sleep-window.md` "Est-ce normal ?" shipped, the report **does not** include its below/above judgements. A
     pediatrician gets raw numbers only.

## Data and migrations
- None. Optionally uses `baby_health_profiles.gestational_age_weeks` if `sleep-window.md` step 2 shipped.
- No `database.types.ts` regeneration.
- **New dependency:** `@react-pdf/renderer`. Use the latest 4.x; the builder confirms React 19 support in its
  release notes at install time.
- **New asset:** a font family in `src/assets/fonts/`, Regular + Bold TTF, SIL OFL. DM Sans static TTFs match the
  app; Noto Sans covers more scripts. Commit the license file alongside.

## Access and security
- **`GET /api/report/[babyId]`**, `src/app/api/report/[babyId]/route.tsx`, with `runtime = 'nodejs'` and
  `dynamic = 'force-dynamic'`:
  1. Child logger `{ function: 'GET', route: '/api/report/[babyId]', babyId, userId }`.
  2. `getAuthUser()` (verifies via `auth.getUser()`). No user → 401.
  3. UUID check, then `assertHealthAccessForUser(supabase, user.id, babyId, { write: true })`, i.e. **admin
     level** (see open question 2). Failure → 403 with no detail.
  4. `hasFeature(…, 'pediatrician_pdf')`. False → 402.
  5. Rate limit (below). Over the limit → 429 with `Retry-After`.
  6. Validate `from` / `to` (`isValidDay`, `from ≤ to ≤ today`, span ≤ 366 days) and `lang ∈ {fr, en}`. Invalid →
     400.
  7. Load data **with the user's cookie client** (RLS applies) through the existing cores: `getHealthDataCore` /
     `listGrowthMeasurementsCore` / `getUpcomingVaccinesCore`, plus `getTrackerRangeCore` **only if**
     `assertTrackerAccessForUser` passes. If it doesn't, the section is left out with no error.
  8. Render and respond.
- **No service role.**
- **Excluded data:**
  - care-event notes (`CareAnalyticsRow` already excludes them);
  - member names and emails (`created_by_name` is stripped);
  - the requester's identity.
- **Response headers:**
  - `Content-Type: application/pdf`
  - `Content-Disposition: attachment; filename="<ascii-slug>-<from>_<to>.pdf"`. The slug is ASCII-only
    (NFKD + strip), with an RFC 5987 `filename*` for the real name.
  - `Cache-Control: private, no-store, max-age=0`
  - `X-Robots-Tag: noindex`
  - `Vary: Cookie`
  - The global security headers from `next.config.ts` still apply.
  - The service worker never caches `/api/*`.
- **Rate limit:** new `src/utils/report-limiters.ts`.
  - `reportUserLimiter`: 5 per 10 min, keyed by user id.
  - An in-process **concurrency cap** of 2 renders at once (simple counter + `try/finally`). Over it → 503 with
    `Retry-After: 5`. This protects the single container's memory.
  - In-memory and reset on restart, the same caveat as `mcp-limiters.ts`.
- **Logging (pino):**
  - `info` on success with `{ from, to, lang, sections, pages, bytes, durationMs }`;
  - `warn` on 403 / 402 / 429 / 503;
  - `error` on render failure.
  - Never log measurement values, names or birth date.
- **Server Action `getReportDefaults(babyId)`** in new `src/utils/actions/report.ts`: `getAuthUser`, admin health
  check, and `hasFeature` (returns `{ locked: true }` for Free). It returns only `{ from, to, maxSpanDays,
  hasTrackerAccess }`.

## Steps
- [ ] 1. **Gating stub** (skip if `sleep-window.md` step 1 already shipped). Create `src/utils/plan-limits.ts` with
      `hasFeature` and `PlanFeature`, including `'pediatrician_pdf'`. If the file exists, add `'pediatrician_pdf'` to
      the union.
      Files: `src/utils/plan-limits.ts`.
- [ ] 2. **Dependency and build wiring.**
      - `pnpm add @react-pdf/renderer`.
      - Add `serverExternalPackages: ['@react-pdf/renderer']` and
        `outputFileTracingIncludes: { '/api/report/[babyId]': ['./src/assets/fonts/**'] }` to `next.config.ts`.
      - Add the font files and their license.
      - Verify with `pnpm build` that `.next/standalone/node_modules/@react-pdf` and the fonts are present.
      - Commit `build(deps): add @react-pdf/renderer for pediatrician report`.
      Files: `package.json`, `pnpm-lock.yaml`, `next.config.ts`, `src/assets/fonts/*`.
- [ ] 3. **Report data assembly (pure + server).**
      - `src/utils/report/report-data.ts` (`server-only`): `loadReportData(supabase, userId, babyId, { from, to,
        tz })` calls the existing cores and returns a plain `ReportData`: profile, measurements with evaluated
        percentiles, chart builds per indicator, vaccine status, an optional `RangeSummary` plus weekly buckets
        (`bucketDays` from `care-analytics-chart.ts`), and `generatedAt`. No names, no care notes.
      - Default-range helper `computeReportDefaults` in the same file.
      Files: `src/utils/report/report-data.ts`.
- [ ] 4. **PDF components.** Use `src/utils/report/*.tsx`:
      - `report_document.tsx`, `header.tsx`, `growth_section.tsx` (table + `<Svg>` charts from `ChartBuild`),
        `vaccines_section.tsx`, `tracker_section.tsx`, `footer.tsx`;
      - `fonts.ts` (`Font.register` with paths from `process.cwd()`), `styles.ts`.
      Strings come from `getTranslations({ locale: lang, namespace: 'report' })`, passed in as a `t` function.
      Numbers and dates are formatted with `getLocaleTag(lang)` and the existing `health-format.ts` /
      `care-duration.ts` helpers. Layout and visuals follow the designer's section.
      Files: `src/utils/report/*`.
- [ ] 5. **Route handler, limiter, defaults action.** Implement the access, plan, limit, validate, load, render
      sequence and the headers above.
      Files: `src/app/api/report/[babyId]/route.tsx`, `src/utils/report-limiters.ts`, `src/utils/actions/report.ts`.
- [ ] 6. **Health page entry point and dialog.**
      - A button on `health/page.tsx`, shown only to admins (`level === 'admin'`), opening the client component
        `_components/report_dialog.tsx`: range picker (`components/ui/calendar.tsx` in a `popover.tsx`), language
        select, download.
      - Download: `fetch` → blob → `URL.createObjectURL` → `<a download>` → revoke. Status → toast (`sonner`):
        `402` locked, `429` / `503` try again, `400` invalid range.
      - The Free locked state is rendered from `getReportDefaults` → `{ locked: true }`.
      - Check that the CSP allows the blob download (`connect-src 'self'` covers the fetch).
      - Optionally add a secondary link from `tracker/analytics` (designer decides).
      Files: `src/app/baby/[babyId]/health/page.tsx`,
      `src/app/baby/[babyId]/health/_components/report_dialog.tsx`, `messages/{en,fr}.json`.
- [ ] 7. **Translations.** Add the `report.*` and `health.report.*` keys (below), FR and EN.
- [ ] 8. **Docs.** New `docs/features/Pediatrician report.md`, linked from `docs/Le petit monde.md` near [[Health]].
      Update `docs/features/Health.md`. Add a line to `saas-pricing.md` / `saas-early-conversion.md` pointing here.
      If the image size changed notably, note it in the architecture docs.

Each step is its own conventional commit, followed by the CHANGELOG commit.

## Translations
New keys in `messages/en.json` and `messages/fr.json`:
- `health.report.*` (UI):
  - `open`, `title`, `description`
  - `period`, `from`, `to`, `defaultSinceVisit`, `defaultSinceMeasurement`, `defaultLast30`
  - `language`, `download`, `downloading`
  - `errors.locked`, `errors.rateLimited`, `errors.busy`, `errors.invalidRange`, `errors.failed`
  - `trackerNotIncluded` (shown when the user lacks tracker access)
- `plan.locked.badge`, `plan.locked.cta`: shared with `sleep-window.md`. Whichever plan ships first adds them.
- `report.*` (PDF):
  - `title` ("Bilan pour la visite chez le pédiatre" / "Pediatric visit summary"), `period`, `generatedAt`
  - `profile.{birthDate, age, correctedAge, sex, female, male, schedule}`
  - `growth.{title, date, age, weight, length, head, percentile, note, noPercentiles, previous, chartWeight, chartLength, chartHead}`
  - `vaccines.{title, given, upcoming, overdue, due, soon, missed, none, dose}`
  - `tracker.{title, loggedDays, sleep, daySleep, nightSleep, naps, longestStretch, feeds, breastfeeds, bottles, sides, avgBreastfeed, mlPerDay, mlPerBottle, medianInterval, diapers, wet, dirty, pumping, reflux, severity, weekly, noData}`
  - `footer.{disclaimer, page}`
- Reuse `health.vaccines.*` vaccine names and `tracker.duration.*` where they exist. Don't duplicate them.

## Design

### Decisions taken in this design
- The entry point is a **card-button on the Health page, between `ProfileCard` and `ViewSwitch`**, visible to admins
  only (including Free admins, with a Pro badge). Non-admins see nothing.
- The language choice is a two-option **`ChoiceGroup`** (not a `Select`): two options are faster to read and tap
  than a dropdown, and it avoids a popover on a phone.
- The period uses two date fields that open the existing calendar in a `Popover`, **plus quick presets** (default
  reason, last 30 days). Typing dates is not needed.
- Free admins open the **same dialog in a locked mode** (what's inside + Pro badge, no pickers, no download). No
  preview, no billing link yet.
- The PDF is **always light and grayscale-safe** regardless of the app's dark mode. The dialog follows the app theme.
- Paper stays **A4** (open question 4 not decided).

### User flow
1. Admin opens Health → sees, under the profile card, a card "Préparer la visite chez le pédiatre".
2. Taps it → a dialog opens with the period (pre-filled, with a line saying why), the language (UI language
   selected) and a list of what the PDF contains.
3. Optionally changes the period (preset or calendar) or the language.
4. Taps "Télécharger le PDF" → the button shows a spinner and "Préparation du PDF…" (inputs disabled).
5. The file downloads (on iOS in the installed PWA, a preview sheet opens with the share/save button); the dialog
   closes and a toast says "PDF prêt".
6. On error (too many requests, busy server, invalid period, network) → a toast and an inline message; the dialog
   stays open with the choices intact.
7. Free admin: taps the card → sees what the PDF would contain, with "Inclus avec Pro", and a Close button.

### Screens

#### Health: entry card (`health/_components/report_entry.tsx`, part of `report_dialog.tsx`)
Wireframe (mobile):
```
+--------------------------------------------+
| (file)  Prepare the pediatrician visit   > |
|         A PDF with growth, vaccines and    |
|         tracker summary.                   |
+--------------------------------------------+
```
Free admin:
```
+--------------------------------------------+
| (file)  Prepare the pediatrician visit     |
|         A PDF with growth, ...  [lock Pro] |
+--------------------------------------------+
```
- Layout: a `Button variant="outline"` styled as a card: `h-auto min-h-16 w-full justify-start gap-3 rounded-3xl
  border-landing-border bg-landing-surface px-4 py-3 text-left whitespace-normal`, the same shape as the pumping and
  reflux tiles in `now_panel.tsx`. Icon chip `size-10 rounded-full bg-muted` with lucide `FileText`. Title
  `text-sm font-semibold`, description `text-xs text-muted-foreground`, wrapping freely (FR is longer). On the right:
  `ChevronRight` (estimate state) or `Badge variant="secondary"` with `Lock` + "Pro" (Free).
  - `md+`: same card, `max-w-md`, not full width.
- Components: `Button`, `Badge`; new client component `report_dialog.tsx` (entry + dialog) built on the `Dialog`
  primitive (`src/components/ui/dialog.tsx`, z-[60]); see how `growth_modal.tsx` opens, for the same header, close
  button and footer behaviour.
- Typography and color: DM Sans for labels; Fraunces (`font-display`) only for the dialog title. Tokens only.
- Interactions: opens the dialog; on close, focus returns to the card.

#### Health: report dialog (`report_dialog.tsx`)
Wireframe (mobile, estimate state):
```
+--------------------------------------+
| Pediatrician visit summary      [X]  |
| A PDF to bring or show at the visit. |
|                                      |
| PERIOD                               |
| [ From: 12 Nov 2026 ] [ To: 6 Dec  ] |
| Since the visit on 12 Nov. (24 days) |
| ( Since visit ) ( Last 30 days )     |
|                                      |
| LANGUAGE                             |
| [ Francais ] [ English ]             |
|                                      |
| INCLUDED                             |
|  v Profile and age                   |
|  v Growth, percentiles and charts    |
|  v Vaccines given and upcoming       |
|  v Tracker summary for the period    |
|  Measurement and vaccine notes are   |
|  included. Tracker notes and member  |
|  names are not.                      |
|                                      |
| [      Download the PDF   (56px)   ] |
+--------------------------------------+
```
- Layout:
  - Mobile: full-width sheet like the other health modals, body scrolls, **the download button is pinned at the
    bottom** (`sticky bottom-0`, with the surface background and a top border) so it is always one thumb away.
    `sm+`: centred, `max-w-lg`.
  - Section labels use `text-xs font-semibold uppercase tracking-wider text-muted-foreground`, like the other panels.
  - Date fields: two `Button variant="outline"` (`h-12 rounded-2xl`, label above, value inside) side by side
    (`grid grid-cols-2 gap-2`; stacked below 340px). Each opens a `Popover` with `components/ui/calendar.tsx`
    (z-[70]). The "to" calendar disables dates after today; "from" disables dates before the birth date and any date
    that would make the span exceed 366 days. Selecting a date closes the popover.
  - Under the fields: a one-line summary `text-sm`: "24 days · since the visit on 12 Nov." (the default reason from
    `getReportDefaults`; becomes just the day count once the user edits a date).
  - Presets: a `ChoiceGroup` of 2 or 3 options (`src/components/choice_group.tsx`): "Since the last visit" (only if
    the default came from a medical event), "Since the last measurement" (only if that was the source), "Last 30
    days". The preset matching the current dates is selected; manually edited dates deselect all.
  - Language: `ChoiceGroup` with "Français" and "English", default from `useLocale()`.
  - Included: a `ul` of four rows with lucide `Check` (`size-4 text-primary`, `aria-hidden`); the tracker row is
    replaced by muted "Tracker summary: not included (you don't have access)" (`trackerNotIncluded`) when
    `hasTrackerAccess` is false. Below it, a `text-xs text-muted-foreground` privacy line.
  - Inline notices (above the button, `rounded-2xl bg-muted p-3 text-sm`):
    - missing birth date or sex (needs `hasBirthDate` / `hasSex` from the defaults action, see Questions):
      "Percentiles need the birth date and sex. Without them the PDF shows values only."
    - offline: "You need to be online to prepare the PDF." The download button is disabled (`useOnline`
      from `src/components/use_online.ts`).
- Components: `Dialog`, `Button`, `Popover`, `Calendar`, `ChoiceGroup`, `Badge`, `sonner` toasts. New: none besides
  `report_dialog.tsx`.
- Typography and color: title in Fraunces `font-display text-lg font-semibold`; everything else DM Sans; tokens
  only; the download button is the single `default` (primary) button, `h-14 w-full rounded-2xl text-base`, matching
  "Stop sleep" and the amount panels in `now_panel.tsx`.
- Interactions:
  - Initial focus on the first date field. Esc closes (unless a download is running: then Esc only closes the
    popover; the Close button stays enabled and aborts the request through `AbortController`).
  - While downloading: both date buttons, presets and language are `disabled`, the button shows `Loader2` spinning
    and the label "Preparing the PDF…". After 8 seconds, add under it: "This can take a few seconds." (`role="status"`).
  - Download: `fetch` → blob → `<a download>` (filename from the `Content-Disposition`). Success closes the dialog and
    shows a toast "PDF ready" with the file name. Do not auto-open the file.
  - Errors keep the dialog open and the choices intact: toast plus the same text in an inline `role="alert"` block
    above the button (so it survives a missed toast).
  - Locked (Free) variant: title and description as above, the "Included" list, then a block
    `rounded-2xl bg-muted p-3` with `Lock` + "Included with Pro" and a single `Close` button (outline, `h-12`). No
    pickers and no download button.

#### The PDF document (`src/utils/report/*`)
Page: **A4 portrait** (595 × 842 pt), margins **40 pt left/right, 36 pt top, 60 pt bottom** (room for the footer),
content width 515 pt. Font: **DM Sans Regular + Bold only** (no italic: use gray, never italic). Colors are
**grayscale only** and defined once in `styles.ts` (the PDF is not themed and has no CSS variables, so this is the
single place raw values live): text `#111111`, secondary `#555555`, hairline `#BBBBBB`, tint `#F0F0F0`, strong rule
`#111111`. No colour anywhere, so a black-and-white printer loses nothing.

Type scale: document title 18 pt bold; baby name 13 pt bold; section heading 11 pt bold, uppercase, letter-spacing
0.6, with a 0.75 pt `#111111` rule below; body 9 pt, line-height 1.35; table text 8.5 pt; captions, chart labels and
footer 7.5 pt `#555555`. Nothing smaller than 7.5 pt. Section spacing 16 pt above each heading, 6 pt below.

Wireframe (page 1, schematic, not to scale):
```
+-----------------------------------------------------+
| Pediatric visit summary                  Le petit   |
| Camille                                  monde      |
|-----------------------------------------------------|
| Date of birth   12 Mar 2026   | Period  12 Nov-6 Dec|
| Age             8 months      | Prepared 6 Dec 14:05|
| Sex             Girl          | Schedule  France    |
|=====================================================|
| GROWTH                                              |
|-----------------------------------------------------|
| Date    Age   Weight    Length    Head        Note  |
| 12 Nov  8 m   8.20 kg   70.5 cm   44.0 cm           |
|               P55       P60       P48               |
| ...                                                 |
| [ weight chart ]       [ length chart ]             |
| [ head chart   ]                                    |
| VACCINES  ...                                       |
|-----------------------------------------------------|
| Document prepared from the parents' entries ... p1/3|
+-----------------------------------------------------+
```
- **Header (first page only, in flow)**
  - Row 1: left, title (`report.title`, 18 pt bold); right, "Le petit monde" in 9 pt bold gray as a **text mark**, no
    logo, no colour.
  - Row 2: baby first name, 13 pt bold.
  - Identity block: a 2-column grid of key/value pairs (key 7.5 pt gray uppercase above, value 9.5 pt bold below),
    3 pairs per column. Left: birth date, age (with "corrected age {x}" on a second line when set), sex. Right:
    period, prepared on (date and time in the viewer zone), vaccine schedule name. 1 pt `#111111` rule underneath.
  - **Pages 2+: a running header** (`fixed`, hidden on page 1 via `render`): "{name} · {period}" in 7.5 pt gray,
    with a hairline below, so a loose sheet can still be identified.
- **Growth**
  - Table, repeated header on page breaks (`fixed` on the header row), rows `wrap={false}`. Columns (width % of
    515 pt): Date 14, Age 11, Weight 19, Length 19, Head circumference 19, "Note" 18. Header row 8 pt bold with a
    0.75 pt bottom rule. Numeric columns right-aligned.
  - Each measurement cell has the value on line 1 (8.5 pt, e.g. "8,20 kg", "70,5 cm") and the percentile on line 2
    (7.5 pt gray, e.g. "P55"). A missing value or a missing percentile is "—".
  - Notes: shown in the Note column (truncated by wrapping, never clipped; row grows). 0.5 pt `#BBBBBB` hairline
    between rows, no zebra.
  - The **previous measurement before the period** is the first row, on a `#F0F0F0` tint with the label "Previous"
    under its date, so it is clearly outside the period (readable in black and white because of the label).
  - Charts, below the table: **two per row** at 250 × 180 pt (the builder's 360 × 260 space scaled through
    `viewBox`), weight and length on the first row, head circumference on the second row, left. Each chart has a
    caption line (8 pt bold: "Weight (kg)", unit in the caption). Rows of charts are `wrap={false}`.
  - Chart rendering, **grayscale-safe, distinguishable by line style, not colour**:
    - Percentile curves: P50 solid 1 pt `#555555`; P15 and P85 dashed (3 2) 0.75 pt `#555555`; P3 and P97 dotted
      (1 2) 0.75 pt `#555555`. A very light band `#F0F0F0` fills between P15 and P85 so the "usual zone" shows
      without colour.
    - Right-edge labels "P3 P15 P50 P85 P97" at 7.5 pt (minimum), vertically de-overlapped.
    - The baby's data: solid 1.5 pt `#111111` line, filled `#111111` circles r = 2.5 pt; the most recent point has a
      white fill, 1.25 pt black ring, r = 4 pt, so it stands out.
    - Axes: 0.75 pt `#111111` left and bottom, 4 to 5 ticks each, tick labels 7.5 pt `#555555`, x in months (or
      weeks for under 3 months, same rule as the app). No gridlines.
    - Text inside charts needs to land at 7.5 pt after scaling by 250/360 ≈ 0.69. The builder must keep chart text at
      about 11 user units or more, or add a `size` parameter and place labels in `<Text>` outside the SVG scale.
  - Without birth date or sex: table values only, percentile line omitted, charts omitted, and a one-line gray note
    `growth.noPercentiles`.
- **Vaccines**
  - Summary line first, 9 pt bold: "1 vaccine overdue" inside a 1 pt black box (padding 2 × 6) when there is at least
    one; otherwise gray "No overdue vaccine according to the {schedule} schedule". The text and the box carry the
    meaning, not colour.
  - **Given:** table Vaccine · Dose · Date · Note (widths 40 / 10 / 18 / 32). Full record, sorted by date ascending.
  - **Upcoming:** table Vaccine · Due · Status. Status as text with a typographic cue that survives grayscale:
    overdue = bold with a leading "!" in a boxed cell; due = bold; soon = regular; upcoming = gray; missed = bold
    with "×". Sorted overdue first, then by date. Limit to the next 12 months plus all overdue and missed, then a
    gray "and N later" line.
  - Both tables use the same header and hairline style as the growth table.
- **Tracker summary** (omitted entirely when the requester has no tracker access)
  - Caption: "Averages over {n} logged days out of {m}" (`tracker.loggedDays`) in 7.5 pt gray under the heading.
  - **Figure blocks** in a 4-column grid (each 125 pt, `wrap={false}`), no borders but a 0.5 pt left rule between
    columns: label (7.5 pt gray uppercase), value (14 pt bold), sub-line (7.5 pt gray).
    Row 1: Sleep per day (sub: "day 4 h 10 · night 9 h 05"), Naps per day, Longest stretch, Feeds per day (sub: "x
    breast · y bottle"). Row 2: Wet diapers per day, Dirty diapers per day, ml per day (when any bottle), Median
    interval between feeds.
  - Pumping and reflux: a third row **only** when `hasPumping` / `hasReflux`: pumping sessions and ml per day; reflux
    episodes per day with a gray sub-line of severity counts ("small 4 · medium 2 · large 1").
  - Plain "Details" 2-column definition list (label left, value right, 8.5 pt) for items that do not fit the grid: sides
    used, average breastfeed length, ml per bottle.
  - **Weekly table** when the period is longer than 14 days: columns Week of · Sleep/day · Feeds/day · Bottle ml/day
    · Wet · Dirty. One row per week, repeated header, `wrap={false}` rows, partial weeks marked with "*" and a
    caption "* fewer than 7 days logged".
  - No judgement words, no "normal", no below/above anywhere (decision in "PDF contents" item 5).
- **Footer (every page, `fixed`)**: 0.5 pt `#BBBBBB` rule, then two columns at 7.5 pt gray: left (max 70% width)
  `footer.disclaimer`; right-aligned "Le petit monde · Page X / Y". 24 pt from the bottom edge.
- **Empty states in the PDF** (the section heading always stays, so the doctor sees nothing was silently dropped,
  except tracker without access):
  - no measurement in the period and no previous one: "No measurement recorded for this period." (the table is
    replaced, charts omitted);
  - no vaccines at all: "No vaccine recorded." and the upcoming table still renders if birth date is known;
  - no tracker access: section **omitted**, nothing else changes;
  - tracker access but no rows in the period: heading plus "No tracker entries for this period.".
- **Pagination rules**: a section heading is never the last thing on a page (`minPresenceAhead={80}` on headings);
  tables break between rows, never inside; a typical one-month report with three charts fits **2 pages**, a 366-day
  report about 4.
- **Document metadata**: `title` = report title + baby name + period; `author` = "Le petit monde"; `language` =
  `fr` or `en`; `creator`/`producer` neutral. Text stays real, selectable text (no rasterised content).
- **Dates and numbers**: `getLocaleTag(lang)`. FR "12 nov. 2026", "8,20 kg", "1 h 05"; EN "12 Nov 2026", "8.20 kg",
  "1 h 05 min" via the existing `care-duration.ts`. Weight in kg with 2 decimals (stored in grams), length and
  head in cm with 1 decimal.

### States
- Loading:
  - Entry card: renders immediately (static). The dialog opens with the defaults already known or, if they come from
    `getReportDefaults`, shows a skeleton for the two date fields (`h-12 rounded-2xl bg-muted
    motion-safe:animate-pulse`) and the summary line, with the download button disabled, until the action returns.
  - Download: spinner in the button, "Preparing the PDF…", inputs disabled; after 8 s the "can take a few seconds"
    line. The dialog can still be closed (the request aborts).
  - Health page itself: unchanged `health/loading.tsx`.
- Empty:
  - No measurement and no vaccine and no tracker data: the dialog still downloads a PDF, with the PDF-level empty
    states above. The dialog adds one muted line, "This baby has little data yet. The PDF will have empty
    sections." (only when the profile is entirely empty).
- Locked (Free): entry card with Pro badge; dialog in locked mode (above). The server returns `{ locked: true }` from
  `getReportDefaults` and `402` from the route; the client never receives data.
- Error (all keep the dialog open, with an inline `role="alert"` copy plus a toast):
  - 402: "The PDF is included with Pro."
  - 429: "Too many PDFs in a short time. Try again in a few minutes."
  - 503: "The server is busy. Try again in a few seconds."
  - 400: "That period isn't valid. Choose up to one year, ending today or earlier."
  - 403 / 401: "You can't create this PDF." (no detail, same as the route)
  - Network/other: "The PDF could not be created. Check your connection and try again."
  - Each error leaves "Download the PDF" enabled again for a retry.
- Success: the dialog closes, toast "PDF ready." with the file name. On iOS standalone, the preview sheet is the
  confirmation.
- Offline / slow: offline (`useOnline` false) → inline notice + disabled button; a download started while the
  connection drops fails with the network error above. No PDF is cached by the service worker, so reopening it
  offline requires a new download.

### Copy
Neutral, no medical advice. PDF strings (`report.*`) are in the language chosen in the dialog, not the UI language.

UI strings:

| Key | English | French |
|-----|---------|--------|
| health.report.open | Prepare the pediatrician visit | Préparer la visite chez le pédiatre |
| health.report.openHint | A PDF with growth, vaccines and a tracker summary. | Un PDF avec la croissance, les vaccins et un résumé du suivi. |
| health.report.title | Pediatrician visit summary | Bilan pour la visite chez le pédiatre |
| health.report.description | A PDF to bring or show at the visit. | Un PDF à apporter ou à montrer lors de la visite. |
| health.report.period | Period | Période |
| health.report.from | From | Du |
| health.report.to | To | Au |
| health.report.days | {count} days | {count} jours |
| health.report.defaultSinceVisit | Since the visit on {date} | Depuis la visite du {date} |
| health.report.defaultSinceMeasurement | Since the last measurement on {date} | Depuis la dernière mesure du {date} |
| health.report.defaultLast30 | Last 30 days | 30 derniers jours |
| health.report.language | Language of the PDF | Langue du PDF |
| health.report.included | Included | Contenu |
| health.report.includes.profile | Profile and age | Profil et âge |
| health.report.includes.growth | Growth, percentiles and charts | Croissance, percentiles et courbes |
| health.report.includes.vaccines | Vaccines given and upcoming | Vaccins faits et à venir |
| health.report.includes.tracker | Tracker summary for the period | Résumé du suivi sur la période |
| health.report.trackerNotIncluded | Tracker summary: not included (you don't have access) | Résumé du suivi : non inclus (vous n'y avez pas accès) |
| health.report.privacy | Measurement and vaccine notes are included. Tracker notes and member names are not. | Les notes des mesures et des vaccins sont incluses. Les notes du suivi et les noms des membres ne le sont pas. |
| health.report.noPercentilesWarning | Percentiles need the birth date and sex. Without them the PDF shows values only. | Les percentiles demandent la date de naissance et le sexe. Sans eux, le PDF n'affiche que les valeurs. |
| health.report.littleData | There is little data yet. The PDF will have empty sections. | Il y a peu de données pour l'instant. Le PDF aura des sections vides. |
| health.report.offline | You need to be online to prepare the PDF. | Vous devez être en ligne pour préparer le PDF. |
| health.report.download | Download the PDF | Télécharger le PDF |
| health.report.downloading | Preparing the PDF… | Préparation du PDF… |
| health.report.slow | This can take a few seconds. | Cela peut prendre quelques secondes. |
| health.report.success | PDF ready | PDF prêt |
| health.report.errors.locked | The PDF is included with Pro. | Le PDF est inclus avec Pro. |
| health.report.errors.rateLimited | Too many PDFs in a short time. Try again in a few minutes. | Trop de PDF en peu de temps. Réessayez dans quelques minutes. |
| health.report.errors.busy | The server is busy. Try again in a few seconds. | Le serveur est occupé. Réessayez dans quelques secondes. |
| health.report.errors.invalidRange | That period isn't valid. Choose up to one year, ending today or earlier. | Cette période n'est pas valide. Choisissez au plus un an, se terminant aujourd'hui ou avant. |
| health.report.errors.forbidden | You can't create this PDF. | Vous ne pouvez pas créer ce PDF. |
| health.report.errors.failed | The PDF could not be created. Check your connection and try again. | Le PDF n'a pas pu être créé. Vérifiez votre connexion et réessayez. |
| health.report.locked.body | Included with Pro. Here is what the PDF contains: | Inclus avec Pro. Voici ce que contient le PDF : |
| plan.locked.badge | Pro | Pro |
| plan.locked.cta | Included with Pro | Inclus avec Pro |

PDF strings:

| Key | English | French |
|-----|---------|--------|
| report.title | Pediatric visit summary | Bilan pour la visite chez le pédiatre |
| report.period | Period | Période |
| report.generatedAt | Prepared on {date} at {time} | Établi le {date} à {time} |
| report.profile.birthDate | Date of birth | Date de naissance |
| report.profile.age | Age | Âge |
| report.profile.correctedAge | corrected age {age} | âge corrigé {age} |
| report.profile.sex | Sex | Sexe |
| report.profile.female | Girl | Fille |
| report.profile.male | Boy | Garçon |
| report.profile.schedule | Vaccine schedule | Calendrier vaccinal |
| report.growth.title | Growth | Croissance |
| report.growth.date | Date | Date |
| report.growth.age | Age | Âge |
| report.growth.weight | Weight | Poids |
| report.growth.length | Length | Taille |
| report.growth.head | Head circumference | Périmètre crânien |
| report.growth.percentile | Percentile (WHO) | Percentile (OMS) |
| report.growth.note | Note | Note |
| report.growth.previous | Previous | Précédente |
| report.growth.none | No measurement recorded for this period. | Aucune mesure enregistrée sur cette période. |
| report.growth.noPercentiles | Percentiles need the birth date and sex. Values only. | Les percentiles demandent la date de naissance et le sexe. Valeurs seules. |
| report.growth.chartWeight | Weight (kg) | Poids (kg) |
| report.growth.chartLength | Length (cm) | Taille (cm) |
| report.growth.chartHead | Head circumference (cm) | Périmètre crânien (cm) |
| report.vaccines.title | Vaccines | Vaccins |
| report.vaccines.given | Given | Faits |
| report.vaccines.upcoming | Upcoming | À venir |
| report.vaccines.overdueSummary | {count, plural, one {# vaccine overdue} other {# vaccines overdue}} | {count, plural, one {# vaccin en retard} other {# vaccins en retard}} |
| report.vaccines.noneOverdue | No overdue vaccine according to the {schedule} schedule | Aucun vaccin en retard selon le calendrier {schedule} |
| report.vaccines.overdue | Overdue | En retard |
| report.vaccines.due | Due now | À faire maintenant |
| report.vaccines.soon | Soon | Bientôt |
| report.vaccines.missed | Missed | Manqué |
| report.vaccines.none | No vaccine recorded. | Aucun vaccin enregistré. |
| report.vaccines.dose | Dose | Dose |
| report.vaccines.later | and {count} later | et {count} de plus plus tard |
| report.tracker.title | Tracker summary | Résumé du suivi |
| report.tracker.loggedDays | Averages over {logged} logged days out of {total} | Moyennes sur {logged} jours enregistrés sur {total} |
| report.tracker.sleep | Sleep per day | Sommeil par jour |
| report.tracker.daySleep | day {value} | jour {value} |
| report.tracker.nightSleep | night {value} | nuit {value} |
| report.tracker.naps | Naps per day | Siestes par jour |
| report.tracker.longestStretch | Longest stretch | Plus longue période |
| report.tracker.feeds | Feeds per day | Repas par jour |
| report.tracker.breastfeeds | {value} breast | {value} sein |
| report.tracker.bottles | {value} bottle | {value} biberon |
| report.tracker.sides | Sides used | Seins utilisés |
| report.tracker.avgBreastfeed | Average breastfeed | Tétée moyenne |
| report.tracker.mlPerDay | Bottle per day | Biberons par jour |
| report.tracker.mlPerBottle | Per bottle | Par biberon |
| report.tracker.medianInterval | Median time between feeds | Intervalle médian entre repas |
| report.tracker.diapers | Diapers | Couches |
| report.tracker.wet | Wet per day | Mouillées par jour |
| report.tracker.dirty | Dirty per day | Sales par jour |
| report.tracker.pumping | Pumping per day | Tire-lait par jour |
| report.tracker.reflux | Reflux per day | Reflux par jour |
| report.tracker.severity | small {small} · medium {medium} · large {large} | petit {small} · moyen {medium} · important {large} |
| report.tracker.weekly | Week of | Semaine du |
| report.tracker.partialWeek | * fewer than 7 days logged | * moins de 7 jours saisis |
| report.tracker.noData | No tracker entries for this period. | Aucune saisie de suivi sur cette période. |
| report.footer.disclaimer | Document prepared from the parents' entries. It does not replace a medical record. | Document établi à partir des saisies des parents. Il ne remplace pas un dossier médical. |
| report.footer.page | Page {page} / {total} | Page {page} / {total} |

### Accessibility
- **Dialog**: `role="dialog"` with title and description linked, focus trapped, Esc closes, initial focus on the
  first date field, focus returns to the entry card on close. Minimum tap height 44px (fields and chips 48px,
  download button 56px).
- **Date fields**: each is a button with a visible label ("From"/"To") and value; the popover calendar is the
  existing keyboard-usable `react-day-picker`. The period summary line is `aria-live="polite"` so a screen reader
  hears the day count change.
- **Status**: preparing and error messages use `role="status"` / `role="alert"`. The spinner is `aria-hidden`; the
  button label itself changes to "Preparing the PDF…". Disabled controls during download use real `disabled`.
- **Language `ChoiceGroup`** uses the shared group semantics (radio-like, labelled "Language of the PDF").
- **Entry card**: a native `<button>` with an accessible name that includes the Pro state ("…, Pro"), lock icon
  `aria-hidden`.
- **Dark mode**: the dialog and entry card use only tokens (`landing-surface`, `landing-border`, `muted`,
  `primary`), which already have dark values. The PDF is deliberately light and does not follow the theme.
- **Contrast**: the PDF text is `#111111` on white and secondary text `#555555` on white (7.5:1), above 4.5:1 even at
  7.5 pt; chart lines are distinguishable by dash pattern, weight and markers, not hue.
- **PDF accessibility**: real text (selectable, searchable), language and title set in metadata, logical reading
  order (header, growth, vaccines, tracker), tables as text rows. `@react-pdf/renderer` does not produce a fully
  tagged PDF; charts have the data table directly above them, which is the text alternative.
- **Reduced motion**: only the skeleton pulse and button spinner animate; use `motion-safe:animate-pulse`. The
  spinner keeps rotating because it is a status indicator, as elsewhere in the app.
- **iOS standalone**: the preview sheet is the platform's own and accessible; no extra work.

### Questions
- **Defaults payload (flag for the planner):** the dialog needs `hasBirthDate` and `hasSex` from `getReportDefaults`
  to show the percentiles warning, and the reason for the default period (`visit` | `measurement` | `last30`) plus its
  date, to word "Since the visit on 12 Nov". The plan lists `{ from, to, maxSpanDays, hasTrackerAccess }` only. These
  are booleans and an enum, no sensitive data. OK to add?
- **Paper size:** the design assumes A4. If you pick Letter for `ca_qc`/EN families (open question 4), the layout
  works unchanged except the margins and the 2-pages-per-month estimate; say so before the builder starts.
- **Vaccine statuses in the PDF** ("Overdue", "Due now", "Missed") are the app's own schedule logic, not medical
  statements. The wording reviewer should see them. The summary line "No overdue vaccine according to the {schedule}
  schedule" could be read as reassurance; the reviewer may prefer to drop it.
- **Previous measurement row:** always showing the last pre-period measurement helps the doctor but exposes older
  data than the chosen period. Fine for admins' own export, but confirm.
- **iOS download:** `attachment` opens the preview sheet in standalone mode. If real-device testing shows it is
  awkward, switch the response to `inline` (no design change).
- **Secondary entry from tracker analytics:** not designed; adding it later would reuse `report_dialog.tsx`.

## Risks and open questions
1. **PDF approach:** server-side `@react-pdf/renderer` (recommended: consistent output, works in the PWA, rate
   limits and logs) or a print stylesheet + "Save as PDF" (zero deps, smallest change, but clunky on iOS)? Please
   confirm.
2. **Who can generate:** recommended **admins only**. The report compiles health and tracker data into a portable
   file. Health-page viewers (for example grandparents) can already see the data in the app, but exporting is a
   bigger step. Alternative: anyone with health page access.
3. Include measurement and vaccination **notes** in the PDF? Default yes, since parents write them for the doctor.
   Care-event notes are always excluded.
4. **Paper size:** A4 for everyone, or Letter for `ca_qc`-schedule / EN families? Canada uses Letter.
5. **Font:** DM Sans (matches the app, Latin only) vs Noto Sans (broader script coverage)? Each is ~150–500 KB in the
   repo.
6. **Dependency risk:** `@react-pdf/renderer` pulls in fontkit, a pdfkit fork, yoga-layout and others (~10–15 MB
   in `node_modules`). Next 16 / React 19.2 compatibility must be verified in step 2 with a real `pnpm build` and a
   CI multi-arch image run. If it fails, the fallback is `pdf-lib` with hand-written layout (more code, same route).
7. **iOS PWA downloads:** blob downloads open a Quick Look sheet in standalone mode. This is acceptable (share/save
   from there), but it must be tested on a real iPhone. `Content-Disposition: inline` may behave better there.
8. **Memory:** a render with three charts and a year of weekly rows should stay well under 100 MB, which the
   concurrency cap of 2 bounds. Watch the first production renders in the logs (`durationMs`, `bytes`).
9. **Medical wording:** the footer disclaimer and the "upcoming/overdue" vaccine labels go through the same reviewer
   as `sleep-window.md` step 9.

## How to verify
1. `pnpm typecheck && pnpm lint && pnpm build`. Confirm `.next/standalone` contains `@react-pdf` and the fonts.
2. After CI is green, run the `:latest` image on the arm64 and amd64 hosts, generate a report on each, and check
   the logs for `durationMs` / `bytes`.
3. As an admin with data:
   - Open Health → "Préparer la visite". The default range starts at the last past medical calendar event.
   - Download FR, then EN. Check all sections: percentiles match the Health page, vaccines match the vaccines view,
     and tracker averages match tracker analytics for the same range.
4. Edge cases:
   - no birth date / sex: values only, with the note;
   - no tracker data in the period;
   - a period of 1 day, and a period of 366 days;
   - a 367-day period gives 400;
   - `to` in the future gives 400;
   - a baby name with accents and an apostrophe gives a readable filename and header.
5. **Headers:**
   - `curl -I` with a session cookie shows `application/pdf`, `Cache-Control: private, no-store`, attachment.
   - Without a cookie → 401.
   - Reloading the PWA offline doesn't serve a cached PDF.
6. **Rate limit:** the 6th request within 10 min → 429 and a toast. Two parallel heavy requests plus a third → 503
   for the third.
7. **Free:** with `DEV_FORCE_FREE_PLAN=true`, the dialog shows the locked state, the direct GET returns 402, and the
   logs show no data queries.
8. **User without access:**
   - A viewer-level member (or an admin of another baby) calling `/api/report/<babyId>` gets 403, with no PDF and
     no data in the logs.
   - An admin with health access but the tracker page disabled for their role gets a PDF without the tracker
     section.
9. Print one page in grayscale. The percentile bands and the chart dots are still distinguishable.
10. Design checks: dialog at 375px in FR (longest strings wrap, button pinned), dark mode, offline notice, 8 s slow
    hint; PDF in FR and EN with long baby name, a 1-day period and a 366-day period (weekly table paginates with
    repeated header); text in the PDF is selectable.
