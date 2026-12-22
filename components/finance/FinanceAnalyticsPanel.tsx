'use client'

import { useEffect, useState, type ElementType } from 'react'
import dynamic from 'next/dynamic'
import { Banknote, Building2, CreditCard, Flag, Landmark, Receipt, Repeat, Rocket, Sparkles } from 'lucide-react'
import AnalyticsPanelShell from '@/components/crm/AnalyticsPanelShell'
import type { FinanceDashboardAnalytics } from '@/lib/finance/dashboard-analytics.types'
import { presetRange, type DateRange, type RangePreset } from '@/lib/marketing/date-range'

const FinanceTimelineChart = dynamic(() => import('@/components/finance/FinanceTimelineChart'), {
  ssr: false,
  loading: () => <div className="h-56 animate-pulse rounded-xl bg-gray-100" />,
})

function fmtEur(n: number) {
  return `${n.toLocaleString('es-ES', { maximumFractionDigits: 0 })} €`
}

function Kpi({ label, value, hint, icon: Icon }: { label: string; value: string; hint?: string; icon: ElementType }) {
  return (
    <div className="rounded-2xl bg-gray-50 p-4">
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="text-xs font-medium text-gray-500">{label}</p>
        <Icon className="h-4 w-4 shrink-0 text-gray-400" />
      </div>
      <p className="text-xl font-bold tracking-tight text-gray-900 sm:text-2xl">{value}</p>
      {hint && <p className="mt-1 text-[11px] leading-snug text-gray-500">{hint}</p>}
    </div>
  )
}

const fees = (setup: number, monthly: number) => `${fmtEur(setup)} · ${fmtEur(monthly)}/mes`

export default function FinanceAnalyticsPanel() {
  const [preset, setPreset] = useState<RangePreset>('mes')
  const [range, setRange] = useState<DateRange>(() => presetRange('mes'))
  const [data, setData] = useState<FinanceDashboardAnalytics | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    fetch(`/api/finance/dashboard-analytics?since=${range.since}&until=${range.until}`)
      .then(async (res) => {
        const json = await res.json()
        if (!res.ok) throw new Error(json.error || 'No se pudo cargar la analítica financiera')
        if (!cancelled) setData(json)
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : 'No se pudo cargar la analítica financiera')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [range.since, range.until])

  const k = data?.kpis

  return (
    <AnalyticsPanelShell
      title="Analítica financiera"
      preset={preset}
      range={range}
      onRangeChange={(p, r) => {
        setPreset(p)
        setRange(r)
      }}
      loading={loading && !!data}
      error={error}
    >
      {data && k ? (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <Kpi label="En banco hoy" value={fmtEur(k.bank_balance_eur)} icon={Landmark} />
            <Kpi label="Facturado" value={fmtEur(k.invoiced_eur)} icon={Receipt} />
            <Kpi label="Mensualidades cobradas" value={fmtEur(k.mensualidad_cobrada_eur)} icon={Banknote} />
            <Kpi label="Gastos" value={fmtEur(k.expenses_eur)} icon={CreditCard} />
            <Kpi label="Gastos recurrentes al mes" value={fmtEur(k.recurring_expenses_eur)} icon={Repeat} />
          </div>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi label="Clientes actuales" value={String(k.clients_current)} hint={fees(k.clients_current_setup_eur, k.clients_current_monthly_eur)} icon={Building2} />
            <Kpi label="Proyectos creados" value={String(k.projects_created.count)} hint={fees(k.projects_created.setup_eur, k.projects_created.monthly_eur)} icon={Sparkles} />
            <Kpi label="Proyectos comenzados" value={String(k.projects_started.count)} hint={fees(k.projects_started.setup_eur, k.projects_started.monthly_eur)} icon={Rocket} />
            <Kpi label="Proyectos terminados" value={String(k.projects_finished.count)} hint={fees(k.projects_finished.setup_eur, k.projects_finished.monthly_eur)} icon={Flag} />
          </div>
          <div className="rounded-2xl border border-gray-100 p-4 sm:p-5">
            <h3 className="mb-4 text-sm font-semibold text-gray-900">Evolución por meses</h3>
            <FinanceTimelineChart data={data.timeline} />
          </div>
        </>
      ) : loading ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="h-24 animate-pulse rounded-2xl bg-gray-100" />
          ))}
        </div>
      ) : null}
    </AnalyticsPanelShell>
  )
}
