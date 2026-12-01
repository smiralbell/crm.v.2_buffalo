import { getPool } from '@/lib/db'
import { ensureMarketingPlanTables } from '@/lib/marketing/plan'
import { graph, resolveTarget, GraphError } from '@/lib/marketing/instagram'
import { zernioAccounts } from '@/lib/marketing/zernio.map'
import { igSteps, publishAt, publishProblems, zernioPostBody } from '@/lib/marketing/plan-publish.map'
import type { PlanItem } from '@/lib/marketing/plan.types'

/*
 * Publicación automática desde Planificación. Cada minuto mira las piezas con «publicar sola» cuya hora ya ha llegado y:
 *   - Instagram → API oficial de Meta (contenedor + media_publish). Necesita el permiso instagram_content_publishing en el token.
 *   - YouTube Shorts y TikTok → Zernio (POST /v1/posts con publishNow). Necesita ZERNIO_API_KEY.
 * Si sale bien, la pieza pasa a «Publicado» con su enlace; si falla, queda en error con el motivo y se puede reintentar.
 * PLAN_PUBLISH=0 apaga la publicación automática (lo de «Publicar ahora» sigue funcionando).
 */

const ITEM_SQL = `SELECT id, to_char(fecha,'YYYY-MM-DD') AS fecha, hora, titulo, formato, canal, estado, texto, media, auto_publicar, yt_titulo, tiktok_ok, pub_estado
  FROM marketing_plan_items`

type Row = Pick<PlanItem, 'id' | 'fecha' | 'hora' | 'titulo' | 'formato' | 'canal' | 'estado' | 'texto' | 'media' | 'auto_publicar' | 'yt_titulo' | 'tiktok_ok' | 'pub_estado'>

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

// ——— Instagram ———

async function waitContainer(token: string, id: string) {
  // Los vídeos tardan en procesarse: hasta 10 minutos
  for (let i = 0; i < 60; i++) {
    const s = await graph(token, id, { fields: 'status_code,status' })
    const code = String(s.status_code || '')
    if (code === 'FINISHED') return
    if (code === 'ERROR' || code === 'EXPIRED') throw new Error(`Instagram no ha podido procesar el archivo (${String(s.status || code)})`)
    await sleep(10_000)
  }
  throw new Error('Instagram sigue procesando el vídeo después de 10 minutos')
}

async function publishInstagram(item: Row): Promise<{ url: string | null; externalId: string }> {
  const t = await resolveTarget()
  const steps = igSteps(item)
  const create = async (params: Record<string, string>, video: boolean) => {
    const c = await graph(t.token, `${t.igId}/media`, params, 'POST')
    const id = String(c.id || '')
    if (!id) throw new Error('Instagram no ha devuelto el contenedor')
    if (video) await waitContainer(t.token, id)
    return id
  }
  let creation: string
  if (steps.kind === 'carousel') {
    const children: string[] = []
    for (const ch of steps.children) children.push(await create(ch.params, ch.video))
    creation = await create({ ...steps.params, children: children.join(',') }, false)
    await waitContainer(t.token, creation)
  } else {
    creation = await create(steps.params, steps.video)
  }
  const pub = await graph(t.token, `${t.igId}/media_publish`, { creation_id: creation }, 'POST')
  const mediaId = String(pub.id || '')
  let url: string | null = null
  try {
    url = String((await graph(t.token, mediaId, { fields: 'permalink' })).permalink || '') || null
  } catch {
    /* el enlace es un extra */
  }
  return { url, externalId: mediaId }
}

// ——— Zernio (YouTube y TikTok) ———

const ZBASE = 'https://zernio.com/api/v1'
async function zernio(method: 'GET' | 'POST', path: string, body?: unknown): Promise<{ status: number; json: Record<string, unknown> }> {
  const key = (process.env.ZERNIO_API_KEY || '').trim()
  if (!key) throw new Error('Falta ZERNIO_API_KEY en el servidor')
  const res = await fetch(`${ZBASE}${path}`, {
    method,
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(300_000),
  })
  return { status: res.status, json: ((await res.json().catch(() => ({}))) as Record<string, unknown>) ?? {} }
}

async function publishZernio(item: Row): Promise<{ url: string | null; externalId: string }> {
  const acc = await zernio('GET', '/accounts?status=connected&limit=100')
  if (acc.status >= 400) throw new Error(`Zernio: ${String(acc.json.error || acc.status)}`)
  const account = zernioAccounts(acc.json).find((a) => a.network === item.canal)
  if (!account) throw new Error(`En Zernio no hay ninguna cuenta de ${item.canal === 'youtube' ? 'YouTube' : 'TikTok'} conectada`)
  let privacy = 'PUBLIC_TO_EVERYONE'
  if (item.canal === 'tiktok') {
    const info = await zernio('GET', `/accounts/${account.id}/tiktok/creator-info`).catch(() => null)
    const opts = info?.json && Array.isArray((info.json as Record<string, unknown>).privacy_level_options)
      ? ((info.json as Record<string, unknown>).privacy_level_options as string[])
      : Array.isArray((info?.json?.data as Record<string, unknown> | undefined)?.privacy_level_options)
        ? (((info!.json.data as Record<string, unknown>).privacy_level_options) as string[])
        : []
    if (opts.length && !opts.includes(privacy)) privacy = opts[0]
  }
  const r = await zernio('POST', '/posts', zernioPostBody(item, account.id, privacy))
  const post = (r.json.post || {}) as Record<string, unknown>
  const platforms = Array.isArray(post.platforms) ? (post.platforms as Record<string, unknown>[]) : []
  const entry = platforms.find((p) => p.platform === item.canal) ?? platforms[0] ?? {}
  if (r.status >= 400 || r.status === 207 || entry.status === 'failed') {
    const results = Array.isArray(r.json.platformResults) ? (r.json.platformResults as Record<string, unknown>[]) : []
    const why = String(entry.errorMessage || results[0]?.error || r.json.error || r.json.message || `HTTP ${r.status}`)
    throw new Error(`Zernio no ha podido publicar: ${why}`)
  }
  return { url: (entry.platformPostUrl as string) || null, externalId: String(post._id || '') }
}

// ——— Publicar una pieza ———

/** Publica una pieza ya. Se queda con ella primero para que no se publique dos veces. */
export async function publishPlanItem(id: number, opts: { force?: boolean } = {}): Promise<{ ok: boolean; url?: string | null; error?: string }> {
  await ensureMarketingPlanTables()
  const pool = getPool()
  const claimed = await pool.query<Row>(
    `UPDATE marketing_plan_items SET pub_estado = 'publicando', pub_error = NULL, updated_at = NOW()
     WHERE id = $1 AND COALESCE(pub_estado,'') <> 'publicando' AND COALESCE(pub_estado,'') <> 'publicado' ${opts.force ? '' : `AND pub_estado = 'pendiente'`}
     RETURNING id, to_char(fecha,'YYYY-MM-DD') AS fecha, hora, titulo, formato, canal, estado, texto, media, auto_publicar, yt_titulo, tiktok_ok, pub_estado`,
    [id]
  )
  const item = claimed.rows[0]
  if (!item) return { ok: false, error: 'La pieza ya se está publicando, ya está publicada o no existe' }
  try {
    const problems = publishProblems(item)
    if (problems.length) throw new Error(problems.join('. '))
    const r = item.canal === 'instagram' ? await publishInstagram(item) : await publishZernio(item)
    await pool.query(
      `UPDATE marketing_plan_items SET pub_estado = 'publicado', estado = 'publicado', pub_at = NOW(), pub_externo = $2,
         enlace = COALESCE($3, enlace), pub_error = NULL, updated_at = NOW() WHERE id = $1`,
      [id, r.externalId, r.url]
    )
    console.info(`[plan-publish] #${id} ${item.canal} publicado ${r.url ?? ''}`)
    return { ok: true, url: r.url }
  } catch (e) {
    let msg = e instanceof Error ? e.message : String(e)
    if (e instanceof GraphError && (e.code === 10 || e.code === 200 || (e.code != null && e.code >= 200 && e.code < 300)))
      msg = `Al token de Meta le falta el permiso instagram_content_publishing para publicar (${msg})`
    await pool.query(
      `UPDATE marketing_plan_items SET pub_estado = 'error', pub_error = $2, pub_intentos = pub_intentos + 1, updated_at = NOW() WHERE id = $1`,
      [id, msg.slice(0, 1000)]
    )
    console.warn(`[plan-publish] #${id} ${item.canal} error: ${msg}`)
    return { ok: false, error: msg }
  }
}

/** Piezas «publicar sola» cuya hora ya ha llegado. */
export async function duePlanItems(now = new Date()): Promise<number[]> {
  await ensureMarketingPlanTables()
  const tomorrow = new Date(now.getTime() + 86_400_000).toISOString().slice(0, 10)
  const { rows } = await getPool().query<Row>(
    `${ITEM_SQL} WHERE auto_publicar AND pub_estado = 'pendiente' AND estado <> 'publicado' AND pub_intentos < 3 AND fecha <= $1::date ORDER BY fecha, hora NULLS LAST`,
    [tomorrow]
  )
  return rows.filter((r) => publishAt(r).getTime() <= now.getTime()).map((r) => r.id)
}

declare global {
  // eslint-disable-next-line no-var
  var __buffaloPlanPublisher: boolean | undefined
  // eslint-disable-next-line no-var
  var __buffaloPlanPublishing: boolean | undefined
}

export async function runPlanPublisherOnce(): Promise<{ published: number; failed: number }> {
  if (globalThis.__buffaloPlanPublishing) return { published: 0, failed: 0 }
  globalThis.__buffaloPlanPublishing = true
  let published = 0
  let failed = 0
  try {
    for (const id of await duePlanItems()) {
      const r = await publishPlanItem(id)
      if (r.ok) published++
      else failed++
    }
  } finally {
    globalThis.__buffaloPlanPublishing = false
  }
  return { published, failed }
}

export function startPlanPublisher(): void {
  if (process.env.PLAN_PUBLISH === '0') return
  if (globalThis.__buffaloPlanPublisher) return
  globalThis.__buffaloPlanPublisher = true
  const tick = () => void runPlanPublisherOnce().catch((e) => console.warn('[plan-publish]', e instanceof Error ? e.message : e))
  setTimeout(tick, 60_000)
  setInterval(tick, 60_000)
}
