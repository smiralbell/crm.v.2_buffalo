'use client'

import { useEffect, useState } from 'react'
import { Landmark, Link2 } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import type { CostChannelDetail, SpendSource } from '@/lib/leads/channel-costs'
import type { DateRange } from '@/lib/marketing/date-range'

type Breakdown = { label: string; total: number; channels: CostChannelDetail[] }

const eur = (n: number) => n.toLocaleString('es-ES', { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 2 })
const shortDate = (iso: string) => new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: '2-digit' })

const SOURCE: Record<SpendSource, string> = {
  bank: 'Pagos del banco',
  manual: 'Apuntado a mano',
  marketing_metrics: 'Datos de la plataforma',
  default_email: 'Coste fijo por defecto',
  mixed: 'Varias fuentes',
  none: 'Sin gasto',
}

const COLORS: Record<string, string> = { meta: '#0866ff', google: '#ea4335', email: '#0f766e', cold_calling: '#7c3aed' }

/** Cómo se ha repartido la inversión de marketing en las fechas: canal → partida → pagos. */
export default function SpendBreakdownDialog({ open, onOpenChange, range }: { open: boolean; onOpenChange: (o: boolean) => void; range: DateRange }) {
  const [data, setData] = useState<Breakdown | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    let alive = true
    setData(null)
    setError(null)
    fetch(`/api/marketing/spend-breakdown?since=${range.since}&until=${range.until}`)
      .then(async (r) => {
        const j = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(j.error || 'No se pudo cargar el desglose')
        return j as Breakdown
      })
      .then((j) => alive && setData(j))
      .catch((e) => alive && setError(e.message))
    return () => {
      alive = false
    }
  }, [open, range.since, range.until])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[88dvh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Desglose de la inversión</DialogTitle>
          <DialogDescription>
            {data ? data.label : 'Cargando…'} · solo canales de marketing. Los pagos mensuales se reparten por días si las fechas no cubren el mes entero.
          </DialogDescription>
        </DialogHeader>

        {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        {!data && !error && (
          <div className="animate-pulse space-y-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-16 rounded-xl bg-gray-100" />
            ))}
          </div>
        )}

        {data && (
          <div className="space-y-5">
            <div>
              <p className="text-3xl font-semibold tabular-nums text-gray-900">{eur(data.total)}</p>
              {data.total > 0 && (
                <div className="mt-3 flex h-2.5 overflow-hidden rounded-full bg-gray-100">
                  {data.channels
                    .filter((c) => c.total_eur > 0)
                    .map((c) => (
                      <div key={c.channel} title={`${c.label}: ${eur(c.total_eur)}`} style={{ width: `${(c.total_eur / data.total) * 100}%`, background: COLORS[c.channel] ?? '#6b7280' }} />
                    ))}
                </div>
              )}
            </div>

            {data.channels.length === 0 ? (
              <p className="rounded-xl bg-gray-50 px-4 py-6 text-center text-sm text-gray-500">
                No hay gasto de marketing en estas fechas. Apunta los costes en cada canal («Costes») o asocia un pago del banco desde Finanzas.
              </p>
            ) : (
              data.channels.map((c) => (
                <section key={c.channel} className="rounded-2xl border border-gray-200/80">
                  <header className="flex items-center justify-between gap-3 border-b border-gray-100 px-4 py-3">
                    <div className="flex items-center gap-2">
                      <span className="h-2.5 w-2.5 rounded-full" style={{ background: COLORS[c.channel] ?? '#6b7280' }} />
                      <span className="font-semibold text-gray-900">{c.label}</span>
                      {data.total > 0 && <span className="text-xs text-gray-400">{Math.round((c.total_eur / data.total) * 100)} %</span>}
                    </div>
                    <span className="font-semibold tabular-nums text-gray-900">{eur(c.total_eur)}</span>
                  </header>
                  <div className="divide-y divide-gray-50">
                    {c.lines.map((l) => (
                      <div key={l.cost_kind} className="px-4 py-2.5">
                        <div className="flex items-baseline justify-between gap-3 text-sm">
                          <span className="text-gray-700">
                            {l.label} <span className="ml-1 text-xs text-gray-400">· {SOURCE[l.source]}</span>
                          </span>
                          <span className="tabular-nums text-gray-900">{eur(l.spend_eur)}</span>
                        </div>
                        {(l.bank_items?.length ?? 0) > 0 && (
                          <ul className="mt-1.5 space-y-1">
                            {l.bank_items.map((b, i) => (
                              <li key={b.id ?? i} className="flex items-center justify-between gap-3 rounded-lg bg-gray-50 px-2.5 py-1.5 text-xs text-gray-600">
                                <span className="flex min-w-0 items-center gap-1.5">
                                  {b.linked ? <Link2 className="h-3 w-3 shrink-0 text-emerald-600" /> : <Landmark className="h-3 w-3 shrink-0 text-gray-400" />}
                                  <span className="shrink-0 text-gray-400">{shortDate(b.date)}</span>
                                  <span className="truncate">{b.description}</span>
                                </span>
                                <span className="shrink-0 tabular-nums">{eur(Math.abs(b.amount))}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    ))}
                  </div>
                </section>
              ))
            )}
            <p className="text-[11px] text-gray-400">
              <Link2 className="mr-1 inline h-3 w-3 text-emerald-600" />
              pago asociado a mano desde Finanzas · <Landmark className="mx-1 inline h-3 w-3" />
              detectado por el concepto del banco
            </p>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
