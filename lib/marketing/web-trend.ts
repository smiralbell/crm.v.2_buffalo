import { daysInRange, type DateRange } from '@/lib/marketing/date-range'
import type { TrendMetricDef } from '@/lib/marketing/trend'
import type { SearchConsoleData } from '@/lib/marketing/search-console.types'
import type { WebRangeData } from '@/lib/marketing/web-range'

/** Gráfica de la web: Google (Search Console) y lo que entra por la web (formularios y reservas). */
export const WEB_TREND_METRICS: TrendMetricDef[] = [
  { id: 'clicks', label: 'Clics en Google', color: '#2563eb', tip: 'Veces que alguien pulsó vuestra web en los resultados de Google.' },
  { id: 'impressions', label: 'Impresiones', color: '#7c3aed', tip: 'Veces que la web salió en los resultados de Google.' },
  { id: 'ctr', label: 'CTR', color: '#0891b2', percent: true, derived: true, tip: 'Clics ÷ impresiones. Sube con mejores títulos y descripciones.' },
  { id: 'position', label: 'Posición media', color: '#ea580c', derived: true, tip: 'Puesto medio en Google (1 = el primero). Cuanto más bajo, mejor.' },
  { id: 'form', label: 'Formularios', color: '#0f766e', tip: 'Formularios rellenados en la web.' },
  { id: 'cal', label: 'Agendas', color: '#111827', tip: 'Reuniones reservadas desde la web (Cal.com).' },
  { id: 'leads', label: 'Leads web', color: '#65a30d', tip: 'Formularios + agendas.' },
  { id: 'conversion', label: 'Conversión', color: '#db2777', percent: true, derived: true, tip: 'Leads web ÷ clics en Google. Qué parte de las visitas de Google acaba en contacto.' },
]

export type WebTrendPoint = {
  date: string
  clicks: number
  impressions: number
  ctr: number | null
  position: number | null
  form: number
  cal: number
  leads: number
  conversion: number | null
  /** posición × impresiones (oculto: para recalcular la media al agrupar por semanas) */
  _pos_w: number
}

const r1 = (n: number) => Math.round(n * 10) / 10

export function deriveWeb(p: WebTrendPoint): Partial<WebTrendPoint> {
  return {
    ctr: p.impressions > 0 ? r1((p.clicks / p.impressions) * 100) : null,
    position: p.impressions > 0 ? r1(p._pos_w / p.impressions) : null,
    conversion: p.clicks > 0 ? r1((p.leads / p.clicks) * 100) : null,
  }
}

export function buildWebTrend(gsc: SearchConsoleData | null, web: WebRangeData | null, range: DateRange): WebTrendPoint[] {
  const gscBy = new Map((gsc?.daily ?? []).map((d) => [d.date, d]))
  const webBy = new Map((web?.daily ?? []).map((d) => [d.date, d]))
  return daysInRange(range).map((date) => {
    const g = gscBy.get(date)
    const w = webBy.get(date)
    const p: WebTrendPoint = {
      date,
      clicks: g?.clicks ?? 0,
      impressions: g?.impressions ?? 0,
      ctr: null,
      position: null,
      form: w?.form ?? 0,
      cal: w?.cal ?? 0,
      leads: (w?.form ?? 0) + (w?.cal ?? 0),
      conversion: null,
      _pos_w: (g?.position ?? 0) * (g?.impressions ?? 0),
    }
    return { ...p, ...deriveWeb(p) }
  })
}
