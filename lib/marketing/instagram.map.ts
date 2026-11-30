/**
 * Instagram (API oficial de Meta, Graph API con inicio de sesión de Facebook) → social_posts.
 * Traducción pura, sin red ni base de datos. Campos de media: id, caption, media_type, media_product_type,
 * permalink, thumbnail_url, media_url, timestamp, like_count, comments_count. Insights: { data: [{ name, values|total_value }] }.
 */

export type IgPostOut = {
  network: 'instagram'
  external_id: string
  account: string | null
  url: string | null
  published_at: string
  formato: 'reel' | 'carrusel' | 'post' | 'historia'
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

export type IgKind = 'REELS' | 'FEED' | 'STORY'

/** Métricas que se piden por tipo de pieza. Si alguna no existe en la versión de la API, se prueban una a una. */
export const IG_METRICS: Record<IgKind, string[]> = {
  REELS: ['views', 'reach', 'likes', 'comments', 'shares', 'saved', 'total_interactions', 'ig_reels_avg_watch_time', 'ig_reels_video_view_total_time'],
  FEED: ['views', 'reach', 'likes', 'comments', 'shares', 'saved', 'total_interactions', 'follows', 'profile_visits'],
  STORY: ['views', 'reach', 'replies', 'shares', 'follows', 'profile_visits'],
}
/** Nombres antiguos de «vistas» por si la versión de la API aún no tiene views. */
export const IG_VIEW_FALLBACKS = ['plays', 'impressions']

export function igKind(media: Obj): IgKind {
  const product = (str(media.media_product_type) || '').toUpperCase()
  if (product === 'REELS') return 'REELS'
  if (product === 'STORY') return 'STORY'
  return 'FEED'
}

/** «2026-11-02T09:00:00+0000» → ISO. */
export function igDate(v: unknown): string | null {
  const raw = str(v)
  if (!raw) return null
  const d = new Date(raw.replace(/([+-]\d{2})(\d{2})$/, '$1:$2'))
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

/** { data: [{ name: 'reach', values: [{ value: 10 }] } | { name, total_value: { value } }] } → { reach: 10 } */
export function insightValues(json: unknown): Record<string, number> {
  const out: Record<string, number> = {}
  const data = json && typeof json === 'object' && Array.isArray((json as Obj).data) ? ((json as Obj).data as Obj[]) : []
  for (const m of data) {
    const name = str(m.name)
    if (!name) continue
    const total = m.total_value && typeof m.total_value === 'object' ? num((m.total_value as Obj).value) : null
    const values = Array.isArray(m.values) ? (m.values as Obj[]) : []
    const last = values.length ? num(values[values.length - 1].value) : null
    const v = total ?? last
    if (v != null) out[name] = v
  }
  return out
}

const int0 = (v: number | null | undefined) => Math.max(0, Math.round(v ?? 0))
const intN = (v: number | null | undefined) => (v == null ? null : Math.max(0, Math.round(v)))

export function mapIgMedia(media: Obj, ins: Record<string, number>, account: string | null): IgPostOut | null {
  const id = str(media.id)
  const published = igDate(media.timestamp)
  if (!id || !published) return null
  const kind = igKind(media)
  const type = (str(media.media_type) || '').toUpperCase()
  const formato: IgPostOut['formato'] = kind === 'REELS' ? 'reel' : kind === 'STORY' ? 'historia' : type === 'CAROUSEL_ALBUM' ? 'carrusel' : type === 'VIDEO' ? 'reel' : 'post'
  const avgMs = ins.ig_reels_avg_watch_time
  return {
    network: 'instagram',
    external_id: id,
    account,
    url: str(media.permalink),
    published_at: published,
    formato,
    texto: str(media.caption),
    miniatura: str(media.thumbnail_url) || (type === 'VIDEO' ? null : str(media.media_url)),
    duracion_s: null,
    vistas: int0(ins.views ?? ins.plays ?? ins.impressions),
    alcance: intN(ins.reach),
    me_gusta: int0(ins.likes ?? num(media.like_count)),
    comentarios: int0(ins.comments ?? ins.replies ?? num(media.comments_count)),
    compartidos: int0(ins.shares),
    guardados: kind === 'STORY' ? null : intN(ins.saved),
    tiempo_medio_s: avgMs != null && avgMs > 0 ? Math.round(avgMs / 100) / 10 : null,
    retencion_pct: null,
    salto_pct: null,
    seguidores_nuevos: intN(ins.follows),
    visitas_perfil: intN(ins.profile_visits),
    clics: null,
  }
}

/** Ganados por día (insight follower_count, period=day) + seguidores de hoy → filas de social_accounts_daily. */
export function igAccountRows(
  followerCountJson: unknown,
  today: { fecha: string; seguidores: number | null },
  account: string
): { fecha: string; network: 'instagram'; account: string; seguidores: number | null; seguidores_nuevos: number | null; alcance: null; visitas_perfil: null }[] {
  const byDay = new Map<string, number>()
  const data = followerCountJson && typeof followerCountJson === 'object' && Array.isArray((followerCountJson as Obj).data) ? ((followerCountJson as Obj).data as Obj[]) : []
  for (const m of data) {
    if (str(m.name) !== 'follower_count' || !Array.isArray(m.values)) continue
    for (const v of m.values as Obj[]) {
      const iso = igDate(v.end_time)
      const val = num(v.value)
      if (!iso || val == null) continue
      // end_time marca el final del día (medianoche): el dato es del día anterior, en hora de Madrid
      const day = new Date(Date.parse(iso) - 3_600_000).toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' })
      byDay.set(day, Math.round(val))
    }
  }
  const rows = new Map<string, { fecha: string; network: 'instagram'; account: string; seguidores: number | null; seguidores_nuevos: number | null; alcance: null; visitas_perfil: null }>()
  for (const [fecha, ganados] of Array.from(byDay.entries())) rows.set(fecha, { fecha, network: 'instagram', account, seguidores: null, seguidores_nuevos: ganados, alcance: null, visitas_perfil: null })
  const t = rows.get(today.fecha)
  rows.set(today.fecha, { fecha: today.fecha, network: 'instagram', account, seguidores: today.seguidores, seguidores_nuevos: t?.seguidores_nuevos ?? null, alcance: null, visitas_perfil: null })
  return Array.from(rows.values()).sort((a, b) => a.fecha.localeCompare(b.fecha))
}
