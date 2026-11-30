'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/router'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import type { MetaAdsCampaignListRow } from '@/lib/integrations/meta/ads-list'
import type { MetaAdsAccessReport } from '@/lib/integrations/meta/ads-access'
import type { MetaAdsLeadRow } from '@/lib/integrations/meta/list'
import { formatInt, formatMoney } from '@/components/marketing/MetaAdsKpi'
import MetaAdsLeadsTable from '@/components/marketing/MetaAdsLeadsTable'
import MetaAdsTrendChart from '@/components/marketing/MetaAdsTrendChart'
import MarkdownContextButton from '@/components/marketing/MarkdownContextButton'
import TutorialButton, { type TutorialStep } from '@/components/marketing/TutorialButton'
import { buildTrend } from '@/lib/marketing/meta-trend'
import { buildMetaContextMarkdown } from '@/lib/marketing/meta-context'
import { rangeLabel, type DateRange, type RangePreset } from '@/lib/marketing/date-range'
import { AlertTriangle, ArrowRight, RefreshCw } from 'lucide-react'
import { cn } from '@/lib/utils'

const statusClass: Record<string, string> = {
  ACTIVE: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  PAUSED: 'bg-amber-50 text-amber-800 border-amber-200',
  CAMPAIGN_PAUSED: 'bg-amber-50 text-amber-800 border-amber-200',
  ARCHIVED: 'bg-gray-100 text-gray-600 border-gray-200',
  DELETED: 'bg-red-50 text-red-700 border-red-200',
  WITH_ISSUES: 'bg-red-50 text-red-700 border-red-200',
}

const statusLabel: Record<string, string> = {
  ACTIVE: 'Activa',
  PAUSED: 'Pausada',
  CAMPAIGN_PAUSED: 'Pausada',
  ARCHIVED: 'Archivada',
  DELETED: 'Borrada',
  WITH_ISSUES: 'Con problemas',
}

type Summary = {
  campaigns: number
  spend: number | null
  impressions: number | null
  link_clicks: number | null
  landing_page_views: number | null
  leads_meta: number | null
  crm_leads: number
  cpc: number | null
  cost_per_lead: number | null
}

function fmtDay(iso: string) {
  const [y, m, d] = iso.split('-')
  return `${d}/${m}/${y}`
}

function Cell({ value }: { value: string | null }) {
  if (value == null) return <span className="text-gray-300">—</span>
  return <span>{value}</span>
}

export const META_TUTORIAL: TutorialStep[] = [
  {
    title: 'Qué es esta pantalla',
    body: (
      <p>
        Todo lo que pasa en los anuncios de Meta (Facebook e Instagram): cuánto se gasta, cuánta gente los ve, cuántos hacen clic y cuántos acaban
        siendo un lead en el CRM. Los datos se traen solos de Meta varias veces al día.
      </p>
    ),
  },
  {
    title: 'Elige las fechas',
    body: (
      <>
        <p>
          Arriba a la derecha está el filtro de fechas: <strong>Últimos 7 días</strong>, <strong>Últimos 30 días</strong>, este mes, el anterior… o{' '}
          <strong>Personalizado</strong> para poner desde y hasta.
        </p>
        <p>Todo lo de la pantalla (gráfica, campañas y leads) cambia con esas fechas.</p>
      </>
    ),
  },
  {
    title: 'La gráfica: pulsa las tarjetas',
    body: (
      <>
        <p>
          Funciona como Google Search Console. Cada tarjeta de color es una métrica con su total. <strong>Púlsala para ver o quitar su línea</strong> en
          la gráfica. Puedes juntar varias, por ejemplo impresiones y clics, para ver si suben a la vez.
        </p>
        <p>Pasa el ratón por la gráfica para ver el dato de cada día.</p>
      </>
    ),
  },
  {
    title: 'Leads de Meta y leads del CRM',
    body: (
      <>
        <p>
          <strong>Leads Meta</strong> es lo que cuenta Meta. <strong>Leads CRM</strong> son las personas que han entrado de verdad en el CRM desde esas
          campañas. Si hay mucha diferencia, algo se está perdiendo por el camino.
        </p>
        <p>
          <strong>CPC</strong> es lo que cuesta cada clic y <strong>coste por lead</strong> lo que cuesta cada contacto.
        </p>
      </>
    ),
  },
  {
    title: 'Campañas y leads',
    body: (
      <p>
        Debajo tienes cada campaña con sus números. Pulsa una para ver su evolución y sus leads. Al final están los leads que han llegado por los
        formularios de Meta, con su estado en el CRM.
      </p>
    ),
  },
  {
    title: 'Actualizar, costes y Markdown',
    body: (
      <>
        <p>
          El botón de <strong>actualizar</strong> (las flechas) pide a Meta los datos de las fechas elegidas al momento. <strong>Costes</strong> sirve
          para apuntar gastos que no salen de Meta.
        </p>
        <p>
          <strong>Markdown</strong> saca todo lo que ves en texto para pegarlo en Claude y pedirle un análisis o ideas.
        </p>
      </>
    ),
  },
]

export type MetaHeader = { title: string; syncedAgo: string | null; syncing: boolean; ready: boolean; build: () => string }

export default function MetaAdsDashboard({
  range,
  preset,
  syncToken = 0,
  onSyncingChange,
  onHeader,
}: {
  range: DateRange
  preset: RangePreset
  /** Cada vez que cambia (> 0) se piden a Meta los datos del rango y se recarga. */
  syncToken?: number
  onSyncingChange?: (syncing: boolean) => void
  /** Si llega, la cabecera (título, sincronización, Markdown y Tutorial) la pinta la página en su fila */
  onHeader?: (h: MetaHeader) => void
}) {
  const router = useRouter()
  const [campaigns, setCampaigns] = useState<MetaAdsCampaignListRow[]>([])
  const [summary, setSummary] = useState<Summary | null>(null)
  const [access, setAccess] = useState<MetaAdsAccessReport | null>(null)
  const [lastSync, setLastSync] = useState<{ at: string | null; error: string | null } | null>(null)
  const [leads, setLeads] = useState<MetaAdsLeadRow[]>([])
  const [loading, setLoading] = useState(true)
  const [syncing, setSyncing] = useState(false)
  const [syncError, setSyncError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const qs = new URLSearchParams({ since: range.since, until: range.until })
      const [campRes, leadRes] = await Promise.all([fetch(`/api/marketing/meta-campaigns?${qs}`), fetch(`/api/marketing/meta-leads?${qs}`)])
      const campJson = await campRes.json().catch(() => ({}))
      const leadJson = await leadRes.json().catch(() => ({}))
      if (campRes.ok) {
        setCampaigns(campJson.campaigns || [])
        setSummary(campJson.summary || null)
        setAccess(campJson.access || null)
        const sync = campJson.sync?.[0]
        setLastSync(sync ? { at: sync.last_synced_at || null, error: sync.last_error || null } : null)
      }
      if (leadRes.ok) setLeads(leadJson.leads || [])
    } finally {
      setLoading(false)
    }
  }, [range.since, range.until])

  useEffect(() => {
    void load()
  }, [load])

  // Actualizar: sincroniza con Meta las fechas elegidas y recarga
  const lastToken = useRef(syncToken)
  useEffect(() => {
    if (syncToken === lastToken.current) return
    lastToken.current = syncToken
    void (async () => {
      setSyncing(true)
      onSyncingChange?.(true)
      setSyncError(null)
      try {
        const res = await fetch('/api/marketing/meta-campaigns', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'import', since: range.since, until: range.until }),
        })
        const json = await res.json().catch(() => ({}))
        if (!res.ok) setSyncError(json.error || 'No se ha podido sincronizar con Meta')
        else if (json.skipped === 'no_token') setSyncError('Falta el token de Meta en el servidor')
      } finally {
        await load()
        setSyncing(false)
        onSyncingChange?.(false)
      }
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncToken])

  const currency = campaigns.find((c) => c.currency)?.currency || 'EUR'
  const trend = useMemo(() => buildTrend(campaigns.map((c) => c.days), range), [campaigns, range])
  const totals = {
    spend: summary?.spend ?? null,
    impressions: summary?.impressions ?? null,
    link_clicks: summary?.link_clicks ?? null,
    landing_page_views: summary?.landing_page_views ?? null,
    leads_meta: summary?.leads_meta ?? null,
    cpc: summary?.cpc ?? null,
    cost_per_lead: summary?.cost_per_lead ?? null,
    crm_leads: summary?.crm_leads ?? 0,
  }
  // Solo se listan campañas con actividad en el rango o activas ahora; el resto se cuenta aparte
  const shown = campaigns.filter((c) => (c.spend || 0) > 0 || (c.impressions || 0) > 0 || c.crm_leads > 0 || c.status === 'ACTIVE')
  const hidden = campaigns.length - shown.length
  const detailQs = preset === 'custom' ? `rango=custom&desde=${range.since}&hasta=${range.until}` : `rango=${preset}`

  const syncedAgo = lastSync?.at
    ? new Date(lastSync.at).toLocaleString('es-ES', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
    : null

  // La cabecera de la página (fila de Paid) enseña el título, la última sincronización, Markdown y Tutorial
  const buildRef = useRef<() => string>(() => '')
  buildRef.current = () => buildMetaContextMarkdown({ range, currency, summary, campaigns: shown, trend, leads })
  useEffect(() => {
    onHeader?.({ title: `Meta Ads · ${rangeLabel(range)}`, syncedAgo, syncing, ready: !loading, build: () => buildRef.current() })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range.since, range.until, syncedAgo, syncing, loading])

  return (
    <div className="space-y-5">
      {!onHeader && (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h3 className="text-base font-semibold text-gray-900">Meta Ads · {rangeLabel(range)}</h3>
            <p className="mt-0.5 flex items-center gap-1.5 text-xs text-gray-400">
              {syncing ? (
                <>
                  <RefreshCw className="h-3 w-3 animate-spin" /> Trayendo datos de Meta…
                </>
              ) : (
                <>Última sincronización con Meta: {syncedAgo || 'nunca'}</>
              )}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <MarkdownContextButton
              disabled={loading}
              filename={`meta-ads_${range.since}_${range.until}.md`}
              title="Contexto de Meta Ads en Markdown"
              build={() => buildRef.current()}
            />
            <TutorialButton title="Cómo funciona Meta Ads" intro="Seis pasos para entender esta pantalla." steps={META_TUTORIAL} />
          </div>
        </div>
      )}

      {(syncError || lastSync?.error || (access && !access.ready)) && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <div className="space-y-0.5">
            {syncError && <p className="font-medium">{syncError}</p>}
            {!syncError && lastSync?.error && <p>La última sincronización dio un error: {lastSync.error}</p>}
            {access && !access.ready && (
              <p>
                Faltan credenciales de Meta en el servidor{access.missing.length ? `: ${access.missing.join(', ')}` : ''}. Sin ellas no llegan datos nuevos.
              </p>
            )}
          </div>
        </div>
      )}

      <MetaAdsTrendChart points={trend} totals={totals} currency={currency} loading={loading} />

      <div>
        <div className="mb-3 flex items-end justify-between">
          <div>
            <h2 className="text-sm font-semibold text-gray-900">Campañas</h2>
            <p className="mt-0.5 text-xs text-gray-400">
              Pulsa una campaña para ver su evolución y leads.
              {hidden > 0 && ` ${hidden} sin actividad en estas fechas no se muestran.`}
            </p>
          </div>
        </div>

        {loading ? (
          <Card className="border-gray-200/80">
            <CardContent className="flex justify-center py-12 text-sm text-gray-500">
              <RefreshCw className="mr-2 h-4 w-4 animate-spin" />
              Cargando campañas…
            </CardContent>
          </Card>
        ) : !shown.length ? (
          <Card className="border-gray-200/80">
            <CardContent className="py-10 text-center text-sm text-gray-500">
              Ninguna campaña con actividad en estas fechas. Prueba con otro rango o pulsa actualizar para traer los datos de Meta.
            </CardContent>
          </Card>
        ) : (
          <Card className="overflow-hidden border-gray-200/80 shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-gray-100 bg-gray-50/80 text-left text-xs font-medium uppercase tracking-wide text-gray-500">
                    <th className="p-3">Campaña</th>
                    <th className="p-3">Estado</th>
                    <th className="p-3 text-right">Presupuesto</th>
                    <th className="p-3 text-right">Gasto</th>
                    <th className="p-3 text-right">Impresiones</th>
                    <th className="p-3 text-right">Clics</th>
                    <th className="p-3 text-right">Visitas</th>
                    <th className="p-3 text-right">Leads Meta</th>
                    <th className="p-3 text-right">Leads CRM</th>
                    <th className="p-3 text-right">CPC</th>
                    <th className="p-3 text-right">Coste/lead</th>
                    <th className="p-3" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  {shown.map((row) => {
                    const budget =
                      row.daily_budget != null
                        ? `${formatMoney(row.daily_budget, row.currency)}/día`
                        : row.lifetime_budget != null
                          ? `${formatMoney(row.lifetime_budget, row.currency)} total`
                          : null
                    const href = `/marketing/meta/${encodeURIComponent(row.id)}?${detailQs}`
                    return (
                      <tr key={row.id} className="cursor-pointer hover:bg-gray-50/80" onClick={() => router.push(href)}>
                        <td className="min-w-[200px] p-3">
                          <Link href={href} className="font-medium text-gray-900 hover:underline" onClick={(e) => e.stopPropagation()}>
                            {row.name}
                          </Link>
                          {(row.start_time || row.stop_time) && (
                            <p className="mt-0.5 text-[10px] text-gray-400">
                              {row.start_time ? fmtDay(row.start_time.slice(0, 10)) : '—'}
                              {' → '}
                              {row.stop_time ? fmtDay(row.stop_time.slice(0, 10)) : 'activa'}
                            </p>
                          )}
                        </td>
                        <td className="whitespace-nowrap p-3">
                          {row.status ? (
                            <Badge variant="outline" className={cn('text-[10px]', statusClass[row.status] || 'bg-gray-50 text-gray-700')}>
                              {statusLabel[row.status] || row.status}
                            </Badge>
                          ) : (
                            <Cell value={null} />
                          )}
                        </td>
                        <td className="whitespace-nowrap p-3 text-right text-xs">
                          <Cell value={budget} />
                        </td>
                        <td className="whitespace-nowrap p-3 text-right text-xs">
                          <Cell value={formatMoney(row.spend, row.currency)} />
                        </td>
                        <td className="p-3 text-right text-xs">
                          <Cell value={formatInt(row.impressions)} />
                        </td>
                        <td className="p-3 text-right text-xs">
                          <Cell value={formatInt(row.link_clicks)} />
                        </td>
                        <td className="p-3 text-right text-xs">
                          <Cell value={formatInt(row.landing_page_views)} />
                        </td>
                        <td className="p-3 text-right text-xs">
                          <Cell value={formatInt(row.leads_meta)} />
                        </td>
                        <td className="p-3 text-right text-xs font-medium">{formatInt(row.crm_leads)}</td>
                        <td className="whitespace-nowrap p-3 text-right text-xs">
                          <Cell value={formatMoney(row.cpc, row.currency)} />
                        </td>
                        <td className="whitespace-nowrap p-3 text-right text-xs">
                          <Cell value={formatMoney(row.cost_per_lead, row.currency)} />
                        </td>
                        <td className="p-3 text-gray-400">
                          <Link href={href} onClick={(e) => e.stopPropagation()} className="inline-flex">
                            <ArrowRight className="h-4 w-4" />
                          </Link>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        )}
      </div>

      <div>
        <h2 className="mb-3 text-sm font-semibold text-gray-900">Leads de Meta en estas fechas</h2>
        <MetaAdsLeadsTable rows={leads} loading={loading} />
      </div>
    </div>
  )
}
