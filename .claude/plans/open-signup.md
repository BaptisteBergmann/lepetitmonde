# Open signup, email verification and social login

Status: draft — needs design
Approved by:

Supersedes `saas-polish.md` #4 (open signup + email verification), #5 (social login)
and the `/signup` and `/auth/callback` parts of Phase A #2 (auth routing). The flag
table in `saas-polish.md` #1 stays the reference for `ENABLE_SOCIAL_LOGIN`. Companion
plan: `onboarding.md` (adds the `openSignup` flag, `INSTANCE_ADMIN_EMAILS`,
`createBaby` and the quota checks in `plan-limits.ts`).

**Launch gate (unchanged from `saas-polish.md`)**: `ENABLE_OPEN_SIGNUP` and
`ENABLE_SOCIAL_LOGIN` must not be turned on for any public stack before the full
`rls.md` rollout (B1–B12 + test matrix) and `abuse-protection.md` (supersedes
`saas-pre-launch.md` #2: rate limiting, captcha, proxy exposure, trusted client IP),
nor before `public-pages.md`'s legal pages are live (`ENABLE_LEGAL_PAGES`), since the
signup terms checkbox depends on them. The code in this plan ships with all flags off
and changes nothing for the current self-hosted family until then.

## Decisions (2026-12-07)

From Baptiste:

- Self-hosted, open signup off: only instance admins create babies; invitees only join
  (implemented in `onboarding.md`).
- SaaS, open signup on: any verified user can create their first baby.
- **Google / Apple login is SaaS only** (closes former open question 1). Self-hosted
  stays email + password. `socialLogin` is honoured only when `openSignup` is also on;
  otherwise it is treated as off and a warning is logged. So the legacy-account
  linking risk (accounts autoconfirmed on the self-hosted stack) never applies, and the
  self-hosted provider docs and the legacy account audit are dropped.
- **Default quota with open signup on and billing off = the Free limits**: 1 baby,
  1 GB storage, 2 admins, 2 circles, plus 20 invite emails per user per day (closes
  former open question 2). See Default quota.
- **Instance admins don't skip the quota** (also recorded in `onboarding.md`).
- **Terms checkbox waits for `public-pages.md`'s legal pages** (closes former open
  question 3): the checkbox and the social terms notice are rendered, required and
  recorded (`terms_accepted_at`) only when its `legalPages` flag
  (`ENABLE_LEGAL_PAGES`) is on. Open signup isn't enabled publicly before that flag.

## Goal

Let strangers create an account on the SaaS from a public `/signup` page (email +
password, or Google / Apple), with the email proven before the account can do
anything, while self-hosted installs stay invite-only with email + password. Invite
links keep working in both modes, including through Google / Apple on the SaaS.

## Out of scope

- Captcha, GoTrue rate limits, reverse-proxy exposure, trusted client IP, bans:
  `abuse-protection.md` (supersedes `saas-pre-launch.md` #2). It owns
  `src/utils/signup-limiters.ts`, the invite-email cap in `sendInvite` and
  `verifyHumanCheck`; steps 6 and 8 here call them instead of creating their own.
- Landing page CTAs, `/pricing`, `/privacy`, `/terms`: `public-pages.md` (this plan
  only links to the legal pages, behind its flag).
- Social login on self-hosted installs.
- Manual linking of an extra provider from settings (`enable_manual_linking` stays
  false).
- Billing and plan limits beyond the default quota: `saas-polish.md` #6.
- Per-request locale: `saas-polish.md` #3.
- Storage usage tracking (needed for the storage quota): `saas-polish.md` → Data and
  migrations, `saas-pre-launch.md` #10.

## Current state

- `src/app/(auth)/signup/page.tsx` only forwards to `/invite` (keeps old links alive).
- `src/app/(auth)/invite/page.tsx`: logged out → `SignupForm`
  (`src/components/signup-form.tsx`) posting to `signup()`
  (`src/utils/actions/signup.ts`); logged in → `JoinBabyCard` → `joinBabyWithInvitation`
  (`src/utils/actions/join-baby.ts`).
- `signup()` calls `auth.signUp`, then **immediately** (service role, via
  `src/utils/invitations.ts`) creates the `users` row, redeems the invitation
  (`grantInvitationAccess`, single-use conditional UPDATE), sends the welcome email,
  notifies admins and redirects to `/baby/[babyId]/onboarding`. This assumes a session
  exists, i.e. email confirmations off.
- GoTrue: `enable_confirmations = false`, `enable_signup = true`,
  `enable_manual_linking = false`, no external providers (`supabase/config.toml`, local).
  Production self-hosted GoTrue is configured by env outside this repo.
- `src/app/auth/confirm/route.ts`: **GET verifies the OTP** (`verifyOtp`) and redirects.
  Email scanners can consume single-use links; a link can log a victim into an
  attacker's account. Templates in `public/emails/*.html` link to
  `/auth/confirm?token_hash=…&type=…&next=…`; recovery uses it too
  (`reset-password.ts`).
- `src/utils/supabase/middleware.ts`: `PUBLIC_PAGES` includes `/signup` and `/invite`;
  `/auth*` and `/emails` always public; logged-in users bounced from `/login` and
  `/forgot-password`.
- `src/utils/supabase/auth.ts` `getAuthUser()` does not look at verification.
- Login is rate-limited (`src/utils/login-limiters.ts` on `src/utils/rate-limit.ts`);
  signup and invite emails are not.
- No `/auth/callback`, no OAuth for user login (the `oauth*` files are the MCP
  authorization server, unrelated).
- `users` rows are created only by `createUserProfile` in the invite signup.
- CSP (`next.config.ts`): `form-action 'self'`.
- `SUPABASE_URL` is a server env var and may be a LAN address; browsers can't reach it.

## Approach

Email verification is GoTrue's own confirmation (on for the SaaS Supabase project):
no session until the email is confirmed, which is the gate itself. The app is written to
work with confirmations on or off by branching on whether `signUp` returned a session,
not on a flag. The confirm link becomes an interstitial page whose button runs a
Server Action that calls `verifyOtp`. A pending invite is carried in the new user's
`user_metadata` (email flow, survives opening the email on another device) or in a
short-lived httpOnly cookie (OAuth flow, same browser by nature), and redeemed after
verification by one shared helper also used by the existing join flow. Social login
(SaaS only) starts from a GET route that redirects to the provider (no CSP
`form-action` change) and returns to a callback route. A database trigger creates the
`users` profile row for every new auth user.

Alternative rejected: carrying the invite through `emailRedirectTo` /
`{{ .RedirectTo }}` — it is absolute, `safeRedirectPath` rejects it, and nested query
strings fight the exact redirect allowlist.

## Default quota (billing off, open signup on)

"No limits" is only safe for invite-only installs. With open signup on and billing off,
the Free limits apply (decided 2026-12-07), to everyone including instance admins.
With billing on, `saas-polish.md` #6 replaces these with the owner's plan. The values
live in `src/utils/plan-limits.ts` (`onboarding.md` step 3).

| Kind | Value | Where enforced |
|---|---|---|
| Babies owned | 1 | `checkLimit(owner, 'baby')` in `createBaby` (`onboarding.md` step 4) |
| Admins (editor seats) | 2 per owner | `checkSeatLimit` in `seats.ts`, at invite creation, redemption and promotion (`onboarding.md` steps 3, 5) |
| Circles | 2 per owner | `insertCircle` in `circles.ts` (`onboarding.md` step 3) |
| Storage | 1 GB per owner | `/api/upload` once usage tracking exists. Until then: the existing per-request caps, and open signup is not enabled publicly |
| Invite emails | 20 per user per day | the cap in `sendInvite` owned by `abuse-protection.md`, **always on** (also closes the spam relay on self-hosted) |

## Data and migrations

One migration, `supabase/migrations/<ts>_users_profile_trigger.sql`:

- `users.terms_accepted_at timestamptz` (nullable; legacy users stay null).
- `public.handle_new_auth_user()` `SECURITY DEFINER`, `SET search_path = ''`, `AFTER
  INSERT ON auth.users FOR EACH ROW`: inserts `public.users (id, first_name,
  last_name, terms_accepted_at)` `ON CONFLICT (id) DO NOTHING`. Names from
  `raw_user_meta_data->>'full_name'` (else `->>'name'`, Google), split on the first
  space like `signup.ts`, each clamped with `left(…, 100)`. `terms_accepted_at =
  now()` when `raw_user_meta_data->>'terms_accepted' = 'true'` (only set by the app
  when `legalPages` is on).
  `REVOKE ALL ON FUNCTION … FROM PUBLIC, anon, authenticated`.
- No new table: pending invites live in `auth.users.raw_user_meta_data.pending_invite`
  (cleared after use) and in a cookie for OAuth.
- Regenerate `src/utils/supabase/database.types.ts`.

Config (not migrations):
- SaaS Supabase project: email confirmations **on**, signups on, Google + Apple
  providers, redirect allowlist with the **exact** URL `${SITE_URL}/auth/callback`
  plus `${SITE_URL}/auth/confirm` (no `**`), manual linking off. Same "exact hosts
  only" rule as `oauth-redirect-allowlist.md` (that plan covers the MCP OAuth server's
  client redirects, a different list).
- Self-hosted docs: how to turn email confirmations on
  (`GOTRUE_MAILER_AUTOCONFIRM=false`) for installs that want it. No provider setup:
  social login is SaaS only.
- Local `supabase/config.toml`: providers wired to `env(...)` secrets, still disabled
  by default (for SaaS development).

## Access and security

- **`/signup` (no token)**: public only when `openSignup`; otherwise forwards to
  `/invite` as today. Logged-in users are redirected to `/` by the page (the proxy can't
  call `getFeatures()`). `/signup?token=` always forwards to `/invite`.
- **`signUpWithEmail` action**: rate-limited per IP and per email
  (`src/utils/signup-limiters.ts` from `abuse-protection.md`); always answers "check
  your inbox" (GoTrue returns an obfuscated user for an existing email); writes nothing
  with the returned user id (it may be fake). `emailRedirectTo` built from `SITE_URL`,
  never the request origin. Terms checkbox required only when `legalPages` is on.
- **`/auth/confirm` page + `confirmEmailLink` action**: GET renders only (no
  verification). The action is a Server Action (Origin check), accepts only known OTP
  types, `next` through `safeRedirectPath`. Page sends `Referrer-Policy: no-referrer`
  and `noindex` (token in URL).
- **Pending invite redemption**: token read from the **verified** user's metadata or
  the cookie, then `findValidInvitation` (service role) + `grantInvitationAccess`.
  Metadata is user-writable, but redeeming any valid token is exactly what a logged-in
  user can already do on `/invite`, so no new power.
- **`/auth/social` GET route**: 404 unless `socialLogin` **and** `openSignup` are on;
  provider must be `google | apple`; invite token is validated before it goes in the
  cookie; `next` through `safeRedirectPath`. Cookie `lpm_social`: httpOnly, Secure in
  prod, SameSite=Lax, path `/auth/callback`, 10 min.
- **`/auth/callback` route**: 404 under the same condition; `exchangeCodeForSession`
  (PKCE), then the account-linking guard (step 1 findings), invite redemption, and
  redirects built with `toSiteUrl(next, SITE_URL)`. Since social login only runs with
  open signup on, a new Google/Apple user is a normal new SaaS user: no deletion path
  and no service-role use here. Lives under `/auth` (public by prefix) and is not a
  page, which is allowed.
- **Verified gate, defense in depth**: `getAuthUser()` and the proxy treat a user with
  no `email_confirmed_at` as logged out; `createApiToken` and the MCP OAuth consent
  refuse them. Token resolvers (`src/utils/api-token.ts`, `mcp-auth.ts`) are not
  changed: an unverified user can't get a session, so can't mint a token. On
  self-hosted with autoconfirm, `email_confirmed_at` is always set, so nothing changes.
- **Account linking**: GoTrue auto-links a Google/Apple identity to an existing account
  with the same verified email. The SaaS project starts empty with confirmations on, so
  every email account there was really verified; the remaining case is an
  **unconfirmed** email signup squatting someone's address, which step 1 checks and the
  callback guard handles.
- **No exposure changes**: only `/auth/v1/authorize` and `/auth/v1/callback` need to be
  publicly reachable on the SaaS GoTrue (`abuse-protection.md` owns the proxy rules).

## Steps

1. **Spike, nothing merged** — on the local stack with confirmations on and Google
   configured, record in this plan what GoTrue does for: (a) an unconfirmed email
   signup + Google with the same email; (b) Google first, then email signup with the
   same email; (c) what `signInWithOAuth` returns as URL when `SUPABASE_URL` is
   internal. The callback guard (step 9) and the public URL handling are written from
   these findings. — files: this plan
2. **Flag** — add `socialLogin` (`ENABLE_SOCIAL_LOGIN === 'true' && openSignup`, with a
   logged warning when set without open signup) to `Features` (`openSignup` comes from
   `onboarding.md` step 1; add it here if that plan hasn't landed). If step 1(c) shows
   it's needed, add `SUPABASE_PUBLIC_URL`. Document in `.env.local.example` (marked
   SaaS only), add by name to `docker-compose.portainer.yml`. — files:
   `src/utils/features.ts`, `.env.local.example`, `docker-compose.portainer.yml`
3. **Profile trigger migration** — see Data and migrations; regenerate types; make
   `createUserProfile` an upsert of the names (it now runs after the trigger) or drop
   its call in `signup.ts`. — files: migration, `database.types.ts`,
   `src/utils/invitations.ts`, `src/utils/actions/signup.ts`
4. **Shared redemption helper** — `redeemInvitationForUser({ invitation, userId,
   firstName, isNewAccount })`: `grantInvitationAccess`, welcome email for new
   accounts, notify admins, returns the onboarding path (with `joinedAsViewer`).
   Refactor `signup.ts` and `join-baby.ts` onto it with no behavior change. Not a
   `'use server'` module. — files: `src/utils/invitation-redeem.ts`,
   `src/utils/actions/signup.ts`, `src/utils/actions/join-baby.ts`
5. **Confirm interstitial** — replace `route.ts` with `page.tsx` (validates params,
   renders a short explanation and one button) and a `confirmEmailLink` action:
   `verifyOtp`; on `signup`/`email`/`invite` type, redeem `user_metadata.pending_invite`
   if present (then clear it with `auth.admin.updateUserById`) and go to the invitee
   onboarding; `recovery` → `/reset-password`; `email_change` → `/settings`; otherwise
   safe `next`. Failure → `/login?message=invalidOrExpiredLink`. Templates unchanged
   (same URL). — files: `src/app/auth/confirm/page.tsx` (delete `route.ts`),
   `src/utils/actions/confirm.ts`
6. **Invite signup without a session** — `signup()` passes `pending_invite` (and
   `terms_accepted` when `legalPages` is on) in `options.data`; if `signUp` returns a
   session (confirmations off) redeem right away as today; if not, redirect to
   `/signup/check-email`. Check-email page with a rate-limited "resend"
   (`auth.resend({ type: 'signup' })`, limiter from `abuse-protection.md`). Login maps
   `email_not_confirmed` to a message with a resend link. — files:
   `src/utils/actions/signup.ts`, `src/app/(auth)/signup/check-email/page.tsx`,
   `src/utils/actions/login.ts`, `src/components/login-form.tsx`
7. **Verified gate** — see Access and security. — files: `src/utils/supabase/auth.ts`,
   `src/utils/supabase/middleware.ts`, `src/utils/actions/api_tokens.ts`,
   `src/utils/actions/oauth.ts`
8. **Public signup form** — `/signup`: no token + `openSignup` → form (full name,
   email, password with the rules of `password-policy.ts`, and, when `legalPages` is
   on, a required terms + privacy checkbox linking `/terms` and `/privacy`); action
   `signUpWithEmail` with the `abuse-protection.md` limiter and human check, generic
   answer, friendly errors from Supabase error codes; "Create an account" link on the
   login form when `openSignup`. Verified users land on `/`, which sends them to
   `/onboarding` (`onboarding.md` step 9). — files: `src/app/(auth)/signup/page.tsx`,
   `src/components/public-signup-form.tsx`, `src/utils/actions/signup.ts`,
   `src/app/(auth)/login/page.tsx`
9. **Social login (SaaS only)** — `/auth/social` route and `/auth/callback` route
   (Access and security); "Continue with Google / Apple" buttons on login, public
   signup and the invite page when `socialLogin`, with the terms notice under them when
   `legalPages` is on (callback then sets `terms_accepted_at` for new users); invite
   token carried through the cookie and redeemed with the step 4 helper;
   account-linking guard from step 1 (expected shape: if the user has an `email`
   identity that was never verified and a provider identity was just attached, sign
   out, log, and tell them to log in with their password or reset it). New user with no
   babies → `/` → `/onboarding`. — files: `src/app/auth/social/route.ts`,
   `src/app/auth/callback/route.ts`, `src/components/social-login-buttons.tsx`,
   `src/components/login-form.tsx`, `src/components/signup-form.tsx`,
   `src/components/public-signup-form.tsx`
10. **Config and docs** — local `config.toml` providers via `env()`; checklist for the
    SaaS project settings; self-hosted note on confirmations (no providers); manual SQL
    to purge accounts never confirmed after 7 days (stops email squatting); rewrite
    "Getting an account: invitations only" in `docs/architecture/Authentication.md`;
    new `docs/features/Signup and login.md` linked from the docs hub; README env list.
    — files: listed

Each step is one Conventional Commit plus the `CHANGELOG.md` follow-up. Steps 2–7 are
safe to deploy to the current self-hosted stack (confirmations off, flags off): the
only visible change is the confirm interstitial.

## Translations

New keys in `messages/en.json` and `messages/fr.json`:
- `auth.signup.{title,description,name,email,password,acceptTerms,terms,privacy,submit,alreadyHaveAccount}`
- `auth.checkEmail.{title,body,resend,resent,wrongEmail}`
- `auth.confirm.{title,descriptionSignup,descriptionRecovery,descriptionEmailChange,descriptionMagicLink,button}`
- `auth.social.{continueWithGoogle,continueWithApple,or,termsNotice,linkBlocked,cancelled}`
- `auth.{emailNotConfirmed,tooManySignupAttempts,weakPassword}`
- `auth.login.createAccount`
- `serverErrors.inviteEmailLimit` (if `abuse-protection.md` hasn't added it)

## Design

To be completed by the designer subagent.

Screens: public `/signup` form (with and without the terms checkbox),
`/signup/check-email`, `/auth/confirm` interstitial, Google / Apple buttons (login,
signup, invite; SaaS only) following each provider's branding rules, login "email not
confirmed" state.

## Risks and open questions

- **Blocked by** the full RLS rollout, `abuse-protection.md` and `public-pages.md`'s
  legal pages (see Launch gate).
- **GoTrue linking behavior** for unconfirmed accounts is not verified yet: step 1
  must run before step 9 is written.
- **Apple** only sends the name on the first sign-in and may hide the email (private
  relay). Profiles can have no first name; the invitee onboarding and the wizard still
  work, the header falls back to "Hello."
- **Email squatting**: a stranger can sign up with someone else's email and never
  confirm, blocking that email until the account is purged (step 10 SQL).
- **Interstitial vs login CSRF**: it stops scanners and silent GET logins, but a user
  who clicks the button on an attacker's link still lands in the attacker's account.
  The home page greeting shows whose account it is.
- **Storage quota** (1 GB) can't be enforced until usage tracking exists; open signup
  stays off publicly until then.

No open questions left; all closed in Decisions (2026-12-07).

## How to verify

1. Flags off, confirmations off (current self-hosted): invite signup, join while logged
   in, login, password reset and email change all work as before; the confirm link now
   shows the interstitial first and its button completes the action. No Google / Apple
   buttons anywhere, even with `ENABLE_SOCIAL_LOGIN=true` set alone; `/auth/social`
   and `/auth/callback` return 404.
2. Fetching a confirm link with `curl` (like a scanner) does not consume it: the button
   still works afterwards.
3. Confirmations on: invite signup shows "check your email"; no `baby_access` row and no
   admin notification until the link is confirmed; confirming on another browser joins
   the baby and lands on the invitee onboarding; the invitation is used once.
4. `ENABLE_OPEN_SIGNUP=true`: `/signup` shows the form; a new email gets the
   confirmation; an existing email gets the same "check your inbox" answer; after
   confirming, `/` leads to `/onboarding`. With the flag off, `/signup` goes to
   `/invite`. With `ENABLE_LEGAL_PAGES` off there is no terms checkbox and
   `terms_accepted_at` stays null; with it on, the checkbox is required and recorded.
5. Unconfirmed user: login says "email not confirmed"; no page and no Server Action
   works; `createApiToken` refuses.
6. Rate limits: repeated signups from one IP or for one email get "too many attempts";
   the 21st invite email of the day is refused.
7. Default quota (open signup on, billing off): second baby, third editor seat and
   third circle are refused, for an instance admin too.
8. Social, SaaS flags on: a new Google user gets a `users` row (with
   `terms_accepted_at` when `legalPages` is on), lands on `/onboarding`; from an invite
   link they join the baby.
9. Linking cases (a)–(b) from step 1 behave as the guard specifies. "User without
   access" case: a stranger who pre-registered a victim's email without confirming it
   can never end up with the victim's Google identity on their account.
10. `pnpm typecheck` and `pnpm lint` pass.
