import 'server-only'
import { logger } from '@/utils/logger'

const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify'
const TIMEOUT_MS = 5000
const MAX_TOKEN_LENGTH = 2048

export const HONEYPOT_FIELD = 'website'
export const TURNSTILE_FIELD = 'cf-turnstile-response'

export type HumanCheckResult =
  | { ok: true }
  | { ok: false; reason: 'honeypot' | 'missing_token' | 'invalid_token' | 'unavailable' }

interface SiteverifyResponse {
  success?: boolean
  action?: string
  hostname?: string
  'error-codes'?: string[]
}

interface Options {
  /** Must match the `data-action` of the widget on the page. */
  action: string
  /**
   * Accept the request when Cloudflare itself is unreachable (network error,
   * timeout, 5xx). Never applies to a bad or missing token.
   */
  failOpen?: boolean
}

let warnedPartialConfig = false

// Turnstile is on only when BOTH keys are set: a lone site key would show a
// widget nothing verifies, a lone secret would reject every form that has no
// widget. Shared by the server components (to pass the site key) and the verifier.
export function isTurnstileEnabled(): boolean {
  const hasSite = !!process.env.TURNSTILE_SITE_KEY
  const hasSecret = !!process.env.TURNSTILE_SECRET_KEY
  if (hasSite !== hasSecret && !warnedPartialConfig) {
    warnedPartialConfig = true
    logger.child({ function: isTurnstileEnabled.name }).error(
      'Only one of TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY is set: Turnstile is disabled (honeypot only)',
    )
  }
  return hasSite && hasSecret
}

// For forms that render the honeypot but no widget (forgot password).
export function checkHoneypot(formData: FormData): boolean {
  const honeypot = formData.get(HONEYPOT_FIELD)
  return typeof honeypot === 'string' ? honeypot.length === 0 : honeypot === null
}

// Honeypot always; Turnstile only when both TURNSTILE_SITE_KEY and
// TURNSTILE_SECRET_KEY are set. The token
// and the secret are never logged.
export async function verifyHumanCheck(
  formData: FormData,
  ip: string | null,
  { action, failOpen = false }: Options,
): Promise<HumanCheckResult> {
  const contextLogger = logger.child({ function: verifyHumanCheck.name, action })

  if (!checkHoneypot(formData)) {
    contextLogger.warn('Human check: honeypot filled')
    return { ok: false, reason: 'honeypot' }
  }

  const secret = process.env.TURNSTILE_SECRET_KEY
  if (!isTurnstileEnabled() || !secret) return { ok: true }

  const token = formData.get(TURNSTILE_FIELD)
  if (typeof token !== 'string' || token.length === 0 || token.length > MAX_TOKEN_LENGTH) {
    contextLogger.warn('Human check: missing or malformed token')
    return { ok: false, reason: 'missing_token' }
  }

  const body = new URLSearchParams({ secret, response: token })
  if (ip) body.set('remoteip', ip)

  let response: Response
  try {
    response = await fetch(SITEVERIFY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: 'no-store',
    })
  } catch (error) {
    contextLogger.error({ err: error instanceof Error ? error.message : 'unknown' }, 'Human check: Cloudflare unreachable')
    return failOpen ? { ok: true } : { ok: false, reason: 'unavailable' }
  }

  if (response.status >= 500) {
    contextLogger.error({ status: response.status }, 'Human check: Cloudflare error')
    return failOpen ? { ok: true } : { ok: false, reason: 'unavailable' }
  }

  let result: SiteverifyResponse
  try {
    result = (await response.json()) as SiteverifyResponse
  } catch {
    contextLogger.error({ status: response.status }, 'Human check: unreadable siteverify answer')
    return { ok: false, reason: 'unavailable' }
  }

  if (!result.success) {
    contextLogger.warn({ errorCodes: result['error-codes'] }, 'Human check: token rejected')
    return { ok: false, reason: 'invalid_token' }
  }

  // The token is only valid for the widget it was minted for: a token from
  // another action or another site must not pass.
  if (result.action !== action || result.hostname !== expectedHostname()) {
    contextLogger.warn({ gotAction: result.action, gotHostname: result.hostname }, 'Human check: action or hostname mismatch')
    return { ok: false, reason: 'invalid_token' }
  }

  return { ok: true }
}

function expectedHostname(): string | null {
  try {
    return new URL(process.env.SITE_URL ?? '').hostname
  } catch {
    return null
  }
}
