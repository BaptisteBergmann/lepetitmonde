---
tags: [lepetitmonde/feature]
---

# Pediatrician report

Up: [[Health]] · Route: `GET /api/report/[babyId]` · Code: `src/app/api/report/[babyId]/route.tsx`, `src/utils/report/`, `src/utils/report-limiters.ts`, `src/utils/actions/report.ts`, `health/_components/report_dialog.tsx` · Plan: `.claude/plans/pediatrician-pdf.md`

A PDF to bring or show at a pediatrician visit: profile, growth with WHO percentiles and charts, vaccines given and upcoming, and a tracker summary for a chosen period. Admins only. A Pro feature (`pediatrician_pdf` in `plan-limits.ts`, always on until billing exists).

## Using it

On [[Health]], admins see a "Préparer la visite chez le pédiatre" card under the profile. The dialog asks for:

- **Period.** Opens on "since the last visit" (the latest past `medical` calendar event the viewer can see, see [[Calendar]]), else "since the last measurement", else the last 30 days. At most 366 days, ending today or earlier. Two date fields with a calendar, plus presets.
- **Language** of the PDF (French or English, defaulting to the UI language) and **paper size** (A4 by default, Letter for Canada).

The file is generated on request and downloaded; it is never stored. A Free admin sees the same dialog in a locked mode that lists the contents, with no pickers and no download.

## What is in it

1. **Header**: baby first name, birth date, age (plus corrected age for a preterm baby under 24 months, from `gestational_age_weeks`), sex, vaccine schedule, period, preparation time in the viewer's zone.
2. **Growth**: measurements of the period plus the last one before it (marked "Previous", for comparison), each with its WHO percentile and note; then weight, length and head charts built by `buildGrowthChart`. Without a birth date and sex: values only, no charts, and a note.
3. **Vaccines**: the full record given (with notes), then upcoming, due, overdue and missed doses from `computeVaccineStatus`. A boxed "N vaccines overdue" line appears only when there is one; there is no reassurance line otherwise. Upcoming doses beyond 12 months collapse into "and N more later".
4. **Tracker summary**, only for members who also have tracker access: averages for sleep, feeds, diapers, plus pumping and reflux when logged; details (sides, breastfeed length, ml per bottle); a weekly table when the period is over 14 days. Averages are over the logged days and the page says how many (days with no entry are left out, never counted as zero).

Each section ends with one short disclaimer, and every page has a footer: "Document established from the parents' entries. It does not replace a medical record."

There are **no "typical range" judgements** in the PDF: raw numbers only, so `ENABLE_CARE_RANGES` has no effect on it. Care-event notes, member names and the requester's identity are never included; measurement and vaccine notes are.

## Design

Always light and grayscale (no colour, nothing lost on a black-and-white printer), in DM Sans Regular and Bold. Charts tell the percentile curves apart by line style (P50 solid, P15/P85 dashed, P3/P97 dotted) and a light band for the usual zone; the latest point is ringed. Text is real, selectable text.

## How it works

- **Engine**: `@react-pdf/renderer` (pure JavaScript, no Chromium, same on amd64 and arm64). Listed in `serverExternalPackages` so Next loads it from `node_modules` instead of bundling it; the standalone tracer copies it.
- **Fonts**: `src/assets/fonts/DMSans-Regular.ttf` and `DMSans-Bold.ttf` (SIL Open Font License, licence file alongside), read from disk by path (`process.cwd()`). `outputFileTracingIncludes` in `next.config.ts` adds the folder to the standalone output, which is how they reach the Docker image (the Dockerfile copies `.next/standalone` whole).
- **Data**: `loadReportData` (`report-data.ts`) reads through the user's cookie client with the existing cores, so RLS and page access apply. The tracker section is skipped, with no error, when the requester lacks tracker access.
- **Texts**: the PDF has its own `report.*` messages and its own translators (`report-i18n.ts`), because its language is chosen in the dialog, not by the UI locale.

## Access and limits

The route (`/api` is not covered by the middleware) checks, in order: session (401), admin access to the Health page (403, no detail), the plan (402 `pro_required`), a per-user limit of 5 reports per 10 minutes (429), then the parameters (400: `from`, `to`, `lang`, `paper`), and a cap of 2 renders at once (503 with `Retry-After`). Limits are in memory and reset on restart, like [[MCP server]] limits. Headers: `application/pdf`, attachment with an ASCII filename plus `filename*`, `Cache-Control: private, no-store`, `X-Robots-Tag: noindex`, `Vary: Cookie`. No service-role client is used.

Logs (pino) carry counts and sizes only (`bytes`, `durationMs`, section counts), never values, names or the birth date.

## Not included

Emailing or sharing the PDF, storing it, a visits table, photos, posts, allergies or medications, corrected-age growth charts, an MCP tool.
