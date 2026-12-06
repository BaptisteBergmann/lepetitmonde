// Collectors for the data export (GDPR Art. 20). Deliberately NOT a 'use server'
// module: every function trusts the user id it is given, so it must only be called by
// code that has already authenticated that user (the /api/export route).
//
// Uses the service-role client, because most tables have no RLS yet and Storage is
// service-role only. Every query is therefore scoped by hand: by baby_id (or by an inner
// join on the parent row's baby_id), and for non-admins additionally by authorship.
//
// Who gets what, per baby:
//  - admins: everything they can see for the baby, page by page;
//  - other members: only their own contributions (rows they created or authored), plus
//    their own profile, settings, views and notifications.
// Page access is applied to every source for both, with the same pure rule the pages use
// (canAccessPage): a disabled page, or one that needs a role the member lacks, is left out.
// Never included: emails of other users, token hashes, push endpoints, invitee emails.
import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { canAccessPage, getMemberAccess, type PageOverride } from '@utils/member-access'
import { PAGE_REGISTRY, type PageId } from '@utils/page_registry'

export type Row = Record<string, unknown>
export type ExportTable = { name: string; rows: Row[] }
export type CollectError = { scope: string; name: string; reason: string }

export type BabyCollection = {
  babyId: string
  folder: string
  role: 'admin' | 'viewer'
  // baby.json
  baby: Record<string, unknown>
  // data/<name>.json
  tables: ExportTable[]
  // Storage paths in the baby's bucket, deduplicated (post photos can also sit in an album).
  mediaPaths: string[]
}

export type AccountCollection = {
  account: Record<string, unknown>
  // Paths in the bug-reports bucket.
  bugReportScreenshots: string[]
}

const PAGE_SIZE = 1000

// The few builder methods used here. The real PostgREST builder type can't be used: a
// dynamic select string makes its result type collapse and its instantiation explode.
type Query = {
  eq(column: string, value: string): Query
  is(column: string, value: null): Query
  order(column: string, options: { ascending: boolean }): Query
  range(from: number, to: number): PromiseLike<{ data: unknown; error: unknown }>
}

type RowsSpec = {
  table: string
  // Column filtered by the baby id: `baby_id`, or an embedded path like `posts.baby_id`.
  babyKey?: string
  // Extra select fragment, e.g. `posts!inner(baby_id)`; its top-level key is removed from the rows.
  embed?: string
  columns?: string
  filter?: (query: Query) => Query
  // Stable order for paging; unique together.
  order: string[]
}

// Same rule the UI uses to build a folder name: ascii, lowercase, short.
export function slugify(value: string) {
  const slug = value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
  return slug || 'baby'
}

async function fetchRows(admin: SupabaseClient, babyId: string, spec: RowsSpec): Promise<Row[]> {
  const out: Row[] = []
  const columns = spec.columns ?? '*'
  const select = spec.embed ? `${columns}, ${spec.embed}` : columns
  const embedKey = spec.embed?.split(/[!(]/)[0]

  for (let from = 0; ; from += PAGE_SIZE) {
    let query: Query = (admin.from(spec.table).select(select) as unknown as Query).eq(spec.babyKey ?? 'baby_id', babyId)
    if (spec.filter) query = spec.filter(query)
    for (const column of spec.order) query = query.order(column, { ascending: true })

    const { data, error } = await query.range(from, from + PAGE_SIZE - 1)
    if (error) throw error

    const page = (data ?? []) as unknown as Row[]
    for (const row of page) {
      if (embedKey) delete row[embedKey]
      out.push(row)
    }
    if (page.length < PAGE_SIZE) return out
  }
}

const MEDIA_KEYS = ['storage_path', 'thumbnail_path', 'media_path', 'photo_path', 'photo_thumbnail_path'] as const
const MEDIA_TABLES = new Set(['post_photos', 'album_photos', 'stories', 'anecdotes'])

function extractMediaPaths(tables: ExportTable[]) {
  const paths = new Set<string>()
  for (const table of tables) {
    if (!MEDIA_TABLES.has(table.name)) continue
    for (const row of table.rows) {
      for (const key of MEDIA_KEYS) {
        const value = row[key]
        if (typeof value === 'string' && value) paths.add(value)
      }
    }
  }
  return Array.from(paths)
}

async function loadPageRules(admin: SupabaseClient, babyId: string) {
  const { data, error } = await admin
    .from('page_settings')
    .select('page_id, enabled, required_role')
    .eq('baby_id', babyId)
  if (error) throw error

  const overrides = new Map<string, PageOverride>()
  for (const row of data ?? []) {
    overrides.set(row.page_id as string, { enabled: row.enabled as boolean, required_role: row.required_role })
  }
  return overrides
}

// Collects one baby for `userId`. Null when the user is not a member (access lost since
// the export was requested): nothing of that baby is read.
export async function collectBaby(
  admin: SupabaseClient,
  userId: string,
  babyId: string,
  errors: CollectError[],
): Promise<BabyCollection | null> {
  const level = await getMemberAccess(admin, userId, babyId)
  if (!level) return null

  const isAdmin = level === 'admin'
  const overrides = await loadPageRules(admin, babyId)
  const can = (pageId: PageId) => {
    const entry = PAGE_REGISTRY.find((page) => page.id === pageId)
    return !!entry && canAccessPage(entry, overrides.get(pageId), level)
  }

  const tables: ExportTable[] = []
  // One failing table must not abort a multi-GB export halfway: it is reported in errors.json.
  const add = async (name: string, spec: RowsSpec | null, post?: (rows: Row[]) => Row[]) => {
    if (!spec) return
    try {
      const rows = await fetchRows(admin, babyId, spec)
      tables.push({ name, rows: post ? post(rows) : rows })
    } catch {
      errors.push({ scope: babyId, name, reason: 'read_failed' })
    }
  }

  // Non-admins only get what they authored: `own(column)` filters on the row itself,
  // `ownVia(path)` on a column of its embedded parent row.
  const own = (column: string) => isAdmin ? undefined : (query: Query) => query.eq(column, userId)

  // --- baby.json -----------------------------------------------------------------------
  const { data: babyRow, error: babyError } = await admin.from('babies').select('*').eq('id', babyId).maybeSingle()
  if (babyError || !babyRow) {
    errors.push({ scope: babyId, name: 'baby', reason: 'read_failed' })
    return null
  }

  const { data: youRow } = await admin.from('baby_access').select('*').eq('baby_id', babyId).eq('user_id', userId).maybeSingle()

  let members: Row[] | undefined
  if (isAdmin) {
    // Names only: emails of other users never leave the app.
    const { data: access } = await admin.from('baby_access').select('user_id, access_level, nickname, relation_to_baby, created_at').eq('baby_id', babyId)
    const ids = (access ?? []).map((row) => row.user_id as string)
    const names = new Map<string, { first_name: string | null; last_name: string | null }>()
    for (let i = 0; i < ids.length; i += 100) {
      const { data: users } = await admin.from('users').select('id, first_name, last_name').in('id', ids.slice(i, i + 100))
      for (const user of users ?? []) names.set(user.id as string, user)
    }
    members = (access ?? []).map((row) => ({
      user_id: row.user_id,
      first_name: names.get(row.user_id as string)?.first_name ?? null,
      last_name: names.get(row.user_id as string)?.last_name ?? null,
      nickname: row.nickname,
      relation_to_baby: row.relation_to_baby,
      access_level: row.access_level,
      joined_at: row.created_at,
    }))
  }

  // --- circles -------------------------------------------------------------------------
  // Admins see the whole circle tree; members only the circles they belong to.
  await add('circles_access', { table: 'circles_access', order: ['circle_id', 'user_id'], filter: own('user_id') })
  await add('circles', { table: 'circles', order: ['id'] }, (rows) => {
    if (isAdmin) return rows
    const mine = new Set(tables.find((t) => t.name === 'circles_access')?.rows.map((r) => r.circle_id as string))
    return rows.filter((row) => mine.has(row.id as string))
  })

  // --- feed: posts, stories and their dependants ----------------------------------------
  if (can('feed')) {
    const postsOwn = isAdmin ? undefined : (query: Query) => query.eq('posts.created_by', userId)
    await add('posts', { table: 'posts', order: ['id'], filter: own('created_by') })
    await add('post_photos', { table: 'post_photos', babyKey: 'posts.baby_id', embed: 'posts!inner(baby_id)', order: ['id'], filter: postsOwn })
    await add('posts_circles', { table: 'posts_circles', babyKey: 'posts.baby_id', embed: 'posts!inner(baby_id)', order: ['post_id', 'circle_id'], filter: postsOwn })
    await add('polls', { table: 'polls', babyKey: 'posts.baby_id', embed: 'posts!inner(baby_id)', order: ['id'], filter: own('created_by') })
    await add('poll_options', {
      table: 'poll_options', babyKey: 'polls.posts.baby_id', embed: 'polls!inner(posts!inner(baby_id))', order: ['id'],
      filter: isAdmin ? undefined : (query) => query.eq('polls.created_by', userId),
    })
    await add('poll_votes', { table: 'poll_votes', babyKey: 'polls.posts.baby_id', embed: 'polls!inner(posts!inner(baby_id))', order: ['id'], filter: own('user_id') })
    await add('post_comments', { table: 'post_comments', babyKey: 'posts.baby_id', embed: 'posts!inner(baby_id)', order: ['id'], filter: own('user_id') })
    await add('comment_reactions', { table: 'comment_reactions', babyKey: 'post_comments.posts.baby_id', embed: 'post_comments!inner(posts!inner(baby_id))', order: ['id'], filter: own('user_id') })
    await add('post_reactions', { table: 'post_reactions', babyKey: 'posts.baby_id', embed: 'posts!inner(baby_id)', order: ['id'], filter: own('user_id') })
    // Views are the user's own trail for everyone, admins included.
    await add('post_views', { table: 'post_views', babyKey: 'posts.baby_id', embed: 'posts!inner(baby_id)', order: ['id'], filter: (query) => query.eq('user_id', userId) })

    const storiesOwn = isAdmin ? undefined : (query: Query) => query.eq('stories.created_by', userId)
    await add('stories', { table: 'stories', order: ['id'], filter: own('created_by') })
    await add('stories_circles', { table: 'stories_circles', babyKey: 'stories.baby_id', embed: 'stories!inner(baby_id)', order: ['story_id', 'circle_id'], filter: storiesOwn })
    await add('story_highlights', { table: 'story_highlights', order: ['id'], filter: own('created_by') })
    await add('story_highlight_items', {
      table: 'story_highlight_items', babyKey: 'story_highlights.baby_id', embed: 'story_highlights!inner(baby_id)', order: ['highlight_id', 'story_id'],
      filter: isAdmin ? undefined : (query) => query.eq('story_highlights.created_by', userId),
    })
    await add('story_reactions', { table: 'story_reactions', babyKey: 'stories.baby_id', embed: 'stories!inner(baby_id)', order: ['id'], filter: own('user_id') })
    await add('story_views', { table: 'story_views', babyKey: 'stories.baby_id', embed: 'stories!inner(baby_id)', order: ['id'], filter: (query) => query.eq('user_id', userId) })

    // Recaps are made by the system for admins; the pinned photo ids are an admin's choice.
    if (isAdmin) await add('baby_recaps', { table: 'baby_recaps', order: ['id'] })
  }

  if (can('anecdotes')) {
    await add('anecdotes', { table: 'anecdotes', order: ['id'], filter: own('created_by') })
    await add('anecdotes_circles', {
      table: 'anecdotes_circles', babyKey: 'anecdotes.baby_id', embed: 'anecdotes!inner(baby_id)', order: ['anecdote_id', 'circle_id'],
      filter: isAdmin ? undefined : (query) => query.eq('anecdotes.created_by', userId),
    })
  }

  if (can('albums')) {
    await add('albums', { table: 'albums', order: ['id'], filter: own('created_by') })
    await add('albums_circles', {
      table: 'albums_circles', babyKey: 'albums.baby_id', embed: 'albums!inner(baby_id)', order: ['album_id', 'circle_id'],
      filter: isAdmin ? undefined : (query) => query.eq('albums.created_by', userId),
    })
    // Admins get every photo of the baby, unsorted ones (album_id null) included. Members only
    // photos of albums they made: the inner join on albums drops the rest.
    await add('album_photos', isAdmin
      ? { table: 'album_photos', order: ['id'] }
      : { table: 'album_photos', embed: 'albums!inner(created_by)', order: ['id'], filter: (query) => query.eq('albums.created_by', userId) })
  }

  if (can('calendar')) {
    await add('events', { table: 'events', order: ['id'], filter: own('created_by') })
    await add('events_circles', {
      table: 'events_circles', babyKey: 'events.baby_id', embed: 'events!inner(baby_id)', order: ['event_id', 'circle_id'],
      filter: isAdmin ? undefined : (query) => query.eq('events.created_by', userId),
    })
  }

  if (can('guess')) {
    await add('guess_questions', { table: 'guess_questions', order: ['id'], filter: own('created_by') })
    await add('guesses', { table: 'guesses', order: ['id'], filter: own('user_id') })
  }

  if (can('tracker')) {
    await add('care_events', { table: 'care_events', order: ['id'], filter: own('created_by') })
  }

  if (can('health')) {
    await add('baby_health_profiles', { table: 'baby_health_profiles', order: ['baby_id'], filter: own('updated_by') })
    await add('growth_measurements', { table: 'growth_measurements', order: ['id'], filter: own('created_by') })
    await add('vaccinations', { table: 'vaccinations', order: ['id'], filter: own('created_by') })
  }

  // The buy list is the subset of items still short of their target, shown on its own page.
  if (can('inventory')) {
    await add('inventory_items', { table: 'inventory_items', order: ['id'], filter: own('created_by') })
  } else if (can('buy-list')) {
    await add('inventory_items', { table: 'inventory_items', order: ['id'], filter: own('created_by') }, (rows) => rows.filter((row) =>
      typeof row.quantity_target === 'number' && typeof row.quantity_owned === 'number' && row.quantity_target > row.quantity_owned))
  }

  if (can('todo')) {
    await add('todo_lists', { table: 'todo_lists', order: ['id'], filter: own('created_by') })
    await add('todo_items', { table: 'todo_items', order: ['id'], filter: own('created_by') })
  }

  // --- admin-only management data ------------------------------------------------------
  if (isAdmin) {
    await add('page_settings', { table: 'page_settings', order: ['id'] })
    // No token and no invitee email: the table holds neither, columns are listed anyway.
    await add('invitations', { table: 'invitations', columns: 'id, baby_id, created_at, expires_at, revoked_at, used_at, used_by', order: ['id'] })

    if (can('albums') || can('feed')) {
      // Never token_hash. Visit logs keep the time only, not the visitor's IP or user agent.
      await add('album_shares', { table: 'album_shares', columns: 'id, baby_id, album_id, kind, label, created_at, created_by, expires_at, opened_at, revoked_at, single_use', order: ['id'] })
      await add('album_share_photos', { table: 'album_share_photos', babyKey: 'album_shares.baby_id', embed: 'album_shares!inner(baby_id)', order: ['share_id', 'photo_id'] })
      await add('album_share_accesses', { table: 'album_share_accesses', columns: 'id, share_id, accessed_at', babyKey: 'album_shares.baby_id', embed: 'album_shares!inner(baby_id)', order: ['id'] })
    }
  }

  // --- the user's own notification trail, for every role ---------------------------------
  await add('notifications', { table: 'notifications', order: ['id'], filter: (query) => query.eq('user_id', userId) })
  await add('notification_preferences', { table: 'notification_preferences', order: ['notification_type'], filter: (query) => query.eq('user_id', userId) })

  return {
    babyId,
    folder: `${slugify(String(babyRow.baby_surname ?? ''))}-${babyId.slice(0, 8)}`,
    role: isAdmin ? 'admin' : 'viewer',
    baby: { baby: babyRow, you: youRow ?? null, ...(members ? { members } : {}) },
    tables,
    mediaPaths: extractMediaPaths(tables),
  }
}

// Account-level data of the signed-in user: profile, settings, bug reports, and metadata
// (never hashes) of API tokens and OAuth connections.
export async function collectAccount(
  admin: SupabaseClient,
  user: { id: string; email: string | undefined },
  errors: CollectError[],
): Promise<AccountCollection> {
  const read = async (name: string, run: () => PromiseLike<{ data: unknown; error: unknown }>) => {
    const { data, error } = await run()
    if (error) { errors.push({ scope: 'account', name, reason: 'read_failed' }); return null }
    return data
  }

  const profile = await read('users', () => admin.from('users').select('id, first_name, last_name, created_at').eq('id', user.id).maybeSingle())
  const access = await read('baby_access', () => admin.from('baby_access').select('*').eq('user_id', user.id).order('created_at'))
  const settings = await read('notification_settings', () => admin.from('notification_settings').select('*').eq('user_id', user.id).maybeSingle())
  const reports = (await read('bug_reports', () => admin.from('bug_reports').select('*').eq('created_by', user.id).order('created_at'))) as Row[] | null
  const apiTokens = await read('api_tokens', () => admin.from('api_tokens').select('id, name, created_at, expires_at, last_used_at, revoked_at').eq('user_id', user.id).order('created_at'))
  const grants = (await read('oauth_grants', () => admin.from('oauth_grants')
    .select('id, client_id, scope, resource, created_at, last_used_at, revoked_at, refresh_expires_at')
    .eq('user_id', user.id).order('created_at'))) as Row[] | null
  // Endpoints are bearer capabilities: only how many devices and since when.
  const pushRows = (await read('push_subscriptions', () => admin.from('push_subscriptions').select('created_at').eq('user_id', user.id).order('created_at'))) as Row[] | null

  const clientIds = Array.from(new Set((grants ?? []).map((grant) => grant.client_id as string)))
  const clientNames = new Map<string, string>()
  if (clientIds.length > 0) {
    const { data: clients } = await admin.from('oauth_clients').select('id, client_name').in('id', clientIds)
    for (const client of clients ?? []) clientNames.set(client.id as string, client.client_name as string)
  }

  return {
    account: {
      user: profile,
      email: user.email ?? null,
      baby_access: access,
      notification_settings: settings,
      bug_reports: reports,
      api_tokens: apiTokens,
      oauth_connections: (grants ?? []).map((grant) => ({ ...grant, client_name: clientNames.get(grant.client_id as string) ?? null })),
      push_subscriptions: { count: pushRows?.length ?? 0, created_at: (pushRows ?? []).map((row) => row.created_at) },
    },
    bugReportScreenshots: (reports ?? [])
      .map((report) => report.screenshot_path)
      .filter((path): path is string => typeof path === 'string' && path.length > 0),
  }
}
