import 'server-only'

// Process-wide cap on concurrent export streams: each one reads every media
// file of a family through this container, so unbounded parallelism would
// starve the rest of the app. Same slot pattern as the image strip limiter in
// image-metadata.ts; waiters are bounded so a burst can't pile up requests.
export const MAX_CONCURRENT_EXPORTS = 2
export const EXPORT_QUEUE_MAX_WAITERS = 4
export const EXPORT_SLOT_WAIT_MS = 10_000

let activeExports = 0
const waiters: Array<() => void> = []

function makeRelease() {
  let released = false
  return () => {
    if (released) return
    released = true
    const next = waiters.shift()
    if (next) next() // hands the slot straight to the next waiter
    else activeExports--
  }
}

// Null when no slot frees up in time or the queue is already full.
export function acquireExportSlotWithTimeout(timeoutMs: number = EXPORT_SLOT_WAIT_MS): Promise<(() => void) | null> {
  if (activeExports < MAX_CONCURRENT_EXPORTS) {
    activeExports++
    return Promise.resolve(makeRelease())
  }
  if (waiters.length >= EXPORT_QUEUE_MAX_WAITERS) return Promise.resolve(null)

  return new Promise((resolve) => {
    const waiter = () => {
      clearTimeout(timer)
      resolve(makeRelease())
    }
    const timer = setTimeout(() => {
      const index = waiters.indexOf(waiter)
      if (index !== -1) waiters.splice(index, 1)
      resolve(null)
    }, timeoutMs)
    waiters.push(waiter)
  })
}
