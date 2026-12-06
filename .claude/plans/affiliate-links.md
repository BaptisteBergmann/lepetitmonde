# Affiliate links on the buy-list and inventory

Status: approved (2026-12-06), not started
Approved by:

## Decisions (2026-12-06, approved by Baptiste)

- Links on by default for existing SaaS families, with the per-family opt-out.
- A pasted Amazon link that already carries someone else's tag is left untouched.
- Keep the anonymous daily click counter. Amazon programme terms still need a legal check before turning the flag on in production.
- Design follow-ups: the disclosure footnote shows only when at least one affiliate link is displayed. A failing `/go` link returns the generic 404 page (no toast) — same response for missing, hidden and inaccessible items.


Decision: approved 2026-12-06 in `saas-early-conversion.md` → "Side revenue". This
plan is the implementation of that decision.

## Goal

Let admins attach a shop link to an inventory item. On the SaaS, when the link
points to a partner retailer (Amazon.fr first), clicking it goes through our own
`/go/[itemId]` redirect, which adds our affiliate tag. Families buy most of their
gear from the buy-list before birth, and this earns a commission without ads,
third-party scripts or tracking cookies.

## Out of scope

- Ads of any kind (`saas-early-conversion.md` → "Ads for viewers", not planned)
- Product search, price comparison, or suggesting products/links to families
- Rewriting links in posts, comments, anecdotes, todo items or anywhere else
- Affiliate networks that need a wrapper redirect through a network domain
  (Awin, Effiliation, etc., used by Vertbaudet/Aubert): v1 only supports
  partners that take a plain query parameter. Network partners need a separate
  legal check first (see Risks)
- Short links (`amzn.to`, `amzn.eu`): they redirect to Amazon themselves, so a
  tag can't be added reliably. They are treated as "not a partner" and opened
  unchanged
- Revenue reporting in the app: reconciled from the partner dashboards
- The `/privacy` and `/terms` pages themselves (`saas-polish.md` #10/#11). This
  plan only adds the disclosure text to those items

## Current state

- **No item URL exists today.** `inventory_items`
  (`supabase/migrations/20260804163837_create_inventory_items.sql`, later
  `size`/`kind` columns) has `purchased_from text`, a free-text shop name
  ("Vinted, Kiabi, Cadeau de mamie", `messages/fr.json`
  `inventory.purchasedFromPlaceholder`), capped at
  `INPUT_LIMITS.inventoryPurchasedFrom` (200). It is never rendered as a link.
  So this plan adds a `url` column. `purchased_from` stays as is.
- Writes go through `src/utils/inventory-core.ts` (`pickInventoryFields`
  rebuilds the object field by field; admin check via
  `assertInventoryAdminAccess`), wrapped by `src/utils/actions/inventory.ts`.
  Admin edit UI: `src/app/baby/[babyId]/inventory/_components/inventory_item_modal.tsx`.
- Reads: `listBuyListCore` (any member, `buy-list` page) and `listInventoryCore`
  (admins, `inventory` page) in `inventory-core.ts`; pages
  `src/app/baby/[babyId]/buy-list/page.tsx` (`_components/buy_list.tsx`, live
  sync over the SSE relay) and `src/app/baby/[babyId]/inventory/page.tsx`
  (`_components/inventory_list.tsx`).
- MCP: `src/app/api/mcp/tools/inventory.ts` (`list_inventory`) and
  `buy_list.ts` (`list_buy_list`, `add_buy_list_item` via
  `createInventoryItemCore` with `purchased_from: null`). Neither returns a URL
  today, since none exists.
- **Feature flags are not built yet.** `saas-polish.md` #1 plans
  `src/utils/features.ts` (`server-only`, reads `process.env` at call time,
  `await connection()`); no `ENABLE_*` var exists in `src/` today.
- **`babies`** has only `id`, `baby_surname`, `created_at`; no RLS, `GRANT ALL`
  to `anon`/`authenticated` (baseline). Per-baby settings today live in
  `page_settings` (admin toggles in
  `src/app/baby/[babyId]/admin/_components/display_page_settings.tsx`,
  actions in `src/utils/actions/page_settings.ts`).
- `src/proxy.ts` runs `updateSession` on every non-`/api` path, so a page
  route at `/go/...` already redirects anonymous users to `/login`.
- CSP lives in `next.config.ts`. A top-level navigation to a 302 target is not
  governed by `form-action`/`connect-src`, so the redirect needs no CSP change.
- `src/utils/safe-redirect.ts` only handles same-site relative paths. It is not
  reusable for external URLs; a new validator is needed.

## Approach

Add a nullable `url` column to `inventory_items`, validated on write (https/http
only, no credentials, length cap). A small pure module decides, from a code-defined
partner table and env-provided tags, whether a URL is a partner URL and builds the
tagged URL. Server Components compute each item's `href` and an `isAffiliate`
flag (flag on, family not opted out, URL is a partner URL). Affiliate items link to
`/go/[itemId]`, everything else links straight to the stored URL. The `/go`
route handler re-checks the session, membership and page access, loads the stored
URL of that item only, re-validates it, appends the tag if still eligible, bumps an
anonymous daily counter, and answers `302` with `Referrer-Policy: no-referrer`.

Alternative not chosen: rewriting the `href` in the page HTML directly (no
redirect). It is simpler, but the tagged URL would then be visible in MCP and copy/paste,
the click couldn't be counted, and a flag/opt-out change wouldn't apply to
already-rendered pages.

## Data and migrations

New migration `supabase/migrations/<timestamp>_affiliate_links.sql`:

- [ ] `inventory_items.url text NULL` with `CHECK (url IS NULL OR (char_length(url) <= 2000 AND url ~* '^https?://'))`
      (app-layer validation is the real check; the constraint is a backstop)
- [ ] `babies.affiliate_links_enabled boolean NOT NULL DEFAULT true`, which is
      the per-family opt-out. Opt-out rather than opt-in because the flag is
      already off everywhere except the SaaS; see open question 1
- [ ] `affiliate_click_daily (day date, partner text, clicks integer NOT NULL DEFAULT 0, PRIMARY KEY (day, partner))`.
      **No user, baby, item, IP or user-agent column.** RLS enabled,
      `REVOKE ALL ... FROM anon, authenticated` (pattern:
      `20261023120000_harden_care_events_grants.sql`); service role only
- [ ] `increment_affiliate_click(p_partner text)` SQL function doing
      `INSERT ... ON CONFLICT (day, partner) DO UPDATE SET clicks = clicks + 1`
      for `current_date` (UTC). `SET search_path = ''`,
      `REVOKE EXECUTE ... FROM public, anon, authenticated`,
      `GRANT EXECUTE ... TO service_role`
- [ ] Regenerate `src/utils/supabase/database.types.ts`
      (`mise exec -- supabase gen types ...`)

Note: `inventory_items` and `babies` still have no RLS (owned by `rls.md`). The
new columns inherit that: today any authenticated user could flip another
family's `affiliate_links_enabled` through PostgREST, the same exposure as every
other column on those tables until `rls.md` lands. No new exposure class.

## Access and security

- **`/go/[itemId]` (new route handler, `src/app/go/[itemId]/route.ts`)**
  - Under `src/app/go/` (not `/api`), so `src/proxy.ts` already sends
    anonymous users to `/login`. The handler still calls `getAuthUser()` and
    returns 404 without a user (never trust the proxy alone)
  - `itemId` must match the UUID regex, else 404
  - Loads the item with the service-role client by `id` only, then requires
    the caller to be a member of `item.baby_id` and to pass page access for
    `buy-list` **or** `inventory` (`assertPageAccessForUser` /
    `getMemberAccess` from `src/utils/member-access.ts`; inventory is
    admin-only). Missing item, no access and no URL all answer the same
    404, so item ids can't be probed
  - **Open-redirect guard:** the only possible destination is the `url`
    stored on that item, which only that baby's admins can write. No
    destination comes from the query string or headers. The stored URL is
    re-validated with the same `parseItemUrl` used on write (http/https,
    no userinfo, no control chars, length cap); invalid → 404. An attacker
    would have to be an admin of a family *and* get a member of that same
    family to click, which is the trust relationship families already have
  - Response: `302` (not `301`, which browsers cache), headers
    `Referrer-Policy: no-referrer` (so `/go/<itemId>` and the baby context
    never reach the retailer), `Cache-Control: no-store`,
    `X-Robots-Tag: noindex`
  - GET only. A prefetch or crawler can't trigger it anonymously. `<a>` gets
    `prefetch={false}` / plain `<a>` (not `next/link`) so Next doesn't
    prefetch it and inflate counts
- **Click logging without PII:** only `increment_affiliate_click(partner)` via
  the service role, and only when a tag was actually applied. Pino child
  logger `{ function: 'GET', route: '/go/[itemId]' }`: `info` logs only
  `{ partner }`; `warn` on rejection may include `itemId` (a random id, no
  personal data) but never the URL, user id or IP
- **Write path:** `url` is accepted by `pickInventoryFields` →
  `parseItemUrl`, under the existing admin check. MCP `add_buy_list_item` /
  `list_*` are covered in step 5
- **Flag:** `getFeatures().affiliateLinks` is read on the server at request
  time. Client components get booleans/hrefs as props, never env
- **No service role** beyond the item lookup and counter in `/go` (needed
  because `inventory_items` reads elsewhere already use the admin client for
  MCP, and the counter table is service-role only by design)
- **Self-hosted:** with the flag off, no `/go` links are rendered and `/go`
  redirects to the raw URL without a tag or counter, so old bookmarks still work

## Partner configuration

`src/utils/affiliate.ts` (pure, `server-only`, unit-testable):

```ts
type Partner = { id: 'amazon_fr'; hosts: string[]; param: string; tagEnv: string }
const PARTNERS: Partner[] = [
  { id: 'amazon_fr', hosts: ['amazon.fr', 'www.amazon.fr'], param: 'tag', tagEnv: 'AFFILIATE_AMAZON_FR_TAG' },
]
```

- Host match is **exact** against `hosts` after lowercasing `URL.hostname`
  (no suffix match, so `amazon.fr.evil.com` and `evilamazon.fr` never
  match). Adding a French retailer later = one entry + one env var, as long
  as it takes a plain query parameter
- A partner is active only if its tag env var is set. No tag means not a partner
- If the URL already has the partner's tag parameter (someone else's tag
  pasted from a blog), **leave the URL unchanged** and don't count it. See open question 2
- Exports: `parseItemUrl(raw): string | null` (validation),
  `getAffiliatePartner(url): Partner | null`, `applyAffiliateTag(url, partner): string`,
  `isAffiliateEligible({ url, flagOn, familyEnabled }): boolean`

## Steps

1. **Flag plumbing (minimal seed of `saas-polish.md` #1)**
   - [ ] Create `src/utils/features.ts` exactly as `saas-polish.md` #1
         describes (`server-only`, `await connection()`, read at call time),
         with **only** `affiliateLinks: process.env.ENABLE_AFFILIATE_LINKS === 'true'`
         for now. #1 adds its other flags to the same function later
   - [ ] Add `ENABLE_AFFILIATE_LINKS` and `AFFILIATE_AMAZON_FR_TAG` to
         `.env.local.example`, `.env.docker.example`, `.env.full.example`
         and by name to `docker-compose.portainer.yml` (and the other
         compose files that list env explicitly)
   - Files: `src/utils/features.ts`, `.env*.example`, `docker-compose*.yml`
   - App unchanged (nothing reads the flag yet). Commit.

2. **Migration + types**
   - [ ] Migration from "Data and migrations"; apply locally; regenerate
         `database.types.ts`
   - Files: `supabase/migrations/<ts>_affiliate_links.sql`, `src/utils/supabase/database.types.ts`
   - Commit.

3. **URL field on items (works with the flag off too)**
   - [ ] `src/utils/affiliate.ts` with `parseItemUrl` (trim; empty → null;
         `new URL`; protocol `https:`/`http:` only; no `username`/`password`;
         no control chars; ≤ `INPUT_LIMITS.inventoryUrl` = 2000; return
         `url.href`) and the partner helpers above
   - [ ] `INPUT_LIMITS.inventoryUrl` in `src/utils/input-limits.ts`
   - [ ] `InventoryItemFields.url` + `pickInventoryFields` in
         `src/utils/inventory-core.ts`; new error key `invalidUrl` in
         `src/utils/actions/errors.ts` messages
   - [ ] URL input in `inventory_item_modal.tsx` (admins only, as today)
   - [ ] Render the link on inventory and buy-list rows as a **direct** link
         (`target="_blank" rel="noopener noreferrer nofollow"`) for now
   - Files: `src/utils/affiliate.ts`, `src/utils/input-limits.ts`,
     `src/utils/inventory-core.ts`, `src/utils/actions/inventory.ts` (if the
     wrapper narrows fields), `inventory_item_modal.tsx`, `inventory_list.tsx`,
     `buy_list.tsx`, `messages/{en,fr}.json`
   - Commit.

4. **`/go/[itemId]` + affiliate hrefs**
   - [ ] `src/app/go/[itemId]/route.ts` per "Access and security"
   - [ ] In `listBuyListCore` / `listInventoryCore` callers (the two pages),
         compute per item `{ href, isAffiliate, partnerName }` on the
         server: read `getFeatures()` once and `babies.affiliate_links_enabled`
         once per page. Pass to the client lists as props. Live sync needs
         nothing extra: `buy_list.tsx` reacts to `inventory_items` relay
         events with `router.refresh()`, so hrefs are always recomputed on
         the server
   - [ ] "lien affilié" label next to affiliate links only
   - Files: `src/app/go/[itemId]/route.ts`, `src/app/baby/[babyId]/buy-list/page.tsx`,
     `.../buy-list/_components/buy_list.tsx`, `src/app/baby/[babyId]/inventory/page.tsx`,
     `.../inventory/_components/inventory_list.tsx`, `src/utils/inventory-core.ts`
     (add `url` to the selected/returned shape if narrowed)
   - Commit.

5. **MCP**
   - [ ] `list_inventory` and `list_buy_list` return `url` = the **stored,
         untagged** URL. `/go` needs a browser session, which MCP bearer
         clients don't have, and agents fetching links would distort the
         counter
   - [ ] `add_buy_list_item`: optional `url` input (`z.string().max(2000)`),
         validated by the same `parseItemUrl` inside `createInventoryItemCore`
   - [ ] Update tool descriptions (the URL is the family's own link, unchanged)
   - Files: `src/app/api/mcp/tools/inventory.ts`, `src/app/api/mcp/tools/buy_list.ts`
   - Commit.

6. **Per-family opt-out**
   - [ ] Server action `setAffiliateLinksEnabled(babyId, enabled)` in
         `src/utils/actions/baby.ts`: `getUser()`, `assertIsAdmin`, update
         `babies.affiliate_links_enabled`, `revalidatePath` for buy-list and
         inventory, pino child logger with `babyId`
   - [ ] Toggle shown to admins **only when the flag is on** (placement per
         Design)
   - Files: `src/utils/actions/baby.ts`, the settings/admin component chosen
     by the designer, `messages/{en,fr}.json`
   - Commit.

7. **Disclosure and docs**
   - [ ] Amazon Partenaires mandatory statement ("En tant que Partenaire
         Amazon, Le petit monde réalise un bénéfice grâce aux achats
         remplissant les conditions requises.") shown when the flag is on
         (placement per Design; at least on the buy-list page)
   - [ ] Add an affiliate-links bullet to `saas-polish.md` #10 (privacy:
         no tracking, no data shared with the retailer beyond the click
         itself, anonymous daily counts) and #11 (ToS: affiliate disclosure,
         opt-out)
   - [ ] `docs/features/Affiliate links.md` (behavior, flag, env vars, adding a
         partner) linked from `docs/features/Buy list.md`,
         `docs/features/Inventory.md` and the docs hub
   - Commit.

## Translations

`inventory` namespace:
- `urlLabel` ("Lien (facultatif)" / "Link (optional)"), `urlPlaceholder` ("https://…")
- `openLink` ("Voir le produit" / "View product")
- `affiliateLabel` ("lien affilié" / "affiliate link")
- `affiliateExplainer` (one sentence: we earn a small commission, the price is the same for you, the family can turn it off)
- `amazonDisclosure` (exact Amazon statement above, FR and EN)

`buyList` namespace: reuse the `inventory` keys via `useTranslations('inventory')` or duplicate `openLink`/`affiliateLabel`. Builder: match what `buy_list.tsx` already does for shared strings.

`settingsPage.babyCard` (or `admin`, depending on Design): `affiliateToggleLabel`, `affiliateToggleHelp`.

`errors`: `invalidUrl` ("Lien invalide (doit commencer par https://)").

## Design

Existing patterns reused: `Card` with `border-landing-border bg-landing-surface`, row text `text-sm font-semibold text-landing-foreground`, secondary text `text-xs text-landing-muted`, the `Badge` outline in `buy_list.tsx`, uppercase `Label` + `Input` fields in `inventory_item_modal.tsx`, and lucide icons. All colors are existing tokens (`landing-*`, `primary`) that already have `.dark` overrides in `src/app/globals.css`, so dark mode needs no new values. The French UI uses "vous", and the new copy follows that.

### User flow
1. Admin opens an inventory item (add or edit) → sees a new optional "Link" field after the shop name.
2. Admin pastes a link and saves → an invalid link shows an inline error under the field, a valid one is saved.
3. Any member opens the buy-list → rows with a link show "View product · amazon.fr". Rows with an affiliate link also show the label "affiliate link" right next to it.
4. Member taps the link → it opens in a new tab (through `/go/<id>` if affiliate).
5. On the SaaS, below the list, a short disclosure explains the commission and the Amazon statement.
6. Admin who prefers no affiliate links opens the Admin page → "Partner links" card → turns the switch off → links open directly and the label and disclosure disappear.

### Screens

#### Link field in the item modal (`inventory_item_modal.tsx`)
Wireframe (mobile, inside the existing modal form):
```
SHOP / WHERE BOUGHT
[ Vinted, Kiabi, ...            ]

LINK (OPTIONAL)
[ https://...                   ]
 Amazon.fr links may include our
 partner tag.          (only SaaS)

 (error) Invalid link (must start
 with https://)
```
- Layout: a full-width field placed directly below `purchased_from`, same `Label` + `Input` pairing and spacing as the other fields (single column on mobile, same grid as neighbors from `sm` up).
- Components: existing `Label` and `Input` (`src/components/ui/`). `type="url"`, `inputMode="url"`, `autoCapitalize="none"`, `autoCorrect="off"`, `spellCheck={false}`, `maxLength={INPUT_LIMITS.inventoryUrl}`, placeholder `https://…`. Shown to admins only (the modal is already admin only). No new component.
- Typography and color: label `text-xs font-semibold uppercase tracking-wider text-muted-foreground` as the others. Helper text `text-xs text-muted-foreground`. Error text `text-xs text-destructive` with `aria-invalid` on the input and `aria-describedby` pointing at the message.
- Interactions: no live validation while typing. The link is validated on save by the server (`parseItemUrl`). On error, focus returns to the field and the error shows under it. Clearing the field and saving removes the link. The Amazon helper line appears only when the server passed `affiliateActive` (flag on and family not opted out) to the modal, so self-hosted and opted-out families never see it.

#### Link on buy-list and inventory rows (`buy_list.tsx`, `inventory_list.tsx`)
Wireframe (mobile, 375px):
```
+-----------------------------------+
| Stroller  Large     [Missing 1]   |
| (ext) View product · amazon.fr    |
| [affiliate link]                  |
| Checked by Marie, 3 Nov 14:20     |   [ - ] [ + ]
+-----------------------------------+
| Bottle warmer       [Missing 2]   |
| (ext) View product · kiabi.com    |   (plain link: no label)
|                                   |   [ - ] [ + ]
+-----------------------------------+
```
- Layout: in the left text column (`min-w-0 flex-1`), the link line goes under the name line and above "checked by". It is a single `flex flex-wrap items-center gap-x-2 gap-y-1` row: link, then the "affiliate link" label. On a 375px screen the label wraps to its own line rather than being clipped. The stepper buttons on the right keep their place and size. The whole link line is at least 44px tall to tap: `inline-flex items-center min-h-11 -my-2` (negative margin keeps the row compact, the hit area stays large). On desktop the same markup applies, with no layout change.
- Components: a small shared server-safe component `ItemLink` (`src/app/baby/[babyId]/inventory/_components/item_link.tsx`), used by both lists so they stay identical. It renders a plain `<a>` (not `next/link`, so no prefetch), props `{ href, domain, isAffiliate }`. Icon `ExternalLink` (lucide, `h-3.5 w-3.5`). Label uses the existing `Badge` with `variant="outline"` and `className="border-landing-border text-landing-muted"` (not camel, which is already used for "missing", so the two badges don't compete).
- Typography and color: link text `text-xs font-medium text-primary underline underline-offset-2` (underlined so it reads as a link without color). The visible text is "View product" followed by the domain in `text-landing-muted` (`amazon.fr`, the hostname without `www.`). The label is `text-xs`, never `text-[10px]`, and is visible text, not a tooltip or a title.
- Interactions: opens in a new tab (`target="_blank" rel="noopener noreferrer nofollow"`). Screen readers get a hidden suffix "(opens in a new tab)". Rows without a URL are unchanged. On the inventory page (admin), the link sits in the same position, and the admin edit button is unaffected.

#### Disclosure footnote (buy-list page, and inventory page)
Wireframe:
```
 (i) We earn a small commission when you
     buy through a link marked "affiliate
     link". The price stays the same for
     you. Admins can turn this off.
     As an Amazon Partner, Le petit monde
     earns from qualifying purchases.
```
- Layout: under the list, a plain paragraph block `flex gap-2 text-xs text-landing-muted` with an `Info` icon (`h-4 w-4 shrink-0`, decorative, `aria-hidden`). Full width, no card, no border, so it stays quiet. Always visible, never behind a toggle.
- Shown only when the page rendered at least one affiliate link (so a family with the setting on but no Amazon links sees nothing, and an opted-out family sees nothing). The exact Amazon statement is always included when it is shown. The server passes `showAffiliateDisclosure` as a boolean prop.

#### Opt-out setting (Admin page, new card under page settings)
Wireframe (mobile):
```
+-----------------------------------+
| (tag) Partner links               |
| Amazon.fr links in the buy-list   |
|                                   |
| Use partner links          [ on ] |
| Amazon.fr links go through Le     |
| petit monde, which earns a small  |
| commission. The price doesn't     |
| change for you.                   |
+-----------------------------------+
state off:
| Use partner links          [off ] |
| Links open directly, with no      |
| commission.                       |
```
- Placement: Admin page, directly under the page settings card (`display_page_settings.tsx`), because it is a per-family switch for what members see, like the page toggles. Rejected: the `/settings` baby card, which is a personal-preferences card (nickname, notifications) shown to every member, so it would mix family-wide and personal settings.
- Components: new `src/components/ui/switch.tsx` (Shadcn Switch, built on `@base-ui/react` Switch), because the app has no switch primitive today (the notification preferences use native checkboxes, which are too small for this setting). The card is a new `affiliate_settings.tsx` in `admin/_components/`, using `Card`/`CardHeader`/`CardTitle` as in `create_invite.tsx`, icon `Tag`. Row: `flex items-start justify-between gap-4 min-h-11`, label as the switch's `<label>` so the whole text is clickable.
- Not rendered at all when the server flag is off, so self-hosted installs never see it.
- Typography and color: label `text-sm font-semibold text-landing-foreground`, help text `text-xs text-landing-muted`. Switch on = `bg-primary`, off = `bg-input`. The state is also written in the help text (not color or position alone).
- Interactions: toggling is optimistic. The switch is disabled while the server action runs. Success shows a `toast.success`. On error the switch reverts and a `toast.error` shows. No confirmation dialog (it is reversible, and low stakes). Changing it refreshes the buy-list for everyone through `revalidatePath`.

### States
- Loading: unchanged. Existing `loading.tsx` skeletons for buy-list, inventory and admin. The switch is disabled during its action, with the button label unchanged (no spinner needed).
- Empty: unchanged. Items without a URL look exactly as today. No disclosure when there is no affiliate link.
- Error: invalid link in the modal = inline field error (`errors.invalidUrl`), plus the existing save-error toast for other failures. Switch failure = revert and toast. A link that can't be opened server-side (`/go` returns 404, e.g. page access removed, or the stored link was invalid) leaves the user on a plain browser 404 page in the new tab. This is acceptable for v1 since it needs a bad data state or a removed member, but see Questions.
- Disabled: switch while saving. The link field is not disabled for admins. For non-admins the field does not exist.
- Success: link saved = the row now shows the link line after the modal closes (the existing refresh). Switch saved = toast.
- Offline / slow: the link opens a new tab, so offline shows the browser's own error. Saving the modal or the switch offline fails with the existing error toast and the switch reverts. Nothing is queued.
- Flag off (self-hosted): direct links with the domain, no label, no disclosure, no Partner links card.
- Dark mode: all tokens. `text-primary` links are the same lightened primary as other links in dark. The outline badge uses `border-landing-border` (12% of the light foreground in dark), which stays visible as in other badges.

### Copy
| Key | English | French |
|-----|---------|--------|
| inventory.urlLabel | Link (optional) | Lien (facultatif) |
| inventory.urlPlaceholder | https://… | https://… |
| inventory.urlAffiliateHint | Amazon.fr links may include our partner tag. | Les liens Amazon.fr peuvent inclure notre identifiant partenaire. |
| inventory.openLink | View product | Voir le produit |
| inventory.opensInNewTab | (opens in a new tab) | (s'ouvre dans un nouvel onglet) |
| inventory.affiliateLabel | affiliate link | lien affilié |
| inventory.affiliateExplainer | We earn a small commission when you buy through a link marked "affiliate link". The price stays the same for you. Admins can turn this off. | Nous touchons une petite commission si vous achetez via un lien marqué « lien affilié ». Le prix ne change pas pour vous. Les admins peuvent désactiver cette option. |
| inventory.amazonDisclosure | As an Amazon Partner, Le petit monde earns from qualifying purchases. | En tant que Partenaire Amazon, Le petit monde réalise un bénéfice grâce aux achats remplissant les conditions requises. |
| buyList.* | reuse the `inventory` keys | réutiliser les clés `inventory` |
| admin.affiliate.title | Partner links | Liens partenaires |
| admin.affiliate.description | Amazon.fr links in the buy-list and inventory | Liens Amazon.fr de la liste d'achats et de l'inventaire |
| admin.affiliate.toggleLabel | Use partner links | Utiliser les liens partenaires |
| admin.affiliate.helpOn | Amazon.fr links go through Le petit monde, which earns a small commission. The price doesn't change for you. | Les liens Amazon.fr passent par Le petit monde, qui touche une petite commission. Le prix ne change pas pour vous. |
| admin.affiliate.helpOff | Links open directly, with no commission. | Les liens s'ouvrent directement, sans commission. |
| admin.affiliate.saved | Setting saved | Réglage enregistré |
| admin.affiliate.saveError | Couldn't save the setting. Try again. | Impossible d'enregistrer le réglage. Réessayez. |
| errors.invalidUrl | Invalid link (must start with https://) | Lien invalide (doit commencer par https://) |

The plan listed `settingsPage.babyCard.affiliateToggleLabel/Help`. The design places the toggle on the Admin page instead, so the keys live under `admin.affiliate.*`. The Amazon statement must stay word for word as given.

### Accessibility
- The "affiliate link" label is real text next to the link, read by screen readers in DOM order right after the link text. The link's accessible name is "View product, amazon.fr (opens in a new tab)".
- The label does not rely on color. Contrast: `text-landing-muted` on `landing-surface` is the pairing already used for secondary text in these rows.
- Link tap area 44px tall. Visible focus ring from the global focus style. Keyboard: the link comes before the stepper buttons in tab order.
- URL field: proper `Label`/`htmlFor`, `type="url"` for the mobile URL keyboard, error linked by `aria-describedby` and `aria-invalid`, and the error also announced with `role="alert"`.
- Switch: Base UI Switch gives `role="switch"` and `aria-checked`. The label is attached, so the name is "Use partner links". Help text is attached by `aria-describedby` and changes with the state. Space/Enter toggles.
- The disclosure icon is `aria-hidden`; the text carries the meaning.
- No new motion. The Switch thumb transition uses `motion-reduce:transition-none`.

### Questions
- Where a user lands when `/go/<id>` fails: a plain browser 404 in a new tab is cryptic. An option is to make the handler redirect failures to the buy-list with a `?linkError=1` param that shows a toast ("This link is no longer available"). It adds a code path, so it is not designed here. Decide whether you want it.
- Disclosure visibility rule: this design shows it only when at least one affiliate link is displayed. The plan says "when the flag is on". Confirm which one the legal check (open question 3) requires.
- The Admin page was chosen for the opt-out toggle. A non-admin member can't see or change it, but they do see the disclosure that explains it. Confirm that is enough.
- Should the displayed domain be shown for every link, including non-partner ones? Designed as yes (helps trust, and the "no cloaking" concern).
- Opt-out toggle is on by default for existing SaaS families (approved), but they get no announcement that it exists. Consider a one-time notice to admins when the flag is first turned on. Not designed.

## Risks and open questions

1. **Opt-out vs opt-in.** Approved text says "a setting to turn it off", so it's
   on by default. Confirm the default stays `true` for existing SaaS families
   (self-hosted is unaffected either way)
2. **Existing tag in a pasted Amazon URL:** plan leaves it untouched (don't take
   someone else's commission). Alternative: replace it. Decide
3. **Amazon Partenaires terms** (legal check before turning the flag on): the
   program reviews the "site" at signup and our pages are login-only; links must
   not be "cloaked". Our redirect shows the domain and is labelled, but confirm
   it's acceptable. Amazon also forbids links in emails/offline, so never put
   `/go` links in notification emails or push
4. **Network-based retailers (Vertbaudet, Aubert):** these usually require a
   network redirect domain that sets its own cookie. Probably fine since it's the
   network's cookie on their domain, set on navigation, but CNIL guidance should
   be checked before adding them. Out of scope for v1
5. Is a click counter worth having at all, or is Amazon's dashboard enough?
   Dropping it removes the table and the function (step 2 gets smaller)

## How to verify

- Flag **off** (self-hosted default): add a `https://www.amazon.fr/dp/…` link
  to an item. The buy-list shows a direct link to the exact stored URL, with no
  "lien affilié" label and no disclosure. `/go/<id>` 302s to the untagged URL
- Flag **on** + `AFFILIATE_AMAZON_FR_TAG=test-21`: the same item shows "lien
  affilié". Clicking it opens `amazon.fr/...&tag=test-21`, DevTools shows
  `Referrer-Policy: no-referrer` and a 302. `affiliate_click_daily` has +1 for
  today/`amazon_fr` and no other data
- Non-partner URL (`https://www.kiabi.com/...`) and `https://amazon.fr.evil.com/...`:
  direct link, no label, no tag
- URL with an existing `tag=` param: unchanged, not counted
- Family opt-out: admin turns it off. Links become direct, the label
  disappears, `/go` redirects without a tag
- Inventory modal rejects `javascript:alert(1)`, `ftp://…`,
  `https://user:pass@amazon.fr/`, and a 2,001-char URL
- **User without access:** a member of another baby (or a logged-out browser)
  opening `/go/<itemId>` gets 404 / login redirect; a viewer whose
  buy-list page is disabled by page settings gets 404. Query strings like
  `/go/<id>?url=https://evil.com` have no effect
- MCP `list_buy_list` returns the raw stored `url`
- `pnpm typecheck` and `pnpm lint` pass
