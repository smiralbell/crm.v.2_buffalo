import { useState, type ReactNode } from 'react'
import Link from 'next/link'
import { ArrowUpRight, Check, Flag, Loader2, Pencil, X } from 'lucide-react'
import { fmtEur } from '@/lib/finance/chart-theme'
import { requiredPace } from '@/lib/finance/kpi-details'
import { ANNUAL_GOAL_HELP } from '@/lib/finance/kpi-help'
import type { AnnualGoalDetail } from '@/lib/finance/types'
import { cn } from '@/lib/utils'
import FinanceInfoTip from './FinanceInfoTip'

const MONTHS = ['E', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D']
const R = 52
const C = 2 * Math.PI * R

const fmtPct = (n: number) => `${n.toLocaleString('es-ES', { maximumFractionDigits: 1 })}%`

const clampPct = (n: number) => Math.min(100, Math.max(0, n))

/** Anillo: verde = cobrado; verde claro = lo que sumarían las facturas sin cobrar. */
function GoalRing({ achieved, withPending }: { achieved: number; withPending: number }) {
  const arc = (pct: number) => `${(clampPct(pct) / 100) * C} ${C}`
  return (
    <div className="relative h-40 w-40 shrink-0 sm:h-44 sm:w-44" role="img" aria-label={`${achieved}% del objetivo cobrado; ${withPending}% si se cobran las facturas pendientes`}>
      <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90">
        <circle cx="60" cy="60" r={R} fill="none" strokeWidth="11" className="stroke-gray-100" />
        {withPending > achieved && (
          <circle cx="60" cy="60" r={R} fill="none" strokeWidth="11" strokeLinecap="round" strokeDasharray={arc(withPending)} className="stroke-emerald-200" />
        )}
        {achieved > 0 && (
          <circle cx="60" cy="60" r={R} fill="none" strokeWidth="11" strokeLinecap="round" strokeDasharray={arc(achieved)} className="stroke-emerald-600 transition-[stroke-dasharray] duration-700" />
        )}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-3xl font-bold tracking-tight text-gray-900">{Math.round(achieved)}%</span>
        <span className="text-xs text-gray-500">cobrado</span>
      </div>
    </div>
  )
}

export default function AnnualGoalCard({
  goal,
  href,
  editable,
  onTargetSaved,
  actions,
}: {
  goal: AnnualGoalDetail
  href?: string
  editable?: boolean
  onTargetSaved?: () => Promise<void> | void
  /** Botones extra en la cabecera (p. ej. el tutorial del dashboard) */
  actions?: ReactNode
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(String(Math.round(goal.target)))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const saveTarget = async () => {
    const n = Number(String(draft).replace(/\s/g, '').replace(',', '.'))
    if (!Number.isFinite(n) || n < 1000) {
      setError('Introduce un objetivo válido (mínimo 1.000 €)')
      return
    }
    setSaving(true)
    setError('')
    try {
      const res = await fetch('/api/finances/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ annual_revenue_target: Math.round(n) }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'No se pudo guardar')
      setEditing(false)
      await onTargetSaved?.()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error al guardar')
    } finally {
      setSaving(false)
    }
  }

  const reached = goal.achieved_pct >= 100
  const status = reached
    ? { label: 'Conseguido', dot: 'bg-emerald-500', cls: 'bg-emerald-50 text-emerald-800' }
    : goal.pace_status === 'ahead'
      ? { label: 'Por delante', dot: 'bg-emerald-500', cls: 'bg-emerald-50 text-emerald-800' }
      : goal.pace_status === 'behind'
        ? { label: 'Por detrás', dot: 'bg-amber-500', cls: 'bg-amber-50 text-amber-800' }
        : { label: 'En ritmo', dot: 'bg-emerald-500', cls: 'bg-emerald-50 text-emerald-800' }

  const daysLeft =
    goal.days_remaining === 0 ? 'Hoy es el último día' : goal.days_remaining === 1 ? 'Queda 1 día' : `Quedan ${goal.days_remaining} días`
  const pace = requiredPace(goal)
  const month = Math.min(11, 12 - goal.months_remaining)

  const stats = [
    { label: 'Falta por cobrar', value: fmtEur(goal.remaining_amount), sub: reached ? 'Meta superada' : `${fmtPct(goal.remaining_pct)} de la meta` },
    {
      label: pace.unit === 'total' ? 'Hasta el 31 dic' : `Necesitas ${pace.unit === 'mes' ? 'al mes' : 'a la semana'}`,
      value: fmtEur(pace.amount),
      sub: 'para llegar a la meta',
    },
    { label: 'Cobrado este mes', value: fmtEur(goal.invoiced_this_month), sub: `${fmtPct(goal.this_month_vs_monthly_target_pct)} de ${fmtEur(goal.monthly_target_even)}` },
    {
      label: 'Con lo pendiente',
      value: fmtEur(goal.if_collected_total),
      sub: `+${fmtEur(goal.pending_invoices_total)} en ${goal.pending_invoices_count} factura${goal.pending_invoices_count === 1 ? '' : 's'}`,
    },
  ]

  return (
    <section id="objetivo-anual" className="rounded-2xl border border-gray-200 bg-white p-4 sm:p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-base font-semibold text-gray-900 sm:text-lg">Objetivo anual {goal.year}</h2>
          <FinanceInfoTip text={ANNUAL_GOAL_HELP} />
          <span className={cn('inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium', status.cls)} title={goal.pace_label}>
            <span className={cn('h-1.5 w-1.5 rounded-full', status.dot)} />
            {status.label}
          </span>
        </div>
        <div className="flex items-center gap-2">
          {actions}
          {href && (
            <Link href={href} className="inline-flex h-9 items-center gap-1 rounded-xl px-2.5 text-xs font-medium text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-900">
              Finanzas <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          )}
        </div>
      </div>

      <div className="flex flex-col items-center gap-5 md:flex-row md:gap-8">
        <GoalRing achieved={goal.achieved_pct} withPending={goal.if_collected_pct} />

        <div className="w-full min-w-0 flex-1">
          <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
            <div className="flex flex-wrap items-baseline gap-x-2">
              <span className="text-3xl font-bold tracking-tight text-gray-900 sm:text-4xl">{fmtEur(goal.invoiced_ytd)}</span>
              {editing ? (
                <span className="inline-flex items-center gap-1.5 text-sm text-gray-500">
                  de
                  <input
                    type="number"
                    min={1000}
                    step={1000}
                    value={draft}
                    aria-label="Objetivo anual en euros"
                    onChange={(e) => setDraft(e.target.value)}
                    className="h-9 w-28 rounded-xl border border-gray-300 px-2 text-sm"
                    disabled={saving}
                  />
                  €
                  <button type="button" onClick={() => void saveTarget()} disabled={saving} aria-label="Guardar objetivo" className="flex h-9 w-9 items-center justify-center rounded-xl bg-gray-900 text-white">
                    {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditing(false)
                      setError('')
                    }}
                    aria-label="Cancelar"
                    className="flex h-9 w-9 items-center justify-center rounded-xl text-gray-500 hover:bg-gray-100"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-base text-gray-500">
                  de {fmtEur(goal.target)}
                  {editable && (
                    <button
                      type="button"
                      onClick={() => {
                        setDraft(String(Math.round(goal.target)))
                        setEditing(true)
                      }}
                      aria-label="Cambiar el objetivo anual"
                      className="flex h-8 w-8 items-center justify-center rounded-xl text-gray-400 hover:bg-gray-100 hover:text-gray-900"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                  )}
                </span>
              )}
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-gray-100 px-3 py-1.5 text-xs font-medium text-gray-700">
              <Flag className="h-3.5 w-3.5 text-emerald-600" />
              {daysLeft} · 31 dic
            </span>
          </div>
          {error && <p className="mt-1 text-xs text-red-600">{error}</p>}

          {/* El dinero contra el calendario: si la barra pasa de «hoy», vamos por delante */}
          <div className="mt-8">
            <div className="relative">
              <div className="relative h-4 overflow-hidden rounded-full bg-gray-100">
                <div className="absolute inset-y-0 left-0 rounded-full bg-emerald-200" style={{ width: `${clampPct(goal.if_collected_pct)}%` }} />
                <div className="absolute inset-y-0 left-0 rounded-full bg-emerald-600 transition-[width] duration-700" style={{ width: `${clampPct(goal.achieved_pct)}%` }} />
              </div>
              <div className="absolute -bottom-1 -top-1 w-0.5 -translate-x-1/2 rounded-full bg-gray-900" style={{ left: `${goal.year_elapsed_pct}%` }} title={`A estas alturas del año tocaría llevar ${fmtEur(goal.expected_pace_ytd)}`}>
                <span
                  className={cn(
                    'absolute bottom-full mb-1 whitespace-nowrap text-[11px] font-semibold text-gray-900',
                    goal.year_elapsed_pct > 85 ? 'right-0' : goal.year_elapsed_pct < 15 ? 'left-0' : 'left-1/2 -translate-x-1/2'
                  )}
                >
                  Hoy tocaría {fmtEur(goal.expected_pace_ytd)}
                </span>
              </div>
            </div>
            <div className="mt-2 grid grid-cols-12 text-center text-[11px]" aria-hidden>
              {MONTHS.map((m, i) => (
                <span key={i} className={i === month ? 'font-bold text-gray-900' : 'text-gray-400'}>
                  {m}
                </span>
              ))}
            </div>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-gray-500">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-emerald-600" /> Cobrado
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-emerald-200" /> Facturas sin cobrar
              </span>
            </div>
          </div>
        </div>
      </div>

      <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.map((s) => (
          <div key={s.label} className="rounded-2xl bg-gray-50 px-4 py-3">
            <p className="text-xs font-medium text-gray-500">{s.label}</p>
            <p className="mt-0.5 text-lg font-bold tracking-tight text-gray-900">{s.value}</p>
            <p className="text-[11px] text-gray-500">{s.sub}</p>
          </div>
        ))}
      </div>
    </section>
  )
}
