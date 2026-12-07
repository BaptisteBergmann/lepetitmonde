import { Circle, G, Path, Svg, Text as SvgText } from '@react-pdf/renderer'
import type { ChartBuild } from '@utils/growth-chart'
import { REPORT_FONT } from './fonts'
import { COLORS } from './styles'

// The builder works in a 360 x 260 space; the PDF scales it to 250 x 180 pt through the
// viewBox. Stroke widths and dashes are written in points and divided by SCALE so they land
// at the intended size, and text at 11 units comes out at about 7.6 pt (minimum is 7.5).
export const CHART_PT = { width: 250, height: 180 } as const
const SCALE = CHART_PT.width / 360
const pt = (n: number) => n / SCALE
const TEXT_UNITS = 11
// The SVG text typings don't list font props, but react-pdf reads them from the style.
const LABEL_STYLE = { fontSize: TEXT_UNITS, fontFamily: REPORT_FONT } as never

// Right-edge labels can collide where curves converge (newborns): keep them a line apart.
function spreadLabels(labels: ChartBuild['endLabels']) {
  const out = labels.map((l) => ({ ...l }))
  out.sort((a, b) => a.y - b.y)
  for (let i = 1; i < out.length; i += 1) {
    if (out[i].y - out[i - 1].y < TEXT_UNITS) out[i].y = out[i - 1].y + TEXT_UNITS
  }
  return out
}

// Percentile curves are told apart by line style, not colour: P50 solid, P15/P85 dashed,
// P3/P97 dotted, with the P15-P85 zone as a light band, so the chart survives a
// black-and-white printer.
export function GrowthChartPdf({ chart, ageAxisLabel }: { chart: ChartBuild; ageAxisLabel: string }) {
  const { plot } = chart
  const last = chart.points[chart.points.length - 1]
  const [p3, p15, p85, p97] = chart.edgeLines
  const polyline = chart.points.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x} ${p.y}`).join(' ')
  const labels = spreadLabels(chart.endLabels)

  return (
    <Svg width={CHART_PT.width} height={CHART_PT.height} viewBox={`0 0 ${chart.width} ${chart.height}`}>
      <Path d={chart.innerBand} fill={COLORS.tint} />
      <Path d={p3} stroke={COLORS.secondary} strokeWidth={pt(0.75)} strokeDasharray={`${pt(1)} ${pt(2)}`} fill="none" />
      <Path d={p97} stroke={COLORS.secondary} strokeWidth={pt(0.75)} strokeDasharray={`${pt(1)} ${pt(2)}`} fill="none" />
      <Path d={p15} stroke={COLORS.secondary} strokeWidth={pt(0.75)} strokeDasharray={`${pt(3)} ${pt(2)}`} fill="none" />
      <Path d={p85} stroke={COLORS.secondary} strokeWidth={pt(0.75)} strokeDasharray={`${pt(3)} ${pt(2)}`} fill="none" />
      <Path d={chart.medianLine} stroke={COLORS.secondary} strokeWidth={pt(1)} fill="none" />

      {/* Axes and ticks, no gridlines */}
      <Path d={`M${plot.left} ${plot.top} L${plot.left} ${plot.bottom} L${plot.right} ${plot.bottom}`} stroke={COLORS.rule} strokeWidth={pt(0.75)} fill="none" />
      {chart.yTicks.map((tick) => (
        <G key={`y${tick.value}`}>
          <Path d={`M${plot.left - 3} ${tick.y} L${plot.left} ${tick.y}`} stroke={COLORS.rule} strokeWidth={pt(0.75)} />
          <SvgText x={plot.left - 5} y={tick.y + 3.5} style={LABEL_STYLE} fill={COLORS.secondary} textAnchor="end">
            {String(tick.value)}
          </SvgText>
        </G>
      ))}
      {chart.xTicks.map((tick) => (
        <G key={`x${tick.value}`}>
          <Path d={`M${tick.x} ${plot.bottom} L${tick.x} ${plot.bottom + 3}`} stroke={COLORS.rule} strokeWidth={pt(0.75)} />
          <SvgText x={tick.x} y={plot.bottom + 14} style={LABEL_STYLE} fill={COLORS.secondary} textAnchor="middle">
            {String(tick.value)}
          </SvgText>
        </G>
      ))}
      <SvgText x={(plot.left + plot.right) / 2} y={chart.height - 2} style={LABEL_STYLE} fill={COLORS.secondary} textAnchor="middle">
        {ageAxisLabel}
      </SvgText>

      {labels.map((label) => (
        <SvgText key={label.label} x={plot.right + 3} y={label.y + 3.5} style={LABEL_STYLE} fill={COLORS.secondary}>
          {label.label.startsWith('P') ? label.label : `P${label.label}`}
        </SvgText>
      ))}

      {/* The baby's own data: solid line, filled dots, the latest one ringed */}
      {chart.points.length > 1 ? <Path d={polyline} stroke={COLORS.text} strokeWidth={pt(1.5)} fill="none" /> : null}
      {chart.points.map((p) => (
        <Circle key={p.id} cx={p.x} cy={p.y} r={pt(2.5)} fill={COLORS.text} />
      ))}
      {last ? <Circle cx={last.x} cy={last.y} r={pt(4)} fill={COLORS.white} stroke={COLORS.text} strokeWidth={pt(1.25)} /> : null}
    </Svg>
  )
}
