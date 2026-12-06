'use server'

import { createClient } from '@utils/supabase/server'
import { getAuthUser } from '@utils/supabase/auth'
import type { Enums } from '@utils/supabase/database.types'
import { actionError } from './errors'
import { getRequestTimeZone } from '../care-timezone'
import {
  createCareEventCore,
  deleteCareEventCore,
  getTrackerDayCore,
  getTrackerFirstDayCore,
  getTrackerRangeCore,
  getTrackerNowCore,
  startCareTimerCore,
  stopCareTimerCore,
  updateCareEventCore,
  type CareAnalyticsRow,
  type CareEvent,
  type TrackerNow,
} from '../care-core'
import { getTrackerForecastCore, type TrackerForecast } from '../care-forecast-core'
import { CareValidationError, type CareEventInput, type CareResult } from '../care-validation'

// Thin session wrappers: the logic and the tracker access check live in
// care-core.ts so the MCP endpoint applies the same rules. Types are
// re-exported from there (type-only, allowed in a server action file).
export type { CareAnalyticsRow, CareEvent, TrackerNow, TrackerForecast }

async function requireUserId() {
  const { data: { user } } = await getAuthUser()
  if (!user) throw await actionError('unauthenticated')
  return user.id
}

// Expected failures come back as `{ ok: false, error }` because thrown Server Action
// messages are masked in production; the client translates the key. Auth failures and
// unexpected errors still throw.
async function toResult(fn: () => Promise<void>): Promise<CareResult> {
  try {
    await fn()
    return { ok: true }
  } catch (err) {
    if (err instanceof CareValidationError) return { ok: false, error: err.key }
    throw err
  }
}

export async function getTrackerDay(babyId: string, day: string): Promise<CareEvent[]> {
  const userId = await requireUserId()
  return getTrackerDayCore(await createClient(), userId, babyId, day)
}

export async function getTrackerRange(babyId: string, from: string, to: string): Promise<CareAnalyticsRow[]> {
  const userId = await requireUserId()
  return getTrackerRangeCore(await createClient(), userId, babyId, from, to)
}

export async function getTrackerFirstDay(babyId: string): Promise<string | null> {
  const userId = await requireUserId()
  return getTrackerFirstDayCore(await createClient(), userId, babyId)
}

export async function getTrackerNow(babyId: string): Promise<TrackerNow> {
  const userId = await requireUserId()
  return getTrackerNowCore(await createClient(), userId, babyId)
}

// Next nap / next feed estimate. Free plans get `{ locked: true }` and no times.
export async function getTrackerForecast(babyId: string): Promise<TrackerForecast> {
  const userId = await requireUserId()
  return getTrackerForecastCore(await createClient(), userId, babyId, await getRequestTimeZone())
}

export async function startCareTimer(
  babyId: string,
  kind: Enums<'care_event_kind'>,
  opts: { side?: Enums<'breast_side'>; startedAt?: string; id?: string; timeZone?: string } = {},
): Promise<CareResult> {
  const userId = await requireUserId()
  return toResult(async () => startCareTimerCore(await createClient(), userId, babyId, kind, opts, await getRequestTimeZone()))
}

export async function stopCareTimer(babyId: string, eventId: string, opts: { side?: Enums<'breast_side'>; endedAt?: string } = {}): Promise<CareResult> {
  const userId = await requireUserId()
  return toResult(async () => stopCareTimerCore(await createClient(), userId, babyId, eventId, opts))
}

export async function createCareEvent(babyId: string, input: CareEventInput): Promise<CareResult> {
  const userId = await requireUserId()
  return toResult(async () => createCareEventCore(await createClient(), userId, babyId, input, await getRequestTimeZone()))
}

export async function updateCareEvent(babyId: string, eventId: string, input: CareEventInput): Promise<CareResult> {
  const userId = await requireUserId()
  return toResult(async () => updateCareEventCore(await createClient(), userId, babyId, eventId, input))
}

export async function deleteCareEvent(babyId: string, eventId: string): Promise<CareResult> {
  const userId = await requireUserId()
  return toResult(async () => deleteCareEventCore(await createClient(), userId, babyId, eventId))
}
