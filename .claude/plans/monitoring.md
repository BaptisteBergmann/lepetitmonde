# Monitoring and alerting (SaaS)

Status: draft
Approved by:

## Decisions (2026-12-07, answers from Baptiste)

- Alert channel: email plus push from the Better Stack and Sentry mobile apps. No extra
  forwarding (ntfy, Telegram).
- The self-hosted home instance gets backups first (`backups.md` Phase 0). Step 3 adds the
  heartbeats "home nightly backup" (24 h, 2 h grace) and "home weekly prune" (7 days, 1 day grace),
  and a `/api/health` monitor on the home instance (no longer optional).

Supersedes `saas-pre-launch.md` P1 #7. The "Error tracking: Sentry free tier" choice comes from
`saas-roadmap.md` 1.2.

## Goal
Find out within minutes, not from a parent's message, when the SaaS is down, the database is
unreachable, a nightly backup didn't run, or errors suddenly spike. This is for the operator (one
person) and covers the SaaS stack first.

## Out of scope
- **PostHog / product analytics.** It is a product concern with its own consent rules, in
  `saas-polish.md` #12. It has nothing to do with alerting.
- Performance tracing, session replay and profiling. Replay would record children's data, and
  tracing is not needed to alert.
- Host metrics (disk, RAM, CPU on the VPS), log aggregation, and a public status page. Revisit
  after launch.
- On-call rotation or paging escalation (one operator).

## Current state
- **No Sentry and no PostHog in the code.** Neither is in `package.json`. There is no
  `instrumentation.ts`, no `instrumentation-client.ts`, and no `SENTRY_*`/`POSTHOG_*` env var in
  any compose file. Sentry is only mentioned in plans (`saas-roadmap.md`, `saas-pricing.md`,
  `photo-e2ee.md`).
- **No health endpoint.**
  - `src/app/api/vitals` is web-vitals ingestion, and `api/report` is the pediatrician PDF.
  - Neither the Dockerfile nor the compose files have a `HEALTHCHECK`.
- **Errors today only go to pino stdout** (`src/utils/logger.ts`, with a redact list).
  - Many failures are caught and logged with `contextLogger.error(...)` and never rethrown, so an
    SDK that only hooks unhandled errors would miss them.
- **`src/app/global-error.tsx` and `src/app/error.tsx`** render a fallback but report nothing.
- **CSP** (`next.config.ts`) has `connect-src 'self' data: blob:`. A browser SDK posting straight
  to Sentry would be blocked. `src/proxy.ts` excludes `/api` from its matcher, so `/api/*` routes
  do their own auth.
- **Only `NEXT_PUBLIC_COMMIT_SHA` is a build arg.** A client-side DSN can't be inlined at build
  time, so it must reach the browser at runtime (same constraint as PostHog in `saas-polish.md` #1).

## Approach
1. **Uptime: Better Stack (Uptime) free tier.**
   - HTTP monitors on the SaaS landing page and on a new `GET /api/health`, which checks that the
     app process answers and the DB is reachable.
   - Heartbeat monitors for the backup jobs in `backups.md`.
   - Alerts by email and push from the Better Stack mobile app.
   - UptimeRobot (named in the old item) was dropped because its free plan reportedly no longer
     allows commercial use (verify in step 1). Better Stack's free tier also includes heartbeats,
     so one tool covers both needs.
2. **Errors: Sentry (`@sentry/nextjs`), enabled only when `SENTRY_DSN` is set.** Self-hosted
   installs and dev without a DSN send nothing.
   - EU data region (`de.sentry.io`), consistent with the Canada/EU residency stance. Sentry is
     listed as a sub-processor.
   - Server init in `src/instrumentation.ts`, plus `onRequestError`.
   - Client init from a small client component that gets the DSN as a prop from the root layout at
     runtime.
   - Browser events go through a same-origin tunnel `POST /api/monitoring`, which keeps CSP
     `connect-src 'self'` and forwards only to the configured project.
   - `contextLogger.error(...)` calls are forwarded to Sentry from the pino logger, so caught
     errors count too.
3. **Alert rules in Sentry**:
   - A new issue sends an email.
   - Any issue seen more than 20 times in 5 minutes sends an email (the spike rule).
   - The Sentry free plan has issue alerts but not metric alerts. See risks.

Rejected: alerting off pino logs through a log platform. It adds a log shipper and a second
vendor, for less context than Sentry gives.

## Data and migrations
- None. No tables, no RLS, `database.types.ts` unchanged.

## Access and security
- **`GET /api/health` is a new public, unauthenticated endpoint.**
  - It returns only `{ "status": "ok" }` (200) or `{ "status": "error" }` (503), with
    `Cache-Control: no-store`. No version, no timings, no error text (details go to the log).
  - DB check: one fixed, parameterless query through the service-role client (`createAdminClient`),
    a head-only select of one `babies` id with no row data returned. It aborts after 3 s.
  - The service role is needed because, after the RLS stopgap, anon has no grants. The query
    exposes nothing.
  - The result is cached for 15 s in-process (`createTtlCache` from
    `src/utils/cache/ttl-cache.ts`), so a flood of requests can't turn into DB load.
- **`POST /api/monitoring` is a new public, unauthenticated endpoint** (the Sentry tunnel). It is
  a forwarder, so it must not become an open relay:
  - Parse the envelope header. Accept it only if its `dsn` host and project id equal those of
    `SENTRY_DSN`, and forward only to that host's `/api/<projectId>/envelope/`. Otherwise
    return 400.
  - Body capped at 1 MB (read with a byte limit, like `limitStream` in the upload route).
    Otherwise return 413.
  - Per-IP rate limit through the existing `src/utils/rate-limit.ts` and `client-ip.ts`, for
    example 30 per minute. Otherwise return 429.
  - Returns 404 when `SENTRY_DSN` is unset.
- **Privacy in every Sentry event** (shared `beforeSend` and `beforeBreadcrumb`, server and
  client):
  - `sendDefaultPii: false`. No replay. `tracesSampleRate: 0`.
  - Drop cookies, request bodies and all headers except `user-agent`. Strip query strings from
    every URL.
  - Replace path tokens in `/share/<token>`, `/invite/<token>`, `/api/share/<token>/...`,
    `/auth/...` and `/oauth/...` with `[token]`.
  - User context is the Supabase user id only: no email, no names.
  - The pino → Sentry forwarder sends `msg`, the `err` object, and only whitelisted context keys
    (`function`, `route`, `babyId`, `status`, `durationMs`). Never arbitrary fields, so nothing
    bypasses the redact list.
- **The DSN is public by design** (it is a write-only ingest key). `SENTRY_AUTH_TOKEN`, if
  source-map upload is added, is a CI secret only and never in the image.

## Steps
1. **Accounts (ops, no code)**:
   - Sentry org in the **EU region**, one project per stack (`lpm-saas`, optionally `lpm-dev`).
     Turn spike protection on.
   - Better Stack account. Confirm the free plan allows commercial use, has heartbeats, and has
     at least 10 monitors.
   - Install both mobile apps and turn on push.
   - Files: none
2. **Health endpoint**:
   - Add `src/app/api/health/route.ts` per "Access and security", with `dynamic = 'force-dynamic'`
     and a pino child logger.
   - Add `HEALTHCHECK` to the compose files (`wget -qO- http://localhost:3000/api/health`, every
     30 s), so Portainer shows unhealthy containers. Check that `wget` exists in the runtime image,
     or use a `node -e` fetch.
   - Files: `src/app/api/health/route.ts`, `docker-compose.portainer.yml`, `docker-compose.yml`,
     `docker-compose.full.yml`
3. **Uptime monitors (ops)**, all alerting to email + push, 3-minute interval, alert after 2
   failures:
   - SaaS `/` (keyword check on a stable string).
   - SaaS `/api/health`.
   - Dev stack `/api/health`.
   - Home instance `/api/health` (decision 2026-12-07). It is reachable through its public
     hostname, so this needs the health route from step 2 deployed there.
   - Heartbeats "home nightly backup" and "home weekly prune" (`backups.md` Phase 0).
   - Heartbeats "nightly backup" (expected every 24 h, 2 h grace) and "weekly orphans" (7 days,
     1 day grace), whose URLs go to `backups.md`.
   - If Cloudflare Bot Fight Mode or WAF is on, add a skip rule for the health path, or the
     monitor sees challenges as downtime.
   - Files: none
4. **Sentry SDK, server side**:
   - Run `pnpm add @sentry/nextjs`.
   - Add `src/instrumentation.ts`: `register()` calls `Sentry.init` only if `process.env.SENTRY_DSN`
     is set, with `environment` from `SENTRY_ENVIRONMENT`, `release` from `NEXT_PUBLIC_COMMIT_SHA`,
     the shared scrubbers, `sendDefaultPii: false` and `tracesSampleRate: 0`. Export
     `onRequestError = Sentry.captureRequestError`.
   - Put the scrubbers in `src/utils/monitoring/scrub.ts` (pure functions, used by both sides).
   - Do **not** wrap `next.config.ts` with `withSentryConfig` in this step. It only matters for
     source maps (step 8).
   - Files: `package.json`, `pnpm-lock.yaml`, `src/instrumentation.ts`,
     `src/utils/monitoring/scrub.ts`
5. **Forward pino errors**:
   - In `src/utils/logger.ts`, add a `hooks.logMethod` that, for level ≥ 50 and only when Sentry is
     initialised, calls `Sentry.captureException(err)` when the first argument has an `err` or is
     an `Error`, and `captureMessage(msg, 'error')` otherwise. It attaches only the whitelisted
     keys as tags/extra.
   - Use Sentry's own pino integration instead if the installed SDK version ships one with the
     same whitelisting.
   - Keep the stdout logging unchanged.
   - Files: `src/utils/logger.ts`
6. **Sentry SDK, client side**:
   - Add `src/app/sentry-init.tsx` (`'use client'`), which calls `Sentry.init` once from props
     `{ dsn, environment, release }` with `tunnel: '/api/monitoring'`, the shared scrubbers, no
     replay and no tracing.
   - Render it in `src/app/layout.tsx` only when the server reads a `SENTRY_DSN` at runtime. Read
     it through `getFeatures()`-style runtime access (`connection()`), never `NEXT_PUBLIC_*`.
   - Call `Sentry.captureException(error)` in a `useEffect` in `global-error.tsx` and `error.tsx`.
   - Add `src/app/api/monitoring/route.ts` (the tunnel) per "Access and security".
   - Add `SENTRY_DSN` and `SENTRY_ENVIRONMENT`, empty by default, to the compose files and
     `mise.toml.example`.
   - Files: `src/app/sentry-init.tsx`, `src/app/layout.tsx`, `src/app/global-error.tsx`,
     `src/app/error.tsx`, `src/app/api/monitoring/route.ts`, compose files, `mise.toml.example`
7. **Alert rules (ops, in Sentry)**:
   - "A new issue is created" sends an email.
   - "Issue seen more than 20 times in 5 min" sends an email. Tune the number after a week.
   - "Issue changes state from resolved to unresolved" sends an email.
   - Then set `SENTRY_DSN` on the dev stack, redeploy, and run "How to verify". Then the SaaS
     stack.
   - Files: none
8. **Optional: readable stack traces**:
   - Wrap `next.config.ts` with `withSentryConfig` (source-map upload only,
     `sourcemaps.deleteSourcemapsAfterUpload: true`, no tunnelRoute or auto-instrumentation
     options).
   - Add `SENTRY_AUTH_TOKEN`, `SENTRY_ORG` and `SENTRY_PROJECT` as GitHub Actions secrets in
     `.github/workflows/ci.yml`. If the token is absent, skip the upload so forks still build.
   - Files: `next.config.ts`, `.github/workflows/ci.yml`
9. **Docs**:
   - Add `docs/architecture/Monitoring.md`: what is monitored, where the alerts go, the privacy
     rules for Sentry events, and how to turn it on or off. Link it from `docs/Le petit monde.md`
     → Architecture, and from `Logging.md`.
   - Add the env vars to `docs/architecture/Build and deploy.md`.
   - Add Sentry (EU) and Better Stack (no personal data; it only sees URLs) to the sub-processor
     list in `saas-polish.md` legal (#10). Edit only that bullet.
   - Files: `docs/architecture/Monitoring.md`, `docs/Le petit monde.md`,
     `docs/architecture/Logging.md`, `docs/architecture/Build and deploy.md`,
     `.claude/plans/saas-polish.md`

## Translations
- None. Health and tunnel responses are machine JSON. The error pages keep their current copy.

## Design
No UI change.

## Risks and open questions
- **Two new public endpoints** (`/api/health`, `/api/monitoring`). Both are designed to return
  nothing sensitive, and the tunnel is pinned to one DSN and rate-limited. The reviewer should
  check the open-relay guard specifically.
- **`@sentry/nextjs` with Next 16.4 and `proxy.ts`**: confirm the installed SDK version officially
  supports Next 16 before step 4. If it doesn't, use `@sentry/node` on the server only and defer
  the client (steps 4–5 still give most of the value).
- **Client errors that happen before `sentry-init` mounts are not captured.** That is acceptable;
  `global-error.tsx` catches render crashes after hydration.
- **The free Sentry plan has no metric alerts**, so "error rate across all issues" isn't
  expressible. The per-issue spike rule plus "new issue" covers the realistic failures. The Team
  plan ($26/mo, already budgeted in `saas-pricing.md`) unlocks metric alerts later.
- **Quota**: a bug in a hot path can burn the 5K events per month in hours. Spike protection is on,
  and the per-issue alert fires long before.
- ~~Open question (4)~~: resolved 2026-12-07. Alerts go to email plus Better Stack and Sentry app
  push.

## How to verify
- `curl -i https://<dev>/api/health` returns 200 `{"status":"ok"}` with `no-store`.
  - Stop the DB (or set a wrong service key on a local run): it returns 503 `{"status":"error"}`
    within about 3 s, and the error is in the log.
  - 100 rapid requests cause at most one DB query per 15 s (check the logs).
- Stop the dev container: Better Stack alerts by email and push within about 6 min, and recovery
  notifies too.
- Skip a backup run: the heartbeat alerts after the grace period.
- Server error: temporarily throw in a dev-only route. The Sentry event has a release, `dev`
  environment, user id only, no cookie and no query string.
- Caught error: force a `contextLogger.error` (e.g. a bad bucket in dev). It shows up in Sentry with
  only whitelisted context.
- Client error: throw in a component on dev. The event arrives through `/api/monitoring` (the
  Network tab shows no request to `sentry.io`), and there is no CSP violation.
- Share page error: the URL in Sentry shows `/share/[token]`.
- **User without access / abuse**:
  - `POST /api/monitoring` with an envelope for another DSN returns 400.
  - A 2 MB body returns 413.
  - 40 requests in a minute from one IP get 429.
  - With `SENTRY_DSN` unset, `/api/monitoring` returns 404 and no Sentry script runs (self-hosted
    default).
- Fire the spike rule by hitting the test error 25 times in 5 min: the alert email arrives.
