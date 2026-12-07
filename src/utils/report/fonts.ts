// DM Sans Regular + Bold (SIL OFL, see src/assets/fonts/DMSans-OFL.txt), read from disk. The
// path is relative to the process cwd: the repo root in dev, the standalone root in the
// image, where next.config.ts copies src/assets/fonts via outputFileTracingIncludes.
// No italic on purpose: the report uses grey, never italics.
import 'server-only'
import path from 'node:path'
import { Font } from '@react-pdf/renderer'

export const REPORT_FONT = 'DM Sans'

let registered = false

export function registerReportFonts() {
  if (registered) return
  const dir = path.join(process.cwd(), 'src', 'assets', 'fonts')
  Font.register({
    family: REPORT_FONT,
    fonts: [
      { src: path.join(dir, 'DMSans-Regular.ttf'), fontWeight: 400 },
      { src: path.join(dir, 'DMSans-Bold.ttf'), fontWeight: 700 },
    ],
  })
  // Keep words whole: a hyphenated medical term or name is harder to read on paper.
  Font.registerHyphenationCallback((word) => [word])
  registered = true
}
