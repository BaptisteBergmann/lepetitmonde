# Human check

Keeps bots off the invite signup form with a hidden honeypot field and, optionally, Cloudflare Turnstile. Logins never get a challenge.

## Where it applies

| Form | Honeypot | Turnstile | If Cloudflare is down |
|---|---|---|---|
| Invite signup (`/invite`, action `signup`) | yes | when keys are set | fail open (the invite token already gates it) |
| Forgot password | yes | no | n/a |

A bad, missing or reused token always fails closed. A failed check on signup shows `auth.humanCheckFailed`; on forgot password it gives the usual generic "link sent" answer.

## How it works

- `src/utils/human-check.ts` (server-only): `verifyHumanCheck(formData, ip, { action, failOpen })`. Rejects a non-empty `website` field, then posts `cf-turnstile-response` to Cloudflare's siteverify (5 s timeout, `remoteip` from `getClientIp`). Requires `success`, the expected `action` and a `hostname` equal to the host of `SITE_URL`. Neither the token nor the secret is logged.
- `src/components/human-check.tsx`: renders the honeypot (hidden by CSS, `aria-hidden`, `tabIndex=-1`, `autocomplete="off"`) and, when a site key is given, loads the Turnstile script with explicit rendering. Tokens are single-use, so the widget is reset after each submit and after a failed one.
- Turnstile is on only when BOTH `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` are set. If exactly one is set it stays off and an error is logged once.
- Forgot password uses `checkHoneypot` only, so it keeps working when Turnstile is on.
- If the Cloudflare script is blocked, a short hint is shown above the submit button; the button stays enabled.
- Both env vars unset: honeypot only, no Cloudflare script loaded.

## Setting it up

1. In the Cloudflare dashboard, open the Turnstile widget and add the deployment domain (the host of `SITE_URL`) to its hostnames. A token minted for another hostname is rejected.
2. Set `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` as runtime env vars on the container (Portainer stack variables, `mise.toml` locally). Never use `NEXT_PUBLIC_*`; the secret must stay server-side.
3. Redeploy. The site key is read on the server and passed to the widget as a prop.

For local testing, use a real widget whose hostnames include `localhost`; Cloudflare's dummy test keys don't return your hostname, so the hostname check would reject them.

## CSP

`next.config.ts` adds `https://challenges.cloudflare.com` to `script-src` and a new `frame-src`. The header is static, so it applies to every page, not just signup; the script itself only loads where the widget renders.
