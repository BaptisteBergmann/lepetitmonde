import type { Range } from '@utils/care-norms'

// Decorative: the same facts are in the row's text. Position and text carry the meaning, so the
// marker never changes colour with the result.
export function NormRangeBar({ value, range }: { value: number; range: Range }) {
  const scale = Math.max(range[1] * 1.5, value * 1.1) || 1
  const pct = (n: number) => `${Math.min(100, Math.max(0, (n / scale) * 100))}%`
  return (
    <div aria-hidden="true" className="relative h-3.5 py-[3px]">
      <div className="relative h-2 rounded-full bg-muted">
        <div
          className="absolute inset-y-0 rounded-full bg-primary/30 ring-1 ring-primary/50"
          style={{ left: pct(range[0]), width: `calc(${pct(range[1])} - ${pct(range[0])})` }}
        />
      </div>
      <span
        className="absolute top-0 size-3.5 -translate-x-1/2 rounded-full bg-foreground ring-2 ring-landing-surface"
        style={{ left: pct(value) }}
      />
    </div>
  )
}
