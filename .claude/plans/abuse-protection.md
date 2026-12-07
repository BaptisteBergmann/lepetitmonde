# Abuse protection (rate limits, human check, bans, network trust)

Status: draft — needs design
Approved by:

Supersedes `saas-pre-launch.md` P0 #2 "Rate limiting & abuse prevention" (every
checkbox there is mapped below) and the matching row of the Scope table in
`saas-polish.md`. Coordinated with `open-signup.md`: that plan keeps the public signup
form, the `/auth/confirm` interstitial and the **verified-email gate** (its step 7);
this plan owns the limiter modules, the human check, the invite-email cap, bans and the
network/GoTrue configuration it relies on. `open-signup.md`'s steps 6 and 8 call the
helpers built here.


## Decisions (2026-12-07, Baptiste)

- Cloudflare Turnstile on the public signup form from day one, plus the honeypot. Logins never see it.
- Limit numbers: defaults kept, tune after launch.
- Kong/GoTrue exposure, checked 2026-12-07: the app reaches Kong at the LAN address (`SUPABASE_URL=http://192.168.2.177:8000`), there is no browser Supabase client (realtime goes through `realtime-relay.ts`), and `/auth/v1/health` on the public app domain returns 404. So Kong looks LAN-only; the spike step still confirms no other tunnel hostname routes to port 8000.

## Goal
Before strangers can sign up, make the SaaS hard to abuse: bots can't mass-create
accounts or send email through us, one user can't flood uploads, pushes or emails, a bad
actor can be banned everywhere at once (sessions, GoTrue, API and OAuth tokens), and
per-IP limits key on the real visitor instead of the app container or a forged header.
Self-hosted families see no change except stricter limits they won't reach.

## Out of scope
- Verified email before any write: `open-signup.md` step 7 (`getAuthUser`, proxy,
  `createApiToken`, OAuth consent). This plan only checks that bans and that gate
  together cover the token resolvers.
- Plan quotas (babies, storage, admins): `billing.md`; default quota with billing off:
  `open-signup.md` "Default quota".
- RLS (`rls.md`, someone else). Until it lands, any authenticated user can bypass
  app-level limits through PostgREST; that is the existing launch gate.
- CSP nonce rework (`saas-pre-launch.md` #6); this plan only lists the Turnstile hosts
  it needs.
- Content moderation tools, reporting illegal content, automated abuse detection.
- Rate limits on public token pages (`/share/...`) and the MCP/OAuth endpoints: those
  already have limiters (`mcp-limiters.ts`, `oauth-limiters.ts`).
- A shared limiter store (Redis). One container per stack; in-memory is enough.

## Current state
- **Limiter**: `src/utils/rate-limit.ts` `createRateLimiter({ windowMs, max })`,
  in-memory, per container, reset on restart. Used by `login-limiters.ts` (login and
  settings password change: 5 per email+IP, 20 per email, 30 per IP per 15 min),
  `reset-password.ts` (reset request: 3 per email, 10 per IP per hour; already done),
  `report-limiters.ts`, `oauth-limiters.ts`, `mcp-limiters.ts`, export (`data_exports`
  table).
- **Not limited**: invite signup `signup()` (`src/utils/actions/signup.ts`, token-gated
  but unthrottled), invite emails (`sendInvite` in `src/utils/actions/invite.ts`: an
  admin can mail any address, a spam relay), broadcast email
  (`src/utils/actions/broadcast_email.ts`), test push (`sendNotification` in
  `src/utils/actions/notifications.ts`), the push fan-out `notifyUsers`
  (`src/utils/actions/notify.ts`, called from 14 places: posts, stories, comments,
  reactions, events, anecdotes, recaps...), uploads (`src/app/api/upload/route.ts`:
  per-request size caps only), bug reports (`bug_reports.ts`: size cap only).
- **Client IP**: `src/utils/client-ip.ts` trusts only `cf-connecting-ip`. Its comment
  and `login-limiters.ts` note that per-IP keys are forgeable while port 3000 is
  published ("L9 port bind").
- **Port**: `docker-compose.portainer.yml`, `docker-compose.yml` and
  `docker-compose.full.yml` publish `3000:3000`; `docker-compose.cloudflared.yml` runs
  the tunnel as a separate stack (its ingress target lives in the Cloudflare dashboard,
  not in the repo).
- **GoTrue**: self-hosted, configured outside this repo (Portainer stack on the docker
  host). Every server-side auth call (`signInWithPassword`, `signUp`,
  `resetPasswordForEmail`, token refresh in the proxy) comes from the app container's
  IP, so GoTrue's per-IP limits (sign-in/sign-up, token refresh, verify, OTP) are one
  bucket for all users, and its email limit is global per hour. Captcha is off. Whether
  prod has `GOTRUE_DISABLE_SIGNUP` and which Kong paths are public is not documented.
- **Bans**: none. `src/utils/api-token.ts` `resolveApiToken` and
  `src/utils/oauth/tokens.ts` `resolveOAuthAccessToken` look up tokens with the service
  role and never ask GoTrue, so a GoTrue ban alone would not stop API/MCP access.
- `src/utils/supabase/auth.ts` `getAuthUser()` caches the verified user 5 s; the proxy
  calls `getUser()` on every page request.
- `INSTANCE_ADMIN_EMAILS` / `isInstanceAdmin` are planned in `onboarding.md` step 1, not
  built.
- CLAUDE.md drift: actions live in `src/utils/actions/`; no `@/utils/supabase/client`.

## Approach
Fix trust first, then add limits. (1) The app is reachable only through the Cloudflare
Tunnel, so `cf-connecting-ip` is the real client IP and per-IP limits mean something.
(2) The app forwards that IP to GoTrue in the same header and GoTrue keys its per-IP
limits on it (`GOTRUE_RATE_LIMIT_HEADER`), so one abuser no longer blocks signup or
reset for everyone; GoTrue itself stays private (only the OAuth paths public), which is
also what makes the app-side human check sufficient. (3) Every user-triggered side
effect that costs money or reaches other people (email, push, storage) gets an
in-memory limiter at its single chokepoint. (4) Signup gets a honeypot always and
Cloudflare Turnstile when its keys are set, verified in the Server Action. (5) A ban is
one helper that bans in GoTrue, ends sessions, revokes API/OAuth tokens and push, and
records the ban in a service-role table that the token resolvers check.

Alternatives not chosen: GoTrue's built-in captcha (it also gates password login and
token flows, so every family login would need a challenge, and the app would have to
forward tokens on every auth call); raising GoTrue limits to "unlimited" and relying
only on app limits (direct GoTrue access would then be unprotected if a proxy rule
slips).

## Limits (constants next to each limiter)

| What | Key | Limit | Where |
|---|---|---|---|
| Signup (invite and public) | IP | 5 / hour | `signup-limiters.ts`, called by `signup()` and `open-signup.md`'s `signUpWithEmail` |
| Signup | email | 3 / hour | same |
| Signup | global | 200 / hour (alert in logs at 50%) | same |
| Resend confirmation | email / IP | 3 / hour / 10 per hour | same, used by `open-signup.md` step 6 |
| Password reset | email / IP | 3 / hour / 10 per hour | existing, unchanged |
| Login | existing | existing | unchanged |
| Invite emails | user | 20 / day | `sendInvite`, always on |
| Broadcast email | baby | 3 / day | `sendBroadcast` |
| Test push | user | 5 / 10 min | `sendNotification` |
| Push fan-out | acting user | 60 / hour | inside `notifyUsers`: over the limit, the content is saved and the push is skipped with a warning log |
| Uploads | user | 300 requests / hour and 5 GB / day | `/api/upload` before reading the body; 429 |
| Bug reports | user | 10 / hour | `submitBugReport` |
| Account deletion request | user | 3 / day | `account-deletion.md` |

Numbers are starting points for a ~20-family app growing to a few thousand users; the
open question covers whether to tune them before launch.

## Data and migrations
One migration `<ts>_account_bans.sql` (pattern of `20261206150000_data_exports.sql`):
- `account_bans`: `user_id uuid PK REFERENCES public.users ON DELETE CASCADE`, `reason
  text NOT NULL CHECK (length(reason) <= 500)`, `banned_at timestamptz NOT NULL DEFAULT
  now()`, `banned_by uuid REFERENCES public.users ON DELETE SET NULL`. RLS on, no
  policy, `REVOKE ALL ... FROM anon, authenticated`, `GRANT ALL ... TO service_role`.
  A table, not a `users` column, because `users` has `GRANT ALL` for `authenticated`
  without RLS until `rls.md` lands.
- If the spike (step 1) shows GoTrue does not end sessions on ban and the admin API
  can't do it for another user: function `public.end_user_sessions(p_user uuid)`
  `SECURITY DEFINER`, `SET search_path = ''`, `DELETE FROM auth.sessions WHERE user_id =
  p_user` (refresh tokens cascade), `REVOKE ALL ON FUNCTION ... FROM PUBLIC, anon,
  authenticated`, `GRANT EXECUTE ... TO service_role`. Only if the migration role can
  write `auth.sessions` on the self-hosted stack.
- Regenerate `src/utils/supabase/database.types.ts`.

Config (not migrations, documented in step 8):
- App container: no published port; reachable on a Docker network shared with
  `cloudflared`.
- GoTrue: `GOTRUE_RATE_LIMIT_HEADER=CF-Connecting-IP`; `GOTRUE_RATE_LIMIT_EMAIL_SENT`
  raised to match Resend SMTP (e.g. 500/hour) with custom SMTP; `GOTRUE_SECURITY_
  CAPTCHA_ENABLED=false`; `GOTRUE_DISABLE_SIGNUP=false` only where the app's signup
  needs it (it calls `auth.signUp`), and then GoTrue must not be public.
- Reverse proxy / tunnel for Kong: public only `/auth/v1/authorize`,
  `/auth/v1/callback` (social login, `open-signup.md`) and whatever `/auth/v1/verify`
  the email templates need (none today: links go to the app's `/auth/confirm`). Never
  `/rest/v1`, `/auth/v1/signup`, `/auth/v1/recover`, `/auth/v1/otp`, `/auth/v1/token`,
  `/storage/v1`, `/realtime`.
- New app env: `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` (both unset = honeypot
  only).

## Access and security
- **Client IP trust**: after step 2, `getClientIp` is a security input. It stays
  `cf-connecting-ip` only. No `x-forwarded-for` fallback. A missing header (request not
  from the tunnel, e.g. a health check from the Docker network) keys as `'unknown'`, a
  single shared bucket, same as today.
- **GoTrue IP forwarding**: `src/utils/supabase/server.ts` and `middleware.ts` pass
  `global.headers['CF-Connecting-IP']` = the request's client IP when present (never a
  placeholder). The admin client is unchanged (admin calls aren't per-IP limited).
  Only safe because GoTrue/Kong is not reachable from the internet except through
  Cloudflare, which overwrites that header with the real IP on public requests, and the
  LAN is trusted.
- **Human check** (`src/utils/human-check.ts`, server-only):
  `verifyHumanCheck(formData, ip)`: rejects when the honeypot field (`website`, hidden
  with CSS and `aria-hidden`, `tabIndex=-1`, `autocomplete="off"`) is non-empty; when
  `TURNSTILE_SECRET_KEY` is set, POSTs the `cf-turnstile-response` token to
  `https://challenges.cloudflare.com/turnstile/v0/siteverify` with `remoteip`, 5 s
  timeout, requires `success` and the expected hostname from `SITE_URL`; on Cloudflare
  outage fail **closed** for public signup, **open** for invite signup (the invite token
  already gates it). Failures answer the same generic message as success where the flow
  already does (no oracle). The site key reaches the client as a prop from a server
  component (never `NEXT_PUBLIC_*`). Used on: invite signup, public signup
  (`open-signup.md` step 8), forgot password (honeypot only).
- **CSP**: when Turnstile is on, `script-src` and `frame-src` need
  `https://challenges.cloudflare.com` (exact host) on the signup pages; coordinate with
  `saas-pre-launch.md` #6.
- **Limiters**: keyed by the session user id from `getUser()` (never a client value) or
  by the trusted IP; blocked calls log the limiter name and user id, never email or IP.
  Over-limit answers: Server Actions throw `actionError('tooManyRequests')`, routes
  return 429 with a translated message; signup and resend keep the generic "check your
  inbox" answer.
- **Ban** (`src/utils/account-access.ts`, server-only, service role):
  - `disableAccess(userId, { ban: boolean, reason?, bannedBy? })` is the shared
    primitive (also used by `account-deletion.md` without `ban`): end all GoTrue
    sessions (per spike: ban side effect, admin API, or `end_user_sessions`); revoke
    `api_tokens` (`revoked_at`) and OAuth grants and their tokens; delete
    `push_subscriptions`. With `ban`: `auth.admin.updateUserById(userId, {
    ban_duration: '876000h' })` and insert `account_bans`. `baby_access` is kept so an
    unban restores the account as it was.
  - `unban(userId)`: `ban_duration: 'none'`, delete the `account_bans` row. Tokens stay
    revoked.
  - **Token resolvers**: `resolveApiToken` and `resolveOAuthAccessToken` reject a
    `user_id` present in `account_bans` (one PK lookup, cached 30 s with the existing
    `createTtlCache`), on top of the revocation above, so a token created between the
    revoke and the ban (race) still fails. OAuth refresh-token grant
    (`/api/oauth/token`) checks the same.
  - Sessions: GoTrue refuses password login and refresh for banned users. The 5 s
    `getAuthUser` cache and, if sessions can't be deleted, the access-token lifetime
    bound how long an open tab keeps working; the spike measures it.
- **Instance admin page** `/settings/moderation`: `getUser()` + `isInstanceAdmin(user)`
  (from `onboarding.md` step 1; build it here if not landed), otherwise `notFound()`.
  Find a user by exact email (service role `auth.admin` lookup), show id, created date,
  baby count, ban status; Ban (reason required) / Unban. Server Actions re-check
  `isInstanceAdmin` and refuse to ban an instance admin or yourself. Logs carry user
  ids and the admin id, never the reason text.
- **Verified email**: `open-signup.md` step 7 makes unverified users unable to get a
  session, so they can't mint tokens; with bans checked in the resolvers, every path
  that bypasses GoTrue is covered.
- **Service-role use**: ban helpers, resolvers (already service role), moderation page.
  Needed because `account_bans` is service-role only and GoTrue bans are an admin call.

## Steps
Each step is one Conventional Commit plus the `CHANGELOG.md` follow-up, and leaves the
app working.

1. **Spike, nothing merged** — on the local stack, record in this plan: (a) does
   `ban_duration` end existing sessions; does `getUser()` with a banned user's live
   access token fail, and after how long; (b) can the migration role delete from
   `auth.sessions` on the self-hosted image; (c) with `GOTRUE_RATE_LIMIT_HEADER` set,
   which IP GoTrue uses when the header is missing (must not be "no limit"); (d) prod:
   current `GOTRUE_DISABLE_SIGNUP`, `MAILER_AUTOCONFIRM`, rate-limit env, which Kong
   paths are reachable from the internet (`curl` `/auth/v1/signup`, `/rest/v1/` with
   the publishable key from outside), and the tunnel ingress target for the app. —
   files: this plan
2. **Unpublish port 3000 (ops + compose)** — replace `ports: "3000:3000"` with an
   external Docker network shared with `cloudflared` (tunnel ingress →
   `http://<container_name>:3000`; dev and prod stacks keep different container names);
   `docker-compose.yml` (local dev) keeps the port. Update the comments in
   `client-ip.ts`, `login-limiters.ts`, `reset-password.ts` (the "L9 port bind" caveat
   goes away). Rollout: change the tunnel ingress first, then redeploy the stack;
   verify `curl http://192.168.2.177:3000` fails and the site still loads. — files:
   `docker-compose.portainer.yml`, `docker-compose.full.yml`,
   `docker-compose.cloudflared.yml`, `src/utils/client-ip.ts`,
   `src/utils/login-limiters.ts`, `src/utils/actions/reset-password.ts`
3. **GoTrue per-IP keying** — forward `CF-Connecting-IP` from the server and proxy
   Supabase clients; document the GoTrue env (`GOTRUE_RATE_LIMIT_HEADER`, email rate,
   SMTP) and the Kong exposure rules; apply on the dev stack, then prod, after step 2.
   — files: `src/utils/supabase/server.ts`, `src/utils/supabase/middleware.ts`,
   `docs/guides/Deploying.md`
4. **Signup and email limiters** — `src/utils/signup-limiters.ts` (signup and resend,
   table above); wire into `signup()`; invite email cap in `sendInvite`; broadcast cap
   in `sendBroadcast`; new `serverErrors.tooManyRequests` /
   `serverErrors.inviteEmailLimit`. Point `open-signup.md` steps 6 and 8 at these
   helpers (its invite-email limiter is this one). — files:
   `src/utils/signup-limiters.ts`, `src/utils/actions/signup.ts`,
   `src/utils/actions/invite.ts`, `src/utils/actions/broadcast_email.ts`, messages
5. **Action limits** — `src/utils/action-limiters.ts` (upload count and bytes, test
   push, push fan-out, bug reports); wire into `/api/upload` (before reading the body;
   count bytes actually read via `limitStream`), `sendNotification`, `notifyUsers`
   (over the limit: still write the in-app `notifications` rows, skip only Web Push),
   `submitBugReport`;
   upload clients show the 429 text. — files: `src/utils/action-limiters.ts`,
   `src/app/api/upload/route.ts`, `src/utils/actions/notifications.ts`,
   `src/utils/actions/notify.ts`, `src/utils/actions/bug_reports.ts`, upload client(s)
6. **Bans and `disableAccess`** — migration (and `end_user_sessions` if the spike needs
   it); `src/utils/account-access.ts`; resolver checks in `api-token.ts`,
   `oauth/tokens.ts` and the OAuth refresh grant; `isInstanceAdmin` if not landed. —
   files: `supabase/migrations/<ts>_account_bans.sql`, `database.types.ts`,
   `src/utils/account-access.ts`, `src/utils/api-token.ts`, `src/utils/oauth/tokens.ts`,
   `src/app/api/oauth/token/route.ts`
7. **Human check** — `src/utils/human-check.ts`; honeypot field component; Turnstile
   widget component (loaded only when the site key prop is set); wire into the invite
   signup form and forgot password; env vars in `.env.local.example` and
   `docker-compose.portainer.yml`; CSP hosts when on. `open-signup.md` step 8 adds it to
   the public form. — files: `src/utils/human-check.ts`,
   `src/components/human-check.tsx`, `src/components/signup-form.tsx`,
   `src/utils/actions/signup.ts`, forgot-password form and action, `next.config.ts`,
   `.env.local.example`, `docker-compose.portainer.yml`
8. **Moderation page (after design)** — `/settings/moderation` and its actions. —
   files: `src/app/settings/moderation/page.tsx`, `src/utils/actions/moderation.ts`
9. **Docs and plan hygiene** — `docs/architecture/Security model.md` (trusted IP,
   limits table, bans), `docs/architecture/Build and deploy.md` and
   `docs/guides/Deploying.md` (no published port, tunnel network, GoTrue env, Kong
   exposure), `docs/architecture/Authentication.md` (bans), new
   `docs/features/Moderation.md` linked from the docs hub. Tick the superseded items in
   `saas-pre-launch.md` #2 as they ship.
10. Manual verification (below), then `## Status: implemented` and move to `done/`.

Steps 2 and 3 are the only ones that touch production infrastructure; do them on the
dev stack first. Steps 4–7 are safe to deploy to the current family stack.

## Mapping of `saas-pre-launch.md` #2

| Item there | Here |
|---|---|
| Email verification before any write | `open-signup.md` step 7 (unchanged owner) |
| Check prod `enable_signup`, don't expose `/auth/v1/signup` or `/rest/v1` | steps 1(d), 3 |
| Unpublish host port 3000 | step 2 |
| GoTrue per-IP limits shared by everyone | step 3 |
| Rate limit Server Actions (push, uploads) and invite emails | steps 4, 5 |
| Rate limit signup and password reset | step 4 (reset already done) |
| Ban mechanism rejected by token resolvers | step 6 |
| Honeypot or captcha on signup | step 7 |

## Translations
`messages/en.json` and `messages/fr.json`:
- `serverErrors.tooManyRequests`, `serverErrors.inviteEmailLimit`,
  `serverErrors.broadcastLimit`.
- `uploadApi.tooManyUploads`.
- `auth.humanCheckFailed` (only where the flow doesn't already answer generically).
- `instanceAdmin.moderation.*`: title, searchLabel, notFound, banned, bannedAt, reason,
  ban, unban, confirmBan, cannotBanSelf.

## Design
To be completed by the designer subagent.

Screens: Turnstile widget placement on the invite and public signup forms (and the
honeypot staying invisible to people and screen readers); "too many uploads" and other
429 states in the upload flows; instance admin `/settings/moderation` (search, user
summary, ban with reason, unban).

## Risks and open questions
Risks:
- **Step 2 is an outage risk**: if the tunnel ingress still points at the host port when
  the port goes away, the site is down. Change ingress first, verify, then redeploy.
- **Step 3 depends on GoTrue being private.** If any public path to Kong exists other
  than through Cloudflare, `CF-Connecting-IP` becomes forgeable for GoTrue limits. The
  spike checks it.
- In-memory limiters reset on deploy and are per container; fine for one container per
  stack, and the limits are about cost, not security boundaries.
- The push fan-out cap can drop legitimate pushes in a burst (a family uploading a
  birth album). 60 per hour per user is generous for that; logs show it.
- Turnstile sends visitor data to Cloudflare (already in the request path through the
  tunnel); the privacy policy (`public-pages.md`) must list it when enabled.
- A ban keeps the user's content and memberships; removing them is an account deletion
  (`account-deletion.md`, instance admin "purge now").

Open questions:
1. **Turnstile on the SaaS from day one**, or honeypot only until bots show up?
   Default: Turnstile on for public signup, off for self-hosted.
2. **Limit numbers**: OK with the table above (notably 5 GB/day uploads and 60 push
   fan-outs/hour per user), or tune before launch?
3. **Kong exposure today**: is the self-hosted Supabase API (Kong) published through
   the tunnel or on the LAN only? The spike answers it, but if you already know, it
   decides whether step 3 needs a proxy rule change.

## How to verify
1. From outside: `curl http://<docker-host>:3000/` fails; the site loads through the
   tunnel; a forged `cf-connecting-ip` sent to the public URL is overwritten (login
   limiter keys on the real IP: 31 failed logins from one IP are throttled, a second
   IP is not).
2. GoTrue: 40 signups from one IP are refused by the app limiter before GoTrue; with the
   app limiter disabled locally, GoTrue's per-IP limit blocks that IP while another IP
   can still sign up and reset (header keying works).
3. From outside with the publishable key: `POST /auth/v1/signup` and `GET /rest/v1/`
   are unreachable.
4. Invite signup: 6th attempt from one IP in an hour → generic answer, no account
   created; filled honeypot → generic answer, nothing created; with Turnstile keys set,
   a missing or bad token → refused; with keys unset, the form works with no widget.
5. 21st invite email of the day → `inviteEmailLimit`; 4th broadcast of the day for one
   baby → `broadcastLimit`; 6th test push in 10 minutes → `tooManyRequests`.
6. Upload loop: request 301 within an hour → 429 with the translated text; a post with
   pushes beyond 60/hour still saves, pushes stop, warning logged.
7. Ban a test user from `/settings/moderation`: their open tab fails within the bound
   measured in the spike; login is refused; their API token and OAuth token get 401 on
   `/api/mcp`; OAuth refresh fails; no push reaches their devices. Unban: login works,
   memberships intact, old tokens still revoked.
8. User without access: a non-instance-admin opening `/settings/moderation` gets 404
   and calling the ban action gets `unauthorized`; an instance admin can't ban
   themselves; via PostgREST with an authenticated JWT, `select`/`insert` on
   `account_bans` is denied.
9. Self-hosted stack with flags off: family login, uploads, pushes and invites work as
   before.
10. `pnpm typecheck` and `pnpm lint` pass.
