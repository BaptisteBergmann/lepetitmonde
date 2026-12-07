import 'server-only'
import { createRateLimiter } from '@/utils/rate-limit'

// PDF renders per user. Rendering is CPU- and memory-heavy for a single shared container, and
// a family needs a handful of reports a day at most. In-memory and reset on restart, the same
// caveat as mcp-limiters.ts.
export const reportUserLimiter = createRateLimiter({ windowMs: 10 * 60 * 1000, max: 5 })

// Renders running at once, across all users. Each can hold tens of MB while it lays out
// charts, so past this the route answers 503 instead of queueing.
const MAX_CONCURRENT_RENDERS = 2
let activeRenders = 0

/** Reserves a render slot, or returns null when the server is busy. Call the result in `finally`. */
export function acquireRenderSlot(): (() => void) | null {
  if (activeRenders >= MAX_CONCURRENT_RENDERS) return null
  activeRenders += 1
  let released = false
  return () => {
    if (released) return
    released = true
    activeRenders -= 1
  }
}
