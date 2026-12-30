'use client'

import { useEffect, useRef, useState } from 'react'
import { CalendarDays, Check, ChevronDown } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { DASHBOARD_PRESETS, PLAN_PRESETS, RANGE_PRESETS, VENTAS_PRESETS, isIsoDay, normalizeRange, presetRange, rangeLabel, toIsoDay, type DateRange, type RangePreset } from '@/lib/marketing/date-range'
import { cn } from '@/lib/utils'

/** Filtro de fechas: atajos (7 días, 30 días…) y rango personalizado. */
export default function DateRangeFilter({
  preset,
  range,
  onChange,
  planning,
  dashboard,
  ventas,
}: {
  preset: RangePreset
  range: DateRange
  onChange: (preset: RangePreset, range: DateRange) => void
  /** Atajos hacia delante (Planificación) */
  planning?: boolean
  /** Dashboard: añade años enteros y, en móvil, el panel sale desde abajo */
  dashboard?: boolean
  /** Marketing y ventas: Hoy, 30 días, 3 meses, 12 meses */
  ventas?: boolean
}) {
  const presets = planning ? PLAN_PRESETS : ventas ? VENTAS_PRESETS : dashboard ? DASHBOARD_PRESETS : RANGE_PRESETS
  const [open, setOpen] = useState(false)
  const [since, setSince] = useState(range.since)
  const [until, setUntil] = useState(range.until)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setSince(range.since)
    setUntil(range.until)
  }, [range.since, range.until, open])

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const presetName = preset === 'custom' ? 'Personalizado' : [...presets, ...RANGE_PRESETS, ...PLAN_PRESETS].find((p) => p.id === preset)?.label
  const valid = isIsoDay(since) && isIsoDay(until)
  const today = toIsoDay(new Date())

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="inline-flex h-9 items-center gap-2 rounded-xl border border-gray-200 bg-white px-3 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50"
      >
        <CalendarDays className="h-4 w-4 text-gray-400" />
        {/* En móvil, el atajo; en pantallas medianas, las fechas; en grandes, las dos cosas */}
        <span className="text-gray-500 sm:hidden 2xl:inline">{presetName}</span>
        <span className="hidden text-gray-900 sm:inline"><span className="hidden 2xl:inline">· </span>{rangeLabel(range)}</span>
        <ChevronDown className={cn('h-4 w-4 text-gray-400 transition-transform', open && 'rotate-180')} />
      </button>

      {open && (
        <div
          className={cn(
            'flex flex-col overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-xl sm:absolute sm:inset-x-auto sm:bottom-auto sm:right-0 sm:top-11 sm:z-40 sm:w-[min(92vw,460px)] sm:flex-row',
            dashboard ? 'fixed inset-x-3 bottom-3 z-[60] max-h-[85dvh] overflow-y-auto' : 'absolute left-0 top-11 z-40 w-[min(92vw,460px)]'
          )}
        >
          <div className="border-b border-gray-100 p-2 sm:w-44 sm:border-b-0 sm:border-r">
            {presets.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  onChange(p.id, presetRange(p.id))
                  setOpen(false)
                }}
                className={cn(
                  'flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm transition-colors',
                  preset === p.id ? 'bg-gray-900 text-white' : 'text-gray-700 hover:bg-gray-100'
                )}
              >
                {p.label}
                {preset === p.id && <Check className="h-3.5 w-3.5" />}
              </button>
            ))}
          </div>
          <div className="flex-1 space-y-3 p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Personalizado</p>
            <label className="block text-xs text-gray-500">
              Desde
              <Input type="date" value={since} max={until || (planning ? undefined : today)} onChange={(e) => setSince(e.target.value)} className="mt-1 h-9 rounded-xl" />
            </label>
            <label className="block text-xs text-gray-500">
              Hasta
              <Input type="date" value={until} min={since} max={planning ? undefined : today} onChange={(e) => setUntil(e.target.value)} className="mt-1 h-9 rounded-xl" />
            </label>
            <Button
              type="button"
              size="sm"
              className="h-9 w-full rounded-xl"
              disabled={!valid}
              onClick={() => {
                onChange('custom', normalizeRange({ since, until }))
                setOpen(false)
              }}
            >
              Aplicar
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
