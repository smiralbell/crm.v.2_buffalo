'use client'

import Link from 'next/link'
import { useCallback, useEffect, useState } from 'react'
import { ArrowDownRight, ArrowUpRight, HeartHandshake, Megaphone, Mic, Users } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { AttributionDialog, ChannelChip } from '@/components/marketing/LeadAttribution'
import { CHANNEL_COLORS } from '@/lib/leads/analytics.types'
import { estadoLabel } from '@/lib/leads/estados'
import { rangeLabel, type DateRange } from '@/lib/marketing/date-range'
import { RELATION_KINDS, RELATION_STAGES, type RelationKind, type RelationsData } from '@/lib/marketing/relations.types'
import { cn } from '@/lib/utils'

const KIND_ICON: Record<RelationKind, typeof Users> = { referido: Users, partner: HeartHandshake, evento: Megaphone, ponencia: Mic }
const shortDay = (iso: string) => new Date(iso).toLocaleDateString('es-ES', { day: '2-digit', month: 'short' })

function Kpi({ label, value, prev, sub, suffix = '' }: { label: string; value: number | null; prev: number | null; sub: string; suffix?: string }) {
  const delta = value != null && prev != null && prev > 0 ? Math.round(((value - prev) / prev) * 100) : null
  return (
    <div className="rounded-2xl border border-gray-200/80 bg-white px-5 py-5 shadow-sm">
      <p className="text-[11px] font-medium uppercase tracking-wide text-gray-500">{label}</p>
      <div className="mt-2 flex items-baseline gap-2">
        <p className="text-3xl font-semibold tabular-nums text-gray-900">
          {value == null ? '—' : `${value.toLocaleString('es-ES', { maximumFractionDigits: 1 })}${suffix}`}
        </p>
        {delta != null && delta !== 0 && (
          <span className={cn('inline-flex items-center text-xs font-medium', delta > 0 ? 'text-emerald-600' : 'text-red-600')}>
            {delta > 0 ? <ArrowUpRight className="h-3.5 w-3.5" /> : <ArrowDownRight className="h-3.5 w-3.5" />}
            {Math.abs(delta)} %
          </span>
        )}
      </div>
      <p className="mt-1 text-xs text-gray-500">{sub}</p>
    </div>
  )
}

function Bars({ rows, total }: { rows: { id: string; label: string; color: string; leads: number; extra?: string }[]; total: number }) {
  return (
    <div className="space-y-3">
      {rows.map((r) => (
        <div key={r.id} className="space-y-1">
          <div className="flex items-center justify-between text-xs">
            <span className="flex items-center gap-2 text-gray-700">
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: r.color }} />
              {r.label}
            </span>
            <span className="tabular-nums text-gray-500">
              <span className="font-semibold text-gray-900">{r.leads}</span>
              {r.extra ? ` · ${r.extra}` : ''}
            </span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-gray-100">
            <div className="h-full rounded-full transition-all" style={{ width: `${total ? Math.max(r.leads ? 3 : 0, (r.leads / total) * 100) : 0}%`, backgroundColor: r.color }} />
          </div>
        </div>
      ))}
    </div>
  )
}

const HOWTO: { kind: RelationKind; title: string; text: string }[] = [
  { kind: 'referido', title: 'Referido', text: 'Un cliente o conocido nos recomienda. Origen del lead: «referido» o «recomendación».' },
  { kind: 'partner', title: 'Partner', text: 'Llega por una empresa con la que colaboramos. Origen: «partner» y su nombre.' },
  { kind: 'evento', title: 'Evento', text: 'Lo conocimos en una feria o encuentro. Origen: «evento» y cuál.' },
  { kind: 'ponencia', title: 'Ponencia', text: 'Nos escuchó en una charla o webinar. Origen: «ponencia» y dónde.' },
]

/** Relaciones: referidos, partners, eventos y ponencias. Cuántos leads traen, de dónde y en qué punto están. */
export default function RelationsDashboard({ range, reloadToken = 0 }: { range: DateRange; reloadToken?: number }) {
  const [data, setData] = useState<RelationsData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState<number | null>(null)

  const load = useCallback(async () => {
    setError(null)
    try {
      const res = await fetch(`/api/marketing/relations?${new URLSearchParams({ since: range.since, until: range.until })}`)
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error || 'No se pudo cargar')
      setData(json)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error')
    }
  }, [range.since, range.until])
  useEffect(() => {
    setData(null)
    void load()
  }, [load, reloadToken])

  if (error) return <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>
  if (!data)
    return (
      <div className="space-y-5">
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-[118px] animate-pulse rounded-2xl bg-gray-100" />
          ))}
        </div>
        <div className="h-80 animate-pulse rounded-2xl bg-gray-100" />
      </div>
    )

  const s = data.summary
  const p = data.prev

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Kpi label="Leads por relaciones" value={s.leads} prev={p.leads} sub={`${p.leads} en el periodo anterior`} />
        <Kpi label="Llegaron a reunión" value={s.reuniones} prev={p.reuniones} sub={s.leads ? `${Math.round((s.reuniones / s.leads) * 100)} % de los leads` : 'sin leads todavía'} />
        <Kpi label="Propuesta o más" value={s.avanzados} prev={p.avanzados} sub="propuesta, negociando o cliente" />
        <Kpi label="Clientes" value={s.ganados} prev={p.ganados} sub={s.conversion_pct != null ? `${s.conversion_pct.toLocaleString('es-ES')} % de conversión` : 'conversión —'} />
      </div>

      {data.leads.length === 0 ? (
        <Card className="shadow-sm">
          <CardContent className="mx-auto flex max-w-2xl flex-col items-center py-12 text-center">
            <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-50 text-amber-600">
              <HeartHandshake className="h-6 w-6" />
            </div>
            <h3 className="text-base font-semibold text-gray-900">Ningún lead por relaciones entre el {rangeLabel(data.range)}</h3>
            <p className="mt-1 text-sm text-gray-500">
              Aquí cuentan los que llegan por recomendación, partners, eventos y ponencias. Para que salgan, pon el origen del lead como se explica abajo o
              corrige su canal en Panel general.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-5 lg:grid-cols-3">
          <Card className="shadow-sm lg:col-span-2">
            <CardHeader className="flex-row items-start justify-between gap-2 space-y-0 pb-2">
              <div>
                <CardTitle className="text-sm font-semibold text-gray-800">Leads por relaciones</CardTitle>
                <p className="mt-1 text-xs text-gray-400">
                  {rangeLabel(data.range)} · pulsa un nombre para abrir su ficha o la etiqueta para corregir el canal
                </p>
              </div>
            </CardHeader>
            <CardContent>
              <div className="max-h-[440px] overflow-auto">
                <table className="w-full min-w-[560px] text-sm">
                  <thead className="sticky top-0 bg-white">
                    <tr className="text-left text-[11px] uppercase tracking-wide text-gray-400">
                      <th className="py-2 font-medium">Lead</th>
                      <th className="py-2 font-medium">Tipo</th>
                      <th className="py-2 font-medium">Punto</th>
                      <th className="py-2 font-medium">Entró</th>
                      <th className="py-2 text-right font-medium">Canal</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.leads.map((l) => {
                      const kind = RELATION_KINDS.find((k) => k.id === l.kind)!
                      const stage = RELATION_STAGES.find((x) => x.id === l.stage)!
                      const Icon = KIND_ICON[l.kind]
                      return (
                        <tr key={l.id} className="border-t border-gray-50">
                          <td className="max-w-[240px] py-2.5 pr-2">
                            <Link href={`/leads/${l.id}`} className="block truncate font-medium text-gray-900 hover:underline">
                              {l.name}
                            </Link>
                            <span className="block truncate text-xs text-gray-400">{[l.empresa, l.origen].filter(Boolean).join(' · ') || '—'}</span>
                          </td>
                          <td className="py-2.5 pr-2">
                            <span className="inline-flex items-center gap-1.5 text-xs font-medium" style={{ color: kind.color }}>
                              <Icon className="h-3.5 w-3.5" /> {kind.label.replace(/s$/, '')}
                            </span>
                          </td>
                          <td className="py-2.5 pr-2">
                            <span className="inline-flex items-center gap-1.5 rounded-full bg-gray-50 px-2 py-0.5 text-xs text-gray-700">
                              <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: stage.color }} />
                              {l.estado ? estadoLabel(l.estado) : stage.label}
                            </span>
                          </td>
                          <td className="whitespace-nowrap py-2.5 pr-2 tabular-nums text-gray-500">{shortDay(l.created_at)}</td>
                          <td className="py-2.5 text-right">
                            <ChannelChip label={l.channel_label} color={CHANNEL_COLORS[l.channel]} onClick={() => setEditing(l.id)} />
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>

          <div className="space-y-5">
            <Card className="shadow-sm">
              <CardHeader className="pb-3">
                <CardTitle className="text-sm font-semibold text-gray-800">De dónde vienen</CardTitle>
              </CardHeader>
              <CardContent>
                <Bars rows={data.by_kind.map((k) => ({ ...k, extra: k.ganados ? `${k.ganados} cliente${k.ganados === 1 ? '' : 's'}` : undefined }))} total={s.leads} />
              </CardContent>
            </Card>
            <Card className="shadow-sm">
              <CardHeader className="pb-3">
                <CardTitle className="text-sm font-semibold text-gray-800">En qué punto están</CardTitle>
              </CardHeader>
              <CardContent>
                <Bars rows={data.by_stage} total={s.leads} />
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      <Card className="border-dashed shadow-none">
        <CardContent className="py-5">
          <p className="mb-3 text-center text-xs font-medium uppercase tracking-wide text-gray-400">Cómo se apunta un lead para que cuente aquí</p>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {HOWTO.map((h) => {
              const Icon = KIND_ICON[h.kind]
              const color = RELATION_KINDS.find((k) => k.id === h.kind)!.color
              return (
                <div key={h.kind} className="flex gap-3">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl" style={{ backgroundColor: `${color}1a`, color }}>
                    <Icon className="h-4 w-4" />
                  </div>
                  <div>
                    <p className="text-sm font-medium text-gray-900">{h.title}</p>
                    <p className="text-xs leading-snug text-gray-500">{h.text}</p>
                  </div>
                </div>
              )
            })}
          </div>
        </CardContent>
      </Card>

      <AttributionDialog leadId={editing} onClose={() => setEditing(null)} onSaved={() => void load()} />
    </div>
  )
}
