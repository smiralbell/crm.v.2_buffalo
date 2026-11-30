'use client'

import TrendChart, { TrendTip } from '@/components/marketing/TrendChart'
import { formatInt } from '@/components/marketing/MetaAdsKpi'
import { TREND_METRICS, type TrendMetric, type TrendPoint } from '@/lib/marketing/meta-trend'

type Totals = Record<TrendMetric, number | null> & { crm_leads: number }

const derive = (w: TrendPoint): Partial<TrendPoint> => ({
  cpc: w.link_clicks ? Math.round(((w.spend || 0) / w.link_clicks) * 100) / 100 : null,
  cost_per_lead: w.leads_meta ? Math.round(((w.spend || 0) / w.leads_meta) * 100) / 100 : null,
})

/** Meta Ads: gráfica tipo Search Console (Gasto, Impresiones, Clics… y Leads CRM como total sin línea). */
export default function MetaAdsTrendChart({ points, totals, currency, loading }: { points: TrendPoint[]; totals: Totals; currency: string; loading?: boolean }) {
  return (
    <TrendChart
      metrics={TREND_METRICS}
      points={points}
      totals={totals}
      currency={currency}
      loading={loading}
      defaultSelected={['impressions', 'link_clicks']}
      derive={derive}
      extraTile={
        <div className="relative flex min-h-[92px] flex-col justify-between border-b border-r border-gray-100 bg-gray-50/70 px-4 py-3">
          <span className="text-[11px] font-medium uppercase tracking-wide text-gray-500">Leads CRM</span>
          <span className="mt-2 text-xl font-semibold leading-none tabular-nums text-gray-900">{loading ? '…' : formatInt(totals.crm_leads)}</span>
          <TrendTip className="text-gray-400" text="Personas reales que han entrado al CRM desde estas campañas. Es el total del periodo (sin línea diaria)." />
        </div>
      }
    />
  )
}
