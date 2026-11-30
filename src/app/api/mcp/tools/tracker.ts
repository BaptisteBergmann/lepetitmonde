import 'server-only'
import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import { CARE_KINDS, CARE_LIMITS, REFLUX_SEVERITIES, type CareKind, type RefluxSeverity } from '@utils/care-events'
import {
  computeDayTotals,
  formatInZone,
  parseZonedDateTime,
  suggestNextSide,
  todayInZone,
  entryZone,
} from '@utils/care-time'
import {
  createCareEventCore,
  deleteCareEventCore,
  getTrackerDayCore,
  getTrackerDefaultTimeZoneCore,
  getTrackerNowCore,
  startCareTimerCore,
  stopCareTimerByKindCore,
  type CareEvent,
} from '@utils/care-core'
import { babyId, day, run, timeZone, zonedDateTime, type ToolContext } from './shared'

const side = z.enum(['left', 'right', 'both'])
const timerKind = z.enum(['sleep', 'breastfeed'])
const poopColor = z.enum(['black', 'green', 'yellow', 'brown', 'red', 'white'])
const poopTexture = z.enum(['liquid', 'seedy', 'soft', 'formed', 'hard'])
const refluxSeverity = z.enum(REFLUX_SEVERITIES as [RefluxSeverity, ...RefluxSeverity[]])

// Overrides the shared description: the tracker default is where the baby's latest entry was logged.
const trackerTimeZone = timeZone.describe(
  "IANA time zone. Defaults to the zone of the baby's latest tracker entry (America/Toronto, i.e. Montréal, when there is none)",
)

const TIME_HELP =
  "Times are ISO 8601 with Z or an offset, or local YYYY-MM-DDTHH:mm in timeZone (default: the zone of the baby's latest entry, America/Toronto (Montréal) when there is none). " +
  'timeZone is also saved with a new entry and should be where the baby is. ' +
  'For a relative time ("20 minutes ago") or a clock time ("3am"), call get_tracker_status first for now, today and timeZone, ' +
  'then resolve it yourself: a clock time said in the evening means earlier today, never tomorrow. Future times are rejected.'

// Every timestamp comes back as ISO UTC and as local wall-clock time in the entry's own
// zone, so the model doesn't redo the conversion.
function formatEntry(event: CareEvent) {
  const tz = entryZone(event)
  return {
    id: event.id,
    kind: event.kind,
    startedAt: event.started_at,
    startedLocal: formatInZone(new Date(event.started_at), tz),
    endedAt: event.ended_at,
    endedLocal: event.ended_at ? formatInZone(new Date(event.ended_at), tz) : null,
    timeZone: tz,
    ongoing: event.ongoing,
    side: event.breast_side,
    amountMl: event.amount_ml,
    pee: event.pee,
    poop: event.poop,
    poopColor: event.poop_color,
    poopTexture: event.poop_texture,
    refluxSeverity: event.reflux_severity,
    note: event.note,
    createdBy: event.created_by_name,
  }
}

function formatTotals(totals: ReturnType<typeof computeDayTotals>) {
  return {
    feedCount: totals.feedCount,
    bottleMl: totals.bottleMl,
    sleepMinutes: Math.floor(totals.sleepMs / 60_000),
    wetCount: totals.wetCount,
    dirtyCount: totals.dirtyCount,
    pumpCount: totals.pumpCount,
    pumpMl: totals.pumpMl,
    refluxCount: totals.refluxCount,
  }
}

export function registerTrackerTools(server: McpServer, ctx: ToolContext) {
  const { userId, admin } = ctx

  server.registerTool(
    'get_tracker_status',
    {
      title: 'Get tracker status',
      description:
        "Current tracker state for a baby: the current time (now, in ISO UTC), today's date and the time zone used, running sleep/breastfeed timers, " +
        "the last feed and last breastfeed, the last diaper change, the last pumping session (lastPumping), the last finished sleep (lastSleep; its end is when the baby woke up), the breast side to suggest next, and today's totals (wetCount and dirtyCount count diapers; a pee-and-poop diaper counts in both; pumpCount and pumpMl are the parent's pumping sessions and total expressed milk, which is not a feed and never counted in feedCount or bottleMl; refluxCount is the number of reflux episodes). Call it first when a time is given relative to now. " +
        "startedLocal and endedLocal are wall-clock times in the entry's own timeZone; today and the totals use the request timeZone for the day and each entry's own zone for its time of day.",
      inputSchema: z.object({ babyId, timeZone: trackerTimeZone }),
      annotations: { readOnlyHint: true },
    },
    ({ babyId, timeZone }) => run('get_tracker_status', { ...ctx, babyId }, async () => {
      const tz = timeZone ?? await getTrackerDefaultTimeZoneCore(admin, userId, babyId)
      const state = await getTrackerNowCore(admin, userId, babyId)
      const now = new Date(state.now)
      const today = todayInZone(tz, now)
      const events = await getTrackerDayCore(admin, userId, babyId, today)
      const totals = computeDayTotals(events, today, now)
      return {
        now: state.now,
        today,
        timeZone: tz,
        running: {
          sleep: state.ongoing.sleep ? formatEntry(state.ongoing.sleep) : null,
          breastfeed: state.ongoing.breastfeed ? formatEntry(state.ongoing.breastfeed) : null,
        },
        lastFeed: state.lastFeed ? formatEntry(state.lastFeed) : null,
        lastBreastfeed: state.lastBreastfeed ? formatEntry(state.lastBreastfeed) : null,
        lastDiaper: state.lastDiaper ? formatEntry(state.lastDiaper) : null,
        lastPumping: state.lastPumping ? formatEntry(state.lastPumping) : null,
        lastSleep: state.lastSleep ? formatEntry(state.lastSleep) : null,
        suggestedNextSide: suggestNextSide(state.lastBreastfeed),
        totalsToday: formatTotals(totals),
      }
    }),
  )

  server.registerTool(
    'list_tracker_entries',
    {
      title: 'List tracker entries',
      description:
        'Lists sleep, breastfeed, bottle, pumping, diaper and reflux entries that overlap a day (default today in timeZone), newest first, with the day totals ' +
        '(feeds, bottles, diapers, pumping and reflux count on the day they started, sleep is clamped to the day). Pumping is milk the parent expresses, not a feed. ' +
        "startedLocal and endedLocal are wall-clock times in the entry's own timeZone; the day and totals use the request timeZone for the day and each entry's own zone for its time of day.",
      inputSchema: z.object({ babyId, day: day.optional(), timeZone: trackerTimeZone }),
      annotations: { readOnlyHint: true },
    },
    ({ babyId, day, timeZone }) => run('list_tracker_entries', { ...ctx, babyId }, async () => {
      const tz = timeZone ?? await getTrackerDefaultTimeZoneCore(admin, userId, babyId)
      const now = new Date()
      const target = day ?? todayInZone(tz, now)
      const events = await getTrackerDayCore(admin, userId, babyId, target)
      return {
        day: target,
        timeZone: tz,
        entries: events.map((event) => formatEntry(event)),
        totals: formatTotals(computeDayTotals(events, target, now)),
      }
    }),
  )

  server.registerTool(
    'add_tracker_entry',
    {
      title: 'Add a tracker entry',
      description:
        'Logs a completed entry: a sleep (startedAt, endedAt), a breastfeed (side required, startedAt, endedAt), a bottle (amountMl), a diaper change (pee and/or poop, at least one; poopColor and poopTexture are optional and only valid with poop), a pumping session (the parent expressing milk, NOT a baby feed; amountMl and side are both optional) or a reflux / spit-up episode (refluxSeverity small, medium or large, optional). ' +
        'startedAt defaults to now; without endedAt the entry has no end. A sleep or breastfeed that is still going on should use start_tracker_timer instead. ' +
        TIME_HELP,
      inputSchema: z.object({
        babyId,
        kind: z.enum(CARE_KINDS as [CareKind, ...CareKind[]]),
        startedAt: zonedDateTime.optional(),
        endedAt: zonedDateTime.optional(),
        side: side.optional().describe('Required for breastfeed, optional for pumping'),
        amountMl: z.number().int().min(CARE_LIMITS.amountMin).max(CARE_LIMITS.amountMax).optional().describe('Bottle or pumping amount in ml'),
        pee: z.boolean().optional().describe('Diaper: it contained pee'),
        poop: z.boolean().optional().describe('Diaper: it contained poop'),
        poopColor: poopColor.optional().describe('Diaper, poop only'),
        poopTexture: poopTexture.optional().describe('Diaper, poop only'),
        refluxSeverity: refluxSeverity.optional().describe('Reflux: small, medium or large (optional)'),
        note: z.string().max(CARE_LIMITS.noteMax).optional(),
        timeZone: trackerTimeZone,
      }),
      annotations: { destructiveHint: false },
    },
    ({ babyId, kind, startedAt, endedAt, side, amountMl, pee, poop, poopColor, poopTexture, refluxSeverity, note, timeZone }) => run('add_tracker_entry', { ...ctx, babyId }, async () => {
      const tz = timeZone ?? await getTrackerDefaultTimeZoneCore(admin, userId, babyId)
      await createCareEventCore(admin, userId, babyId, {
        kind,
        startedAt: startedAt ? parseZonedDateTime(startedAt, tz).toISOString() : undefined,
        endedAt: endedAt ? parseZonedDateTime(endedAt, tz).toISOString() : undefined,
        side,
        amountMl,
        pee,
        poop,
        poopColor,
        poopTexture,
        refluxSeverity,
        note,
        timeZone: tz,
      }, tz)
      return 'Entry added.'
    }),
  )

  server.registerTool(
    'start_tracker_timer',
    {
      title: 'Start a timer',
      description:
        'Starts a running sleep or breastfeed timer (side is required for breastfeed). One timer per kind can run at a time; ' +
        'an already running one returns an error. startedAt defaults to now. ' + TIME_HELP,
      inputSchema: z.object({ babyId, kind: timerKind, side: side.optional(), startedAt: zonedDateTime.optional(), timeZone: trackerTimeZone }),
      annotations: { destructiveHint: false },
    },
    ({ babyId, kind, side, startedAt, timeZone }) => run('start_tracker_timer', { ...ctx, babyId }, async () => {
      const tz = timeZone ?? await getTrackerDefaultTimeZoneCore(admin, userId, babyId)
      await startCareTimerCore(admin, userId, babyId, kind, {
        side,
        startedAt: startedAt ? parseZonedDateTime(startedAt, tz).toISOString() : undefined,
        timeZone: tz,
      }, tz)
      return 'Timer started.'
    }),
  )

  server.registerTool(
    'stop_tracker_timer',
    {
      title: 'Stop a timer',
      description:
        'Stops the running sleep or breastfeed timer and ends it now. For a breastfeed, side optionally sets the final side. ' +
        'Does nothing if no such timer is running.',
      inputSchema: z.object({ babyId, kind: timerKind, side: side.optional() }),
      annotations: { destructiveHint: false, idempotentHint: true },
    },
    ({ babyId, kind, side }) => run('stop_tracker_timer', { ...ctx, babyId }, async () => {
      await stopCareTimerByKindCore(admin, userId, babyId, kind, { side })
      return 'Timer stopped (or none was running).'
    }),
  )

  server.registerTool(
    'delete_tracker_entry',
    {
      title: 'Delete a tracker entry',
      description: 'Permanently deletes a tracker entry (id from list_tracker_entries). This cannot be undone.',
      inputSchema: z.object({ babyId, entryId: z.uuid().describe('Entry id, from list_tracker_entries') }),
      annotations: { destructiveHint: true },
    },
    ({ babyId, entryId }) => run('delete_tracker_entry', { ...ctx, babyId }, async () => {
      await deleteCareEventCore(admin, userId, babyId, entryId)
      return 'Entry deleted.'
    }),
  )
}
