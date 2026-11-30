import { daysInRange, type DateRange } from '@/lib/marketing/date-range'

/** Métricas de la gráfica temporal de Meta Ads (tipo Search Console). */
export type TrendMetric = 'spend' | 'impressions' | 'link_clicks' | 'landing_page_views' | 'leads_meta' | 'cpc' | 'cost_per_lead'

export const TREND_METRICS: { id: TrendMetric; label: string; color: string; money?: boolean; derived?: boolean; tip: string }[] = [
  { id: 'spend', label: 'Gasto', color: '#0f766e', money: true, tip: 'Dinero invertido en anuncios. Se suma día a día.' },
  { id: 'impressions', label: 'Impresiones', color: '#7c3aed', tip: 'Veces que se mostró un anuncio. Una persona puede generar varias.' },
  { id: 'link_clicks', label: 'Clics enlace', color: '#2563eb', tip: 'Clics en el enlace del anuncio. No todos llegan a la web.' },
  { id: 'landing_page_views', label: 'Visitas destino', color: '#0891b2', tip: 'Personas que llegaron de verdad a la página tras el clic.' },
  { id: 'leads_meta', label: 'Leads Meta', color: '#ea580c', tip: 'Formularios o conversiones que cuenta Meta. Puede no coincidir con el CRM.' },
  { id: 'cpc', label: 'CPC', color: '#db2777', money: true, derived: true, tip: 'Gasto ÷ clics en enlace.' },
  { id: 'cost_per_lead', label: 'Coste / lead', color: '#65a30d', money: true, derived: true, tip: 'Gasto ÷ leads de Meta.' },
]

export type TrendDay = {
  date: string
  spend: number | null
  impressions: number | null
  link_clicks: number | null
  landing_page_views: number | null
  leads_meta: number | null
}

export type TrendPoint = { date: string } & Record<TrendMetric, number | null>

const round2 = (n: number) => Math.round(n * 100) / 100

/** Suma los días de todas las campañas y rellena con 0 los días sin datos. CPC y coste/lead salen de las sumas. */
export function buildTrend(campaignDays: TrendDay[][], range: DateRange): TrendPoint[] {
  const acc = new Map<string, { spend: number; impressions: number; link_clicks: number; landing_page_views: number; leads_meta: number }>()
  for (const day of daysInRange(range)) acc.set(day, { spend: 0, impressions: 0, link_clicks: 0, landing_page_views: 0, leads_meta: 0 })
  for (const days of campaignDays) {
    for (const d of days) {
      const a = acc.get(d.date)
      if (!a) continue
      a.spend += d.spend || 0
      a.impressions += d.impressions || 0
      a.link_clicks += d.link_clicks || 0
      a.landing_page_views += d.landing_page_views || 0
      a.leads_meta += d.leads_meta || 0
    }
  }
  return Array.from(acc.entries()).map(([date, a]) => ({
    date,
    spend: round2(a.spend),
    impressions: a.impressions,
    link_clicks: a.link_clicks,
    landing_page_views: a.landing_page_views,
    leads_meta: a.leads_meta,
    cpc: a.link_clicks > 0 ? round2(a.spend / a.link_clicks) : null,
    cost_per_lead: a.leads_meta > 0 ? round2(a.spend / a.leads_meta) : null,
  }))
}

/** Con muchos días la línea diaria es ilegible: a partir de 120 días se agrupa por semanas (lunes). */
export function bucketTrend(points: TrendPoint[]): { points: TrendPoint[]; weekly: boolean } {
  if (points.length <= 120) return { points, weekly: false }
  const weeks = new Map<string, TrendPoint>()
  for (const p of points) {
    const [y, m, d] = p.date.split('-').map(Number)
    const dt = new Date(y, m - 1, d)
    dt.setDate(dt.getDate() - ((dt.getDay() + 6) % 7))
    const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`
    const w = weeks.get(key) || { date: key, spend: 0, impressions: 0, link_clicks: 0, landing_page_views: 0, leads_meta: 0, cpc: null, cost_per_lead: null }
    w.spend = round2((w.spend || 0) + (p.spend || 0))
    w.impressions = (w.impressions || 0) + (p.impressions || 0)
    w.link_clicks = (w.link_clicks || 0) + (p.link_clicks || 0)
    w.landing_page_views = (w.landing_page_views || 0) + (p.landing_page_views || 0)
    w.leads_meta = (w.leads_meta || 0) + (p.leads_meta || 0)
    weeks.set(key, w)
  }
  return {
    weekly: true,
    points: Array.from(weeks.values()).map((w) => ({
      ...w,
      cpc: w.link_clicks ? round2((w.spend || 0) / w.link_clicks) : null,
      cost_per_lead: w.leads_meta ? round2((w.spend || 0) / w.leads_meta) : null,
    })),
  }
}
