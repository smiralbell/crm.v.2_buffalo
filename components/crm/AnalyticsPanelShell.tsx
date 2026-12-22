'use client'

import { useState, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import DateRangeFilter from '@/components/marketing/DateRangeFilter'
import type { DateRange, RangePreset } from '@/lib/marketing/date-range'
import { cn } from '@/lib/utils'

/** Caja de analítica del dashboard: título, filtro de fechas a su altura y contenido plegable. */
export default function AnalyticsPanelShell({
  title,
  preset,
  range,
  onRangeChange,
  loading,
  error,
  children,
}: {
  title: string
  preset: RangePreset
  range: DateRange
  onRangeChange: (preset: RangePreset, range: DateRange) => void
  /** Cambiando de fechas: los datos anteriores se ven atenuados */
  loading?: boolean
  error?: string
  children: ReactNode
}) {
  const [open, setOpen] = useState(true)
  return (
    <section className="rounded-2xl border border-gray-200 bg-white">
      <div className="flex items-center justify-between gap-2 px-4 py-3.5 sm:px-6">
        <h2 className="min-w-0 text-base font-semibold leading-tight text-gray-900 sm:text-lg">{title}</h2>
        <div className="flex shrink-0 items-center gap-1">
          <DateRangeFilter dashboard preset={preset} range={range} onChange={onRangeChange} />
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            aria-label={open ? `Plegar ${title}` : `Desplegar ${title}`}
            className="flex h-9 w-9 items-center justify-center rounded-xl text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-700"
          >
            <ChevronDown className={cn('h-5 w-5 transition-transform', open && 'rotate-180')} />
          </button>
        </div>
      </div>
      {open && (
        <div className={cn('space-y-4 px-4 pb-4 transition-opacity sm:px-6 sm:pb-6', loading && 'opacity-60')} aria-busy={loading}>
          {error && <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div>}
          {children}
        </div>
      )}
    </section>
  )
}
