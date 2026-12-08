// Deliberately NOT a 'use server' module: every function takes a userId and
// trusts it, so exporting them from an action file would make each one a
// publicly callable endpoint. They re-check tracker-page access themselves, so
// no caller (server action with the cookie client, MCP tool with the
// service-role client) can skip it. Only import from server code that has
// already authenticated the user.
import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { revalidatePath } from 'next/cache'
import type { Enums, Tables } from '@utils/supabase/database.types'
import { logger } from './logger'
import { actionError } from './actions/errors'
import { assertPageAccessForUser } from './member-access'
import { getDisplayName } from './users'
import { anyZoneDayWindow, entryZone, isValidDay, isValidTimeZone, todayInZone, zonedDayBoundsCached, type DayBounds } from './care-time'
import { FAMILY_TIME_ZONE } from './formatting'
import { CARE_ANALYTICS_MAX_DAYS, CARE_LIMITS, FEED_KINDS, TIMER_KINDS, type TimerKind } from './care-events'
import {
  CareValidationError,
  assertKind,
  assertNotInFuture,
  assertSide,
  parseTimestamp,
  validateCareFields,
  type CareEventInput,
} from './care-validation'

export type CareEvent = Tables<'care_events'> & { created_by_name: string | null }

export type TrackerNow = {
  now: string
  ongoing: Partial<Record<TimerKind, CareEvent>>
  lastFeed: CareEvent | null
  lastBreastfeed: CareEvent | null
  // Full event (not just a time): the details strip opens the edit modal on it.
  lastDiaper: CareEvent | null
  // Pumping is the parent's milk, never a feed: it has its own readout (tile hint).
  lastPumping: CareEvent | null
  // Tile hints: time since the last bottle, and since the last sleep ended (awake for).
  lastBottle: CareEvent | null
  lastSleep: CareEvent | null
}

// Narrow column set for analytics: no note, created_by or updated_by, so
// stats never expose who logged what.
export type CareAnalyticsRow = Pick<Tables<'care_events'>, 'kind' | 'started_at' | 'ended_at' | 'ongoing' | 'time_zone' | 'breast_side' | 'amount_ml' | 'pee' | 'poop' | 'reflux_severity'>

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/
const DAY_MS = 24 * 60 * 60 * 1000
const ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// The zone a client says it logs in, or `fallback` when missing/unknown. Not rejected:
// a browser can ship newer tzdata than this server's ICU, and the zone only affects
// display and day bucketing, never access.
function pickZone(value: unknown, fallback: string, contextLogger: typeof logger): string {
  if (typeof value === 'string' && isValidTimeZone(value)) return value
  if (value !== undefined && value !== null) contextLogger.info({ received: String(value).slice(0, 64), fallback }, 'Unknown time zone, using the fallback')
  return fallback
}

// Zone for an MCP call that gives none: where the baby's latest entry was logged, so a
// family abroad keeps logging in local time. FAMILY_TIME_ZONE only when nothing is logged.
export async function getTrackerDefaultTimeZoneCore(supabase: SupabaseClient, userId: string, babyId: string): Promise<string> {
  const contextLogger = logger.child({ function: getTrackerDefaultTimeZoneCore.name, babyId })
  await assertTrackerAccessForUser(supabase, userId, babyId)
  const { data, error } = await supabase
    .from('care_events')
    .select('time_zone')
    .eq('baby_id', babyId)
    .order('started_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error) { contextLogger.error(error, 'Error fetching latest entry zone'); throw error }
  return data && isValidTimeZone(data.time_zone) ? data.time_zone : FAMILY_TIME_ZONE
}

// Tracker page enabled for this baby and the member's level allowed by its
// role (viewers too when the page role is viewer).
export async function assertTrackerAccessForUser(supabase: SupabaseClient, userId: string, babyId: string) {
  if (typeof babyId !== 'string' || !ID_RE.test(babyId)) throw await actionError('unauthorized')
  return assertPageAccessForUser(supabase, userId, babyId, 'tracker')
}

// A contributor edits or deletes only what they logged. Admins act on anything; viewers
// (who only get here when an admin set the page to "Everyone") keep their old rights. Stopping
// a running timer is deliberately not covered: timers are shared, and a nanny must be able to
// stop the parent's.
async function assertMayChangeEntry(level: string, userId: string, createdBy: string | null) {
  if (level === 'contributor' && createdBy !== userId) throw await actionError('unauthorized')
}

function assertEventId(eventId: string) {
  if (typeof eventId !== 'string' || !ID_RE.test(eventId)) throw new CareValidationError('notFound')
}

// A client-generated row id (offline replay) is optional; when given it must be a UUID.
function parseClientId(id: unknown): string | undefined {
  if (id === undefined) return undefined
  if (typeof id !== 'string' || !ID_RE.test(id)) throw new CareValidationError('notFound')
  return id.toLowerCase()
}

// After a unique violation on an insert that carried a client id: true when that
// row already exists for this baby, meaning an earlier attempt landed and only
// its response was lost. Constraint names are not parsed on purpose.
async function clientRowExists(supabase: SupabaseClient, babyId: string, id: string): Promise<boolean> {
  const { data, error } = await supabase
    .from('care_events')
    .select('id')
    .eq('id', id)
    .eq('baby_id', babyId)
    .maybeSingle()
  if (error) throw error
  return !!data
}

// Creator names come from baby_access + users through the passed client;
// access was already checked by the caller.
async function withCreatorNames(supabase: SupabaseClient, babyId: string, rows: Tables<'care_events'>[]): Promise<CareEvent[]> {
  const contextLogger = logger.child({ function: withCreatorNames.name, babyId })
  const { data, error } = await supabase
    .from('baby_access')
    .select('user_id, nickname, users (first_name, last_name)')
    .eq('baby_id', babyId)

  if (error) contextLogger.error(error, 'Error fetching creator names')

  type Member = { user_id: string; nickname: string | null; users: Pick<Tables<'users'>, 'first_name' | 'last_name'> | Pick<Tables<'users'>, 'first_name' | 'last_name'>[] | null }
  const names = new Map<string, string>()
  for (const row of (data ?? []) as unknown as Member[]) {
    const user = [row.users ?? []].flat()[0]
    if (user) names.set(row.user_id, getDisplayName(user, row.nickname))
  }
  return rows.map((row) => ({ ...row, created_by_name: row.created_by ? (names.get(row.created_by) || null) : null }))
}

function revalidateTracker(babyId: string) {
  revalidatePath(`/baby/${babyId}/tracker`)
}

export async function getTrackerDayCore(supabase: SupabaseClient, userId: string, babyId: string, day: string): Promise<CareEvent[]> {
  const contextLogger = logger.child({ function: getTrackerDayCore.name, babyId, day })
  await assertTrackerAccessForUser(supabase, userId, babyId)
  if (typeof day !== 'string' || !DAY_RE.test(day)) throw await actionError('careInvalidTime')

  // Each row is judged against `day` in its own zone, so fetch the widest window any zone
  // can map to that day, with 24h before it: an entry can last at most 24h, so anything
  // that began earlier can't reach into this day (running timers are shown in the now panel).
  const window = anyZoneDayWindow(day)
  const { data, error } = await supabase
    .from('care_events')
    .select('*')
    .eq('baby_id', babyId)
    .gte('started_at', new Date(window.start.getTime() - DAY_MS).toISOString())
    .lt('started_at', window.end.toISOString())
    .order('started_at', { ascending: false })

  if (error) { contextLogger.error(error, 'Error fetching care events'); throw error }

  const cache = new Map<string, DayBounds>()
  const rows = data.filter((e) => {
    const bounds = zonedDayBoundsCached(day, entryZone(e), cache)
    if (new Date(e.started_at).getTime() >= bounds.end.getTime()) return false
    if (e.ongoing) return true
    return new Date(e.ended_at ?? e.started_at).getTime() >= bounds.start.getTime()
  })

  contextLogger.debug({ count: rows.length }, 'Care events received')
  return withCreatorNames(supabase, babyId, rows)
}

// PostgREST caps a response at max_rows (1000), so page until a short page.
const RANGE_PAGE_SIZE = 1000

export async function getTrackerRangeCore(
  supabase: SupabaseClient,
  userId: string,
  babyId: string,
  from: string,
  to: string,
): Promise<CareAnalyticsRow[]> {
  const contextLogger = logger.child({ function: getTrackerRangeCore.name, babyId, from, to })
  await assertTrackerAccessForUser(supabase, userId, babyId)
  if (typeof from !== 'string' || typeof to !== 'string' || !isValidDay(from) || !isValidDay(to) || from > to) {
    throw await actionError('careInvalidTime')
  }
  const spanDays = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS) + 1
  if (spanDays > CARE_ANALYTICS_MAX_DAYS) throw await actionError('careInvalidTime')

  // Same 24h look-back as the day read: an entry lasts at most 24h, so
  // anything that began earlier can't reach into the range.
  // Widened to any zone's version of the range; the analytics code buckets each row in its own zone.
  const startIso = new Date(anyZoneDayWindow(from).start.getTime() - DAY_MS).toISOString()
  const endIso = anyZoneDayWindow(to).end.toISOString()

  const rows: CareAnalyticsRow[] = []
  for (let offset = 0; ; offset += RANGE_PAGE_SIZE) {
    const { data, error } = await supabase
      .from('care_events')
      .select('kind, started_at, ended_at, ongoing, time_zone, breast_side, amount_ml, pee, poop, reflux_severity')
      .eq('baby_id', babyId)
      .gte('started_at', startIso)
      .lt('started_at', endIso)
      .order('started_at', { ascending: true })
      .order('id', { ascending: true })
      .range(offset, offset + RANGE_PAGE_SIZE - 1)

    if (error) { contextLogger.error(error, 'Error fetching care events range'); throw error }
    rows.push(...data)
    if (data.length < RANGE_PAGE_SIZE) break
  }

  contextLogger.debug({ count: rows.length }, 'Care events range received')
  return rows
}

// Local day of the baby's first entry, or null when nothing is logged (drives "all").
export async function getTrackerFirstDayCore(supabase: SupabaseClient, userId: string, babyId: string): Promise<string | null> {
  const contextLogger = logger.child({ function: getTrackerFirstDayCore.name, babyId })
  await assertTrackerAccessForUser(supabase, userId, babyId)

  const { data, error } = await supabase
    .from('care_events')
    .select('started_at, time_zone')
    .eq('baby_id', babyId)
    .order('started_at', { ascending: true })
    .limit(1)
    .maybeSingle()

  if (error) { contextLogger.error(error, 'Error fetching first care event'); throw error }
  if (!data) return null
  return todayInZone(entryZone(data), new Date(data.started_at))
}

export async function getTrackerNowCore(supabase: SupabaseClient, userId: string, babyId: string): Promise<TrackerNow> {
  const contextLogger = logger.child({ function: getTrackerNowCore.name, babyId })
  await assertTrackerAccessForUser(supabase, userId, babyId)

  const [ongoingRes, lastFeedRes, lastBreastRes, lastDiaperRes, lastPumpingRes, lastBottleRes, lastSleepRes] = await Promise.all([
    supabase.from('care_events').select('*').eq('baby_id', babyId).eq('ongoing', true),
    supabase.from('care_events').select('*').eq('baby_id', babyId).in('kind', [...FEED_KINDS])
      .eq('ongoing', false).order('started_at', { ascending: false }).limit(1),
    supabase.from('care_events').select('*').eq('baby_id', babyId).eq('kind', 'breastfeed')
      .eq('ongoing', false).order('started_at', { ascending: false }).limit(1),
    supabase.from('care_events').select('*').eq('baby_id', babyId).eq('kind', 'diaper')
      .order('started_at', { ascending: false }).limit(1),
    supabase.from('care_events').select('*').eq('baby_id', babyId).eq('kind', 'pumping')
      .order('started_at', { ascending: false }).limit(1),
    supabase.from('care_events').select('*').eq('baby_id', babyId).eq('kind', 'bottle')
      .order('started_at', { ascending: false }).limit(1),
    supabase.from('care_events').select('*').eq('baby_id', babyId).eq('kind', 'sleep')
      .eq('ongoing', false).not('ended_at', 'is', null).order('ended_at', { ascending: false }).limit(1),
  ])

  for (const res of [ongoingRes, lastFeedRes, lastBreastRes, lastDiaperRes, lastPumpingRes, lastBottleRes, lastSleepRes]) {
    if (res.error) { contextLogger.error(res.error, 'Error fetching tracker state'); throw res.error }
  }

  // Look rows up by id rather than by position in the combined array, so adding a
  // query can't silently shift which result a field reads.
  const named = await withCreatorNames(supabase, babyId, [
    ...ongoingRes.data!,
    ...lastFeedRes.data!,
    ...lastBreastRes.data!,
    ...lastDiaperRes.data!,
    ...lastPumpingRes.data!,
    ...lastBottleRes.data!,
    ...lastSleepRes.data!,
  ])
  const byId = new Map<string, CareEvent>()
  for (const event of named) byId.set(event.id, event)
  const first = (rows: Tables<'care_events'>[]) => (rows.length ? (byId.get(rows[0].id) ?? null) : null)

  const ongoing: TrackerNow['ongoing'] = {}
  for (const row of ongoingRes.data!) {
    const event = byId.get(row.id)
    if (event && (TIMER_KINDS as readonly string[]).includes(event.kind)) ongoing[event.kind as TimerKind] = event
  }

  return {
    now: new Date().toISOString(),
    ongoing,
    lastFeed: first(lastFeedRes.data!),
    lastBreastfeed: first(lastBreastRes.data!),
    lastDiaper: first(lastDiaperRes.data!),
    lastPumping: first(lastPumpingRes.data!),
    lastBottle: first(lastBottleRes.data!),
    lastSleep: first(lastSleepRes.data!),
  }
}

export async function startCareTimerCore(
  supabase: SupabaseClient,
  userId: string,
  babyId: string,
  kind: Enums<'care_event_kind'>,
  opts: { side?: Enums<'breast_side'>; startedAt?: string; id?: string; timeZone?: string },
  // Used when opts.timeZone is missing or unknown; every caller picks its own.
  fallbackTz: string,
): Promise<void> {
  const contextLogger = logger.child({ function: startCareTimerCore.name, babyId, kind })
  await assertTrackerAccessForUser(supabase, userId, babyId)

  const validKind = await assertKind(kind)
  if (!(TIMER_KINDS as readonly string[]).includes(validKind)) throw new CareValidationError('invalidKind')
  const side = validKind === 'breastfeed' ? await assertSide(opts?.side) : null
  const id = parseClientId(opts?.id)

  const now = new Date()
  let startedAt = now
  if (opts?.startedAt !== undefined) {
    startedAt = await parseTimestamp(opts.startedAt)
    await assertNotInFuture(startedAt, now)
  }

  const { error } = await supabase.from('care_events').insert({
    ...(id ? { id } : {}),
    baby_id: babyId,
    kind: validKind,
    started_at: startedAt.toISOString(),
    ongoing: true,
    breast_side: side,
    time_zone: pickZone(opts?.timeZone, fallbackTz, contextLogger),
    created_by: userId,
  })

  if (error) {
    // 23505 is overloaded once clients send ids: the same row replayed (success) or the
    // partial unique index (another parent already started this timer).
    if (error.code === '23505') {
      if (id && await clientRowExists(supabase, babyId, id)) {
        contextLogger.info('Timer start already applied')
        revalidateTracker(babyId)
        return
      }
      contextLogger.info('Timer already running')
      revalidateTracker(babyId)
      throw new CareValidationError('alreadyRunning')
    }
    contextLogger.error(error, 'Error starting care timer')
    throw error
  }

  contextLogger.info('Care timer started')
  revalidateTracker(babyId)
}

// The zone of a timer is the one it was started in: stopping never sends time_zone
// (and the column has no UPDATE grant, so sending it would fail).
async function stopRunningTimer(
  supabase: SupabaseClient,
  userId: string,
  babyId: string,
  match: { eventId: string } | { kind: TimerKind },
  sideInput: unknown,
  endedAtInput?: string,
): Promise<void> {
  const contextLogger = logger.child({ function: stopRunningTimer.name, babyId, ...match })
  const side = sideInput !== undefined ? await assertSide(sideInput) : undefined
  // The tap time of an offline stop; omitted means the server's now (MCP, online UI).
  let requestedEnd: Date | undefined
  if (endedAtInput !== undefined) {
    requestedEnd = await parseTimestamp(endedAtInput)
    await assertNotInFuture(requestedEnd, new Date())
  }

  let query = supabase
    .from('care_events')
    .select('id, kind, started_at')
    .eq('baby_id', babyId)
    .eq('ongoing', true)
  query = 'eventId' in match ? query.eq('id', match.eventId) : query.eq('kind', match.kind)
  const { data: running, error: fetchError } = await query.maybeSingle()

  if (fetchError) { contextLogger.error(fetchError, 'Error fetching running timer'); throw fetchError }
  // The other parent already stopped it (or it never existed for this baby). By id the UI
  // must say so; by kind (MCP) stays idempotent.
  if (!running) {
    revalidateTracker(babyId)
    if ('eventId' in match) throw new CareValidationError('alreadyStopped')
    return
  }

  const startedMs = new Date(running.started_at).getTime()
  const endedMs = Math.min(requestedEnd?.getTime() ?? Date.now(), startedMs + CARE_LIMITS.maxDurationMs)

  const { data: stopped, error } = await supabase
    .from('care_events')
    .update({
      ongoing: false,
      ended_at: new Date(Math.max(endedMs, startedMs)).toISOString(),
      updated_at: new Date().toISOString(),
      updated_by: userId,
      ...(side && running.kind === 'breastfeed' ? { breast_side: side } : {}),
    })
    .eq('id', running.id)
    .eq('baby_id', babyId)
    .eq('ongoing', true)
    .select('id')
    .maybeSingle()

  if (error) { contextLogger.error(error, 'Error stopping care timer'); throw error }
  // Lost the race between the fetch and the update.
  if (!stopped) {
    revalidateTracker(babyId)
    if ('eventId' in match) throw new CareValidationError('alreadyStopped')
    return
  }

  contextLogger.info('Care timer stopped')
  revalidateTracker(babyId)
}

export async function stopCareTimerCore(
  supabase: SupabaseClient,
  userId: string,
  babyId: string,
  eventId: string,
  opts: { side?: Enums<'breast_side'>; endedAt?: string } = {},
): Promise<void> {
  await assertTrackerAccessForUser(supabase, userId, babyId)
  assertEventId(eventId)
  await stopRunningTimer(supabase, userId, babyId, { eventId }, opts?.side, opts?.endedAt)
}

// For callers that don't know the row id (MCP): the unique partial index
// allows one running timer per kind and baby.
export async function stopCareTimerByKindCore(
  supabase: SupabaseClient,
  userId: string,
  babyId: string,
  kind: Enums<'care_event_kind'>,
  opts: { side?: Enums<'breast_side'> } = {},
): Promise<void> {
  await assertTrackerAccessForUser(supabase, userId, babyId)
  const validKind = await assertKind(kind)
  if (!(TIMER_KINDS as readonly string[]).includes(validKind)) throw new CareValidationError('invalidKind')
  await stopRunningTimer(supabase, userId, babyId, { kind: validKind as TimerKind }, opts?.side)
}

export async function createCareEventCore(supabase: SupabaseClient, userId: string, babyId: string, input: CareEventInput, fallbackTz: string): Promise<void> {
  const contextLogger = logger.child({ function: createCareEventCore.name, babyId })
  await assertTrackerAccessForUser(supabase, userId, babyId)

  const kind = await assertKind(input?.kind)
  const fields = await validateCareFields(input, kind)
  const id = parseClientId(input?.id)

  const { error } = await supabase.from('care_events').insert({
    ...(id ? { id } : {}),
    ...fields,
    ended_at: fields.ended_at ?? null,
    time_zone: pickZone(input?.timeZone, fallbackTz, contextLogger),
    baby_id: babyId,
    ongoing: false,
    created_by: userId,
  })

  if (error) {
    // Same id already stored for this baby: an earlier attempt landed, so this retry is a no-op.
    if (error.code === '23505' && id && await clientRowExists(supabase, babyId, id)) {
      contextLogger.info({ kind }, 'Care event already created')
      revalidateTracker(babyId)
      return
    }
    contextLogger.error(error, 'Error creating care event')
    throw error
  }

  contextLogger.info({ kind }, 'Care event created')
  revalidateTracker(babyId)
}

// time_zone is deliberately never sent here: the zone is fixed at insert and the column has
// no UPDATE grant, so sending it would fail the web edit.
export async function updateCareEventCore(supabase: SupabaseClient, userId: string, babyId: string, eventId: string, input: CareEventInput): Promise<void> {
  const contextLogger = logger.child({ function: updateCareEventCore.name, babyId, eventId })
  const level = await assertTrackerAccessForUser(supabase, userId, babyId)
  assertEventId(eventId)

  const { data: existing, error: fetchError } = await supabase
    .from('care_events')
    .select('id, kind, ongoing, created_by')
    .eq('id', eventId)
    .eq('baby_id', babyId)
    .maybeSingle()

  if (fetchError) { contextLogger.error(fetchError, 'Error fetching care event'); throw fetchError }
  if (!existing) throw new CareValidationError('notFound')
  await assertMayChangeEntry(level, userId, existing.created_by)

  // The kind can't change; it's taken from the stored row, not the payload.
  const fields = await validateCareFields(input, existing.kind, { ongoing: existing.ongoing, isUpdate: true })

  // Column-level UPDATE grant: never send id, baby_id, created_by or created_at.
  // ended_at is only sent when the caller supplied it (running entries and
  // omitted values keep the stored end). `ongoing` in the filter turns a
  // concurrent stop by the other parent into a conflict instead of a lost write.
  const { data: updated, error } = await supabase
    .from('care_events')
    .update({
      started_at: fields.started_at,
      ...(fields.ended_at !== undefined ? { ended_at: fields.ended_at } : {}),
      breast_side: fields.breast_side,
      amount_ml: fields.amount_ml,
      pee: fields.pee,
      poop: fields.poop,
      poop_color: fields.poop_color,
      poop_texture: fields.poop_texture,
      reflux_severity: fields.reflux_severity,
      note: fields.note,
      updated_at: new Date().toISOString(),
      updated_by: userId,
    })
    .eq('id', eventId)
    .eq('baby_id', babyId)
    .eq('ongoing', existing.ongoing)
    .select('id')
    .maybeSingle()

  if (error) { contextLogger.error(error, 'Error updating care event'); throw error }
  if (!updated) {
    revalidateTracker(babyId)
    throw new CareValidationError('conflict')
  }

  contextLogger.info('Care event updated')
  revalidateTracker(babyId)
}

export async function deleteCareEventCore(supabase: SupabaseClient, userId: string, babyId: string, eventId: string): Promise<void> {
  const contextLogger = logger.child({ function: deleteCareEventCore.name, babyId, eventId })
  const level = await assertTrackerAccessForUser(supabase, userId, babyId)
  assertEventId(eventId)

  if (level === 'contributor') {
    const { data: existing, error: fetchError } = await supabase
      .from('care_events')
      .select('created_by')
      .eq('id', eventId)
      .eq('baby_id', babyId)
      .maybeSingle()

    if (fetchError) { contextLogger.error(fetchError, 'Error fetching care event'); throw fetchError }
    if (!existing) throw new CareValidationError('notFound')
    await assertMayChangeEntry(level, userId, existing.created_by)
  }

  const { data, error } = await supabase
    .from('care_events')
    .delete()
    .eq('id', eventId)
    .eq('baby_id', babyId)
    .select('id')
    .maybeSingle()

  if (error) { contextLogger.error(error, 'Error deleting care event'); throw error }
  if (!data) {
    revalidateTracker(babyId)
    throw new CareValidationError('notFound')
  }

  contextLogger.info('Care event deleted')
  revalidateTracker(babyId)
}
