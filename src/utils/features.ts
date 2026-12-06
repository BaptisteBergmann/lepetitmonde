// Runtime feature flags. Read from process.env at call time (never at module
// load) because the image is built once in CI and the same build serves every
// stack; NEXT_PUBLIC_* would be inlined at build time.
import 'server-only'
import { connection } from 'next/server'

export type Features = {
  // Plan limits, upgrade prompts and billing UI. Off = self-hosted: everything
  // is available and nothing is metered.
  billing: boolean
  // Partner (affiliate) links on the buy-list. Off = self-hosted: links open
  // exactly as the family typed them. See docs/features/Affiliate links.md.
  affiliateLinks: boolean
  // "Typical ranges" section of tracker analytics (feeds, diapers and sleep per
  // day against published ranges for the age). The sleep/feed estimates on Suivi
  // are not behind it: they are labelled rough guides. Stays off on a public SaaS
  // stack until the wording and the numbers in care-norms.ts have had a
  // medical review (.claude/plans/sleep-window.md step 9).
  // ENABLE_CARE_RANGES=true|false wins when set; unset follows billing: on
  // for self-hosted and dev (billing off), off wherever billing is on.
  careRanges: boolean
}

function careRangesFlag(billing: boolean): boolean {
  const explicit = process.env.ENABLE_CARE_RANGES
  if (explicit === 'true') return true
  if (explicit === 'false') return false
  return !billing
}

export async function getFeatures(): Promise<Features> {
  // Opts the caller out of prerendering so build-time env can't leak in.
  await connection()
  return {
    // Stripe isn't wired yet (saas-polish.md #6): the flag alone is enough
    // until the secrets exist, at which point both will be required here.
    billing: process.env.ENABLE_BILLING === 'true',
    affiliateLinks: process.env.ENABLE_AFFILIATE_LINKS === 'true',
    careRanges: careRangesFlag(process.env.ENABLE_BILLING === 'true'),
  }
}
