'use client'

import { useMemo, useState, type ReactNode } from 'react'
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Check, Info } from 'lucide-react'
import { Card } from '@/components/ui/card'
import { bucketWeekly, type TrendMetricDef, type TrendRow } from '@/lib/marketing/trend'
import { cn } from '@/lib/utils'

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
export function shortDay(iso: string) {
  const [, m, d] = iso.split('-').map(Number)
  return `${d} ${MONTHS[m - 1]}`
}

/** «ene 26» */
export function shortMonth(iso: string) {
  const [y, m] = iso.split('-').map(Number)
  return `${MONTHS[m - 1]} ${String(y).slice(2)}`
}
const longMonth = (iso: string) => new Date(`${iso.slice(0, 7)}-15T12:00:00`).toLocaleDateString('es-ES', { month: 'long', year: 'numeric' })

export function formatMetric(m: Pick<TrendMetricDef, 'money' | 'percent'>, v: number | null | undefined, currency = 'EUR'): string | null {
  if (v == null || Number.isNaN(v)) return null
  if (m.money) return v.toLocaleString('es-ES', { style: 'currency', currency: currency === 'USD' ? 'USD' : 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 2 })
  if (m.percent) return `${v.toLocaleString('es-ES', { maximumFractionDigits: 1 })} %`
  return v.toLocaleString('es-ES', { maximumFractionDigits: 0 })
}

function compact(v: number) {
  return Math.abs(v) >= 1000 ? `${(v / 1000).toLocaleString('es-ES', { maximumFractionDigits: 1 })} k` : v.toLocaleString('es-ES', { maximumFractionDigits: 2 })
}

export function TrendTip({ text, className }: { text: string; className?: string }) {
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
 * `extraTile` ocupa el hueco que quede en la rejilla (p. ej. un total sin línea diaria).
 */
export default function TrendChart<T extends TrendRow>({
  metrics,
  points,
  totals,
  defaultSelected,
  currency = 'EUR',
  loading,
  emptyText = 'Sin actividad en estas fechas.',
  note,
  extraTile,
  derive,
  extraSum,
  months,
  weeks,
  deltas,
}: {
  metrics: TrendMetricDef[]
  points: T[]
  totals: Record<string, number | null>
  defaultSelected: string[]
  currency?: string
  loading?: boolean
  emptyText?: string
  note?: string
  extraTile?: ReactNode
  derive?: (p: T) => Partial<T>
  extraSum?: string[]
  /** Cada punto es un mes (eje «ene 26», «feb 26»…) */
  months?: boolean
  /** Cada punto ya es una semana (la del día que trae) */
  weeks?: boolean
  /** Línea pequeña bajo el total de cada tarjeta (p. ej. la variación frente al periodo anterior) */
  deltas?: Record<string, ReactNode>
}) {
  const fmtX = months ? shortMonth : shortDay
  const [selected, setSelected] = useState<string[]>(defaultSelected)
  const { points: data, weekly } = useMemo(() => bucketWeekly(points, metrics, derive, extraSum), [points, metrics, derive, extraSum])
  const active = metrics.filter((m) => selected.includes(m.id))
  const hasData = points.some((p) => metrics.some((m) => (Number(p[m.id]) || 0) > 0))

  const toggle = (id: string) => setSelected((cur) => (cur.includes(id) ? (cur.length > 1 ? cur.filter((x) => x !== id) : cur) : [...cur, id]))

  return (
    <Card className="overflow-hidden border-gray-200/80 shadow-sm">
      <div className="-mr-px grid grid-cols-2 sm:grid-cols-4">
        {metrics.map((m) => {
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
              <span className={cn('flex items-center gap-1.5 pr-5 text-[11px] font-medium uppercase tracking-wide', on ? 'text-white/85' : 'text-gray-500')}>
                <span className={cn('flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[4px] border', on ? 'border-white bg-white' : 'border-gray-300')}>
                  {on && <Check className="h-2.5 w-2.5" style={{ color: m.color }} strokeWidth={3} />}
                </span>
                {m.label}
              </span>
              <span className="mt-2 text-xl font-semibold leading-none tabular-nums">
                {loading ? '…' : formatMetric(m, totals[m.id], currency) ?? <span className={cn('text-sm font-medium', on ? 'text-white/70' : 'text-gray-400')}>—</span>}
              </span>
              {deltas?.[m.id] && !loading && <span className={cn('mt-1 text-[11px] leading-tight', on ? 'text-white/80 [&_*]:!text-white/90' : '')}>{deltas[m.id]}</span>}
              <TrendTip text={m.tip} />
            </button>
          )
        })}
        {extraTile}
      </div>

      <div className="px-2 pb-3 pt-4 sm:px-4">
        {!hasData && !loading ? (
          <div className="flex h-[280px] items-center justify-center text-sm text-gray-400">{emptyText}</div>
        ) : (
          <ResponsiveContainer width="100%" height={280}>
            <LineChart data={data} margin={{ top: 8, right: 8, left: 4, bottom: 0 }}>
              <CartesianGrid stroke="#f3f4f6" vertical={false} />
              <XAxis dataKey="date" tickFormatter={fmtX} tick={{ fontSize: 11, fill: '#9CA3AF' }} axisLine={false} tickLine={false} minTickGap={24} />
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
                  allowDecimals={!!m.money || !!m.percent}
                />
              ))}
              <Tooltip
                content={({ active: on, payload, label }) => {
                  if (!on || !payload?.length) return null
                  return (
                    <div className="space-y-1 rounded-xl bg-gray-900 px-3 py-2 text-xs text-white shadow-lg">
                      <p className="mb-1 text-gray-400">{weekly || weeks ? `Semana del ${shortDay(String(label))}` : months ? longMonth(String(label)) : shortDay(String(label))}</p>
                      {payload.map((p) => {
                        const def = metrics.find((m) => m.id === p.dataKey)!
                        return (
                          <p key={def.id} className="flex items-center gap-2">
                            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: def.color }} />
                            {def.label}: <span className="font-semibold">{formatMetric(def, p.value as number | null, currency) ?? '—'}</span>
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
        {(weekly || note) && (
          <p className="px-2 text-[11px] text-gray-400">
            {weekly ? 'Rango largo: cada punto es una semana.' : ''}
            {weekly && note ? ' ' : ''}
            {note}
          </p>
        )}
      </div>
    </Card>
  )
}
