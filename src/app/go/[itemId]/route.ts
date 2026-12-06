import { NextResponse, type NextRequest } from 'next/server'
import { notFound } from 'next/navigation'
import { getAuthUser } from '@utils/supabase/auth'
import { createAdminClient } from '@utils/supabase/admin'
import { logger } from '@utils/logger'
import { ActionError } from '@utils/actions/errors'
import { assertPageAccessForUser } from '@utils/member-access'
import { applyAffiliateTag, getAffiliatePartner, parseItemUrl } from '@utils/affiliate'
import { getAffiliateSettings } from '@utils/affiliate-settings'

const ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// Outbound redirect for an inventory item's shop link. The only possible
// destination is the url stored on that item (never a query string or header),
// so this isn't an open redirect. A missing item, no access and a bad url all
// answer the same 404, so item ids can't be probed.
export async function GET(_request: NextRequest, { params }: { params: Promise<{ itemId: string }> }) {
  const { itemId } = await params
  const contextLogger = logger.child({ function: 'GET', route: '/go/[itemId]' })

  if (!ID_RE.test(itemId)) notFound()

  // The proxy already sends anonymous users to /login; never rely on it alone.
  const { data: { user } } = await getAuthUser()
  if (!user) notFound()

  // Service role: the item is looked up by id alone to learn its baby, and the
  // click counter is service-role only. Access is checked right below.
  const admin = createAdminClient()
  const { data: item, error } = await admin
    .from('inventory_items')
    .select('id, baby_id, url, quantity_owned, quantity_target')
    .eq('id', itemId)
    .maybeSingle()
  if (error) {
    contextLogger.error(error, "Error fetching inventory item")
    return new NextResponse(null, { status: 500 })
  }
  if (!item) notFound()

  // Membership plus page access for the page the link is shown on: the buy-list
  // (any member) or the inventory (admins). A disabled page blocks both ways.
  let allowed = false
  try {
    for (const pageId of ['buy-list', 'inventory'] as const) {
      try {
        const level = await assertPageAccessForUser(admin, user.id, item.baby_id, pageId)
        // Non-admins only see the buy-list, which lists just the items still
        // needed; an item off that list must answer like a missing one.
        const onBuyList = item.quantity_target !== null && item.quantity_target > item.quantity_owned
        if (pageId === 'buy-list' && level !== 'admin' && !onBuyList) continue
        allowed = true
        break
      } catch (err) {
        if (!(err instanceof ActionError)) throw err
      }
    }
  } catch (err) {
    contextLogger.error(err, "Error checking item access")
    return new NextResponse(null, { status: 500 })
  }
  if (!allowed) {
    contextLogger.warn({ itemId }, "Blocked outbound link")
    notFound()
  }

  const stored = item.url ? parseItemUrl(item.url) : null
  if (!stored) {
    contextLogger.warn({ itemId }, "Item has no valid url")
    notFound()
  }

  let destination = stored
  const { active } = await getAffiliateSettings(admin, item.baby_id)
  const partner = active ? getAffiliatePartner(stored) : null
  const tagged = partner ? applyAffiliateTag(stored, partner) : null

  if (partner && tagged) {
    destination = tagged
    // Anonymous daily count only; a counting failure must not break the link.
    const { error: counterError } = await admin.rpc('increment_affiliate_click', { p_partner: partner.id })
    if (counterError) contextLogger.error(counterError, "Error counting affiliate click")
    else contextLogger.info({ partner: partner.id }, "Affiliate redirect")
  }

  // 302, not 301: browsers cache a 301 and would skip the tag, the counter and
  // any later opt-out.
  const response = NextResponse.redirect(destination, 302)
  // Keeps /go/<itemId> (and so the baby) out of the retailer's logs.
  response.headers.set('Referrer-Policy', 'no-referrer')
  response.headers.set('Cache-Control', 'no-store')
  response.headers.set('X-Robots-Tag', 'noindex')
  return response
}
