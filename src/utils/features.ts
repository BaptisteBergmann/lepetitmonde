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
}

export async function getFeatures(): Promise<Features> {
  // Opts the caller out of prerendering so build-time env can't leak in.
  await connection()
  return {
    // Stripe isn't wired yet (saas-polish.md #6): the flag alone is enough
    // until the secrets exist, at which point both will be required here.
    billing: process.env.ENABLE_BILLING === 'true',
    affiliateLinks: process.env.ENABLE_AFFILIATE_LINKS === 'true',
  }
}
