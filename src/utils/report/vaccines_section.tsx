import { Text, View } from '@react-pdf/renderer'
import type { ReportData, ReportUpcomingVaccine } from './report-data'
import type { ReportContext } from './report-i18n'
import { SectionHeading } from './growth_section'
import { COLORS, styles } from './styles'

const GIVEN = { name: '40%', dose: '10%', date: '18%', note: '32%' } as const
const UPCOMING = { name: '45%', due: '25%', status: '30%' } as const

// The status has to read in grayscale: bold and a boxed "!" for overdue, a "×" for a window
// that passed, plain text for what is still ahead.
function StatusCell({ status, ctx }: { status: ReportUpcomingVaccine['status']; ctx: ReportContext }) {
  const label = ctx.t(`vaccines.${status}`)
  const strong = status === 'overdue' || status === 'missed' || status === 'due'
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      {status === 'overdue' ? (
        <Text style={{ fontWeight: 700, borderWidth: 1, borderColor: COLORS.rule, paddingHorizontal: 3, marginRight: 4, fontSize: 8 }}>!</Text>
      ) : null}
      {status === 'missed' ? <Text style={{ fontWeight: 700, marginRight: 3 }}>×</Text> : null}
      <Text style={[strong ? styles.bold : {}, status === 'upcoming' ? styles.secondary : {}]}>{label}</Text>
    </View>
  )
}

export function VaccinesSection({ data, ctx }: { data: ReportData; ctx: ReportContext }) {
  const { t } = ctx
  const dose = (n: number | null) => (n === null ? '—' : String(n))
  return (
    <View>
      <SectionHeading>{t('vaccines.title')}</SectionHeading>

      {data.overdueCount > 0 ? (
        <View style={{ alignSelf: 'flex-start', borderWidth: 1, borderColor: COLORS.rule, paddingVertical: 2, paddingHorizontal: 6, marginBottom: 6 }}>
          <Text style={styles.bold}>{t('vaccines.overdueSummary', { count: data.overdueCount })}</Text>
        </View>
      ) : null}

      <Text style={{ fontSize: 9, fontWeight: 700, marginBottom: 3 }}>{t('vaccines.given')}</Text>
      {data.givenVaccines.length === 0 ? (
        <Text style={styles.secondary}>{t('vaccines.none')}</Text>
      ) : (
        <View>
          <View style={styles.tableHeader} minPresenceAhead={40}>
            <Text style={[styles.cell, { width: GIVEN.name }]}>{t('vaccines.vaccine')}</Text>
            <Text style={[styles.cell, { width: GIVEN.dose }]}>{t('vaccines.dose')}</Text>
            <Text style={[styles.cell, { width: GIVEN.date }]}>{t('vaccines.date')}</Text>
            <Text style={[styles.cell, { width: GIVEN.note }]}>{t('growth.note')}</Text>
          </View>
          {data.givenVaccines.map((v) => (
            <View key={v.id} style={styles.tableRow} wrap={false}>
              <Text style={[styles.cell, { width: GIVEN.name }]}>{ctx.vaccineName(v.code, v.label)}</Text>
              <Text style={[styles.cell, { width: GIVEN.dose }]}>{dose(v.dose)}</Text>
              <Text style={[styles.cell, { width: GIVEN.date }]}>{ctx.day(v.date)}</Text>
              <Text style={[styles.cell, { width: GIVEN.note }]}>{v.note ?? ''}</Text>
            </View>
          ))}
        </View>
      )}

      {data.upcomingVaccines.length > 0 ? (
        <View style={{ marginTop: 10 }}>
          <Text style={{ fontSize: 9, fontWeight: 700, marginBottom: 3 }} minPresenceAhead={60}>{t('vaccines.upcoming')}</Text>
          <View style={styles.tableHeader}>
            <Text style={[styles.cell, { width: UPCOMING.name }]}>{t('vaccines.vaccine')}</Text>
            <Text style={[styles.cell, { width: UPCOMING.due }]}>{t('vaccines.dueFrom')}</Text>
            <Text style={[styles.cell, { width: UPCOMING.status }]}>{t('vaccines.status')}</Text>
          </View>
          {data.upcomingVaccines.map((v) => (
            <View key={`${v.code}-${v.dose}`} style={styles.tableRow} wrap={false}>
              <Text style={[styles.cell, { width: UPCOMING.name }]}>{`${ctx.vaccineName(v.code, null)} · ${t('vaccines.dose')} ${v.dose}`}</Text>
              <Text style={[styles.cell, { width: UPCOMING.due }]}>{ctx.day(v.dueFrom)}</Text>
              <View style={{ width: UPCOMING.status }}>
                <StatusCell status={v.status} ctx={ctx} />
              </View>
            </View>
          ))}
          {data.upcomingLater > 0 ? <Text style={[styles.caption, { marginTop: 3 }]}>{t('vaccines.later', { count: data.upcomingLater })}</Text> : null}
        </View>
      ) : null}

      <Text style={[styles.caption, { marginTop: 6 }]}>{t('vaccines.disclaimer', { schedule: ctx.scheduleName(data.profile.vaccine_schedule) })}</Text>
    </View>
  )
}
