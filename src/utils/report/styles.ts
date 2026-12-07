// The PDF is not themed and has no CSS variables, so this is the single place raw colours
// live. Grayscale only: nothing is lost on a black-and-white printer.
import { StyleSheet } from '@react-pdf/renderer'
import { REPORT_FONT } from './fonts'

export const COLORS = {
  text: '#111111',
  secondary: '#555555',
  hairline: '#BBBBBB',
  tint: '#F0F0F0',
  rule: '#111111',
  white: '#FFFFFF',
} as const

export const PAGE = {
  marginX: 40,
  marginTop: 36,
  marginBottom: 60,
} as const

export const styles = StyleSheet.create({
  page: {
    fontFamily: REPORT_FONT,
    fontSize: 9,
    lineHeight: 1.35,
    color: COLORS.text,
    paddingTop: PAGE.marginTop,
    paddingBottom: PAGE.marginBottom,
    paddingHorizontal: PAGE.marginX,
  },
  bold: { fontWeight: 700 },
  secondary: { color: COLORS.secondary },
  caption: { fontSize: 7.5, color: COLORS.secondary },
  sectionHeading: {
    marginTop: 16,
    marginBottom: 6,
    paddingBottom: 3,
    borderBottomWidth: 0.75,
    borderBottomColor: COLORS.rule,
    fontSize: 11,
    fontWeight: 700,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  // Tables
  tableHeader: {
    flexDirection: 'row',
    borderBottomWidth: 0.75,
    borderBottomColor: COLORS.rule,
    paddingBottom: 2,
    fontSize: 8,
    fontWeight: 700,
  },
  tableRow: {
    flexDirection: 'row',
    borderBottomWidth: 0.5,
    borderBottomColor: COLORS.hairline,
    paddingVertical: 3,
    fontSize: 8.5,
  },
  rowTint: { backgroundColor: COLORS.tint },
  cell: { paddingRight: 4 },
  right: { textAlign: 'right' },
  cellSub: { fontSize: 7.5, color: COLORS.secondary },
})
