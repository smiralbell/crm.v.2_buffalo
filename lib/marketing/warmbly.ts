import { getPool } from '@/lib/db'
import { ensureEmailTables, ingest, ingestInput } from '@/lib/marketing/email-outreach'
import { readSyncStatus, saveSyncStatus, type SyncStatus } from '@/lib/marketing/sync-status'
import { dailyFromCohort, listOf, mailboxFrom, replyFromThread, stepsFromStats, type WarmblyDaily } from '@/lib/marketing/warmbly.map'

/*
 * Email outreach ← Warmbly, conexión directa: el CRM pide los datos a la API de Warmbly
 * (https://mail-marketing.buffaloia.com/v1, nuestro dominio de Warmbly; cabecera Authorization: Bearer wmbly_…) y los guarda en las tablas email_outreach_*,
 * las mismas que ya pinta Marketing → Outbound → Email outreach. Sin webhook ni procesos aparte.
 *
 *  - Por campaña y día: enviados, personas contactadas por primera vez (paso 1), respuestas por tipo, rebotes y bajas
 *    (los correos enviados ese día con todo lo que han traído). La primera vez, 60 días; después, los últimos 14.
 *  - Pasos de cada secuencia, salud de los buzones, contactos de cada campaña (para atribuir solas las reservas de Cal)
 *    y respuestas de la bandeja (para avisar de positivas sin contestar).
 *
 * Variables de entorno (servidor):
 *   WARMBLY_API_KEY   clave de Warmbly (Settings → API keys) con permisos de lectura: campañas, contactos, bandeja, analítica y buzones
 *   WARMBLY_API_URL   (opcional) otra dirección de la API; por defecto https://mail-marketing.buffaloia.com/v1
 *   WARMBLY_SYNC=0    (opcional) apaga la sincronización automática
 */

// Nuestro Warmbly va en dominio propio (la API responde en /v1). Se puede cambiar con WARMBLY_API_URL.
const DEFAULT_BASE = 'https://mail-marketing.buffaloia.com/v1'
const baseUrl = () => {
  const raw = (process.env.WARMBLY_API_URL || DEFAULT_BASE).trim().replace(/\/+$/, '')
  return /\/v1$/.test(raw) ? raw : `${raw}/v1`
}
const SOURCE = 'warmbly'
type Obj = Record<string, unknown>

const apiKey = () => (process.env.WARMBLY_API_KEY || '').trim()

async function call(method: 'GET' | 'POST', path: string, params: Record<string, string> = {}, body?: unknown): Promise<Obj> {
  const url = new URL(`${baseUrl()}${path}`)
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v)
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(url, {
      method,
      headers: { Authorization: `Bearer ${apiKey()}`, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(30_000),
    })
    if (res.status === 429) {
      const wait = Math.min(30, Number(res.headers.get('retry-after')) || 2 ** attempt * 2)
      await new Promise((r) => setTimeout(r, wait * 1000))
      continue
    }
    const json = (await res.json().catch(() => ({}))) as Obj
    if (!res.ok) {
      const msg = String(json.message || json.error || `HTTP ${res.status}`)
      if (res.status === 401) throw new Error(`La clave de Warmbly no vale o ha caducado (${msg}). Revisa WARMBLY_API_KEY`)
      if (res.status === 403) throw new Error(`A la clave de Warmbly le falta un permiso para ${path} (${msg})`)
      throw new Error(`Warmbly ${path} respondió ${res.status}: ${msg}`)
    }
    return json
  }
  throw new Error(`Warmbly ${path}: demasiadas peticiones, prueba en un minuto`)
}

/** Lista paginada con cursor (pagination.next_cursor / has_more). */
async function paged(path: string, params: Record<string, string> = {}, maxPages = 20): Promise<Obj[]> {
  const out: Obj[] = []
  let cursor: string | null = null
  for (let i = 0; i < maxPages; i++) {
    const json = await call('GET', path, { ...params, ...(cursor ? { cursor } : {}) })
    out.push(...listOf(json))
    const pag = (json.pagination || {}) as Obj
    cursor = typeof pag.next_cursor === 'string' && pag.next_cursor && pag.has_more !== false ? pag.next_cursor : null
    if (!cursor) break
  }
  return out
}

/** Varias tareas a la vez, sin pasarse (Warmbly limita peticiones por minuto). */
async function pool<T, R>(items: T[], size: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = []
  let i = 0
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (i < items.length) {
        const idx = i++
        out[idx] = await fn(items[idx])
      }
    })
  )
  return out
}

const isoDay = (d: Date) => d.toISOString().slice(0, 10)

export async function getWarmblyStatus(): Promise<SyncStatus> {
  return readSyncStatus(SOURCE, !!apiKey())
}

export type WarmblySyncResult = { campaigns: number; days: number; mailboxes: number; contacts: number; replies: number; warnings: string[] }

export async function syncWarmbly(opts: { daysBack?: number } = {}): Promise<WarmblySyncResult> {
  if (!apiKey()) throw new Error('Falta WARMBLY_API_KEY en el servidor')
  const warnings: string[] = []
  try {
    await ensureEmailTables()
    const hasRows = Number((await getPool().query<{ n: string }>(`SELECT COUNT(*)::text AS n FROM email_outreach_daily`)).rows[0]?.n || 0) > 0
    const daysBack = opts.daysBack ?? (hasRows ? 14 : 60)
    const to = new Date()
    const from = new Date(to.getTime() - (daysBack - 1) * 86_400_000)

    const campaigns = (await paged('/campaigns', { limit: '100' }))
      .map((c) => ({ id: String(c.id || ''), name: String(c.name || 'Campaña'), status: String(c.status || '') }))
      .filter((c) => c.id && c.status !== 'draft')

    // 1) Días con envíos de cada campaña (barato) y, por cada uno, sus correos con todo lo que han traído
    const daily: WarmblyDaily[] = []
    const steps: ReturnType<typeof stepsFromStats> = []
    await pool(campaigns, 3, async (c) => {
      let sendDays: string[] = []
      try {
        const d = await call('GET', `/analytics/campaigns/${c.id}/daily`, { from: isoDay(from), to: isoDay(to) })
        sendDays = listOf(d)
          .filter((r) => Number(r.sent) > 0)
          .map((r) => String(r.date).slice(0, 10))
      } catch (e) {
        warnings.push(`${c.name}: ${e instanceof Error ? e.message : String(e)}`)
        return
      }
      const rows = await pool(sendDays, 2, (day) =>
        call('GET', `/analytics/campaigns/${c.id}`, { from: day, to: day })
          .then((s) => dailyFromCohort(s, day, c))
          .catch(() => null)
      )
      for (const r of rows) if (r) daily.push(r)
      // Pasos de toda la campaña, con el asunto de cada uno si Warmbly lo da
      try {
        const subjects: Record<string, string> = {}
        const variants = await call('GET', `/campaigns/${c.id}/ab-variants`).catch(() => null)
        for (const v of listOf(variants)) if (v.step_id && v.subject && (v.is_control !== false)) subjects[String(v.step_id)] ??= String(v.subject)
        steps.push(...stepsFromStats(await call('GET', `/analytics/campaigns/${c.id}`), c.id, subjects))
      } catch {
        /* los pasos son un extra */
      }
    })

    // 2) Buzones: salud y uso de hoy
    let mailboxes: NonNullable<ReturnType<typeof mailboxFrom>>[] = []
    try {
      const rows = await paged('/analytics/accounts', { limit: '100' }, 5)
      mailboxes = rows.map(mailboxFrom).filter((m): m is NonNullable<typeof m> => !!m)
      if (!mailboxes.length) mailboxes = (await paged('/emails', { limit: '100' }, 5)).map(mailboxFrom).filter((m): m is NonNullable<typeof m> => !!m)
    } catch (e) {
      warnings.push(`Buzones: ${e instanceof Error ? e.message : String(e)}`)
    }
    const ours = new Set(mailboxes.map((m) => m.email))

    // 3) Contactos de cada campaña (para que las reservas de Cal se atribuyan solas)
    const contacts: { email: string; campaign_id: string; added_at: string | null }[] = []
    await pool(campaigns, 2, async (c) => {
      let cursor: string | null = null
      for (let page = 0; page < 30; page++) {
        try {
          const json = await call('POST', '/contacts/search', {}, { campaign_ids: [c.id], limit: 200, ...(cursor ? { cursor } : {}) })
          for (const r of listOf(json)) {
            const email = String(r.email || '').trim().toLowerCase()
            if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) contacts.push({ email, campaign_id: c.id, added_at: typeof r.created_at === 'string' ? r.created_at : null })
          }
          const pag = (json.pagination || {}) as Obj
          cursor = typeof pag.next_cursor === 'string' && pag.next_cursor ? pag.next_cursor : null
          if (!cursor || pag.has_more === false) break
        } catch (e) {
          if (page === 0) warnings.push(`Contactos de ${c.name}: ${e instanceof Error ? e.message : String(e)}`)
          break
        }
      }
    })

    // 4) Respuestas de la bandeja de cada campaña
    const replies: NonNullable<ReturnType<typeof replyFromThread>>[] = []
    await pool(campaigns, 2, async (c) => {
      try {
        const params = { campaign_id: c.id, since: isoDay(from), automated: 'false', limit: '100' }
        const [threads, awaiting] = await Promise.all([paged('/unibox', params, 5), paged('/unibox', { ...params, awaiting_reply: 'true' }, 5)])
        const awaitingIds = new Set(awaiting.map((t) => String(t.thread_id || t.id || '')))
        for (const t of threads) {
          const r = replyFromThread({ campaign_id: c.id, ...t }, ours, awaitingIds)
          if (r) replies.push(r)
        }
      } catch (e) {
        warnings.push(`Bandeja de ${c.name}: ${e instanceof Error ? e.message : String(e)}`)
      }
    })

    const dedupContacts = Array.from(new Map(contacts.map((c) => [c.email, c])).values())
    const parsed = ingestInput.parse({
      daily,
      steps,
      mailboxes,
      contacts: dedupContacts.slice(0, 20_000),
      replies: Array.from(new Map(replies.map((r) => [r.id, r])).values()).slice(0, 5000),
    })
    const saved = await ingest(parsed)
    const result = { campaigns: campaigns.length, days: saved.daily, mailboxes: saved.mailboxes, contacts: saved.contacts, replies: saved.replies, warnings }
    await saveSyncStatus(
      SOURCE,
      true,
      `${campaigns.length} campañas · ${saved.daily} días con envíos (últimos ${daysBack}) · ${saved.mailboxes} buzones · ${saved.contacts} contactos · ${saved.replies} respuestas${
        warnings.length ? ` · avisos: ${warnings.slice(0, 5).join(' | ')}` : ''
      }`
    ).catch(() => undefined)
    return result
  } catch (e) {
    await saveSyncStatus(SOURCE, false, e instanceof Error ? e.message : String(e)).catch(() => undefined)
    throw e
  }
}

declare global {
  // eslint-disable-next-line no-var
  var __buffaloWarmblyScheduler: boolean | undefined
  // eslint-disable-next-line no-var
  var __buffaloWarmblyRunning: boolean | undefined
}

export async function runWarmblySyncOnce(reason: string): Promise<{ ran: boolean; skipped?: string; result?: WarmblySyncResult }> {
  if (!apiKey()) return { ran: false, skipped: 'no_config' }
  if (globalThis.__buffaloWarmblyRunning) return { ran: false, skipped: 'running' }
  globalThis.__buffaloWarmblyRunning = true
  try {
    const result = await syncWarmbly()
    console.info(`[warmbly] ${reason} · campañas=${result.campaigns} días=${result.days} respuestas=${result.replies}${result.warnings.length ? ` · ${result.warnings.length} avisos` : ''}`)
    return { ran: true, result }
  } finally {
    globalThis.__buffaloWarmblyRunning = false
  }
}

export function startWarmblySyncScheduler(): void {
  if (process.env.WARMBLY_SYNC === '0') return
  if (globalThis.__buffaloWarmblyScheduler) return
  globalThis.__buffaloWarmblyScheduler = true
  const tick = () => {
    void runWarmblySyncOnce('scheduler').catch((e) => console.warn('[warmbly] scheduler', e instanceof Error ? e.message : e))
  }
  setTimeout(tick, 180_000)
  setInterval(tick, 2 * 60 * 60_000)
}
