// Affiliate links (docs/features/Affiliate links.md). Pure helpers: whether a
// stored item URL belongs to a partner retailer, and how to tag it. No I/O, so
// the /go route and the pages share one rule.
import 'server-only'
import { INPUT_LIMITS } from './input-limits'

type Partner = {
  id: 'amazon_fr'
  // Exact hostnames, never a suffix match: amazon.fr.evil.com and evilamazon.fr
  // must not qualify.
  hosts: string[]
  param: string
  // The tag is read at call time (the image is built once for every stack).
  tagEnv: string
}

// v1 only supports partners that take a plain query parameter. Amazon short
// links (amzn.to, amzn.eu) are deliberately absent: they redirect on their own,
// so a tag can't be added reliably.
const PARTNERS: Partner[] = [
  { id: 'amazon_fr', hosts: ['amazon.fr', 'www.amazon.fr'], param: 'tag', tagEnv: 'AFFILIATE_AMAZON_FR_TAG' },
]

export type AffiliatePartner = Pick<Partner, 'id'>

// Control characters are rejected up front because `new URL` silently strips
// tabs and newlines, which would make the stored value differ from the input.
const CONTROL_CHARS_RE = /[\u0000-\u001f\u007f]/

// Returns the normalized href, or null when the value is not an acceptable shop
// link: http(s) only, no credentials, no control characters, length capped.
export function parseItemUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > INPUT_LIMITS.inventoryUrl || CONTROL_CHARS_RE.test(trimmed)) return null

  let url: URL
  try {
    url = new URL(trimmed)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
  if (url.username || url.password) return null
  if (url.href.length > INPUT_LIMITS.inventoryUrl) return null
  return url.href
}

type ActivePartner = Partner & { tag: string }

// The partner a (valid) URL belongs to, or null. A partner without a configured
// tag counts as no partner at all.
export function getAffiliatePartner(href: string): ActivePartner | null {
  const parsed = parseItemUrl(href)
  if (!parsed) return null
  const hostname = new URL(parsed).hostname.toLowerCase()

  for (const partner of PARTNERS) {
    const tag = process.env[partner.tagEnv]?.trim()
    if (tag && partner.hosts.includes(hostname)) return { ...partner, tag }
  }
  return null
}

// A URL that already carries the partner's tag parameter (someone else's tag
// pasted from a blog) is left untouched, and so isn't eligible: we don't take
// another person's commission.
export function applyAffiliateTag(href: string, partner: ActivePartner): string | null {
  const url = new URL(href)
  if (url.searchParams.has(partner.param)) return null
  url.searchParams.set(partner.param, partner.tag)
  return url.href
}

export function isAffiliateEligible({ url, flagOn, familyEnabled }: { url: string; flagOn: boolean; familyEnabled: boolean }): boolean {
  if (!flagOn || !familyEnabled) return false
  const partner = getAffiliatePartner(url)
  return partner !== null && applyAffiliateTag(url, partner) !== null
}

export type ItemLinkInfo = { href: string; domain: string; isAffiliate: boolean }

// Per-item link props for the lists. Affiliate items go through /go/[itemId]
// (which adds the tag and counts the click); everything else points straight at
// the stored URL. Items with no valid URL get no entry.
export function buildItemLinks(
  items: { id: string; url: string | null }[],
  { affiliateActive }: { affiliateActive: boolean },
): Record<string, ItemLinkInfo> {
  const links: Record<string, ItemLinkInfo> = {}
  for (const item of items) {
    const href = item.url ? parseItemUrl(item.url) : null
    if (!href) continue
    const isAffiliate = isAffiliateEligible({ url: href, flagOn: affiliateActive, familyEnabled: true })
    links[item.id] = {
      href: isAffiliate ? `/go/${item.id}` : href,
      domain: new URL(href).hostname.replace(/^www\./, ''),
      isAffiliate,
    }
  }
  return links
}
