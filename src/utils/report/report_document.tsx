import { Document, Page } from '@react-pdf/renderer'
import type { ReportData } from './report-data'
import type { ReportContext } from './report-i18n'
import { ReportFooter } from './footer'
import { GrowthSection } from './growth_section'
import { periodText, ReportHeader, RunningHeader } from './header'
import { TrackerSection } from './tracker_section'
import { VaccinesSection } from './vaccines_section'
import { styles } from './styles'

// Grayscale and light whatever the app theme is. Real, selectable text throughout.
export function ReportDocument({ data, ctx }: { data: ReportData; ctx: ReportContext }) {
  const title = [ctx.t('title'), data.babyName, periodText(data, ctx)].filter(Boolean).join(' - ')
  return (
    <Document title={title} author="Le petit monde" creator="Le petit monde" producer="Le petit monde" language={ctx.lang}>
      <Page size={ctx.paper === 'letter' ? 'LETTER' : 'A4'} style={styles.page}>
        <RunningHeader data={data} ctx={ctx} />
        <ReportHeader data={data} ctx={ctx} />
        <GrowthSection data={data} ctx={ctx} />
        <VaccinesSection data={data} ctx={ctx} />
        <TrackerSection data={data} ctx={ctx} />
        <ReportFooter ctx={ctx} />
      </Page>
    </Document>
  )
}

