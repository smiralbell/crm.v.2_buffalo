'use client'

import { useEffect, useState, type ReactNode } from 'react'
import TrendChart from '@/components/marketing/TrendChart'
import { OVERVIEW_TREND_METRICS, type OverviewTrendBucket, type OverviewTrendPoint } from '@/lib/marketing/overview-trend.types'
import type { DateRange } from '@/lib/marketing/date-range'

/**
 * Panel general: las cifras de las fechas elegidas (una tarjeta por cifra, con su variación) y,
 * al pulsarlas, su línea en la gráfica. Los totales vienen del panel (exactos para el rango).
 */
export default function OverviewTrend({
  range,
  totals,
  deltas,
}: {
  range: DateRange
  totals: Record<string, number | null>
  deltas: Record<string, ReactNode>
}) {
  const [data, setData] = useState<{ bucket: OverviewTrendBucket; points: OverviewTrendPoint[] } | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    setData(null)
    setError(null)
    fetch(`/api/marketing/overview-trend?since=${range.since}&until=${range.until}`)
      .then(async (r) => {
        const j = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(j.error || 'No se pudo cargar la evolución')
        return j as { bucket: OverviewTrendBucket; points: OverviewTrendPoint[] }
      })
      .then((j) => alive && setData(j))
      .catch((e) => alive && setError(e.message))
    return () => {
      alive = false
    }
  }, [range.since, range.until])

  return (
    <div className="space-y-2">
      {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      <TrendChart
        metrics={OVERVIEW_TREND_METRICS}
        points={data?.points ?? []}
        totals={totals}
        deltas={deltas}
        loading={false}
        months={data?.bucket === 'month'}
        weeks={data?.bucket === 'week'}
        defaultSelected={['spend', 'leads', 'clients']}
        emptyText={data ? 'Sin actividad en estas fechas.' : 'Cargando evolución…'}
        note={data?.bucket === 'week' ? 'Cada punto es una semana.' : data?.bucket === 'month' ? 'Cada punto es un mes.' : undefined}
      />
    </div>
  )
}
