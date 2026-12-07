import { Text, View } from '@react-pdf/renderer'
import type { ReportData } from './report-data'
import type { ReportContext } from './report-i18n'
import { COLORS, styles } from './styles'

const APP_NAME = 'Le petit monde'

function Pair({ label, value, sub }: { label: string; value: string; sub?: string | null }) {
  return (
    <View style={{ marginBottom: 5 }} wrap={false}>
      <Text style={{ fontSize: 7.5, color: COLORS.secondary, textTransform: 'uppercase', letterSpacing: 0.4 }}>{label}</Text>
      <Text style={{ fontSize: 9.5, fontWeight: 700 }}>{value}</Text>
      {sub ? <Text style={styles.caption}>{sub}</Text> : null}
    </View>
  )
}

export function periodText(data: Pick<ReportData, 'from' | 'to'>, ctx: ReportContext) {
  return `${ctx.day(data.from)} – ${ctx.day(data.to)}`
}

export function ReportHeader({ data, ctx }: { data: ReportData; ctx: ReportContext }) {
  const { t } = ctx
  const { profile } = data
  const generated = ctx.dateTime(data.generatedAt, data.tz)
  const sex = profile.sex ? t(`profile.${profile.sex}`) : '—'
  return (
    <View style={{ borderBottomWidth: 1, borderBottomColor: COLORS.rule, paddingBottom: 6 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <Text style={{ fontSize: 18, fontWeight: 700, maxWidth: '75%' }}>{t('title')}</Text>
        <Text style={{ fontSize: 9, fontWeight: 700, color: COLORS.secondary }}>{APP_NAME}</Text>
      </View>
      {data.babyName ? <Text style={{ fontSize: 13, fontWeight: 700, marginTop: 4, marginBottom: 8 }}>{data.babyName}</Text> : <View style={{ height: 8 }} />}
      <View style={{ flexDirection: 'row' }}>
        <View style={{ width: '50%', paddingRight: 8 }}>
          <Pair label={t('profile.birthDate')} value={profile.birth_date ? ctx.day(profile.birth_date) : '—'} />
          <Pair
            label={t('profile.age')}
            value={data.ageDays !== null ? ctx.age(data.ageDays) : '—'}
            sub={data.correctedAgeDays !== null ? t('profile.correctedAge', { age: ctx.age(data.correctedAgeDays) }) : null}
          />
          <Pair label={t('profile.sex')} value={sex} />
        </View>
        <View style={{ width: '50%', paddingLeft: 8 }}>
          <Pair label={t('period')} value={periodText(data, ctx)} />
          <Pair label={t('generatedLabel')} value={t('generatedAt', generated)} />
          <Pair label={t('profile.schedule')} value={ctx.scheduleName(profile.vaccine_schedule)} />
        </View>
      </View>
    </View>
  )
}

// Pages 2+: a loose sheet can still be identified. Absolute, in the top margin, so it never
// shifts the content; page 1 already has the full header.
export function RunningHeader({ data, ctx }: { data: ReportData; ctx: ReportContext }) {
  return (
    <View
      fixed
      style={{ position: 'absolute', top: 16, left: 40, right: 40 }}
      render={({ pageNumber }) =>
        pageNumber > 1 ? (
          <View style={{ borderBottomWidth: 0.5, borderBottomColor: COLORS.hairline, paddingBottom: 2 }}>
            <Text style={styles.caption}>
              {[data.babyName, periodText(data, ctx)].filter(Boolean).join(' · ')}
            </Text>
          </View>
        ) : null
      }
    />
  )
}
