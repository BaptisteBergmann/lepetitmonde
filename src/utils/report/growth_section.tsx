import { Text, View } from '@react-pdf/renderer'
import type { ReportData, ReportMeasurement } from './report-data'
import type { ReportContext } from './report-i18n'
import { GrowthChartPdf } from './growth_chart_pdf'
import { COLORS, styles } from './styles'

const COLS = { date: '14%', age: '11%', weight: '19%', length: '19%', head: '19%', note: '18%' } as const
const NONE = '—'

export function SectionHeading({ children }: { children: string }) {
  // Never the last thing on a page.
  return <Text style={styles.sectionHeading} minPresenceAhead={80}>{children}</Text>
}

function Measure({ value, percentile }: { value: string | null; percentile: string | null | undefined }) {
  return (
    <View style={[styles.cell, { alignItems: 'flex-end' }]}>
      <Text>{value ?? NONE}</Text>
      {percentile === undefined ? null : <Text style={styles.cellSub}>{value ? (percentile ?? NONE) : ' '}</Text>}
    </View>
  )
}

function Row({ m, data, ctx }: { m: ReportMeasurement; data: ReportData; ctx: ReportContext }) {
  return (
    <View style={[styles.tableRow, m.previous ? styles.rowTint : {}]} wrap={false}>
      <View style={[styles.cell, { width: COLS.date }]}>
        <Text>{ctx.day(m.date)}</Text>
        {m.previous ? <Text style={styles.cellSub}>{ctx.t('growth.previous')}</Text> : null}
      </View>
      <Text style={[styles.cell, { width: COLS.age }]}>{m.ageDays !== null ? ctx.age(Math.max(0, m.ageDays)) : NONE}</Text>
      <View style={{ width: COLS.weight }}>
        <Measure value={m.weightG !== null ? ctx.kg(m.weightG) : null} percentile={data.canEvaluate ? m.weightP : undefined} />
      </View>
      <View style={{ width: COLS.length }}>
        <Measure value={m.lengthMm !== null ? ctx.cm(m.lengthMm) : null} percentile={data.canEvaluate ? m.lengthP : undefined} />
      </View>
      <View style={{ width: COLS.head }}>
        <Measure value={m.headMm !== null ? ctx.cm(m.headMm) : null} percentile={data.canEvaluate ? m.headP : undefined} />
      </View>
      <Text style={[styles.cell, { width: COLS.note, paddingLeft: 6 }]}>{m.note ?? ''}</Text>
    </View>
  )
}

export function GrowthSection({ data, ctx }: { data: ReportData; ctx: ReportContext }) {
  const { t } = ctx
  const indicatorCaption = { weight: 'chartWeight', length: 'chartLength', head: 'chartHead' } as const
  // Two charts per row; a row never splits across pages.
  const rows: (typeof data.charts)[] = []
  for (let i = 0; i < data.charts.length; i += 2) rows.push(data.charts.slice(i, i + 2))

  return (
    <View>
      <SectionHeading>{t('growth.title')}</SectionHeading>
      {data.measurements.length === 0 ? (
        <Text style={styles.secondary}>{t('growth.none')}</Text>
      ) : (
        <View>
          <View style={styles.tableHeader} minPresenceAhead={40}>
            <Text style={[styles.cell, { width: COLS.date }]}>{t('growth.date')}</Text>
            <Text style={[styles.cell, { width: COLS.age }]}>{t('growth.age')}</Text>
            <Text style={[styles.cell, styles.right, { width: COLS.weight }]}>{t('growth.weight')}</Text>
            <Text style={[styles.cell, styles.right, { width: COLS.length }]}>{t('growth.length')}</Text>
            <Text style={[styles.cell, styles.right, { width: COLS.head }]}>{t('growth.head')}</Text>
            <Text style={[styles.cell, { width: COLS.note, paddingLeft: 6 }]}>{t('growth.note')}</Text>
          </View>
          {data.measurements.map((m) => (
            <Row key={m.id} m={m} data={data} ctx={ctx} />
          ))}
        </View>
      )}

      {!data.canEvaluate ? <Text style={[styles.caption, { marginTop: 4 }]}>{t('growth.noPercentiles')}</Text> : null}

      {rows.map((row, i) => (
        <View key={i} style={{ flexDirection: 'row', marginTop: 10 }} wrap={false}>
          {row.map(({ indicator, chart }) => (
            <View key={indicator} style={{ marginRight: 12 }}>
              <Text style={{ fontSize: 8, fontWeight: 700, marginBottom: 2 }}>{t(`growth.${indicatorCaption[indicator]}`)}</Text>
              <GrowthChartPdf chart={chart} ageAxisLabel={t('growth.chartAge')} />
            </View>
          ))}
        </View>
      ))}

      {data.canEvaluate && data.measurements.length > 0 ? (
        <Text style={[styles.caption, { marginTop: 6, color: COLORS.secondary }]}>{t('growth.disclaimer')}</Text>
      ) : null}
    </View>
  )
}
