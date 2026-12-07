import { Text, View } from '@react-pdf/renderer'
import type { ReportContext } from './report-i18n'
import { COLORS, styles } from './styles'

// Every page. Absolute in the bottom margin (24 pt from the edge).
export function ReportFooter({ ctx }: { ctx: ReportContext }) {
  const { t } = ctx
  return (
    <View
      fixed
      style={{
        position: 'absolute',
        bottom: 24,
        left: 40,
        right: 40,
        borderTopWidth: 0.5,
        borderTopColor: COLORS.hairline,
        paddingTop: 4,
        flexDirection: 'row',
        justifyContent: 'space-between',
      }}
    >
      <Text style={[styles.caption, { width: '70%' }]}>{t('footer.disclaimer')}</Text>
      <Text
        style={[styles.caption, styles.right, { width: '28%' }]}
        render={({ pageNumber, totalPages }) => `Le petit monde · ${t('footer.page', { page: pageNumber, total: totalPages })}`}
      />
    </View>
  )
}
