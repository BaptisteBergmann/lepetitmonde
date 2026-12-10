"use server"
import { createClient } from "@utils/supabase/server"
import { cache } from "react"
import { revalidatePath } from "next/cache"
import { logger } from "@utils/logger"
import { getUserAccess } from "./users"
import { assertIsAdmin } from "./access"
import { actionError } from "./errors"
import { getFeatures } from "../features"

export const getBabiesList = cache(async () => {
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return []

  const { data: babies, error } = await supabase
    .from('babies')
    .select('*, baby_access!inner (*)')
    .eq('baby_access.user_id', user.id)

  if (error) {
    const contextLogger = logger.child({ function: 'getBabiesList', userId: user.id })
    contextLogger.error({ err: error }, "Failed to fetch babies list")
    return []
  }

  return babies
})

export const getBaby = cache(async (babyId: string) => {
  const supabase = await createClient()

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return []

  // Members only: non-members get the same "not found" result as signed-out callers.
  const access = await getUserAccess(babyId)
  if (Array.isArray(access)) return []

  const { data: baby, error } = await supabase
    .from('babies')
    .select('*')
    .eq("id", babyId)
    .single()

  if (error) {
    logger.child({ function: 'getBaby', babyId }).error(error, "Error fetching baby")
    return []
  }

  return baby
})


const BABY_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// Per-family opt-out for partner links on the buy-list. Admins only, and only
// meaningful while the server flag is on (the toggle isn't rendered otherwise).
export async function setAffiliateLinksEnabled(babyId: string, enabled: boolean) {
  if (typeof babyId !== 'string' || !BABY_ID_RE.test(babyId) || typeof enabled !== 'boolean') throw await actionError('invalidInput')

  const supabase = await createClient()
  await assertIsAdmin(supabase, babyId)
  if (!(await getFeatures()).affiliateLinks) throw await actionError('unauthorized')

  const contextLogger = logger.child({ function: setAffiliateLinksEnabled.name, babyId })

  const { error } = await supabase
    .from('babies')
    .update({ affiliate_links_enabled: enabled })
    .eq('id', babyId)

  if (error) { contextLogger.error(error, "Error updating affiliate links setting"); throw error }
  contextLogger.info({ enabled }, "Affiliate links setting updated")

  revalidatePath(`/baby/${babyId}/buy-list`)
  revalidatePath(`/baby/${babyId}/inventory`)
  revalidatePath(`/baby/${babyId}/admin`, 'layout')
}
