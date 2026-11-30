import { getPool } from '@/lib/db'
import { ensureSocialTables, ingestSocial, socialIngestInput } from '@/lib/marketing/social'
import { followerRows, listOf, mapPost, mapReel, mapStory, timelineByDay, type MetricoolPostOut } from '@/lib/marketing/metricool.map'

/*
 * Instagram ← Metricool, conexión directa: el CRM pide los datos a la API de Metricool
 * (https://app.metricool.com/api, cabecera X-Mc-Auth) y los guarda en social_posts / social_accounts_daily,
 * las mismas tablas que ya pinta la pantalla de Redes sociales. Sin webhooks ni procesos externos.
 *
 * Variables de entorno (servidor):
 *   METRICOOL_USER_TOKEN  token de la API (Metricool → Ajustes de la cuenta → API). Plan Advanced o Custom.
 *   METRICOOL_USER_ID     userId de la URL de Metricool (…?blogId=…&userId=…)
 *   METRICOOL_BLOG_ID     blogId de la marca de Buffalo (misma URL)
 *   METRICOOL_IG_ACCOUNT  (opcional) nombre de la cuenta, por defecto buffalo.ia
 *   METRICOOL_SYNC=0      (opcional) apaga la sincronización automática
 */

const BASE = 'https://app.metricool.com/api'
const TZ = 'Europe/Madrid'
const DAYS_BACK = 45

export type MetricoolConfig = { token: string; userId: string; blogId: string; account: string }

export function metricoolConfig(): { ready: true; cfg: MetricoolConfig } | { ready: false; missing: string[] } {
  const token = (process.env.METRICOOL_USER_TOKEN || '').trim()
  const userId = (process.env.METRICOOL_USER_ID || '').trim()
  const blogId = (process.env.METRICOOL_BLOG_ID || '').trim()
  const missing = [!token && 'METRICOOL_USER_TOKEN', !userId && 'METRICOOL_USER_ID', !blogId && 'METRICOOL_BLOG_ID'].filter(Boolean) as string[]
  if (missing.length) return { ready: false, missing }
  return { ready: true, cfg: { token, userId, blogId, account: (process.env.METRICOOL_IG_ACCOUNT || 'buffalo.ia').replace(/^@/, '').trim() } }
}

async function get(cfg: MetricoolConfig, path: string, params: Record<string, string>): Promise<unknown> {
  const qs = new URLSearchParams({ ...params, userId: cfg.userId, blogId: cfg.blogId })
  const res = await fetch(`${BASE}${path}?${qs}`, {
    headers: { 'X-Mc-Auth': cfg.token, Accept: 'application/json' },
    signal: AbortSignal.timeout(30_000),
  })
  const text = await res.text()
  if (!res.ok) {
    const hint = res.status === 401 || res.status === 403 ? ' (token, userId o blogId incorrectos, o el plan no incluye API)' : ''
    throw new Error(`Metricool ${path} respondió ${res.status}${hint}: ${text.slice(0, 200)}`)
  }
  try {
    return JSON.parse(text)
  } catch {
    throw new Error(`Metricool ${path} no devolvió JSON`)
  }
}

/** Fecha local sin zona, como la pide Metricool: 2026-11-30T00:00:00 */
function localStamp(d: Date, endOfDay = false): string {
  const day = d.toLocaleDateString('sv-SE', { timeZone: TZ })
  return `${day}T${endOfDay ? '23:59:59' : '00:00:00'}`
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
    `INSERT INTO social_sync_status (source, last_run, ok, message) VALUES ('metricool', NOW(), $1, $2)
     ON CONFLICT (source) DO UPDATE SET last_run = NOW(), ok = EXCLUDED.ok, message = EXCLUDED.message`,
    [ok, message.slice(0, 1000)]
  )
}

export type MetricoolStatus = {
  configured: boolean
  missing: string[]
  last_run: string | null
  ok: boolean | null
  message: string | null
}

export async function getMetricoolStatus(): Promise<MetricoolStatus> {
  const conf = metricoolConfig()
  let row: { last_run: Date; ok: boolean; message: string | null } | undefined
  try {
    const pool = getPool()
    await pool.query(SQL_STATUS)
    row = (await pool.query(`SELECT last_run, ok, message FROM social_sync_status WHERE source = 'metricool'`)).rows[0]
  } catch {
    row = undefined
  }
  return {
    configured: conf.ready,
    missing: conf.ready ? [] : conf.missing,
    last_run: row ? new Date(row.last_run).toISOString() : null,
    ok: row ? row.ok : null,
    message: row?.message ?? null,
  }
}

// ——— Sincronización ———

export type MetricoolSyncResult = { posts: number; accounts: number; warnings: string[] }

export async function syncMetricool(opts: { daysBack?: number } = {}): Promise<MetricoolSyncResult> {
  const conf = metricoolConfig()
  if (!conf.ready) throw new Error(`Faltan variables de Metricool en el servidor: ${conf.missing.join(', ')}`)
  const { cfg } = conf
  const to = new Date()
  const from = new Date(to.getTime() - (opts.daysBack ?? DAYS_BACK) * 86_400_000)
  const range = { from: localStamp(from), to: localStamp(to, true), timezone: TZ }
  const warnings: string[] = []

  try {
    // Reels y posts son imprescindibles: si fallan, falla la sincronización. Historias y seguidores son extra.
    const [reels, posts] = await Promise.all([
      get(cfg, '/v2/analytics/reels/instagram', range),
      get(cfg, '/v2/analytics/posts/instagram', range),
    ])
    const stories = await get(cfg, '/v2/analytics/stories/instagram', range).catch((e: Error) => {
      warnings.push(`Historias: ${e.message}`)
      return null
    })

    const mapped: MetricoolPostOut[] = []
    for (const r of listOf(reels)) {
      const p = mapReel(r, cfg.account)
      if (p) mapped.push(p)
    }
    for (const r of listOf(posts)) {
      const p = mapPost(r, cfg.account)
      if (p) mapped.push(p)
    }
    for (const r of listOf(stories)) {
      const p = mapStory(r, cfg.account)
      if (p) mapped.push(p)
    }
    // Un mismo id puede llegar por dos sitios: se queda el último (reels van primero y no se pisan con posts de vídeo)
    const unique = Array.from(new Map(mapped.map((p) => [p.external_id, p])).values())

    // Seguidores por día (la API no documenta el nombre de la métrica: se prueba «followers» y, si no, se avisa)
    let accounts: ReturnType<typeof followerRows> = []
    try {
      const tl = await get(cfg, '/v2/analytics/timelines', { ...range, network: 'instagram', metric: 'followers' })
      accounts = followerRows(timelineByDay(tl), cfg.account)
      if (!accounts.length) warnings.push('Seguidores: Metricool no ha devuelto la serie de seguidores')
    } catch (e) {
      warnings.push(`Seguidores: ${e instanceof Error ? e.message : String(e)}`)
    }

    const parsed = socialIngestInput.parse({ source: 'metricool', posts: unique, accounts })
    await ensureSocialTables()
    const saved = await ingestSocial(parsed)
    const result = { posts: saved.posts, accounts: saved.accounts, warnings }
    await saveStatus(
      true,
      `${saved.posts} publicaciones y ${saved.accounts} días de seguidores (últimos ${opts.daysBack ?? DAYS_BACK} días)${warnings.length ? ` · avisos: ${warnings.join(' | ')}` : ''}`
    ).catch(() => undefined)
    return result
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    await saveStatus(false, msg).catch(() => undefined)
    throw e
  }
}

// ——— Automático: cada 3 horas mientras el servidor está encendido ———

declare global {
  // eslint-disable-next-line no-var
  var __buffaloMetricoolScheduler: boolean | undefined
  // eslint-disable-next-line no-var
  var __buffaloMetricoolRunning: boolean | undefined
}

export async function runMetricoolSyncOnce(reason: string): Promise<{ ran: boolean; skipped?: string; result?: MetricoolSyncResult }> {
  if (!metricoolConfig().ready) return { ran: false, skipped: 'no_config' }
  if (globalThis.__buffaloMetricoolRunning) return { ran: false, skipped: 'running' }
  globalThis.__buffaloMetricoolRunning = true
  try {
    const result = await syncMetricool()
    console.info(`[metricool] ${reason} · posts=${result.posts} accounts=${result.accounts}${result.warnings.length ? ` · ${result.warnings.length} avisos` : ''}`)
    return { ran: true, result }
  } finally {
    globalThis.__buffaloMetricoolRunning = false
  }
}

export function startMetricoolSyncScheduler(): void {
  if (process.env.METRICOOL_SYNC === '0') return
  if (globalThis.__buffaloMetricoolScheduler) return
  globalThis.__buffaloMetricoolScheduler = true
  const tick = () => {
    void runMetricoolSyncOnce('scheduler').catch((e) => console.warn('[metricool] scheduler', e instanceof Error ? e.message : e))
  }
  setTimeout(tick, 120_000)
  setInterval(tick, 3 * 60 * 60_000)
}
