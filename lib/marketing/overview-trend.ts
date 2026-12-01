import { getLeadsAnalytics } from '@/lib/leads/analytics'
import { totalsOf } from '@/lib/marketing/overview'
import { normalizeRange, type DateRange } from '@/lib/marketing/date-range'
import type { OverviewTrendBucket, OverviewTrendPoint } from '@/lib/marketing/overview-trend.types'

const cache = new Map<string, { at: number; point: OverviewTrendPoint }>()

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const day = (s: string) => {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d)
}
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)

/** Trozos del rango: días (hasta 2 semanas), semanas (hasta 4 meses) o meses; los extremos se recortan al rango. */
export function trendBuckets(range: DateRange): { bucket: OverviewTrendBucket; parts: DateRange[] } {
  const { since, until } = normalizeRange(range)
  const start = day(since)
  const end = day(until)
  const days = Math.round((end.getTime() - start.getTime()) / 86_400_000) + 1
  const parts: DateRange[] = []
  if (days <= 14) {
    for (let d = start; d <= end; d = addDays(d, 1)) parts.push({ since: iso(d), until: iso(d) })
    return { bucket: 'day', parts }
  }
  if (days <= 120) {
    for (let d = start; d <= end; d = addDays(d, 7)) {
      const e = addDays(d, 6)
      parts.push({ since: iso(d), until: iso(e > end ? end : e) })
    }
    return { bucket: 'week', parts }
  }
  for (let d = new Date(start.getFullYear(), start.getMonth(), 1); d <= end; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) {
    const e = new Date(d.getFullYear(), d.getMonth() + 1, 0)
    parts.push({ since: iso(d < start ? start : d), until: iso(e > end ? end : e) })
  }
  return { bucket: 'month', parts }
}

async function rangePoint(r: DateRange, today: string): Promise<OverviewTrendPoint> {
  // Trozos ya cerrados casi no cambian: 6 h en memoria; los recientes, 10 min
  const key = `${r.since}|${r.until}`
  const recent = r.until >= iso(addDays(day(today), -45))
  const ttl = recent ? 10 * 60_000 : 6 * 60 * 60_000
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < ttl) return hit.point
  const a = await getLeadsAnalytics(r.until.slice(0, 7), r)
  const t = totalsOf(a.by_channel)
  const point: OverviewTrendPoint = {
    date: r.since,
    spend: t.spend_eur,
    leads: t.leads,
    clients: t.clients,
    meetings: a.kpis.meetings_total,
    won: t.won_eur,
    cpl: t.cpl_eur,
    cac: t.cac_eur,
    roi: t.roi_pct,
  }
  cache.set(key, { at: Date.now(), point })
  return point
}

/** Evolución del Panel general dentro de las fechas elegidas. */
export async function getOverviewTrend(range: DateRange): Promise<{ bucket: OverviewTrendBucket; points: OverviewTrendPoint[] }> {
  const { bucket, parts } = trendBuckets(range)
  const today = iso(new Date())
  const points: OverviewTrendPoint[] = []
  // De tres en tres para no cargar la base de datos
  for (let i = 0; i < parts.length; i += 3) points.push(...(await Promise.all(parts.slice(i, i + 3).map((p) => rangePoint(p, today)))))
  return { bucket, points }
}
