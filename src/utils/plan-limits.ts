// Plan gating shared by the paid-tier features (On this day, recaps, sleep
// window, pediatrician PDF...). Server-only: the answer must never come from
// the client.
//
// Usage, from a loader or Server Component that has ALREADY checked that the
// current user belongs to `babyId`:
//
//   const isFull = await hasFeature(babyId, 'on_this_day_full')
//
// `false` means "show the Free subset plus an UpgradeNote" (see
// src/components/upgrade_note.tsx). Never hide content that exists elsewhere in
// the app: the limit applies to the premium view, not to the family's data.
import 'server-only'

// Add a key here when a new feature gets a Free/Pro split.
export type PlanFeature = 'on_this_day_full' | 'recap_full' | 'recap_yearly' | 'sleep_prediction' | 'tracker_norms_history' | 'pediatrician_pdf'

// Takes a babyId, not an ownerId, because `babies.owner_id` doesn't exist yet:
// when billing lands (saas-polish.md #6) the owner -> plan lookup happens in
// here and no call site changes. `checkLimit` will live next to this function.
//
// Stub until then: always true, which is also the final behaviour when
// ENABLE_BILLING is off (self-hosted gets everything).
//
// Dev only: DEV_FORCE_FREE_PLAN=true makes every feature false so the locked
// state can be tested. Ignored in production builds.
export async function hasFeature(babyId: string, feature: PlanFeature): Promise<boolean> {
  void babyId
  void feature
  if (process.env.NODE_ENV !== 'production' && process.env.DEV_FORCE_FREE_PLAN === 'true') return false
  return true
}
