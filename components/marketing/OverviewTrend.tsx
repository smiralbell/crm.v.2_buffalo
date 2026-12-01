'use client'

import { useEffect, useState } from 'react'
import TrendChart from '@/components/marketing/TrendChart'
import { OVERVIEW_TREND_METRICS, type OverviewTrendPoint } from '@/lib/marketing/overview-trend.types'
import { cn } from '@/lib/utils'

const round = (n: number) => Math.round(n * 100) / 100
// Al agrupar por semanas (no pasa con meses) se recalculan; aquí solo hace falta para el total del periodo
const totalsOf = (pts: OverviewTrendPoint[]): Record<string, number | null> => {
  const sum = (k: 'spend' | 'leads' | 'clients' | 'meetings' | 'won') => pts.reduce((s, p) => s + (p[k] || 0), 0)
  const spend = sum('spend')
  const leads = sum('leads')
  const clients = sum('clients')
  const won = sum('won')
  return {
    spend: round(spend),
    leads,
    clients,
    meetings: sum('meetings'),
    won: round(won),
    cpl: leads ? round(spend / leads) : null,
    cac: clients ? round(spend / clients) : null,
    roi: spend ? Math.round(((won - spend) / spend) * 1000) / 10 : null,
  }
}

/** Panel general: inversión, leads y clientes mes a mes (y el resto de cifras al pulsar sus tarjetas). */
export default function OverviewTrend({ period }: { period: string }) {
  const [months, setMonths] = useState(12)
  const [points, setPoints] = useState<OverviewTrendPoint[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    setPoints(null)
    setError(null)
    fetch(`/api/marketing/overview-trend?period=${encodeURIComponent(period)}&months=${months}`)
      .then(async (r) => {
        const j = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(j.error || 'No se pudo cargar la evolución')
        return j.points as OverviewTrendPoint[]
      })
      .then((p) => alive && setPoints(p))
      .catch((e) => alive && setError(e.message))
    return () => {
      alive = false
    }
  }, [period, months])

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-gray-900">Evolución</h3>
          <p className="text-xs text-gray-400">Mes a mes hasta el mes elegido. Pulsa las tarjetas para ver u ocultar cada línea; los totales son de todo el periodo.</p>
        </div>
        <div className="inline-flex rounded-xl border border-gray-200 bg-white p-0.5">
          {[6, 12, 24].map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMonths(m)}
              className={cn('rounded-lg px-3 py-1 text-xs font-medium', months === m ? 'bg-gray-900 text-white' : 'text-gray-600 hover:text-gray-900')}
            >
              {m} meses
            </button>
          ))}
        </div>
      </div>
      {error ? (
        <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>
      ) : (
        <TrendChart
          metrics={OVERVIEW_TREND_METRICS}
          points={points ?? []}
          totals={points ? totalsOf(points) : {}}
          loading={!points}
          months
          defaultSelected={['spend', 'leads', 'clients']}
          emptyText="Sin datos en estos meses."
        />
      )}
    </div>
  )
}
