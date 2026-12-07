'use server'

import { createClient } from '@utils/supabase/server'
import { getAuthUser } from '@utils/supabase/auth'
import { actionError } from './errors'
import { getRequestTimeZone } from '../care-timezone'
import { assertHealthAccessForUser } from '../health-core'
import { hasFeature } from '../plan-limits'
import { computeReportDefaults, type ReportDefaults } from '../report/report-data'

export type ReportDefaultsResult = { locked: true } | ({ locked: false } & ReportDefaults)

// What the "Prepare the visit" dialog opens on. Admin only, like the PDF route; a Free plan
// gets `{ locked: true }` and nothing else, so the client never receives data it can't use.
// Only booleans, an enum and dates: no names and no measurements.
export async function getReportDefaults(babyId: string): Promise<ReportDefaultsResult> {
  const { data: { user } } = await getAuthUser()
  if (!user) throw await actionError('unauthenticated')
  const supabase = await createClient()
  await assertHealthAccessForUser(supabase, user.id, babyId, { write: 'profile' })
  if (!(await hasFeature(babyId, 'pediatrician_pdf'))) return { locked: true }
  return { locked: false, ...(await computeReportDefaults(supabase, user.id, babyId, await getRequestTimeZone())) }
}
