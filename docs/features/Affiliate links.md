---
tags: [lepetitmonde/feature]
---

# Affiliate links

Up: [[Buy list]] · Also: [[Inventory]] · Route: `/go/[itemId]` · Code: `src/utils/affiliate.ts`, `affiliate-settings.ts`, `src/app/go/[itemId]/route.ts`, `src/components/item_link.tsx`, `affiliate_disclosure.tsx`, `admin/_components/affiliate_settings.tsx` · Plan: `.claude/plans/affiliate-links.md`

Admins can attach a shop link to an inventory item. On the SaaS, when the link points to a partner retailer (Amazon.fr), the buy-list sends the click through `/go/[itemId]`, which adds our partner tag. No ads, no third-party scripts, no tracking cookie.

## Behavior

- The link is the optional `url` of an `inventory_items` row. Only `http(s)` URLs without credentials, control characters or more than 2000 characters are accepted (`parseItemUrl`, checked on write and again on every redirect).
- A link is shown as "View product" plus its domain. A partner link also shows an "affiliate link" label, and the page shows a short disclosure (with the Amazon Partenaires statement) only when at least one affiliate link is displayed.
- A link is an affiliate link when all of these hold: `ENABLE_AFFILIATE_LINKS=true`, the family has not opted out, the host is exactly a partner host (`amazon.fr`, `www.amazon.fr`, never a suffix match) and `AFFILIATE_AMAZON_FR_TAG` is set.
- A URL that already carries a `tag` parameter (someone else's tag) is left untouched and not counted. Short links (`amzn.to`, `amzn.eu`) are not partner links.
- The `/go` redirect answers `302` with `Referrer-Policy: no-referrer`, `Cache-Control: no-store` and `X-Robots-Tag: noindex`. It reads the destination only from the item's stored `url`, never from the query string.
- With the flag off (self-hosted), links open directly and `/go/<id>` still redirects to the raw URL, so old bookmarks work.

## Access

`/go` requires a session, loads the item with the service-role client by id, then requires membership of the item's baby and page access (`assertPageAccessForUser`) to `buy-list` or `inventory` (admins only by default). A missing item, no access, a disabled page and an invalid stored URL all return the same 404, so item ids can't be probed. For non-admins on the buy-list path the item must also still be on the buy list (target set and above the owned count). The 404 comes from `notFound()` in a route handler, so the body is empty, not a rendered 404 page.

## Opt-out

`babies.affiliate_links_enabled` (default `true`). Admins switch it on Admin > Pages & options (`/admin/pages`), "Partner links" card, which only appears when the server flag is on. Changing it revalidates the buy-list and inventory.

## Click counter

`affiliate_click_daily (day, partner, clicks)` holds anonymous counts, one row per UTC day and partner, bumped by `increment_affiliate_click` (service role only) when a tag was applied. No user, family, item, IP or user-agent is stored. Revenue itself is reconciled from the partner dashboard.

## Configuration

| Variable | Meaning |
|----------|---------|
| `ENABLE_AFFILIATE_LINKS` | `true` turns the feature on (SaaS). Read at request time via `getFeatures()`. |
| `AFFILIATE_AMAZON_FR_TAG` | Your Amazon Partenaires tracking id. No tag means Amazon is not a partner. |

Both are in `.env.*.example`, `mise.toml.example` and the compose files. Amazon's programme terms still need a legal check before the flag goes on in production; never put `/go` links in emails or push notifications.

## Adding a partner

Add one entry to `PARTNERS` in `src/utils/affiliate.ts` (id, exact hosts, query parameter, env var for the tag) and document the env var. Only partners that take a plain query parameter fit; affiliate networks with a redirect domain (Awin, Effiliation) need a separate legal check first.

## MCP

`list_inventory` and `list_buy_list` return the stored, untagged `url`; `add_buy_list_item` accepts an optional `url`. MCP never goes through `/go`.
