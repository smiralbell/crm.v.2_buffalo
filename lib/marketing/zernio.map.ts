/**
 * Zernio (YouTube y TikTok) → social_posts / social_accounts_daily. Traducción pura, sin red.
 * Respuesta de GET /v1/analytics: { posts: [{ _id, content, publishedAt, platform, platformPostUrl?, thumbnailUrl,
 * analytics?, platformAnalytics?: [{ platform, platformPostId, platformPostUrl, accountUsername, analytics }] }] }.
 * La doc no deja claro si el id y el enlace van en el post o en platformAnalytics: se miran los dos sitios.
 * Una métrica que la red no da llega como 0: en las opcionales (alcance, guardados…) se guarda como vacía.
 */

export type ZernioNetwork = 'youtube' | 'tiktok'

export type ZernioPostOut = {
  network: ZernioNetwork
  external_id: string
  account: string | null
  url: string | null
  published_at: string
  formato: 'short' | 'video'
  texto: string | null
  miniatura: string | null
  duracion_s: number | null
  vistas: number
  alcance: number | null
  me_gusta: number
  comentarios: number
  compartidos: number
  guardados: number | null
  tiempo_medio_s: number | null
  retencion_pct: number | null
  salto_pct: number | null
  seguidores_nuevos: number | null
  visitas_perfil: number | null
  clics: number | null
}

type Obj = Record<string, unknown>
const num = (v: unknown): number | null => {
  if (v == null || v === '') return null
  const x = typeof v === 'number' ? v : Number(v)
  return Number.isFinite(x) ? x : null
}
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)
const obj = (v: unknown): Obj | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : null)
const int0 = (v: unknown) => Math.max(0, Math.round(num(v) ?? 0))
/** Opcional: 0 = «la red no lo da» */
const pos = (v: unknown) => {
  const x = num(v)
  return x != null && x > 0 ? Math.round(x) : null
}

export const isZernioNetwork = (p: unknown): p is ZernioNetwork => p === 'youtube' || p === 'tiktok'

/** Un post de Zernio → una fila por red (YouTube o TikTok) en la que esté publicado. */
export function mapZernioPost(post: Obj, accountNames: Record<string, string> = {}): ZernioPostOut[] {
  const out: ZernioPostOut[] = []
  const entries = Array.isArray(post.platformAnalytics) ? (post.platformAnalytics as Obj[]) : []
  const targets: Obj[] = entries.filter((e) => isZernioNetwork(str(e.platform)))
  // Sin platformAnalytics: el propio post es de una red
  if (!targets.length && isZernioNetwork(str(post.platform))) targets.push(post)

  for (const e of targets) {
    const network = str(e.platform) as ZernioNetwork
    const a = obj(e.analytics) ?? obj(post.analytics) ?? {}
    const id = str(e.platformPostId) || str(post.platformPostId) || str(post._id) || str(post.id)
    const publishedRaw = str(post.publishedAt) || str(e.publishedAt) || str(post.scheduledFor)
    const published = publishedRaw ? new Date(publishedRaw) : null
    if (!id || !published || Number.isNaN(published.getTime())) continue
    const status = str(post.status)
    if (status && !['published', 'partial'].includes(status) && !post.isExternal) continue
    const dur = pos(a.videoDurationSeconds)
    const avgMs = num(a.igReelsAvgWatchTime)
    const accountId = str(e.accountId) || str(post.accountId)
    out.push({
      network,
      external_id: id,
      account: str(e.accountUsername) || str(post.accountUsername) || (accountId ? accountNames[accountId] ?? null : null),
      url: str(e.platformPostUrl) || str(post.platformPostUrl),
      published_at: published.toISOString(),
      // YouTube: Shorts (≤ 3 min) o vídeo largo; TikTok: vídeo
      formato: network === 'youtube' && (dur == null || dur <= 180) ? 'short' : 'video',
      texto: str(post.content),
      miniatura: str(post.thumbnailUrl) || str(e.thumbnailUrl),
      duracion_s: dur,
      vistas: int0(a.views ?? a.impressions),
      alcance: pos(a.reach),
      me_gusta: int0(a.likes),
      comentarios: int0(a.comments),
      compartidos: int0(a.shares),
      guardados: pos(a.saves),
      tiempo_medio_s: avgMs != null && avgMs > 0 ? Math.round(avgMs / 100) / 10 : null,
      retencion_pct: null,
      salto_pct: null,
      seguidores_nuevos: pos(a.follows),
      visitas_perfil: pos(a.profileViews),
      clics: pos(a.websiteClicks),
    })
  }
  return out
}

/** GET /v1/accounts → { id, network, username } de las cuentas de YouTube y TikTok. */
export function zernioAccounts(json: unknown): { id: string; network: ZernioNetwork; username: string }[] {
  const list = Array.isArray(obj(json)?.accounts) ? ((obj(json)!.accounts as unknown[]) ?? []) : Array.isArray(json) ? (json as unknown[]) : []
  const out: { id: string; network: ZernioNetwork; username: string }[] = []
  for (const raw of list) {
    const a = obj(raw)
    if (!a) continue
    const network = str(a.platform)
    const id = str(a._id) || str(a.id) || str(a.accountId)
    if (!id || !isZernioNetwork(network)) continue
    const status = str(a.status)
    if (status && status !== 'connected' && status !== 'active') continue
    out.push({ id, network, username: (str(a.username) || str(a.displayName) || str(a.name) || network).replace(/^@/, '') })
  }
  return out
}

/** GET /v1/accounts/follower-stats → filas por día (seguidores y ganados respecto al día anterior). */
export function zernioFollowerRows(json: unknown, accounts: { id: string; network: ZernioNetwork; username: string }[]) {
  const stats = obj(obj(json)?.stats) ?? {}
  const rows: { fecha: string; network: ZernioNetwork; account: string; seguidores: number | null; seguidores_nuevos: number | null; alcance: null; visitas_perfil: null }[] = []
  for (const acc of accounts) {
    const points = (Array.isArray(stats[acc.id]) ? (stats[acc.id] as Obj[]) : [])
      .map((p) => ({ fecha: (str(p.date) || '').slice(0, 10), followers: num(p.followers) }))
      .filter((p) => /^\d{4}-\d{2}-\d{2}$/.test(p.fecha) && p.followers != null)
      .sort((a, b) => a.fecha.localeCompare(b.fecha))
    points.forEach((p, i) =>
      rows.push({
        fecha: p.fecha,
        network: acc.network,
        account: acc.username,
        seguidores: Math.max(0, Math.round(p.followers!)),
        seguidores_nuevos: i === 0 ? null : Math.round(p.followers! - points[i - 1].followers!),
        alcance: null,
        visitas_perfil: null,
      })
    )
  }
  return rows
}
