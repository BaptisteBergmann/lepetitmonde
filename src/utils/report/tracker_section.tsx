import { Text, View } from '@react-pdf/renderer'
import type { ReportData, ReportTracker } from './report-data'
import type { ReportContext } from './report-i18n'
import { SectionHeading } from './growth_section'
import { COLORS, styles } from './styles'

const NONE = '—'
const WEEK = { week: '24%', sleep: '18%', feeds: '16%', ml: '18%', wet: '12%', dirty: '12%' } as const

type Figure = { label: string; value: string; sub?: string }

function FigureGrid({ figures }: { figures: Figure[] }) {
  const rows: Figure[][] = []
  for (let i = 0; i < figures.length; i += 4) rows.push(figures.slice(i, i + 4))
  return (
    <View>
      {rows.map((row, r) => (
        <View key={r} style={{ flexDirection: 'row', marginBottom: 8 }} wrap={false}>
          {[0, 1, 2, 3].map((c) => {
            const f = row[c]
            return (
              <View
                key={c}
                style={{
                  width: '25%',
                  paddingLeft: c === 0 ? 0 : 8,
                  borderLeftWidth: c === 0 || !f ? 0 : 0.5,
                  borderLeftColor: COLORS.hairline,
                }}
              >
                {f ? (
                  <>
                    <Text style={{ fontSize: 7.5, color: COLORS.secondary, textTransform: 'uppercase', letterSpacing: 0.3 }}>{f.label}</Text>
                    <Text style={{ fontSize: 14, fontWeight: 700 }}>{f.value}</Text>
                    {f.sub ? <Text style={styles.caption}>{f.sub}</Text> : null}
                  </>
                ) : null}
              </View>
            )
          })}
        </View>
      ))}
    </View>
  )
}

function buildFigures(tracker: ReportTracker, ctx: ReportContext) {
  const { t } = ctx
  const s = tracker.summary
  const n = (value: number | null, digits = 1) => (value === null ? NONE : ctx.decimal(value, digits))
  const dur = (value: number | null) => (value === null ? NONE : ctx.duration(value))

  const main: Figure[] = []
  if (s.hasSleep) {
    main.push({
      label: t('tracker.sleep'),
      value: dur(s.avgSleepMs),
      sub: s.avgDaySleepMs !== null && s.avgNightSleepMs !== null
        ? `${t('tracker.daySleep', { value: ctx.duration(s.avgDaySleepMs) })} · ${t('tracker.nightSleep', { value: ctx.duration(s.avgNightSleepMs) })}`
        : undefined,
    })
    main.push({ label: t('tracker.naps'), value: n(s.avgNapCount) })
    main.push({ label: t('tracker.longestStretch'), value: dur(s.avgLongestStretchMs) })
  }
  if (s.hasBreastfeed || s.hasBottle) {
    main.push({
      label: t('tracker.feeds'),
      value: n(s.avgFeedCount),
      sub: `${t('tracker.breastfeeds', { value: n(tracker.avgBreastfeedCount) })} · ${t('tracker.bottles', { value: n(tracker.avgBottleCount) })}`,
    })
  }
  if (s.hasDiaper) {
    main.push({ label: t('tracker.wet'), value: n(s.avgWetCount) })
    main.push({ label: t('tracker.dirty'), value: n(s.avgDirtyCount) })
  }
  if (s.hasBottle && s.avgBottleMl !== null) main.push({ label: t('tracker.mlPerDay'), value: `${ctx.decimal(s.avgBottleMl, 0)} ml` })
  if (s.medianIntervalMs !== null) main.push({ label: t('tracker.medianInterval'), value: ctx.duration(s.medianIntervalMs) })

  // Pumping and reflux only when they were logged at all.
  const extra: Figure[] = []
  if (s.hasPumping) {
    extra.push({
      label: t('tracker.pumping'),
      value: n(s.avgPumpCount),
      sub: s.avgPumpMl ? `${ctx.decimal(s.avgPumpMl, 0)} ml` : undefined,
    })
  }
  if (s.hasReflux) {
    const sev = tracker.refluxSeverity
    extra.push({
      label: t('tracker.reflux'),
      value: n(s.avgRefluxCount),
      sub: sev.small + sev.medium + sev.large > 0 ? t('tracker.severity', { small: sev.small, medium: sev.medium, large: sev.large }) : undefined,
    })
  }
  return { main, extra }
}

function Details({ tracker, ctx }: { tracker: ReportTracker; ctx: ReportContext }) {
  const { t } = ctx
  const s = tracker.summary
  const items: [string, string][] = []
  const sideTotal = s.sides.left + s.sides.both + s.sides.right
  if (s.hasBreastfeed && sideTotal > 0) items.push([t('tracker.sides'), t('tracker.sidesValue', s.sides)])
  if (s.avgBreastfeedMs !== null) items.push([t('tracker.avgBreastfeed'), ctx.duration(s.avgBreastfeedMs)])
  if (s.avgMlPerBottle !== null) items.push([t('tracker.mlPerBottle'), `${ctx.decimal(s.avgMlPerBottle, 0)} ml`])
  if (items.length === 0) return null
  return (
    <View style={{ marginTop: 2 }} wrap={false}>
      {items.map(([label, value]) => (
        <View key={label} style={[styles.tableRow, { justifyContent: 'space-between' }]}>
          <Text>{label}</Text>
          <Text style={styles.bold}>{value}</Text>
        </View>
      ))}
    </View>
  )
}

function WeeklyTable({ tracker, ctx }: { tracker: ReportTracker; ctx: ReportContext }) {
  const { t } = ctx
  const weeks = tracker.weeks
  if (!weeks) return null
  const anyPartial = weeks.some((w) => w.entryDays < 7)
  return (
    <View style={{ marginTop: 8 }}>
      <View style={styles.tableHeader} minPresenceAhead={40}>
        <Text style={[styles.cell, { width: WEEK.week }]}>{t('tracker.weekly')}</Text>
        <Text style={[styles.cell, styles.right, { width: WEEK.sleep }]}>{t('tracker.weekSleep')}</Text>
        <Text style={[styles.cell, styles.right, { width: WEEK.feeds }]}>{t('tracker.weekFeeds')}</Text>
        <Text style={[styles.cell, styles.right, { width: WEEK.ml }]}>{t('tracker.weekMl')}</Text>
        <Text style={[styles.cell, styles.right, { width: WEEK.wet }]}>{t('tracker.weekWet')}</Text>
        <Text style={[styles.cell, styles.right, { width: WEEK.dirty }]}>{t('tracker.weekDirty')}</Text>
      </View>
      {weeks.map(({ weekStart, bucket: b, entryDays }) => (
        <View key={weekStart} style={styles.tableRow} wrap={false}>
          <Text style={[styles.cell, { width: WEEK.week }]}>{`${ctx.day(weekStart)}${entryDays < 7 ? ' *' : ''}`}</Text>
          <Text style={[styles.cell, styles.right, { width: WEEK.sleep }]}>{b.logged ? ctx.duration(b.sleepMs) : NONE}</Text>
          <Text style={[styles.cell, styles.right, { width: WEEK.feeds }]}>{b.logged ? ctx.decimal(b.feedCount, 1) : NONE}</Text>
          <Text style={[styles.cell, styles.right, { width: WEEK.ml }]}>{b.logged && b.bottleMl > 0 ? ctx.decimal(b.bottleMl, 0) : NONE}</Text>
          <Text style={[styles.cell, styles.right, { width: WEEK.wet }]}>{b.diaperLogged ? ctx.decimal(b.wetCount, 1) : NONE}</Text>
          <Text style={[styles.cell, styles.right, { width: WEEK.dirty }]}>{b.diaperLogged ? ctx.decimal(b.dirtyCount, 1) : NONE}</Text>
        </View>
      ))}
      {anyPartial ? <Text style={[styles.caption, { marginTop: 3 }]}>{t('tracker.partialWeek')}</Text> : null}
    </View>
  )
}

// Raw averages only: no "normal", no below/above anywhere. The pediatrician judges.
export function TrackerSection({ data, ctx }: { data: ReportData; ctx: ReportContext }) {
  const { t } = ctx
  const tracker = data.tracker
  // No tracker access: the section is left out entirely.
  if (!tracker) return null
  const { main, extra } = buildFigures(tracker, ctx)

  return (
    <View>
      <SectionHeading>{t('tracker.title')}</SectionHeading>
      {!tracker.hasData ? (
        <Text style={styles.secondary}>{t('tracker.noData')}</Text>
      ) : (
        <View>
          <Text style={[styles.caption, { marginBottom: 6 }]}>
            {t('tracker.loggedDays', { logged: tracker.summary.entryDays, total: tracker.summary.totalDays })}
          </Text>
          <FigureGrid figures={[...main, ...extra]} />
          <Details tracker={tracker} ctx={ctx} />
          <WeeklyTable tracker={tracker} ctx={ctx} />
          <Text style={[styles.caption, { marginTop: 6 }]}>{t('tracker.disclaimer')}</Text>
        </View>
      )}
    </View>
  )
}
