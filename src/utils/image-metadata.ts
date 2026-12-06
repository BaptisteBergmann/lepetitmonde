// Strips EXIF/XMP/IPTC (GPS, camera model, timestamps) from images by
// re-encoding with sharp. Used on upload and, until existing originals are
// backfilled, on the public share route.
//
// Not withMetadata(): rotate() bakes the EXIF orientation into the pixels so
// photos stay upright without the tag, and keepIccProfile() preserves
// wide-gamut colours while dropping everything else.
import 'server-only'
import sharp from 'sharp'

// Shared with the upload route's buffering cap (add_photos_modal.tsx /
// create_album_modal.tsx allow 50MB client-side).
export const MAX_IMAGE_UPLOAD_BYTES = 50 * 1024 * 1024

// Bounds the decode memory of a pixel-bomb image (a tiny PNG that expands to
// gigabytes).
export const SHARP_INPUT_OPTIONS = { limitInputPixels: 100_000_000 } as const

export class UnsupportedImageError extends Error {}

const TAG_DATETIME = 0x0132
const TAG_EXIF_IFD = 0x8769
const TAG_DATETIME_ORIGINAL = 0x9003
const TAG_DATETIME_DIGITIZED = 0x9004
const EARLIEST_TAKEN_YEAR = 1990

// Calendar date (yyyy-MM-dd) from an EXIF "YYYY:MM:DD HH:MM:SS" string, or null
// when it is malformed, before 1990 or in the future (cameras with an unset
// clock write 0000:00:00 or 2000-01-01; a future date is never a real capture).
function parseExifDate(raw: string, now: Date): string | null {
  const match = /^(\d{4})[:-](\d{2})[:-](\d{2})[ T]/.exec(raw)
  if (!match) return null
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])]
  const date = new Date(Date.UTC(year, month - 1, day))
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null
  if (year < EARLIEST_TAKEN_YEAR || date.getTime() > now.getTime() + 24 * 3600 * 1000) return null
  return `${match[1]}-${match[2]}-${match[3]}`
}

// Walks the TIFF structure of a raw EXIF block (what sharp's metadata().exif
// returns) for DateTimeOriginal. Hand-rolled, bounds-checked at every read,
// because it parses untrusted bytes and we only need three ASCII tags. Camera
// local wall-clock time, no zone: only the date is kept.
export function readExifDate(exif: Buffer, now: Date = new Date()): string | null {
  const start = exif.length > 6 && exif.toString('latin1', 0, 4) === 'Exif' ? 6 : 0
  if (exif.length < start + 8) return null
  const order = exif.toString('latin1', start, start + 2)
  if (order !== 'II' && order !== 'MM') return null
  const le = order === 'II'
  const u16 = (o: number) => (o >= 0 && o + 2 <= exif.length ? (le ? exif.readUInt16LE(o) : exif.readUInt16BE(o)) : null)
  const u32 = (o: number) => (o >= 0 && o + 4 <= exif.length ? (le ? exif.readUInt32LE(o) : exif.readUInt32BE(o)) : null)

  // Value of an ASCII or LONG entry of the IFD at `ifdOffset` (relative to the
  // TIFF header), or null.
  const readEntry = (ifdOffset: number, tag: number): { type: number; count: number; valueOffset: number } | null => {
    const base = start + ifdOffset
    const entries = u16(base)
    if (entries === null || entries > 512) return null
    for (let i = 0; i < entries; i++) {
      const entry = base + 2 + i * 12
      if (u16(entry) !== tag) continue
      const type = u16(entry + 2)
      const count = u32(entry + 4)
      if (type === null || count === null) return null
      return { type, count, valueOffset: entry + 8 }
    }
    return null
  }

  const readAscii = (ifdOffset: number, tag: number): string | null => {
    const entry = readEntry(ifdOffset, tag)
    if (!entry || entry.type !== 2 || entry.count < 10 || entry.count > 64) return null
    const at = entry.count <= 4 ? entry.valueOffset : (() => { const o = u32(entry.valueOffset); return o === null ? -1 : start + o })()
    if (at < 0 || at + entry.count > exif.length) return null
    return exif.toString('latin1', at, at + entry.count).replace(/\0+$/, '')
  }

  const ifd0 = u32(start + 4)
  if (ifd0 === null) return null

  const exifPointer = readEntry(ifd0, TAG_EXIF_IFD)
  const exifIfd = exifPointer && exifPointer.type === 4 ? u32(exifPointer.valueOffset) : null

  const candidates = [
    exifIfd !== null ? readAscii(exifIfd, TAG_DATETIME_ORIGINAL) : null,
    exifIfd !== null ? readAscii(exifIfd, TAG_DATETIME_DIGITIZED) : null,
    readAscii(ifd0, TAG_DATETIME),
  ]
  for (const raw of candidates) {
    const parsed = raw ? parseExifDate(raw, now) : null
    if (parsed) return parsed
  }
  return null
}

// Capture date of an image, read BEFORE stripImageMetadata removes the EXIF
// block. Best effort: any decode problem means "unknown", never an upload error.
export async function readImageTakenAt(buffer: Buffer): Promise<string | null> {
  try {
    const { exif } = await sharp(buffer, SHARP_INPUT_OPTIONS).metadata()
    return exif ? readExifDate(exif) : null
  } catch {
    return null
  }
}

export async function stripImageMetadata(buffer: Buffer): Promise<{ buffer: Buffer; contentType: string }> {
  const meta = await sharp(buffer, SHARP_INPUT_OPTIONS).metadata()

  switch (meta.format) {
    case 'jpeg':
      return {
        buffer: await sharp(buffer, SHARP_INPUT_OPTIONS).rotate().keepIccProfile().jpeg({ quality: 90 }).toBuffer(),
        contentType: 'image/jpeg',
      }
    case 'png':
      return {
        buffer: await sharp(buffer, SHARP_INPUT_OPTIONS).rotate().keepIccProfile().png().toBuffer(),
        contentType: 'image/png',
      }
    case 'webp':
      if ((meta.pages ?? 1) > 1) {
        // Animated: rotate() would flatten the frames.
        return {
          buffer: await sharp(buffer, { ...SHARP_INPUT_OPTIONS, animated: true }).webp({ quality: 90 }).toBuffer(),
          contentType: 'image/webp',
        }
      }
      return {
        buffer: await sharp(buffer, SHARP_INPUT_OPTIONS).rotate().keepIccProfile().webp({ quality: 90 }).toBuffer(),
        contentType: 'image/webp',
      }
    case 'gif':
      // No EXIF block in GIF, and re-encoding animated GIFs is lossy.
      return { buffer, contentType: 'image/gif' }
    default:
      throw new UnsupportedImageError(`Unsupported image format: ${meta.format}`)
  }
}

// Process-wide cap on concurrent full-size re-encodes: each holds the decoded
// image in memory, so unbounded parallelism on a public route is a DoS path.
const MAX_CONCURRENT_STRIPS = 2
let activeStrips = 0
const waiters: Array<() => void> = []

function makeRelease() {
  let released = false
  return () => {
    if (released) return
    released = true
    const next = waiters.shift()
    if (next) next() // hands the slot straight to the next waiter
    else activeStrips--
  }
}

// Non-blocking: null when no slot is free.
export function tryAcquireStripSlot(): (() => void) | null {
  if (activeStrips >= MAX_CONCURRENT_STRIPS) return null
  activeStrips++
  return makeRelease()
}

export function acquireStripSlot(): Promise<() => void> {
  const release = tryAcquireStripSlot()
  if (release) return Promise.resolve(release)
  return new Promise((resolve) => {
    waiters.push(() => resolve(makeRelease()))
  })
}

export const STRIP_QUEUE_MAX_WAITERS = 8

// Bounded wait for a slot: null when the queue is already full or the wait
// exceeds timeoutMs, so a burst queues briefly instead of failing fast but
// can't pile up unbounded work on a public route.
export function acquireStripSlotWithTimeout(timeoutMs: number): Promise<(() => void) | null> {
  const release = tryAcquireStripSlot()
  if (release) return Promise.resolve(release)
  if (waiters.length >= STRIP_QUEUE_MAX_WAITERS) return Promise.resolve(null)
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
