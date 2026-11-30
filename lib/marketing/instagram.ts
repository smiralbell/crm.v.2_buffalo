import { getPool } from '@/lib/db'
import { getMetaPageConfig, metaGraphVersion } from '@/lib/integrations/meta/config'
import { ensureSocialTables, ingestSocial, socialIngestInput } from '@/lib/marketing/social'
import { IG_METRICS, IG_VIEW_FALLBACKS, igAccountRows, igKind, insightValues, mapIgMedia, type IgKind, type IgPostOut } from '@/lib/marketing/instagram.map'

/*
 * Instagram ← API oficial de Meta (Graph API, cuenta profesional vinculada a la página de Facebook).
 * El CRM pide las publicaciones y sus estadísticas y las guarda en social_posts / social_accounts_daily,
 * las tablas que pinta Marketing → Orgánico. Gratis, sin herramientas intermedias.
 *
 * Variables de entorno (servidor):
 *   META_INSTAGRAM_TOKEN  token con instagram_basic, instagram_manage_insights, pages_show_list y pages_read_engagement
 *                         (mejor de un usuario del sistema, no caduca). Si falta, se prueba con META_PAGE_ACCESS_TOKEN,
 *                         META_PAGE_TOKENS y META_ADS_ACCESS_TOKEN, por si alguno ya tiene esos permisos.
 *   META_INSTAGRAM_ID     (opcional) id de la cuenta de Instagram. Si falta, se busca solo desde la página.
 *   INSTAGRAM_SYNC=0      (opcional) apaga la sincronización automática.
 */

const DAYS_BACK = 45
const SOURCE = 'instagram'

type Obj = Record<string, unknown>

function tokenCandidates(): { name: string; token: string }[] {
  const out: { name: string; token: string }[] = []
  const add = (name: string, v: string | undefined) => {
    const t = (v || '').trim()
    if (t && !out.some((x) => x.token === t)) out.push({ name, token: t })
  }
  add('META_INSTAGRAM_TOKEN', process.env.META_INSTAGRAM_TOKEN)
  add('META_PAGE_ACCESS_TOKEN', process.env.META_PAGE_ACCESS_TOKEN)
  const pairs = (process.env.META_PAGE_TOKENS || '').trim()
  if (pairs.startsWith('{')) {
    try {
      for (const v of Object.values(JSON.parse(pairs) as Record<string, unknown>)) if (typeof v === 'string') add('META_PAGE_TOKENS', v)
    } catch {
      /* formato raro: se ignora */
    }
  } else {
    for (const part of pairs.split(/[,;\n]+/)) {
      const m = part.trim().match(/^\d+\s*[:=]\s*(.+)$/)
      if (m) add('META_PAGE_TOKENS', m[1])
    }
  }
  add('META_ADS_ACCESS_TOKEN', process.env.META_ADS_ACCESS_TOKEN)
  return out
}

export class GraphError extends Error {
  constructor(
    message: string,
    public code: number | null
  ) {
    super(message)
  }
}

function explain(code: number | null, msg: string): string {
  if (code === 190) return `El token de Meta no vale o ha caducado (${msg})`
  if (code === 10 || code === 200 || (code != null && code >= 200 && code < 300))
    return `Al token le faltan permisos de Instagram: instagram_basic, instagram_manage_insights y pages_read_engagement (${msg})`
  return msg
}

async function graph(token: string, path: string, params: Record<string, string> = {}): Promise<Obj> {
  const url = path.startsWith('https://') ? new URL(path) : new URL(`https://graph.facebook.com/${metaGraphVersion()}/${path.replace(/^\//, '')}`)
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v)
  if (!url.searchParams.has('access_token')) url.searchParams.set('access_token', token)
  const res = await fetch(url, { signal: AbortSignal.timeout(30_000) })
  const json = (await res.json().catch(() => ({}))) as Obj
  if (!res.ok || json.error) {
    const err = (json.error || {}) as Obj
    const code = typeof err.code === 'number' ? err.code : null
    throw new GraphError(explain(code, String(err.message || `HTTP ${res.status}`)), code)
  }
  return json
}

type IgTarget = { token: string; tokenName: string; igId: string; username: string | null }

/** Busca la cuenta de Instagram con el primer token que sirva. */
async function resolveTarget(): Promise<IgTarget> {
  const cands = tokenCandidates()
  if (!cands.length) throw new Error('Falta META_INSTAGRAM_TOKEN en el servidor')
  const fixedId = (process.env.META_INSTAGRAM_ID || '').trim()
  const pageCfg = getMetaPageConfig()
  const knownPageIds = Array.from(new Set([...pageCfg.allowedPageIds, ...Object.keys(pageCfg.pageTokens)]))
  const errors: string[] = []
  const msg = (e: unknown) => (e instanceof Error ? e.message : String(e))
  const found = (c: { name: string; token: string }, ig: Obj): IgTarget => ({ token: c.token, tokenName: c.name, igId: String(ig.id), username: (ig.username as string) || null })
  const igOf = (p: Obj | null | undefined) => (p?.instagram_business_account || p?.connected_instagram_account) as Obj | undefined

  for (const c of cands) {
    if (fixedId) {
      try {
        const me = await graph(c.token, fixedId, { fields: 'id,username' })
        return { token: c.token, tokenName: c.name, igId: fixedId, username: (me.username as string) || null }
      } catch (e) {
        errors.push(`${c.name}: ${msg(e)}`)
        continue
      }
    }

    // ¿De quién es el token? (página o usuario)
    const who = await graph(c.token, 'me', { fields: 'id,name' }).catch((e) => {
      errors.push(`${c.name}: ${msg(e)}`)
      return null
    })
    if (!who) continue
    const whoName = `«${String(who.name || who.id)}»`
    const notes: string[] = []

    // 1) Token de página: la propia página dice su Instagram
    try {
      const me = await graph(c.token, 'me', { fields: `id,name,${IG_FIELDS}` })
      const ig = igOf(me)
      if (ig?.id) return found(c, ig)
      if ('instagram_business_account' in me || 'connected_instagram_account' in me) notes.push(`la página ${whoName} no tiene Instagram vinculado`)
    } catch (e) {
      // Con token de usuario esto falla siempre (un usuario no tiene ese campo): solo se apunta si parece de permisos
      if (e instanceof GraphError && e.code !== 100) notes.push(`al pedir el Instagram de ${whoName}: ${msg(e)}`)
    }

    // 2) Token de usuario / usuario del sistema: sus páginas
    try {
      const pages = await graph(c.token, 'me/accounts', { fields: `id,name,${IG_FIELDS}`, limit: '100' })
      const list = (pages.data as Obj[]) || []
      for (const p of list) {
        const ig = igOf(p)
        if (ig?.id) return found(c, ig)
      }
      if (list.length) notes.push(`ve ${list.length} página(s) (${list.map((p) => `«${String(p.name)}»`).join(', ')}) y ninguna tiene Instagram vinculado`)
    } catch (e) {
      if (!(e instanceof GraphError && e.code === 100)) notes.push(`al listar páginas: ${msg(e)}`)
    }

    // 3) Las páginas que ya usa el CRM para los formularios de Meta
    for (const pageId of knownPageIds) {
      try {
        const p = await graph(c.token, pageId, { fields: `id,name,${IG_FIELDS}` })
        const ig = igOf(p)
        if (ig?.id) return found(c, ig)
        notes.push(`la página «${String(p.name || pageId)}» no tiene Instagram vinculado`)
      } catch (e) {
        notes.push(`página ${pageId}: ${msg(e)}`)
      }
    }

    errors.push(`${c.name} (${whoName}): ${notes.length ? Array.from(new Set(notes)).join('; ') : 'no ve ninguna página'}`)
  }
  throw new Error(`No se encuentra la cuenta de Instagram. ${errors.join(' · ')}`)
}

const IG_FIELDS = 'instagram_business_account{id,username},connected_instagram_account{id,username}'

// Métricas que funcionan en esta versión de la API, por tipo de pieza (se averigua la primera vez)
const workingMetrics = new Map<IgKind, string[]>()

async function mediaInsights(token: string, mediaId: string, kind: IgKind): Promise<Record<string, number>> {
  const known = workingMetrics.get(kind)
  const list = known ?? IG_METRICS[kind]
  if (!list.length) return {}
  try {
    return insightValues(await graph(token, `${mediaId}/insights`, { metric: list.join(',') }))
  } catch (e) {
    if (e instanceof GraphError && (e.code === 190 || e.code === 10 || e.code === 200)) throw e
    if (known) return {} // ya probadas: esta pieza no tiene datos (p. ej. muy reciente o borrada)
    // Alguna métrica no existe en esta versión: se prueban de una en una y se guardan las que valen
    const ok: string[] = []
    const out: Record<string, number> = {}
    for (const m of [...IG_METRICS[kind], ...IG_VIEW_FALLBACKS]) {
      try {
        Object.assign(out, insightValues(await graph(token, `${mediaId}/insights`, { metric: m })))
        ok.push(m)
      } catch {
        /* no disponible */
      }
    }
    if (ok.length) workingMetrics.set(kind, ok)
    return out
  }
}

const MEDIA_FIELDS = 'id,caption,media_type,media_product_type,permalink,thumbnail_url,media_url,timestamp,like_count,comments_count'

async function listMedia(token: string, igId: string, since: Date): Promise<Obj[]> {
  const out: Obj[] = []
  let page: Obj | null = await graph(token, `${igId}/media`, { fields: MEDIA_FIELDS, limit: '50' })
  for (let i = 0; page && i < 10; i++) {
    const data = (page.data as Obj[]) || []
    let older = false
    for (const m of data) {
      const ts = Date.parse(String(m.timestamp || '').replace(/([+-]\d{2})(\d{2})$/, '$1:$2'))
      if (Number.isFinite(ts) && ts < since.getTime()) older = true
      else out.push(m)
    }
    const next: unknown = (page.paging as Obj | undefined)?.next
    page = !older && typeof next === 'string' ? await graph(token, next) : null
  }
  return out
}

// ——— Estado de la última sincronización ———

const SQL_STATUS = `CREATE TABLE IF NOT EXISTS social_sync_status (
  source      TEXT PRIMARY KEY,
  last_run    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ok          BOOLEAN NOT NULL,
  message     TEXT
)`

async function saveStatus(ok: boolean, message: string) {
  const pool = getPool()
  await pool.query(SQL_STATUS)
  await pool.query(
    `INSERT INTO social_sync_status (source, last_run, ok, message) VALUES ($1, NOW(), $2, $3)
     ON CONFLICT (source) DO UPDATE SET last_run = NOW(), ok = EXCLUDED.ok, message = EXCLUDED.message`,
    [SOURCE, ok, message.slice(0, 1000)]
  )
}

export type InstagramStatus = { configured: boolean; last_run: string | null; ok: boolean | null; message: string | null }

export async function getInstagramStatus(): Promise<InstagramStatus> {
  let row: { last_run: Date; ok: boolean; message: string | null } | undefined
  try {
    const pool = getPool()
    await pool.query(SQL_STATUS)
    row = (await pool.query(`SELECT last_run, ok, message FROM social_sync_status WHERE source = $1`, [SOURCE])).rows[0]
  } catch {
    row = undefined
  }
  return {
    configured: tokenCandidates().length > 0,
    last_run: row ? new Date(row.last_run).toISOString() : null,
    ok: row ? row.ok : null,
    message: row?.message ?? null,
  }
}

// ——— Sincronización ———

export type InstagramSyncResult = { account: string | null; posts: number; accounts: number; warnings: string[] }

export async function syncInstagram(opts: { daysBack?: number } = {}): Promise<InstagramSyncResult> {
  const warnings: string[] = []
  try {
    const t = await resolveTarget()
    const account = t.username
    const since = new Date(Date.now() - (opts.daysBack ?? DAYS_BACK) * 86_400_000)

    const media = await listMedia(t.token, t.igId, since)
    const stories = await graph(t.token, `${t.igId}/stories`, { fields: MEDIA_FIELDS })
      .then((r) => (r.data as Obj[]) || [])
      .catch((e: Error) => {
        warnings.push(`Historias: ${e.message}`)
        return [] as Obj[]
      })

    const posts: IgPostOut[] = []
    const all = [...media, ...stories]
    for (let i = 0; i < all.length; i += 5) {
      const batch = all.slice(i, i + 5)
      const mapped = await Promise.all(
        batch.map(async (m) => {
          const ins = await mediaInsights(t.token, String(m.id), igKind(m)).catch((e) => {
            if (e instanceof GraphError && (e.code === 190 || e.code === 10 || e.code === 200)) throw e
            return {}
          })
          return mapIgMedia(m, ins, account)
        })
      )
      for (const p of mapped) if (p) posts.push(p)
    }

    // Seguidores: total de hoy y ganados por día (Instagram da como mucho 30 días)
    let accounts: ReturnType<typeof igAccountRows> = []
    try {
      const profile = await graph(t.token, t.igId, { fields: 'username,followers_count' })
      const now = Math.floor(Date.now() / 1000)
      const fc = await graph(t.token, `${t.igId}/insights`, { metric: 'follower_count', period: 'day', since: String(now - 29 * 86_400), until: String(now) }).catch(
        (e: Error) => {
          warnings.push(`Seguidores por día: ${e.message}`)
          return null
        }
      )
      const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' })
      const seguidores = typeof profile.followers_count === 'number' ? profile.followers_count : null
      accounts = igAccountRows(fc, { fecha: today, seguidores }, account || String(profile.username || 'instagram'))
    } catch (e) {
      warnings.push(`Seguidores: ${e instanceof Error ? e.message : String(e)}`)
    }

    const parsed = socialIngestInput.parse({ source: 'meta', posts, accounts })
    await ensureSocialTables()
    const saved = await ingestSocial(parsed)
    await saveStatus(
      true,
      `@${account ?? '?'} · ${saved.posts} publicaciones y ${saved.accounts} días de seguidores (últimos ${opts.daysBack ?? DAYS_BACK} días, token ${t.tokenName})${
        warnings.length ? ` · avisos: ${warnings.join(' | ')}` : ''
      }`
    ).catch(() => undefined)
    return { account, posts: saved.posts, accounts: saved.accounts, warnings }
  } catch (e) {
    await saveStatus(false, e instanceof Error ? e.message : String(e)).catch(() => undefined)
    throw e
  }
}

// ——— Automático: cada 3 horas mientras el servidor está encendido ———

declare global {
  // eslint-disable-next-line no-var
  var __buffaloInstagramScheduler: boolean | undefined
  // eslint-disable-next-line no-var
  var __buffaloInstagramRunning: boolean | undefined
}

export async function runInstagramSyncOnce(reason: string): Promise<{ ran: boolean; skipped?: string; result?: InstagramSyncResult }> {
  if (!tokenCandidates().length) return { ran: false, skipped: 'no_config' }
  if (globalThis.__buffaloInstagramRunning) return { ran: false, skipped: 'running' }
  globalThis.__buffaloInstagramRunning = true
  try {
    const result = await syncInstagram()
    console.info(`[instagram] ${reason} · @${result.account} posts=${result.posts} accounts=${result.accounts}${result.warnings.length ? ` · ${result.warnings.length} avisos` : ''}`)
    return { ran: true, result }
  } finally {
    globalThis.__buffaloInstagramRunning = false
  }
}

export function startInstagramSyncScheduler(): void {
  if (process.env.INSTAGRAM_SYNC === '0') return
  if (globalThis.__buffaloInstagramScheduler) return
  globalThis.__buffaloInstagramScheduler = true
  const tick = () => {
    void runInstagramSyncOnce('scheduler').catch((e) => console.warn('[instagram] scheduler', e instanceof Error ? e.message : e))
  }
  setTimeout(tick, 120_000)
  setInterval(tick, 3 * 60 * 60_000)
}
