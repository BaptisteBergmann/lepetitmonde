// Whether partner links apply to one family right now: the server flag AND the
// family's own opt-out. Server-only so the flag can't be read from the client.
import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { getFeatures } from './features'
import { logger } from './logger'

export async function getAffiliateSettings(supabase: SupabaseClient, babyId: string) {
  const { affiliateLinks: flagOn } = await getFeatures()
  // Skip the query entirely when the flag is off (self-hosted).
  if (!flagOn) return { flagOn, familyEnabled: true, active: false }

  const { data, error } = await supabase
    .from('babies')
    .select('affiliate_links_enabled')
    .eq('id', babyId)
    .maybeSingle()
  if (error) logger.child({ function: getAffiliateSettings.name, babyId }).error(error, "Error fetching affiliate setting")

  // Fail closed: if the lookup fails, plain links are the safe answer.
  const familyEnabled = error ? false : (data?.affiliate_links_enabled ?? true)
  return { flagOn, familyEnabled, active: familyEnabled }
}
