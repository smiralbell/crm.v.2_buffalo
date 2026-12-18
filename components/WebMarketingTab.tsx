'use client'

import Link from 'next/link'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowDown, ArrowRight, ArrowUp, ArrowUpRight, ExternalLink, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import WebDashboardAlerts from '@/components/marketing/WebDashboardAlerts'
import TrendChart from '@/components/marketing/TrendChart'
import { rangeLabel, periodOfRange, type DateRange } from '@/lib/marketing/date-range'
import { WEB_TREND_METRICS, buildWebTrend, deriveWeb, type WebTrendPoint } from '@/lib/marketing/web-trend'
import type { SearchConsoleData } from '@/lib/marketing/search-console.types'
import type { WebRangeData } from '@/lib/marketing/web-range'
import type { WebDashboardMetrics } from '@/lib/marketing/web-dashboard.types'
import { cn } from '@/lib/utils'

export type WebTabData = { gsc: SearchConsoleData; web: WebRangeData }

const int = (n: number | null | undefined) => (n == null ? '—' : n.toLocaleString('es-ES', { maximumFractionDigits: 0 }))
const dec = (n: number | null | undefined) => (n == null ? '—' : n.toLocaleString('es-ES', { maximumFractionDigits: 1 }))
const pctDelta = (a: number | null | undefined, b: number | null | undefined) => (a == null || b == null || b === 0 ? null : Math.round(((a - b) / b) * 100))
const shortPath = (url: string) => {
  try {
    const u = new URL(url)
    return `${u.hostname.replace(/^www\./, '')}${u.pathname === '/' ? '' : u.pathname}`
  } catch {
    return url
  }
}
const EXTRA_SUM = ['_pos_w']

/** Tarjeta de cifra: enlace a otra pantalla (formularios, agendas) o botón que abre un detalle. */
function Kpi({
  label,
  value,
  sub,
  subClass,
  href,
  onClick,
  cta,
}: {
  label: string
  value: string
  sub: string
  subClass?: string
  href?: string
  onClick?: () => void
  cta: string
}) {
  const inner = (
    <>
      <p className="flex items-center justify-between text-[11px] font-medium uppercase tracking-wide text-gray-500">
        {label}
        {href ? (
          <ArrowUpRight className="h-3.5 w-3.5 text-gray-300 group-hover:text-gray-600" />
        ) : (
          <ArrowRight className="h-3.5 w-3.5 text-gray-300 transition-transform group-hover:translate-x-0.5 group-hover:text-gray-600" />
        )}
      </p>
      <p className="mt-1.5 text-2xl font-semibold tabular-nums text-gray-900">{value}</p>
      <p className={cn('mt-1 text-xs text-gray-500', subClass)}>{sub}</p>
      <p className="mt-1 text-[11px] text-gray-400 group-hover:text-gray-600">{cta}</p>
    </>
  )
  const cls = 'group block rounded-2xl border border-gray-200/80 bg-white px-4 py-4 text-left shadow-sm transition-all hover:border-gray-300 hover:shadow-md'
  return href ? (
    <Link href={href} className={cls}>
      {inner}
    </Link>
  ) : (
    <button type="button" onClick={onClick} className={cls}>
      {inner}
    </button>
  )
}

type Row = { key: string; clicks: number; impressions: number; ctr: number | null; position: number | null }
type SortKey = 'clicks' | 'impressions' | 'ctr' | 'position'

/** Tabla de búsquedas o páginas, ordenable. */
function GscTable({ rows, kind, limit }: { rows: Row[]; kind: 'query' | 'page'; limit?: number }) {
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: 'clicks', desc: true })
  const sorted = useMemo(() => {
    const s = rows.slice().sort((a, b) => {
      const va = a[sort.key] ?? (sort.key === 'position' ? 999 : -1)
      const vb = b[sort.key] ?? (sort.key === 'position' ? 999 : -1)
      return va - vb
    })
    return (sort.desc ? s.reverse() : s).slice(0, limit ?? s.length)
  }, [rows, sort, limit])
  const Th = ({ k, children }: { k: SortKey; children: React.ReactNode }) => (
    <th className="px-2 py-2 text-right font-medium">
      <button type="button" className="inline-flex items-center gap-1 hover:text-gray-700" onClick={() => setSort((c) => ({ key: k, desc: c.key === k ? !c.desc : k !== 'position' }))}>
        {children}
        {sort.key === k && (sort.desc ? <ArrowDown className="h-3 w-3" /> : <ArrowUp className="h-3 w-3" />)}
      </button>
    </th>
  )
  if (!rows.length) return <p className="py-6 text-center text-sm text-gray-400">Sin datos de Google en estas fechas.</p>
  return (
    <div className="overflow-x-auto">
    <table className="w-full min-w-[460px] text-sm">
      <thead className="sticky top-0 bg-white">
        <tr className="text-left text-[11px] uppercase tracking-wide text-gray-400">
          <th className="px-2 py-2 font-medium">{kind === 'query' ? 'Búsqueda' : 'Página'}</th>
          <Th k="clicks">Clics</Th>
          <Th k="impressions">Impr.</Th>
          <Th k="ctr">CTR</Th>
          <Th k="position">Posición</Th>
        </tr>
      </thead>
      <tbody>
        {sorted.map((r) => (
          <tr key={r.key} className="border-t border-gray-50">
            <td className="max-w-[260px] px-2 py-1.5">
              {kind === 'page' ? (
                <a href={r.key} target="_blank" rel="noreferrer" className="flex items-center gap-1 truncate text-gray-900 hover:underline" title={r.key}>
                  <span className="truncate">{shortPath(r.key)}</span>
                  <ExternalLink className="h-3 w-3 shrink-0 text-gray-300" />
                </a>
              ) : (
                <span className="block truncate text-gray-900" title={r.key}>
                  {r.key}
                </span>
              )}
            </td>
            <td className="px-2 py-1.5 text-right font-semibold tabular-nums">{int(r.clicks)}</td>
            <td className="px-2 py-1.5 text-right tabular-nums text-gray-600">{int(r.impressions)}</td>
            <td className="px-2 py-1.5 text-right tabular-nums text-gray-600">{r.ctr == null ? '—' : `${dec(r.ctr)} %`}</td>
            <td className={cn('px-2 py-1.5 text-right tabular-nums', r.position != null && r.position <= 10 ? 'text-emerald-700' : 'text-gray-600')}>{dec(r.position)}</td>
          </tr>
        ))}
      </tbody>
    </table>
    </div>
  )
}

function FunnelBar({ label, count, max, color, note }: { label: string; count: number; max: number; color: string; note?: string }) {
  const w = max > 0 ? Math.max(2, (count / max) * 100) : 0
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-xs">
        <span className="text-gray-600">{label}</span>
        <span className="font-semibold tabular-nums text-gray-800">
          {int(count)} {note && <span className="font-normal text-gray-400">{note}</span>}
        </span>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-gray-100">
        <div className="h-full rounded-full" style={{ width: `${w}%`, backgroundColor: color }} />
      </div>
    </div>
  )
}

/**
 * Marketing → Orgánico → Web: Google (Search Console), formularios y agendas de la web, por fechas y por web
 * (toda, buffaloia.com, Academy o Creative).
 */
export default function WebMarketingTab({
  range,
  site,
  reloadToken = 0,
  onData,
}: {
  range: DateRange
  site: string
  reloadToken?: number
  onData?: (d: WebTabData | null) => void
}) {
  const [data, setData] = useState<WebTabData | null>(null)
  const [alerts, setAlerts] = useState<WebDashboardMetrics['alerts']>([])
  const [error, setError] = useState<string | null>(null)
  const [detail, setDetail] = useState<'query' | 'page' | null>(null)
  const period = periodOfRange(range)

  const load = useCallback(
    async (force = false) => {
      setError(null)
      try {
        const qs = new URLSearchParams({ since: range.since, until: range.until, site })
        if (force) qs.set('force', '1')
        const res = await fetch(`/api/marketing/web-search?${qs}`)
        const json = await res.json().catch(() => ({}))
        if (!res.ok) throw new Error(json.error || 'No se pudieron cargar las métricas web')
        setData(json)
        onData?.(json)
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Error')
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [range.since, range.until, site]
  )
  useEffect(() => {
    setData(null)
    onData?.(null)
    void load(reloadToken > 0)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load, reloadToken])

  // Alertas de seguimiento (formularios sin contestar, reservas de hoy…): las del mes en que acaban las fechas
  useEffect(() => {
    fetch(`/api/marketing/web-dashboard?period=${encodeURIComponent(period)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j: WebDashboardMetrics | null) => setAlerts(j?.alerts ?? []))
      .catch(() => setAlerts([]))
  }, [period, reloadToken])

  const trend = useMemo(() => (data ? buildWebTrend(data.gsc, data.web, data.gsc.range) : []), [data])
  const g = data?.gsc
  const w = data?.web
  const leads = w ? w.forms + (w.cal_counts_for_site ? w.cal : 0) : 0
  const totals = useMemo((): Record<string, number | null> => {
    if (!data) return {}
    return {
      clicks: g?.totals?.clicks ?? null,
      impressions: g?.totals?.impressions ?? null,
      ctr: g?.totals?.ctr ?? null,
      position: g?.totals?.position ?? null,
      form: w?.forms ?? null,
      cal: w?.cal_counts_for_site ? w.cal : null,
      leads,
      conversion: g?.totals?.clicks ? Math.round((leads / g.totals.clicks) * 1000) / 10 : null,
    }
  }, [data, g, w, leads])
  const derive = useCallback((p: WebTrendPoint) => deriveWeb(p), [])
  const connectHref = '/api/integrations/google/connect?for=search-console'
  const clickDelta = pctDelta(g?.totals?.clicks, g?.prev?.clicks)
  const posPrev = g?.prev?.position
  const posNow = g?.totals?.position
  const queries: Row[] = (g?.queries ?? []).map((q) => ({ key: q.query, clicks: q.clicks, impressions: q.impressions, ctr: q.ctr, position: q.position }))
  const pages: Row[] = (g?.pages ?? []).map((p) => ({ key: p.page, clicks: p.clicks, impressions: p.impressions, ctr: p.ctr, position: p.position }))

  if (error)
    return (
      <div className="space-y-3">
        <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>
        <Button variant="outline" size="sm" className="rounded-xl" onClick={() => void load(true)}>
          Reintentar
        </Button>
      </div>
    )

  if (!data || !g || !w)
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-[124px] animate-pulse rounded-2xl bg-gray-100" />
          ))}
        </div>
        <div className="h-96 animate-pulse rounded-2xl bg-gray-100" />
      </div>
    )

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Kpi
          label="Formulario rellenado"
          value={w.form_available ? int(w.forms) : '—'}
          sub={!w.form_available ? 'Webhook de formularios pendiente' : w.forms_pending > 0 ? `${w.forms_pending} pendientes de contestar` : 'Todos gestionados'}
          subClass={w.forms_pending > 0 ? 'text-amber-700' : undefined}
          href={`/marketing/web/formularios?period=${encodeURIComponent(period)}`}
          cta="Abrir formularios →"
        />
        <Kpi
          label="Agendaron en el calendario"
          value={!w.cal_available ? '—' : w.cal_counts_for_site ? int(w.cal) : '—'}
          sub={!w.cal_available ? 'Webhook de Cal.com pendiente' : !w.cal_counts_for_site ? 'Cal.com no dice de qué web vienen' : w.cal_upcoming > 0 ? `${w.cal_upcoming} próximas` : 'Cal.com web'}
          href={`/marketing/web/calendario?period=${encodeURIComponent(period)}`}
          cta="Abrir agendas →"
        />
        <Kpi
          label="Clics desde Google"
          value={g.totals ? int(g.totals.clicks) : '—'}
          sub={!g.connected ? 'Search Console sin conectar' : g.totals ? `${clickDelta == null ? '' : `${clickDelta > 0 ? '+' : ''}${clickDelta} % vs anterior · `}${int(g.totals.impressions)} impresiones` : 'sin datos'}
          subClass={clickDelta == null ? undefined : clickDelta >= 0 ? 'text-emerald-600' : 'text-red-600'}
          onClick={() => setDetail('query')}
          cta="Ver búsquedas →"
        />
        <Kpi
          label="Posición media en Google"
          value={posNow != null ? dec(posNow) : '—'}
          sub={
            !g.connected
              ? 'Search Console sin conectar'
              : posNow != null && posPrev != null
                ? `${posNow <= posPrev ? 'mejor' : 'peor'} que antes (${dec(posPrev)}) · CTR ${dec(g.totals?.ctr)} %`
                : `CTR ${dec(g.totals?.ctr)} %`
          }
          subClass={posNow != null && posPrev != null ? (posNow <= posPrev ? 'text-emerald-600' : 'text-red-600') : undefined}
          onClick={() => setDetail('page')}
          cta="Ver páginas →"
        />
      </div>

      {(!g.connected || g.no_property || g.error) && (
        <div className="flex flex-col gap-3 rounded-2xl border border-dashed border-gray-300 bg-white px-5 py-4 text-sm text-gray-600 md:flex-row md:items-center md:justify-between">
          <div className="flex items-start gap-3">
            <Search className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" />
            <div>
              {!g.connected ? (
                <>
                  <p className="font-medium text-gray-900">Conecta Google Search Console</p>
                  <p className="mt-0.5">
                    Entra con la cuenta de Google que ve la web en Search Console y acepta «ver datos de Search Console». Antes, en Google Cloud (el mismo proyecto
                    del CRM), activa la «Google Search Console API».
                  </p>
                </>
              ) : g.no_property ? (
                <>
                  <p className="font-medium text-gray-900">La cuenta {g.google_email} no tiene esta web en Search Console</p>
                  <p className="mt-0.5">
                    Ve: {g.properties.length ? g.properties.join(', ') : 'ninguna propiedad'}. Añade la cuenta como usuario de la propiedad en Search Console o conecta otra
                    cuenta.
                  </p>
                </>
              ) : (
                <>
                  <p className="font-medium text-gray-900">Search Console ha dado un error</p>
                  <p className="mt-0.5 break-all">{g.error}</p>
                </>
              )}
            </div>
          </div>
          <Button asChild size="sm" className="h-9 shrink-0 rounded-xl">
            <a href={connectHref}>{g.connected ? 'Volver a conectar' : 'Conectar Search Console'}</a>
          </Button>
        </div>
      )}

      <TrendChart
        metrics={WEB_TREND_METRICS}
        points={trend}
        totals={totals}
        defaultSelected={g.connected ? ['clicks', 'impressions'] : ['form', 'cal']}
        derive={derive}
        extraSum={EXTRA_SUM}
        note={
          g.connected
            ? `Google: Search Console de ${g.google_email ?? 'la cuenta conectada'} (va 2-3 días por detrás${g.last_date ? `; último día con datos: ${g.last_date}` : ''}). Formularios y agendas: al momento.`
            : 'Formularios y agendas: al momento. Conecta Search Console para ver clics, impresiones y posición.'
        }
      />

      <div className="grid gap-5 lg:grid-cols-2">
        {(['query', 'page'] as const).map((kind) => {
          const rows = kind === 'query' ? queries : pages
          return (
            <Card key={kind} className="shadow-sm">
              <CardHeader className="flex-row items-start justify-between gap-2 space-y-0 pb-2">
                <div>
                  <CardTitle className="text-sm font-semibold text-gray-800">{kind === 'query' ? 'Qué buscan en Google' : 'Páginas que más atraen'}</CardTitle>
                  <p className="mt-1 text-xs text-gray-400">
                    {kind === 'query' ? 'Las búsquedas con las que os encuentran. En verde, las que ya están en la primera página.' : 'Qué páginas traen más visitas desde Google.'}
                  </p>
                </div>
                {rows.length > 10 && (
                  <button type="button" onClick={() => setDetail(kind)} className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-gray-500 hover:text-gray-900">
                    Ver las {rows.length} <ArrowRight className="h-3 w-3" />
                  </button>
                )}
              </CardHeader>
              <CardContent>{g.connected ? <GscTable rows={rows} kind={kind} limit={10} /> : <p className="py-6 text-center text-sm text-gray-400">Conecta Search Console para verlo.</p>}</CardContent>
            </Card>
          )
        })}
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="shadow-sm">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold text-gray-800">Embudo web</CardTitle>
            <p className="text-xs text-gray-400">De salir en Google a dejar los datos · {rangeLabel(g.range)}</p>
          </CardHeader>
          <CardContent className="space-y-3.5">
            <FunnelBar label="Impresiones en Google" count={g.totals?.impressions ?? 0} max={g.totals?.impressions || 1} color="#7c3aed" />
            <FunnelBar
              label="Clics a la web"
              count={g.totals?.clicks ?? 0}
              max={g.totals?.impressions || 1}
              color="#2563eb"
              note={g.totals?.ctr != null ? `(${dec(g.totals.ctr)} % de las impresiones)` : undefined}
            />
            <FunnelBar label="Formularios" count={w.forms} max={Math.max(1, g.totals?.clicks ?? 0, leads)} color="#0f766e" />
            {w.cal_counts_for_site && <FunnelBar label="Agendas" count={w.cal} max={Math.max(1, g.totals?.clicks ?? 0, leads)} color="#111827" />}
            <p className="border-t border-gray-100 pt-2 text-xs text-gray-500">
              {g.totals?.clicks ? (
                <>
                  De cada 100 clics de Google, <span className="font-semibold text-gray-800">{dec((leads / g.totals.clicks) * 100)}</span> acaban en formulario o agenda.
                </>
              ) : (
                'Cuando haya clics de Google se verá qué parte acaba en contacto.'
              )}
            </p>
            {w.forms_by_site.length > 1 && (
              <div className="rounded-xl bg-gray-50 px-3 py-2.5">
                <p className="mb-1 text-[11px] font-medium uppercase tracking-wide text-gray-400">Formularios por web (todas)</p>
                {w.forms_by_site.map((s) => (
                  <p key={s.site} className="flex justify-between text-xs text-gray-600">
                    <span>{s.site}</span>
                    <span className="font-semibold tabular-nums text-gray-800">{s.n}</span>
                  </p>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="shadow-sm">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold text-gray-800">Alertas</CardTitle>
            <p className="text-xs text-gray-400">Leads nuevos, pendientes y seguimiento</p>
          </CardHeader>
          <CardContent>
            <WebDashboardAlerts alerts={alerts} />
          </CardContent>
        </Card>
      </div>

      <Dialog open={!!detail} onOpenChange={(o) => !o && setDetail(null)}>
        <DialogContent className="max-w-4xl rounded-2xl">
          <DialogHeader>
            <DialogTitle>{detail === 'page' ? 'Páginas en Google' : 'Búsquedas en Google'}</DialogTitle>
            <DialogDescription>
              {rangeLabel(g.range)} · {int(g.totals?.clicks)} clics · {int(g.totals?.impressions)} impresiones · posición media {dec(g.totals?.position)}. Pulsa una columna para ordenar.
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-[60dvh] overflow-auto">
            {g.connected ? (
              <GscTable key={detail ?? 'x'} rows={detail === 'page' ? pages : queries} kind={detail ?? 'query'} />
            ) : (
              <div className="space-y-3 py-6 text-center text-sm text-gray-500">
                <p>Search Console no está conectado.</p>
                <Button asChild size="sm" className="rounded-xl">
                  <a href={connectHref}>Conectar Search Console</a>
                </Button>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
