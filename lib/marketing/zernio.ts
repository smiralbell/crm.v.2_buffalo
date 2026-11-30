import { ensureSocialTables, ingestSocial, socialIngestInput } from '@/lib/marketing/social'
import { readSyncStatus, saveSyncStatus, type SyncStatus } from '@/lib/marketing/sync-status'
import { mapZernioPost, zernioAccounts, zernioFollowerRows, type ZernioPostOut } from '@/lib/marketing/zernio.map'

/*
 * YouTube Shorts y TikTok ← Zernio (https://zernio.com, API https://zernio.com/api/v1, cabecera Authorization: Bearer sk_…).
 * El CRM pide a Zernio las publicaciones con sus estadísticas (también las que no se publicaron desde Zernio)
 * y los seguidores por día, y los guarda en social_posts / social_accounts_daily. Gratis hasta 2 cuentas.
 *
 * Variables de entorno (servidor):
 *   ZERNIO_API_KEY   clave de https://zernio.com/dashboard/api-keys
 *   ZERNIO_SYNC=0    (opcional) apaga la sincronización automática
 */

const BASE = 'https://zernio.com/api/v1'
const SOURCE = 'zernio'
const DAYS_BACK = 90

type Obj = Record<string, unknown>

const apiKey = () => (process.env.ZERNIO_API_KEY || '').trim()

async function get(path: string, params: Record<string, string> = {}): Promise<Obj> {
  const url = new URL(`${BASE}${path}`)
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v)
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${apiKey()}`, Accept: 'application/json' }, signal: AbortSignal.timeout(30_000) })
    if (res.status === 429) {
      const wait = Math.min(30, Number(res.headers.get('retry-after')) || 5)
      await new Promise((r) => setTimeout(r, wait * 1000))
      continue
    }
    const json = (await res.json().catch(() => ({}))) as Obj
    if (!res.ok) {
      const msg = String(json.error || json.message || `HTTP ${res.status}`)
      if (res.status === 401) throw new Error(`La clave de Zernio no vale (${msg}). Revisa ZERNIO_API_KEY`)
      if (res.status === 402 || res.status === 403) throw new Error(`Zernio no deja ver la analítica con esta cuenta (${msg})`)
      throw new Error(`Zernio ${path} respondió ${res.status}: ${msg}`)
    }
    return json
  }
  throw new Error(`Zernio ${path}: demasiadas peticiones, prueba en un minuto`)
}

const day = (d: Date) => d.toISOString().slice(0, 10)

export async function getZernioStatus(): Promise<SyncStatus> {
  return readSyncStatus(SOURCE, !!apiKey())
}

export type ZernioSyncResult = { accounts: string[]; posts: number; days: number; warnings: string[] }

export async function syncZernio(opts: { daysBack?: number } = {}): Promise<ZernioSyncResult> {
  if (!apiKey()) throw new Error('Falta ZERNIO_API_KEY en el servidor')
  const warnings: string[] = []
  try {
    const accounts = zernioAccounts(await get('/accounts', { status: 'connected', limit: '100' }))
    if (!accounts.length) throw new Error('En Zernio no hay ninguna cuenta de YouTube ni de TikTok conectada')
    const names = Object.fromEntries(accounts.map((a) => [a.id, a.username]))
    const to = new Date()
    const from = new Date(to.getTime() - (opts.daysBack ?? DAYS_BACK) * 86_400_000)

    // Publicaciones (paginadas), una red cada vez
    const posts: ZernioPostOut[] = []
    for (const platform of Array.from(new Set(accounts.map((a) => a.network)))) {
      for (let page = 1; page <= 20; page++) {
        const json = await get('/analytics', { platform, source: 'all', fromDate: day(from), toDate: day(to), limit: '100', page: String(page) })
        const list = Array.isArray(json.posts) ? (json.posts as Obj[]) : []
        for (const p of list) posts.push(...mapZernioPost(p, names).filter((x) => x.network === platform))
        const pag = (json.pagination || {}) as Obj
        const total = Number(pag.total) || 0
        if (list.length < 100 || page * 100 >= total) break
      }
    }
    const unique = Array.from(new Map(posts.map((p) => [`${p.network}:${p.external_id}`, p])).values())

    // Seguidores por día
    let rows: ReturnType<typeof zernioFollowerRows> = []
    try {
      const json = await get('/accounts/follower-stats', {
        accountIds: accounts.map((a) => a.id).join(','),
        fromDate: day(from),
        toDate: day(to),
        granularity: 'daily',
      })
      rows = zernioFollowerRows(json, accounts)
      if (!rows.length) warnings.push('Seguidores: Zernio aún no tiene datos diarios')
    } catch (e) {
      warnings.push(`Seguidores: ${e instanceof Error ? e.message : String(e)}`)
    }

    const parsed = socialIngestInput.parse({ source: 'zernio', posts: unique, accounts: rows })
    await ensureSocialTables()
    const saved = await ingestSocial(parsed)
    const label = accounts.map((a) => `${a.network === 'youtube' ? 'YouTube' : 'TikTok'} @${a.username}`)
    await saveSyncStatus(
      SOURCE,
      true,
      `${label.join(' y ')} · ${saved.posts} publicaciones y ${saved.accounts} días de seguidores (últimos ${opts.daysBack ?? DAYS_BACK} días)${warnings.length ? ` · avisos: ${warnings.join(' | ')}` : ''}`
    ).catch(() => undefined)
    return { accounts: label, posts: saved.posts, days: saved.accounts, warnings }
  } catch (e) {
    await saveSyncStatus(SOURCE, false, e instanceof Error ? e.message : String(e)).catch(() => undefined)
    throw e
  }
}

declare global {
  // eslint-disable-next-line no-var
  var __buffaloZernioScheduler: boolean | undefined
  // eslint-disable-next-line no-var
  var __buffaloZernioRunning: boolean | undefined
}

export async function runZernioSyncOnce(reason: string): Promise<{ ran: boolean; skipped?: string; result?: ZernioSyncResult }> {
  if (!apiKey()) return { ran: false, skipped: 'no_config' }
  if (globalThis.__buffaloZernioRunning) return { ran: false, skipped: 'running' }
  globalThis.__buffaloZernioRunning = true
  try {
    const result = await syncZernio()
    console.info(`[zernio] ${reason} · ${result.accounts.join(', ')} posts=${result.posts} days=${result.days}${result.warnings.length ? ` · ${result.warnings.length} avisos` : ''}`)
    return { ran: true, result }
  } finally {
    globalThis.__buffaloZernioRunning = false
  }
}

/** Zernio actualiza la analítica más o menos cada hora y la guarda en caché 60 min: cada 3 h es de sobra. */
export function startZernioSyncScheduler(): void {
  if (process.env.ZERNIO_SYNC === '0') return
  if (globalThis.__buffaloZernioScheduler) return
  globalThis.__buffaloZernioScheduler = true
  const tick = () => {
    void runZernioSyncOnce('scheduler').catch((e) => console.warn('[zernio] scheduler', e instanceof Error ? e.message : e))
  }
  setTimeout(tick, 150_000)
  setInterval(tick, 3 * 60 * 60_000)
}
