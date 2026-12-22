'use client'

import { useEffect, useState } from 'react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  CHANNEL_COLORS,
  type ChannelBreakdownRow,
  type ChannelRentabilityInsight,
  type LeadListItem,
  type LeadsAnalytics,
} from '@/lib/leads/analytics.types'
import {
  BadgeCheck,
  Calendar,
  TrendingUp,
  Users,
  UserCheck,
  Video,
  ExternalLink,
  Trophy,
} from 'lucide-react'
import AnalyticsPanelShell from '@/components/crm/AnalyticsPanelShell'
import { periodOfRange, presetRange, type DateRange, type RangePreset } from '@/lib/marketing/date-range'
import ChannelCostsEditor from '@/components/leads/ChannelCostsEditor'

const LeadsTimelineChart = dynamic(() => import('@/components/leads/LeadsTimelineChart'), {
  ssr: false,
  loading: () => <div className="h-56 animate-pulse rounded-xl bg-gray-100" />,
})

const LeadsChannelBarChart = dynamic(() => import('@/components/leads/LeadsChannelBarChart'), {
  ssr: false,
  loading: () => <div className="h-56 animate-pulse rounded-xl bg-gray-100" />,
})

type ListModal = {
  title: string
  subtitle?: string
  items: LeadListItem[]
} | null

function formatEur(n: number) {
  return `${n.toLocaleString('es-ES', {
    maximumFractionDigits: 0,
  })} €`
}

function pctLabel(n: number) {
  return `${n.toLocaleString('es-ES', { maximumFractionDigits: 1 })}%`
}

function KpiCard({ label, value, icon: Icon, onClick }: { label: string; value: string; icon: React.ElementType; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title="Ver el listado"
      className="w-full rounded-2xl bg-gray-50 p-4 text-left transition-colors hover:bg-gray-100"
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="text-xs font-medium text-gray-500">{label}</p>
        <Icon className="h-4 w-4 shrink-0 text-gray-400" />
      </div>
      <p className="text-xl font-bold tracking-tight text-gray-900 sm:text-2xl">{value}</p>
    </button>
  )
}

function LeadListDialog({
  open,
  onOpenChange,
  title,
  subtitle,
  items,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  title: string
  subtitle?: string
  items: LeadListItem[]
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg rounded-2xl max-h-[85dvh] flex flex-col">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {subtitle || `${items.length} lead${items.length === 1 ? '' : 's'}`}
          </DialogDescription>
        </DialogHeader>
        {items.length === 0 ? (
          <p className="py-8 text-center text-sm text-gray-400">No hay leads en este grupo</p>
        ) : (
          <ul className="overflow-y-auto -mx-2 px-2 space-y-1 max-h-[55dvh]">
            {items.map((item) => (
              <li key={item.id}>
                <Link
                  href={`/leads/${item.id}`}
                  className="flex items-start gap-3 rounded-xl px-3 py-2.5 hover:bg-gray-50 transition-colors group"
                  onClick={() => onOpenChange(false)}
                >
                  <div className="w-9 h-9 rounded-full bg-gray-900 text-white flex items-center justify-center text-xs font-bold flex-shrink-0">
                    {item.name.charAt(0).toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-gray-900 truncate group-hover:underline">
                      {item.name}
                    </p>
                    <p className="text-xs text-gray-500 truncate">
                      {[item.empresa, item.email, item.channel_label].filter(Boolean).join(' · ')}
                    </p>
                  </div>
                  <ExternalLink className="h-3.5 w-3.5 text-gray-300 group-hover:text-gray-500 mt-1 flex-shrink-0" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  )
}

export default function LeadsAnalyticsPanel() {
  const [preset, setPreset] = useState<RangePreset>('mes')
  const [range, setRange] = useState<DateRange>(() => presetRange('mes'))
  const [data, setData] = useState<LeadsAnalytics | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [modal, setModal] = useState<ListModal>(null)
  const [reloadToken, setReloadToken] = useState(0)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    fetch(`/api/leads/analytics?period=${periodOfRange(range)}&since=${range.since}&until=${range.until}`)
      .then(async (res) => {
        const json = await res.json()
        if (!res.ok) throw new Error(json.error || 'No se pudo cargar la analítica de leads')
        if (!cancelled) setData(json)
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : 'No se pudo cargar la analítica de leads')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [range, reloadToken])

  const openList = (title: string, items: LeadListItem[], subtitle?: string) => {
    setModal({ title, items, subtitle })
  }

  return (
    <>
      <AnalyticsPanelShell
        title="Analítica de leads"
        preset={preset}
        range={range}
        onRangeChange={(p, r) => {
          setPreset(p)
          setRange(r)
        }}
        loading={loading && !!data}
        error={error}
      >
        {!data && loading ? (
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="h-24 animate-pulse rounded-2xl bg-gray-100" />
            ))}
          </div>
        ) : data ? (
          <>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <KpiCard label="Leads nuevos" value={String(data.kpis.leads_total)} icon={Users} onClick={() => openList('Leads nuevos', data.lists.leads_total, data.period_label)} />
              <KpiCard label="En reunión ahora" value={String(data.kpis.leads_scheduled)} icon={Video} onClick={() => openList('Leads en REUNIÓN', data.lists.leads_scheduled, 'Columna REUNIÓN del pipeline general, a día de hoy')} />
              <KpiCard label="Reuniones hechas" value={String(data.kpis.meetings_total)} icon={Calendar} onClick={() => openList('Reuniones ya celebradas', data.lists.meetings, data.period_label)} />
              <KpiCard label="Reunión → cliente" value={pctLabel(data.kpis.meeting_to_client_pct)} icon={TrendingUp} onClick={() => openList('De reunión a cliente', data.lists.meeting_to_client, `${data.lists.meeting_to_client.length} de ${data.lists.meetings.length} con reunión hecha`)} />
              <KpiCard label="Clientes ganados" value={String(data.kpis.clients_won)} icon={UserCheck} onClick={() => openList('Clientes ganados', data.lists.clients_won, data.period_label)} />
              <KpiCard label="Ganados con reunión" value={pctLabel(data.kpis.won_with_meeting_pct)} icon={Video} onClick={() => openList('Clientes ganados con reunión', data.lists.meeting_to_client)} />
              <KpiCard label="Clientes cerrados" value={String(data.kpis.clients_closed)} icon={BadgeCheck} onClick={() => openList('Clientes cerrados', data.lists.clients_closed, data.period_label)} />
              <KpiCard label="Lead → cliente" value={pctLabel(data.kpis.lead_to_client_pct)} icon={TrendingUp} onClick={() => openList('Leads convertidos en clientes', data.lists.converted, `${data.lists.converted.length} de ${data.kpis.leads_total} leads nuevos`)} />
            </div>

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            <div className="rounded-2xl border border-gray-200 bg-white p-5">
              <div className="flex items-center gap-2 mb-4">
                <Calendar className="h-4 w-4 text-gray-400" />
                <h3 className="text-sm font-semibold text-gray-900">Leads en el tiempo</h3>
              </div>
              <LeadsTimelineChart
                data={data.timeline}
                channels={data.by_channel.map((c) => c.channel)}
              />
            </div>
            <div className="rounded-2xl border border-gray-200 bg-white p-5">
              <h3 className="text-sm font-semibold text-gray-900 mb-4">Leads por canal</h3>
              <LeadsChannelBarChart
                rows={data.by_channel}
                onBarClick={(row) =>
                  openList(`Leads · ${row.label}`, row.lead_items, data.period_label)
                }
              />
            </div>
          </div>

          <BestChannelCard insight={data.best_channel} />

          <ChannelRentabilityTable
            rows={data.by_channel}
            action={
              <ChannelCostsEditor
                period={periodOfRange(range)}
                triggerLabel="Costes"
                onSaved={() => setReloadToken((n) => n + 1)}
              />
            }
          />

          <ChannelConversionTable
            rows={data.by_channel}
            onOpen={(title, items, subtitle) => openList(title, items, subtitle)}
          />

          {data.suggestions.length > 0 && (
            <div className="rounded-2xl border border-amber-100 bg-amber-50/60 px-5 py-4">
              <p className="text-xs font-semibold uppercase tracking-wider text-amber-700 mb-2">
                Sugerencias
              </p>
              <ul className="space-y-1.5">
                {data.suggestions.map((s, i) => (
                  <li key={i} className="text-sm text-amber-950 leading-snug">
                    · {s}
                  </li>
                ))}
              </ul>
            </div>
          )}
          </>
        ) : null}
      </AnalyticsPanelShell>

      <LeadListDialog
        open={Boolean(modal)}
        onOpenChange={(v) => {
          if (!v) setModal(null)
        }}
        title={modal?.title || ''}
        subtitle={modal?.subtitle}
        items={modal?.items || []}
      />
    </>
  )
}

function BestChannelCard({ insight }: { insight: ChannelRentabilityInsight | null }) {
  if (!insight) {
    return (
      <div className="rounded-2xl border border-dashed border-gray-200 bg-gray-50/80 px-5 py-6 text-sm text-gray-500">
        Aún no hay datos suficientes para señalar un canal más rentable en estas fechas.
      </div>
    )
  }

  return (
    <div className="rounded-2xl border border-gray-900 bg-gray-900 text-white p-5 sm:p-6">
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2 mb-2">
            <Trophy className="h-4 w-4 text-amber-300" />
            <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-400">
              Canal más rentable
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <span
              className="w-2.5 h-2.5 rounded-full flex-shrink-0"
              style={{ backgroundColor: CHANNEL_COLORS[insight.channel] }}
            />
            <h3 className="text-xl font-bold tracking-tight">{insight.label}</h3>
          </div>
          <p className="text-sm text-gray-300 mt-2 leading-relaxed max-w-2xl">{insight.reason}</p>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:min-w-[420px]">
          <div className="rounded-xl bg-white/5 border border-white/10 px-3 py-2.5">
            <p className="text-[10px] uppercase tracking-wider text-gray-400 font-semibold">
              Inversión
            </p>
            <p className="text-lg font-bold mt-0.5">
              {insight.spend_eur > 0 ? formatEur(insight.spend_eur) : '—'}
            </p>
          </div>
          <div className="rounded-xl bg-white/5 border border-white/10 px-3 py-2.5">
            <p className="text-[10px] uppercase tracking-wider text-gray-400 font-semibold">
              € / € clientes
            </p>
            <p className="text-lg font-bold mt-0.5">
              {insight.eur_per_euro_clients != null
                ? `${insight.eur_per_euro_clients.toLocaleString('es-ES', {
                    maximumFractionDigits: 2,
                  })} €`
                : '—'}
            </p>
          </div>
          <div className="rounded-xl bg-white/5 border border-white/10 px-3 py-2.5">
            <p className="text-[10px] uppercase tracking-wider text-gray-400 font-semibold">
              ROI
            </p>
            <p className="text-lg font-bold mt-0.5">
              {insight.return_pct != null ? pctLabel(insight.return_pct) : '—'}
            </p>
          </div>
          <div className="rounded-xl bg-white/5 border border-white/10 px-3 py-2.5">
            <p className="text-[10px] uppercase tracking-wider text-gray-400 font-semibold">
              Cobrado
            </p>
            <p className="text-lg font-bold mt-0.5">{formatEur(insight.won_eur)}</p>
          </div>
        </div>
      </div>
    </div>
  )
}

function ChannelRentabilityTable({ rows, action }: { rows: ChannelBreakdownRow[]; action: React.ReactNode }) {
  const fmtRatio = (n: number | null) =>
    n == null ? '—' : `${n.toLocaleString('es-ES', { maximumFractionDigits: 2 })} €`

  return (
    <div className="rounded-2xl border border-gray-200 bg-white overflow-hidden">
      <div className="flex items-center justify-between gap-3 px-5 py-3 border-b border-gray-100">
        <h3 className="text-sm font-semibold text-gray-900">Rentabilidad por canal</h3>
        {action}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-wider text-gray-400 border-b border-gray-100">
              <th className="px-5 py-3 font-semibold">Canal</th>
              <th className="px-5 py-3 font-semibold">Inversión</th>
              <th className="px-5 py-3 font-semibold">Pipeline leads</th>
              <th className="px-5 py-3 font-semibold">Cobrado clientes</th>
              <th className="px-5 py-3 font-semibold">€ / € leads</th>
              <th className="px-5 py-3 font-semibold">€ / € clientes</th>
              <th className="px-5 py-3 font-semibold">ROI leads</th>
              <th className="px-5 py-3 font-semibold">ROI clientes</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.channel} className="border-b border-gray-50 last:border-0">
                <td className="px-5 py-3">
                  <span className="inline-flex items-center gap-2 font-medium text-gray-900">
                    <span
                      className="w-2 h-2 rounded-full"
                      style={{ backgroundColor: CHANNEL_COLORS[r.channel] }}
                    />
                    {r.label}
                  </span>
                  {r.spend_source === 'default_email' && (
                    <p className="text-[10px] text-gray-400 mt-0.5 pl-4">coste email estimado</p>
                  )}
                  {r.spend_source === 'manual' && (
                    <p className="text-[10px] text-gray-400 mt-0.5 pl-4">override manual</p>
                  )}
                  {r.spend_source === 'bank' && (
                    <p className="text-[10px] text-gray-400 mt-0.5 pl-4">detectado en banco</p>
                  )}
                </td>
                <td className="px-5 py-3 font-medium text-gray-900">
                  {r.spend_eur > 0 ? formatEur(r.spend_eur) : (
                    <span className="text-gray-400 font-normal">Sin coste</span>
                  )}
                </td>
                <td className="px-5 py-3 font-medium text-gray-900">{formatEur(r.pipeline_eur)}</td>
                <td className="px-5 py-3 font-medium text-gray-900">{formatEur(r.won_eur)}</td>
                <td className="px-5 py-3 font-semibold text-gray-900">
                  {fmtRatio(r.eur_per_euro_leads)}
                </td>
                <td className="px-5 py-3 font-semibold text-gray-900">
                  {fmtRatio(r.eur_per_euro_clients)}
                </td>
                <td className="px-5 py-3 font-semibold text-gray-900">
                  {r.return_pct_leads != null ? pctLabel(r.return_pct_leads) : '—'}
                </td>
                <td className="px-5 py-3 font-semibold text-gray-900">
                  {r.return_pct != null ? pctLabel(r.return_pct) : '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function ChannelConversionTable({
  rows,
  onOpen,
}: {
  rows: ChannelBreakdownRow[]
  onOpen: (title: string, items: LeadListItem[], subtitle?: string) => void
}) {
  if (!rows.length) {
    return (
      <div className="rounded-2xl border border-gray-200 bg-white p-8 text-center text-sm text-gray-400">
        No hay leads en estas fechas
      </div>
    )
  }

  return (
    <div className="rounded-2xl border border-gray-200 bg-white overflow-hidden">
      <div className="px-5 py-4 border-b border-gray-100">
        <h3 className="text-sm font-semibold text-gray-900">Conversión por canal</h3>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-wider text-gray-400 border-b border-gray-100">
              <th className="px-5 py-3 font-semibold">Canal</th>
              <th className="px-5 py-3 font-semibold">Leads</th>
              <th className="px-5 py-3 font-semibold">En reunión</th>
              <th className="px-5 py-3 font-semibold">Ganados</th>
              <th className="px-5 py-3 font-semibold">Cerrados</th>
              <th className="px-5 py-3 font-semibold">% ganado</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.channel} className="border-b border-gray-50 last:border-0">
                <td className="px-5 py-3">
                  <span className="inline-flex items-center gap-2 font-medium text-gray-900">
                    <span
                      className="w-2 h-2 rounded-full"
                      style={{ backgroundColor: CHANNEL_COLORS[r.channel] }}
                    />
                    {r.label}
                  </span>
                </td>
                <td className="px-5 py-3">
                  <button
                    type="button"
                    className="font-medium text-gray-900 hover:underline"
                    onClick={() => onOpen(`Leads · ${r.label}`, r.lead_items)}
                  >
                    {r.leads}
                  </button>
                </td>
                <td className="px-5 py-3">
                  <button
                    type="button"
                    className="font-medium text-gray-900 hover:underline"
                    onClick={() => onOpen(`En reunión · ${r.label}`, r.scheduled_items)}
                  >
                    {r.scheduled}
                  </button>
                </td>
                <td className="px-5 py-3">
                  <button
                    type="button"
                    className="font-medium text-gray-900 hover:underline"
                    onClick={() => onOpen(`Ganados · ${r.label}`, r.client_items)}
                  >
                    {r.clients}
                  </button>
                </td>
                <td className="px-5 py-3">
                  <button
                    type="button"
                    className="font-medium text-gray-900 hover:underline"
                    onClick={() => onOpen(`Cerrados · ${r.label}`, r.closed_items)}
                  >
                    {r.closed}
                  </button>
                </td>
                <td className="px-5 py-3 font-semibold text-gray-900">
                  {pctLabel(r.lead_to_client_pct)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
