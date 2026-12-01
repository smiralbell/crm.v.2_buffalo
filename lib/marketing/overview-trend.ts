import { getLeadsAnalytics } from '@/lib/leads/analytics'
import { totalsOf } from '@/lib/marketing/overview'
import type { OverviewTrendPoint } from '@/lib/marketing/overview-trend.types'

const cache = new Map<string, { at: number; point: OverviewTrendPoint }>()

function monthsBack(end: string, n: number): string[] {
  const [y, m] = end.split('-').map(Number)
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(y, m - 1 - (n - 1 - i), 1)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
  })
}

async function monthPoint(period: string, current: string): Promise<OverviewTrendPoint> {
  // Meses cerrados casi no cambian: 6 h en memoria; el mes en curso, 10 min
  const ttl = period === current ? 10 * 60_000 : 6 * 60 * 60_000
  const hit = cache.get(period)
  if (hit && Date.now() - hit.at < ttl) return hit.point
  const a = await getLeadsAnalytics(period)
  const t = totalsOf(a.by_channel)
  const point: OverviewTrendPoint = {
    date: `${period}-01`,
    spend: t.spend_eur,
    leads: t.leads,
    clients: t.clients,
    meetings: a.kpis.meetings_total,
    won: t.won_eur,
    cpl: t.cpl_eur,
    cac: t.cac_eur,
    roi: t.roi_pct,
  }
  cache.set(period, { at: Date.now(), point })
  return point
}

export async function getOverviewTrend(endPeriod: string, months: number): Promise<OverviewTrendPoint[]> {
  const now = new Date()
  const current = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
  const periods = monthsBack(endPeriod, Math.min(24, Math.max(3, months)))
  const out: OverviewTrendPoint[] = []
  // De tres en tres para no cargar la base de datos
  for (let i = 0; i < periods.length; i += 3) out.push(...(await Promise.all(periods.slice(i, i + 3).map((p) => monthPoint(p, current)))))
  return out
}
