'use client'

import { useMemo, useState } from 'react'
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Check, Info } from 'lucide-react'
import { Card } from '@/components/ui/card'
import { formatInt, formatMoney } from '@/components/marketing/MetaAdsKpi'
import { TREND_METRICS, bucketTrend, type TrendMetric, type TrendPoint } from '@/lib/marketing/meta-trend'
import { cn } from '@/lib/utils'

type Totals = Record<TrendMetric, number | null> & { crm_leads: number }

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
function shortDay(iso: string) {
  const [, m, d] = iso.split('-').map(Number)
  return `${d} ${MONTHS[m - 1]}`
}

function fmt(metric: TrendMetric, v: number | null, currency: string) {
  const def = TREND_METRICS.find((m) => m.id === metric)!
  return def.money ? formatMoney(v, currency) : formatInt(v)
}

function compact(v: number) {
  return Math.abs(v) >= 1000 ? `${(v / 1000).toLocaleString('es-ES', { maximumFractionDigits: 1 })} k` : v.toLocaleString('es-ES', { maximumFractionDigits: 2 })
}

function Tip({ text, className }: { text: string; className?: string }) {
  return (
    <span className={cn('group/tip absolute right-2 top-2', className)}>
      <Info className="h-3.5 w-3.5 opacity-50 group-hover/tip:opacity-100" />
      <span className="pointer-events-none absolute right-0 top-5 z-30 hidden w-52 rounded-xl bg-gray-900 px-3 py-2 text-left text-[11px] font-normal normal-case leading-snug tracking-normal text-white shadow-lg group-hover/tip:block">
        {text}
      </span>
    </span>
  )
}

/**
 * Gráfica temporal tipo Search Console: cada tarjeta es una métrica con su total; al pulsarla
 * se añade o quita su línea. Cada línea va con su propia escala (como en Search Console).
 */
export default function MetaAdsTrendChart({
  points,
  totals,
  currency,
  loading,
}: {
  points: TrendPoint[]
  totals: Totals
  currency: string
  loading?: boolean
}) {
  const [selected, setSelected] = useState<TrendMetric[]>(['impressions', 'link_clicks'])
  const { points: data, weekly } = useMemo(() => bucketTrend(points), [points])
  const active = TREND_METRICS.filter((m) => selected.includes(m.id))
  const hasData = points.some((p) => (p.spend || 0) > 0 || (p.impressions || 0) > 0)

  const toggle = (id: TrendMetric) =>
    setSelected((cur) => (cur.includes(id) ? (cur.length > 1 ? cur.filter((x) => x !== id) : cur) : [...cur, id]))

  return (
    <Card className="overflow-hidden border-gray-200/80 shadow-sm">
      <div className="-mr-px grid grid-cols-2 sm:grid-cols-4">
        {TREND_METRICS.map((m) => {
          const on = selected.includes(m.id)
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => toggle(m.id)}
              aria-pressed={on}
              className={cn(
                'relative flex min-h-[92px] flex-col justify-between border-b border-r border-gray-100 px-4 py-3 text-left transition-colors',
                on ? 'text-white' : 'bg-white text-gray-900 hover:bg-gray-50'
              )}
              style={on ? { backgroundColor: m.color } : undefined}
            >
              <span className={cn('flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide', on ? 'text-white/85' : 'text-gray-500')}>
                <span
                  className={cn('flex h-3.5 w-3.5 items-center justify-center rounded-[4px] border', on ? 'border-white bg-white' : 'border-gray-300')}
                >
                  {on && <Check className="h-2.5 w-2.5" style={{ color: m.color }} strokeWidth={3} />}
                </span>
                {m.label}
              </span>
              <span className="mt-2 text-xl font-semibold leading-none tabular-nums">
                {loading ? '…' : fmt(m.id, totals[m.id], currency) ?? <span className={cn('text-sm font-medium', on ? 'text-white/70' : 'text-gray-400')}>—</span>}
              </span>
              <Tip text={m.tip} />
            </button>
          )
        })}
        <div className="relative flex min-h-[92px] flex-col justify-between border-b border-r border-gray-100 bg-gray-50/70 px-4 py-3">
          <span className="text-[11px] font-medium uppercase tracking-wide text-gray-500">Leads CRM</span>
          <span className="mt-2 text-xl font-semibold leading-none tabular-nums text-gray-900">{loading ? '…' : formatInt(totals.crm_leads)}</span>
          <Tip className="text-gray-400" text="Personas reales que han entrado al CRM desde estas campañas. Es el total del periodo (sin línea diaria)." />
        </div>
      </div>

      <div className="px-2 pb-3 pt-4 sm:px-4">
        {!hasData && !loading ? (
          <div className="flex h-[300px] items-center justify-center text-sm text-gray-400">Sin actividad en estas fechas.</div>
        ) : (
          <ResponsiveContainer width="100%" height={300}>
            <LineChart data={data} margin={{ top: 8, right: 8, left: 4, bottom: 0 }}>
              <CartesianGrid stroke="#f3f4f6" vertical={false} />
              <XAxis
                dataKey="date"
                tickFormatter={shortDay}
                tick={{ fontSize: 11, fill: '#9CA3AF' }}
                axisLine={false}
                tickLine={false}
                minTickGap={24}
              />
              {active.map((m, i) => (
                <YAxis
                  key={m.id}
                  yAxisId={m.id}
                  orientation={i === 1 ? 'right' : 'left'}
                  hide={active.length > 2 || i > 1}
                  tickFormatter={compact}
                  tick={{ fontSize: 11, fill: m.color }}
                  axisLine={false}
                  tickLine={false}
                  width={44}
                  allowDecimals={!!m.money}
                />
              ))}
              <Tooltip
                content={({ active: on, payload, label }) => {
                  if (!on || !payload?.length) return null
                  return (
                    <div className="space-y-1 rounded-xl bg-gray-900 px-3 py-2 text-xs text-white shadow-lg">
                      <p className="mb-1 text-gray-400">{weekly ? `Semana del ${shortDay(String(label))}` : shortDay(String(label))}</p>
                      {payload.map((p) => {
                        const id = p.dataKey as TrendMetric
                        const def = TREND_METRICS.find((m) => m.id === id)!
                        return (
                          <p key={id} className="flex items-center gap-2">
                            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: def.color }} />
                            {def.label}: <span className="font-semibold">{fmt(id, p.value as number | null, currency) ?? '—'}</span>
                          </p>
                        )
                      })}
                    </div>
                  )
                }}
              />
              {active.map((m) => (
                <Line
                  key={m.id}
                  yAxisId={m.id}
                  type="monotone"
                  dataKey={m.id}
                  name={m.label}
                  stroke={m.color}
                  strokeWidth={2}
                  dot={false}
                  activeDot={{ r: 4 }}
                  connectNulls
                  isAnimationActive={false}
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        )}
        {weekly && <p className="px-2 text-[11px] text-gray-400">Rango largo: cada punto es una semana.</p>}
      </div>
    </Card>
  )
}
