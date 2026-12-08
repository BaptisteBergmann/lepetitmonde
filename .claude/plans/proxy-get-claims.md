# Proxy: stop calling Supabase Auth on every navigation (#14)

Status: draft
Approved by:

## Goal
`updateSession` in the proxy calls `supabase.auth.getUser()`, which is a network round trip to GoTrue, on every matched request. That includes the RSC prefetch requests `next/link` fires for links in view. The issue proposes `getClaims()`. This plan checks whether that would actually help on this stack, sets out the security trade-off against the CLAUDE.md "getUser only" rule, and offers a smaller option that keeps the rule.

## Out of scope
- Server Components, Server Actions and route handlers. They keep `getAuthUser()` → `getUser()` (`src/utils/supabase/auth.ts`) whatever is decided here.
- Migrating self-hosted GoTrue to asymmetric JWT signing keys. That is an infra change (new key pair, JWKS exposure, PostgREST/Storage/Realtime config, every session invalidated) and deserves its own plan if wanted.
- The `/api/*` routes. The proxy matcher already excludes them (`src/proxy.ts:28`).

## Current state
- `src/proxy.ts` runs `updateSession` on every route except static assets, `api`, the manifest, `sw.js`, `offline/` and `.well-known`.
- `src/utils/supabase/middleware.ts:57-60` calls `getUser()`. The result is used to:
  1. redirect logged-out users to `/login?redirectTo=…` (77-85);
  2. bounce logged-in users away from `/login` and `/forgot-password` (87-92);
  3. **return 503 when Auth is unreachable** (`isAuthRetryableFetchError`, 68-75), so the service worker shows the offline page instead of a broken login form.
  It also refreshes the session cookie through `setAll`. In auth-js the refresh happens inside `getSession()`, which both `getUser()` and `getClaims()` call first.
- **The root layout already calls `getAuthUser()` on every page render** (`src/app/layout.tsx:78`). That is `getUser()` behind a 5 s per-token TTL cache plus React `cache()` (`auth.ts:17-27`). So a full navigation costs about 2 GoTrue calls today: proxy plus layout. The layout's call is deduped for 5 s, but the proxy's is not.
- Library: `@supabase/supabase-js` / `@supabase/auth-js` **2.110.2**, `@supabase/ssr` 0.12.0, so `getClaims()` is available. In `node_modules/.pnpm/@supabase+auth-js@2.110.2/.../GoTrueClient.js` (`getClaims`, around line 5222):
  - it verifies locally with WebCrypto **only if** the access token's header has an asymmetric `alg` (ES256/RS256) and a `kid` found in `/auth/v1/.well-known/jwks.json`. The JWKS is cached process-wide for 10 min (`GLOBAL_JWKS`, `JWKS_TTL`);
  - **if `alg` starts with `HS`, it falls back to `getUser(token)`**, which is the same network call as today.
- Signing keys on this deployment (from config; I did not query the live server):
  - `supabase/config.toml` has no `signing_keys_path` (commented out at 168-169) and `jwt_expiry = 3600`. That file only describes the local CLI stack.
  - `mise.toml`: `SERVICE_ROLE_KEY` is a legacy JWT whose header starts `eyJhbGciOiJIUz…` (`{"alg":"HS…`), so it is **HS256-signed**. `SUPABASE_PUBLISHABLE_KEY` is an `sb_publishable_…` key.
  - `docker-compose.full.yml:10-16` documents the self-hosted setup as `JWT_SECRET`-derived `ANON_KEY`/`SERVICE_ROLE_KEY`. Nothing in the repo configures `GOTRUE_JWT_KEYS`/JWKS.
  - **Conclusion: user access tokens are almost certainly HS256.** If so, `getClaims()` would do exactly what `getUser()` does today, with **zero gain**. This needs one confirmation from Baptiste (see Decisions).

## Approach
There are three options. Option B is the recommended one.

- **A: Do nothing and close #14.** Valid: the saving is one in-Docker-network round trip per request for about 20 users.
- **B (recommended): put the same 5 s per-token TTL cache `getAuthUser()` uses in front of the proxy's `getUser()`.** It still verifies with GoTrue, so revoked or banned sessions are caught within 5 s, and it complies with the CLAUDE.md rule as written. It removes the repeated calls from bursts: prefetches of every visible link, rapid back-and-forth, several tabs. It works whatever the JWT algorithm.
- **C: `getClaims()` in the proxy.** Useful only if tokens are asymmetric (they appear not to be). Even then it is a deliberate exception to the rule, with these trade-offs:
  - Revoked, signed-out-elsewhere, banned or deleted users pass the proxy until their JWT expires (up to `jwt_expiry`, 3600 s locally; the prod value is in the Supabase `.env`). **Data stays protected**, because every page, action and route still calls `getUser()`. But the user sees broken pages instead of a `/login` redirect. For example, `FeedContent` returns `null` when `getAuthUser` gives no user (`feed/page.tsx:68`), so the page is blank.
  - **Auth-outage handling regresses.** With a still-valid JWT, the proxy no longer notices GoTrue is down, so the 503 → offline-page path (middleware.ts:65-75) never fires. The layout's `getUser()` then errors and pages render as logged out.

## Data and migrations
- None.
- `database.types.ts` does not need regenerating.

## Access and security
- Option B: the proxy stays a GoTrue-verified gate. Staleness is bounded at 5 s, the same as `getAuthUser()`. Cache keys are access tokens, and the cache is bounded (`createTtlCache` LRU, `maxEntries`) against forged-token flooding, as in `auth.ts:17`. The proxy never authorises data access. It only redirects.
- Option C: the proxy becomes a signature-and-expiry check only. This is a written exception to "never trust the client / getUser required", limited to the proxy. Every Server Component, Action and route keeps `getUser()`.
- No service-role use, no new endpoint.

## Steps
### If option B
1. **`perf(auth): cache verified user in the proxy for 5 s per token`**. Files: `src/utils/supabase/middleware.ts`.
   - At module scope, add `const proxyUserCache = createTtlCache<Awaited<ReturnType<…['auth']['getUser']>>>(5_000, { maxEntries: 1000 })`, imported from `@utils/cache/ttl-cache`. Don't import from `@utils/supabase/auth`, which is `server-only` and uses `next/headers` cookies.
   - Replace lines 57-60 with: `getSession()`, which refreshes the cookie if needed (local decode, not trusted, used only as the cache key). If there is a session, use `proxyUserCache.get(session.access_token, () => supabase.auth.getUser())`; otherwise call `supabase.auth.getUser()`. This mirrors `getAuthUser` (auth.ts:22-27).
   - Don't cache retryable failures. If the result has `isAuthRetryableFetchError(error)`, skip the cache, so a brief GoTrue blip doesn't stay a 503 for 5 s. `createTtlCache` has no delete; it only evicts *rejected* loads (ttl-cache.ts:52-54), and `getUser()` resolves with `{ error }`. So make the loader throw the result when the error is retryable (`async () => { const r = await supabase.auth.getUser(); if (isAuthRetryableFetchError(r.error)) throw r; return r }`) and `.catch((r) => r)` at the call site. The entry is then evicted and the existing 503 branch still sees `userError`.
   - Update the "IMPORTANT: do not run code between…" comment: `getSession()` is the first call now and is what performs the refresh.
   - `pnpm typecheck && pnpm lint`.
2. **`docs(auth): document the proxy's cached getUser`**. Files: `docs/architecture/Authentication.md` (line 13). Add one sentence on the 5 s cache in the proxy.

### If option C (only after confirming ES256/RS256 tokens)
1. **`perf(auth): verify JWT locally in the proxy with getClaims`**. Files: `src/utils/supabase/middleware.ts`. Replace 57-60 with `const { data, error: userError } = await supabase.auth.getClaims(); const user = data?.claims ?? null`. The rest of the logic only checks that `user` is truthy and checks `userError`, so it carries over. Keep the 503 branch as it is; it still catches JWKS-fetch and refresh failures.
2. **`docs(auth): proxy uses getClaims; getUser still required elsewhere`**. Files: `docs/architecture/Authentication.md:13-15` and `docs/architecture/Security model.md:11`. Baptiste edits CLAUDE.md §3 himself to add: "Exception: the proxy (`src/utils/supabase/middleware.ts`) may use `getClaims()`; it is a routing gate, not a security boundary."
3. Record the decision in the vault's `Projects/lepetitmonde/Decisions.md` once approved.

### If option A
1. Comment on #14 with the findings above (HS256 → `getClaims` falls back to `getUser`) and close it as won't-fix.

## Translations
- None.

## Design
No UI change.

## Risks and open questions
- **The JWT algorithm is not confirmed against the live server.** I didn't call it, since this run is read-only on code. A one-line check is in Decisions.
- Option B: Next 16 runs `proxy.ts` on the Node.js runtime by default, so a module-level cache persists across requests in the single app container. If it ever moved to Edge, the cache would be per-isolate: still correct, just less effective.
- Option C: the blank-page and offline-page regressions described above. Fixing them properly means making pages redirect to `/login` when `getAuthUser` returns no user, which is a larger change.

## Decisions needed from Baptiste
1. **Pick A, B or C.** Recommendation: **B**. It keeps the "getUser everywhere" rule, works with today's HS256 setup, and catches revocation within 5 s.
2. **Only if you lean towards C:** confirm the signing algorithm. Either decode the header of the `sb-…-auth-token` cookie's `access_token` in the browser devtools (`JSON.parse(atob(token.split('.')[0]))` → look at `alg`), or open `<SUPABASE_URL>/auth/v1/.well-known/jwks.json` and check for `"kty":"EC"`/`"RSA"` keys. If `alg` is `HS256`, C brings nothing, so choose A or B.
3. **Only if C:** approve the CLAUDE.md exception wording above. You make that edit; agents don't change CLAUDE.md.

## How to verify
For option B:
1. `pnpm typecheck && pnpm lint` pass.
2. Signed in, click around the feed, albums and calendar. With debug logging or GoTrue access logs (`docker logs supabase-auth`), repeated navigations within 5 s cause at most one `/auth/v1/user` call per token from the proxy. Before the change, there is one per request, prefetches included.
3. Signed out, opening `/baby/<id>/feed` redirects to `/login?redirectTo=…`. Signed in, opening `/login` redirects to `/`.
4. **Revoked session (user without access):** sign in on two browsers and sign out "everywhere" from one, or delete the user's sessions in Supabase Studio. Within about 5 s plus the access-token refresh, the other browser's next navigation redirects to `/login`.
5. Stop the GoTrue container briefly. A navigation returns 503, and the service worker shows the offline page. Restart GoTrue: the next navigation works without waiting 5 s, because retryable errors are not cached.
6. Session refresh still works: leave a tab idle past `jwt_expiry` and navigate. You stay signed in, and a new `sb-…-auth-token` cookie is set.
