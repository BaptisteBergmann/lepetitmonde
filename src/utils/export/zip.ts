// Builds the export zip as a stream: JSON files first, then each media file fetched from
// Storage one at a time, so memory stays bounded to one table's JSON plus stream buffers.
// client-zip stores without recompressing (photos and videos are already compressed) and
// writes Zip64 headers when an archive passes 4 GB.
import 'server-only'
import { makeZip } from 'client-zip'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Logger } from 'pino'
import { fetchStorageObject } from '@utils/storage-read'
import { hasUnsafePathSegment } from '@utils/storage-path'
import { collectAccount, collectBaby, type CollectError } from './collect'

type Translate = (key: string, values?: Record<string, string>) => string

export type ExportStats = { bytes: number; files: number; aborted: boolean; failed: boolean }

const BUG_REPORTS_BUCKET = 'bug-reports'
// Upload paths are always `${user.id}/${Date.now()}.png`.
const SCREENSHOT_PATH_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/\d{1,16}\.png$/

export function buildReadme(t: Translate, params: { date: string; account: boolean }) {
  return [
    t('title'),
    '='.repeat(t('title').length),
    '',
    t('intro', { date: params.date }),
    params.account ? t('scopeAccount') : t('scopeBaby'),
    '',
    t('layout'),
    '',
    t('rolesNote'),
    t('pagesNote'),
    '',
    t('mediaNote'),
    t('videosNote'),
    t('privacyNote'),
    t('errorsNote'),
    '',
  ].join('\n')
}

type ZipEntry = { name: string; lastModified: Date; input: string | Response }

// Every `babyIds` entry is re-checked for membership while collecting, so a baby the user
// left after requesting the export contributes nothing.
export function createExportStream(params: {
  admin: SupabaseClient
  user: { id: string; email: string | undefined }
  babyIds: string[]
  includeAccount: boolean
  readme: string
  rootName: string
  signal: AbortSignal
  log: Logger
  onFinish: (stats: ExportStats) => void
}): ReadableStream<Uint8Array> {
  const { admin, user, babyIds, includeAccount, readme, rootName, signal, log, onFinish } = params
  const errors: CollectError[] = []
  const stats: ExportStats = { bytes: 0, files: 0, aborted: false, failed: false }
  let finished = false
  const finish = () => {
    if (finished) return
    finished = true
    onFinish(stats)
  }

  const json = (value: unknown) => JSON.stringify(value, null, 2)

  async function* mediaEntries(bucket: string, scope: string, paths: string[], prefix: string): AsyncGenerator<ZipEntry> {
    for (const path of paths) {
      if (signal.aborted) return
      if (hasUnsafePathSegment(path.split('/'))) {
        errors.push({ scope, name: path, reason: 'unsafe_path' })
        continue
      }

      try {
        const response = await fetchStorageObject(bucket, path, {}, signal)
        if (!response.ok || !response.body) {
          await response.body?.cancel().catch(() => {})
          errors.push({ scope, name: path, reason: `status_${response.status}` })
          log.warn({ path, status: response.status }, 'Export media fetch failed')
          continue
        }
        stats.files++
        yield { name: `${prefix}/${path}`, lastModified: new Date(response.headers.get('last-modified') ?? Date.now()), input: response }
      } catch (error) {
        if (signal.aborted) return
        errors.push({ scope, name: path, reason: 'fetch_failed' })
        log.warn({ path, err: error }, 'Export media fetch failed')
      }
    }
  }

  async function* entries(): AsyncGenerator<ZipEntry> {
    const now = new Date()
    yield { name: `${rootName}/README.txt`, lastModified: now, input: readme }
    stats.files++

    try {
      let screenshots: string[] = []
      if (includeAccount) {
        const account = await collectAccount(admin, user, errors)
        screenshots = account.bugReportScreenshots
        yield { name: `${rootName}/account.json`, lastModified: now, input: json(account.account) }
        stats.files++
      }

      for (const babyId of babyIds) {
        if (signal.aborted) return
        const collection = await collectBaby(admin, user.id, babyId, errors)
        if (!collection) {
          log.info({ babyId }, 'Skipped baby: no longer a member')
          continue
        }

        const base = `${rootName}/babies/${collection.folder}`
        yield { name: `${base}/baby.json`, lastModified: now, input: json({ role: collection.role, ...collection.baby }) }
        stats.files++
        for (const table of collection.tables) {
          yield { name: `${base}/data/${table.name}.json`, lastModified: now, input: json(table.rows) }
          stats.files++
        }
        log.info({ babyId, tables: collection.tables.length, media: collection.mediaPaths.length, role: collection.role }, 'Export baby collected')

        yield* mediaEntries(babyId, babyId, collection.mediaPaths, `${base}/media`)
      }

      const ownScreenshots = screenshots.filter((path) => SCREENSHOT_PATH_REGEX.test(path) && path.startsWith(`${user.id}/`))
      yield* mediaEntries(BUG_REPORTS_BUCKET, 'account', ownScreenshots, `${rootName}/bug-reports`)

      if (errors.length > 0) {
        yield { name: `${rootName}/errors.json`, lastModified: new Date(), input: json(errors) }
        stats.files++
      }
    } catch (error) {
      // Headers are already sent, so the status can't change: the download fails and the user retries.
      stats.failed = true
      log.error(error, 'Export generation failed')
      finish()
      throw error
    } finally {
      if (signal.aborted) stats.aborted = true
    }
  }

  const counted = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      stats.bytes += chunk.byteLength
      controller.enqueue(chunk)
    },
    flush() {
      finish()
    },
  })

  // The client leaving aborts the request signal; that is also what stops the in-flight Storage fetch.
  signal.addEventListener('abort', () => { stats.aborted = true; finish() }, { once: true })

  return makeZip(entries()).pipeThrough(counted)
}
