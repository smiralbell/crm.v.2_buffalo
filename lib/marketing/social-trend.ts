import { daysInRange, type DateRange } from '@/lib/marketing/date-range'
import type { TrendMetricDef } from '@/lib/marketing/trend'
import type { AccountDay, SocialPost } from '@/lib/marketing/social.types'

/** Métricas de la gráfica de redes. Las de publicaciones se cuentan el día en que se publicó cada pieza. */
export const SOCIAL_TREND_METRICS: TrendMetricDef[] = [
  { id: 'vistas', label: 'Visualizaciones', color: '#7c3aed', tip: 'Vistas de las piezas publicadas ese día (lo que llevan acumulado hasta hoy).' },
  { id: 'alcance', label: 'Alcance', color: '#2563eb', tip: 'Cuentas distintas que vieron las piezas publicadas ese día.' },
  { id: 'interacciones', label: 'Interacciones', color: '#0891b2', tip: 'Me gusta + comentarios + compartidos + guardados.' },
  { id: 'me_gusta', label: 'Me gusta', color: '#db2777', tip: 'Me gusta de las piezas publicadas ese día.' },
  { id: 'comentarios', label: 'Comentarios', color: '#ea580c', tip: 'Comentarios de las piezas publicadas ese día.' },
  { id: 'compartidos', label: 'Compartidos', color: '#65a30d', tip: 'Veces que se compartieron. La señal más fuerte de que gusta.' },
  { id: 'guardados', label: 'Guardados', color: '#0f766e', tip: 'Veces que se guardaron. Indica contenido útil.' },
  { id: 'seguidores_nuevos', label: 'Seguidores nuevos', color: '#111827', tip: 'Seguidores ganados cada día (lo que da la red).' },
]

export type SocialTrendPoint = {
  date: string
  vistas: number
  alcance: number
  interacciones: number
  me_gusta: number
  comentarios: number
  compartidos: number
  guardados: number
  seguidores_nuevos: number | null
}

const madridDay = (iso: string) => new Date(iso).toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' })

export function buildSocialTrend(posts: SocialPost[], accounts: AccountDay[], range: DateRange): SocialTrendPoint[] {
  const acc = new Map<string, SocialTrendPoint>()
  for (const d of daysInRange(range)) acc.set(d, { date: d, vistas: 0, alcance: 0, interacciones: 0, me_gusta: 0, comentarios: 0, compartidos: 0, guardados: 0, seguidores_nuevos: null })
  for (const p of posts) {
    if (p.formato === 'historia') continue
    const a = acc.get(madridDay(p.published_at))
    if (!a) continue
    a.vistas += p.vistas
    a.alcance += p.alcance ?? 0
    a.me_gusta += p.me_gusta
    a.comentarios += p.comentarios
    a.compartidos += p.compartidos
    a.guardados += p.guardados ?? 0
    a.interacciones += p.me_gusta + p.comentarios + p.compartidos + (p.guardados ?? 0)
  }
  for (const d of accounts) {
    const a = acc.get(d.fecha)
    if (!a || d.seguidores_nuevos == null) continue
    a.seguidores_nuevos = (a.seguidores_nuevos ?? 0) + d.seguidores_nuevos
  }
  return Array.from(acc.values())
}
