/**
 * Metricool → CRM: traducción pura (sin red ni base de datos) de lo que devuelve la API v2 de Metricool
 * para Instagram a las publicaciones de social_posts. Campos según el swagger de Metricool
 * (InstagramReel, InstagramPost, InstagramStory, DateTimeInfo, TimelineSeries).
 */

export type MetricoolPostOut = {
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

const n = (v: unknown): number | null => {
  if (v == null || v === '') return null
  const x = typeof v === 'number' ? v : Number(v)
  return Number.isFinite(x) ? x : null
}
const int0 = (v: unknown) => Math.max(0, Math.round(n(v) ?? 0))
const intN = (v: unknown) => {
  const x = n(v)
  return x == null ? null : Math.max(0, Math.round(x))
}
const s = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)

/** Metricool da { dateTime: '2026-11-02T10:00:00', timezone: 'Europe/Madrid' } o una cadena. Devuelve ISO o null. */
export function metricoolDate(v: unknown): string | null {
  const raw = typeof v === 'string' ? v : v && typeof v === 'object' ? s((v as Obj).dateTime) : null
  if (!raw) return null
  // Sin zona: es hora local de la marca (España). Se toma como Europe/Madrid aproximando con el desfase del momento.
  const hasZone = /([zZ]|[+-]\d{2}:?\d{2})$/.test(raw)
  const d = new Date(hasZone ? raw : `${raw}${madridOffset(raw)}`)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

/** +01:00 en invierno, +02:00 en verano (último domingo de marzo → último domingo de octubre). */
function madridOffset(localIso: string): string {
  const [y, m, d] = localIso.slice(0, 10).split('-').map(Number)
  if (!y || !m || !d) return '+01:00'
  const lastSunday = (month: number) => {
    const last = new Date(Date.UTC(y, month, 0))
    return last.getUTCDate() - last.getUTCDay()
  }
  const afterStart = m > 3 || (m === 3 && d >= lastSunday(3))
  const beforeEnd = m < 10 || (m === 10 && d < lastSunday(10))
  return afterStart && beforeEnd ? '+02:00' : '+01:00'
}

/** Tiempo medio visto: Instagram lo da en milisegundos; si el número no cuadra con segundos, se pasa a segundos. */
export function watchSeconds(avg: unknown, durationS: number | null): number | null {
  const v = n(avg)
  if (v == null || v <= 0) return null
  const looksMs = v > 600 || (durationS != null && durationS > 0 && v > durationS * 3)
  return Math.round((looksMs ? v / 1000 : v) * 10) / 10
}

/** Porcentaje que puede venir como 0–1 o 0–100. */
export function percent(v: unknown): number | null {
  const x = n(v)
  if (x == null || x < 0) return null
  const p = x <= 1 ? x * 100 : x
  return p > 100 ? null : Math.round(p * 10) / 10
}

export function mapReel(r: Obj, account: string | null): MetricoolPostOut | null {
  const id = s(r.reelId) || s(r.contentId) || s(r.postId)
  const published = metricoolDate(r.publishedAt)
  if (!id || !published) return null
  const dur = n(r.durationSeconds)
  const avg = watchSeconds(r.averageWatchTime, dur)
  return {
    network: 'instagram',
    external_id: id,
    account,
    url: s(r.url),
    published_at: published,
    formato: 'reel',
    texto: s(r.content),
    miniatura: s(r.imageUrl) || s(r.thumbnailUrl),
    duracion_s: dur,
    vistas: int0(r.views ?? r.videoViews ?? r.videoViewsTotal ?? r.impressions),
    alcance: intN(r.reach),
    me_gusta: int0(r.likes),
    comentarios: int0(r.comments),
    compartidos: int0(r.shares),
    guardados: intN(r.saved),
    tiempo_medio_s: avg,
    retencion_pct: avg != null && dur ? Math.min(100, Math.round((avg / dur) * 1000) / 10) : null,
    salto_pct: percent(r.reelsSkipRate),
    seguidores_nuevos: intN(r.follows),
    visitas_perfil: null,
    clics: intN(r.clicks),
  }
}

export function mapPost(r: Obj, account: string | null): MetricoolPostOut | null {
  const id = s(r.postId) || s(r.contentId)
  const published = metricoolDate(r.publishedAt)
  if (!id || !published) return null
  const type = (s(r.type) || '').toLowerCase()
  // Los vídeos que salen en «posts» son reels: se dejan para el endpoint de reels y no se duplican
  if (/reel|video/.test(type)) return null
  return {
    network: 'instagram',
    external_id: id,
    account,
    url: s(r.url),
    published_at: published,
    formato: /carousel|album|carrusel/.test(type) ? 'carrusel' : 'post',
    texto: s(r.content),
    miniatura: s(r.imageUrl),
    duracion_s: null,
    vistas: int0(r.views ?? r.impressionsTotal ?? r.impressions),
    alcance: intN(r.reach),
    me_gusta: int0(r.likes),
    comentarios: int0(r.comments),
    compartidos: int0(r.shares),
    guardados: intN(r.saved),
    tiempo_medio_s: null,
    retencion_pct: null,
    salto_pct: null,
    seguidores_nuevos: intN(r.follows),
    visitas_perfil: null,
    clics: intN(r.clicks),
  }
}

export function mapStory(r: Obj, account: string | null): MetricoolPostOut | null {
  const id = s(r.postId) || s(r.contentId) || s(r.storyId)
  const published = metricoolDate(r.publishedAt)
  if (!id || !published) return null
  return {
    network: 'instagram',
    external_id: id,
    account,
    url: s(r.permalink) || s(r.url),
    published_at: published,
    formato: 'historia',
    texto: s(r.content),
    miniatura: s(r.thumbnailUrl) || s(r.imageUrl),
    duracion_s: null,
    vistas: int0(r.views ?? r.impressionsTotal ?? r.impressions),
    alcance: intN(r.reach),
    me_gusta: 0,
    comentarios: int0(r.replies),
    compartidos: int0(r.shares),
    guardados: null,
    tiempo_medio_s: null,
    retencion_pct: null,
    salto_pct: null,
    seguidores_nuevos: null,
    visitas_perfil: null,
    clics: null,
  }
}

/** Lista de una respuesta de Metricool: { data: [...] } o directamente un array. */
export function listOf(json: unknown): Obj[] {
  if (Array.isArray(json)) return json.filter((x): x is Obj => !!x && typeof x === 'object')
  if (json && typeof json === 'object' && Array.isArray((json as Obj).data)) return listOf((json as Obj).data)
  return []
}

/** Serie diaria de /v2/analytics/timelines → { 'YYYY-MM-DD': valor } (último valor del día, hora local de Madrid). */
export function timelineByDay(json: unknown): Record<string, number> {
  const out: Record<string, number> = {}
  for (const serie of listOf(json)) {
    const values = Array.isArray(serie.values) ? (serie.values as Obj[]) : []
    for (const v of values) {
      const iso = metricoolDate(v.dateTime)
      const val = n(v.value)
      if (!iso || val == null) continue
      const day = new Date(iso).toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' })
      out[day] = val
    }
  }
  return out
}

/** Seguidores por día → filas de cuenta con lo ganado cada día (diferencia con el día anterior). */
export function followerRows(byDay: Record<string, number>, account: string) {
  const days = Object.keys(byDay).sort()
  return days.map((fecha, i) => ({
    fecha,
    network: 'instagram' as const,
    account,
    seguidores: Math.max(0, Math.round(byDay[fecha])),
    seguidores_nuevos: i === 0 ? null : Math.round(byDay[fecha] - byDay[days[i - 1]]),
    alcance: null,
    visitas_perfil: null,
  }))
}
