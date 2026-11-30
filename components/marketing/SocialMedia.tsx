import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { ArrowDown, ArrowRight, ArrowUp, CalendarPlus, ExternalLink, Image as ImageIcon, PencilLine, Play } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'
import { interactions, networkLabel, type InsightRow, type Network, type PlanRow, type SocialData, type SocialPostRow } from '@/lib/marketing/social.types'
import { CHANNEL_COLORS, type ChannelKey } from '@/lib/leads/analytics.types'
import { rangeLabel, type DateRange } from '@/lib/marketing/date-range'
import { SOCIAL_TREND_METRICS, buildSocialTrend } from '@/lib/marketing/social-trend'
import { ErrorBox, Lbl, call, field, json, shortDay } from '@/components/marketing/shared'
import { AttributionDialog, ChannelChip } from '@/components/marketing/LeadAttribution'
import InstagramConnect from '@/components/marketing/InstagramConnect'
import TrendChart from '@/components/marketing/TrendChart'

const int = (n: number | null | undefined) => (n == null ? '—' : n.toLocaleString('es-ES'))
const pc = (n: number | null | undefined) => (n == null ? '—' : `${n.toLocaleString('es-ES', { maximumFractionDigits: 1 })} %`)
const TONE = { good: 'bg-emerald-50 text-emerald-800', warn: 'bg-amber-50 text-amber-800', bad: 'bg-red-50 text-red-700', neutral: 'bg-gray-100 text-gray-600' }
const retTone = (v: number | null) => (v == null ? 'neutral' : v >= 50 ? 'good' : v >= 35 ? 'warn' : 'bad')
const SIT: Record<PlanRow['situacion'], [string, string]> = {
  publicado: ['Publicado', TONE.good],
  programado: ['Programado', 'bg-blue-50 text-blue-800'],
  atrasado: ['Atrasado', TONE.bad],
  pendiente: ['Pendiente', TONE.neutral],
}
const FORMAT_LABEL: Record<string, string> = { reel: 'Reel', carrusel: 'Carrusel', post: 'Post', historia: 'Historia', short: 'Short', video: 'Vídeo' }
const engagement = (p: SocialPostRow) => {
  const base = p.alcance ?? p.vistas
  return base > 0 ? Math.round((interactions(p) / base) * 1000) / 10 : null
}
const titleOf = (p: SocialPostRow) => p.titulo_plan || (p.texto || '').split('\n')[0] || 'Sin texto'

const Pill = ({ cls, children }: { cls: string; children: React.ReactNode }) => (
  <span className={cn('inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium tabular-nums', cls)}>{children}</span>
)

function Thumb({ p, size = 'md' }: { p: SocialPostRow; size?: 'sm' | 'md' }) {
  return (
    <div className={cn('flex shrink-0 items-center justify-center overflow-hidden rounded-lg bg-gray-100 text-gray-400', size === 'sm' ? 'h-10 w-8' : 'h-14 w-11')}>
      {p.miniatura ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={p.miniatura} alt="" className="h-full w-full object-cover" referrerPolicy="no-referrer" />
      ) : p.formato === 'carrusel' || p.formato === 'post' ? (
        <ImageIcon className="h-4 w-4" />
      ) : (
        <Play className="h-4 w-4" />
      )}
    </div>
  )
}

/** Tarjeta de cifra que se puede pulsar para ver el detalle. */
function Kpi({ label, value, sub, subClass, onClick }: { label: string; value: string; sub: string; subClass?: string; onClick?: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      className="group rounded-2xl border border-gray-200/80 bg-white px-4 py-4 text-left shadow-sm transition-all enabled:hover:border-gray-300 enabled:hover:shadow-md"
    >
      <p className="flex items-center justify-between text-[11px] font-medium uppercase tracking-wide text-gray-500">
        {label}
        {onClick && <ArrowRight className="h-3.5 w-3.5 text-gray-300 transition-transform group-hover:translate-x-0.5 group-hover:text-gray-600" />}
      </p>
      <p className="mt-1.5 text-2xl font-semibold tabular-nums text-gray-900">{value}</p>
      <p className={cn('mt-1 text-xs text-gray-500', subClass)}>{sub}</p>
    </button>
  )
}

function Insights({ title, rows, extra }: { title: string; rows: InsightRow[]; extra?: (r: InsightRow) => string | null }) {
  if (!rows.length) return null
  return (
    <div>
      <p className="mb-1.5 text-xs font-medium uppercase tracking-wide text-gray-400">{title}</p>
      {rows.map((r) => (
        <div key={r.label} className="flex items-center justify-between gap-2 py-1 text-sm">
          <span className="min-w-0 truncate text-gray-700">
            {r.label} <span className="text-xs text-gray-400">· {r.piezas} {r.piezas === 1 ? 'pieza' : 'piezas'}</span>
          </span>
          <span className="flex shrink-0 items-center gap-1.5">
            {extra?.(r) && <span className="text-xs text-gray-500">{extra(r)}</span>}
            <span className="text-xs tabular-nums text-gray-400">{int(r.vistas_media)} de media</span>
            <Pill cls={r.ratio != null && r.ratio >= 1.2 ? TONE.good : r.ratio != null && r.ratio < 0.8 ? TONE.warn : TONE.neutral}>
              {r.ratio == null ? '—' : `${r.ratio.toLocaleString('es-ES')}x`}
            </Pill>
          </span>
        </div>
      ))}
    </div>
  )
}

type SortKey = 'published_at' | 'vistas' | 'alcance' | 'me_gusta' | 'comentarios' | 'compartidos' | 'guardados' | 'engagement'
const sortValue = (p: SocialPostRow, k: SortKey): number | string => (k === 'published_at' ? p.published_at : k === 'engagement' ? engagement(p) ?? -1 : ((p[k] as number | null) ?? -1))

/** Tabla de todas las piezas, ordenable por cualquier columna. */
function PostsTable({ posts, initialSort, showNetwork }: { posts: SocialPostRow[]; initialSort: SortKey; showNetwork: boolean }) {
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: initialSort, desc: true })
  const rows = useMemo(() => {
    const s = posts.slice().sort((a, b) => {
      const va = sortValue(a, sort.key)
      const vb = sortValue(b, sort.key)
      return va < vb ? -1 : va > vb ? 1 : 0
    })
    return sort.desc ? s.reverse() : s
  }, [posts, sort])
  const Th = ({ k, children, right = true }: { k: SortKey; children: React.ReactNode; right?: boolean }) => (
    <th className={cn('px-2 py-2 font-medium', right && 'text-right')}>
      <button type="button" className="inline-flex items-center gap-1 hover:text-gray-700" onClick={() => setSort((c) => ({ key: k, desc: c.key === k ? !c.desc : true }))}>
        {children}
        {sort.key === k && (sort.desc ? <ArrowDown className="h-3 w-3" /> : <ArrowUp className="h-3 w-3" />)}
      </button>
    </th>
  )
  if (!posts.length) return <p className="py-8 text-center text-sm text-gray-400">Sin publicaciones en estas fechas.</p>
  return (
    <div className="max-h-[60vh] overflow-auto">
      <table className="w-full min-w-[760px] text-sm">
        <thead className="sticky top-0 bg-white">
          <tr className="text-left text-[11px] uppercase tracking-wide text-gray-400">
            <th className="px-2 py-2 font-medium">Pieza</th>
            <Th k="published_at" right={false}>
              Fecha
            </Th>
            <Th k="vistas">Vistas</Th>
            <Th k="alcance">Alcance</Th>
            <Th k="me_gusta">Me gusta</Th>
            <Th k="comentarios">Coment.</Th>
            <Th k="compartidos">Compart.</Th>
            <Th k="guardados">Guard.</Th>
            <Th k="engagement">Interacción</Th>
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map((p) => (
            <tr key={`${p.network}-${p.external_id}`} className="border-t border-gray-50">
              <td className="px-2 py-2">
                <div className="flex max-w-[280px] items-center gap-2.5">
                  <Thumb p={p} size="sm" />
                  <div className="min-w-0">
                    <p className="truncate font-medium text-gray-900">{titleOf(p)}</p>
                    <p className="text-xs text-gray-400">
                      {showNetwork ? `${networkLabel(p.network)} · ` : ''}
                      {FORMAT_LABEL[p.formato] ?? p.formato}
                      {p.pilar ? ` · ${p.pilar}` : ''}
                      {p.tiempo_medio_s != null ? ` · ${Math.round(p.tiempo_medio_s)} s vistos` : ''}
                    </p>
                  </div>
                </div>
              </td>
              <td className="whitespace-nowrap px-2 py-2 tabular-nums text-gray-500">{shortDay(p.published_at)}</td>
              <td className="px-2 py-2 text-right font-semibold tabular-nums">{int(p.vistas)}</td>
              <td className="px-2 py-2 text-right tabular-nums">{int(p.alcance)}</td>
              <td className="px-2 py-2 text-right tabular-nums">{int(p.me_gusta)}</td>
              <td className="px-2 py-2 text-right tabular-nums">{int(p.comentarios)}</td>
              <td className="px-2 py-2 text-right tabular-nums">{int(p.compartidos)}</td>
              <td className="px-2 py-2 text-right tabular-nums">{int(p.guardados)}</td>
              <td className="px-2 py-2 text-right tabular-nums">{pc(engagement(p))}</td>
              <td className="px-2 py-2 text-right">
                {p.url && (
                  <a href={p.url} target="_blank" rel="noreferrer" className="text-gray-300 hover:text-gray-700" aria-label="Abrir publicación">
                    <ExternalLink className="h-4 w-4" />
                  </a>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

const TOP_SORTS: { id: SortKey; label: string; unit: string }[] = [
  { id: 'vistas', label: 'Vistas', unit: 'vistas' },
  { id: 'engagement', label: 'Interacción', unit: 'interacción' },
  { id: 'guardados', label: 'Guardados', unit: 'guardados' },
  { id: 'compartidos', label: 'Compartidos', unit: 'compartidos' },
]

type Detail = 'leads' | 'piezas' | 'vistas' | 'seguidores' | null

/**
 * Redes sociales: Instagram (API oficial de Meta), YouTube Shorts y TikTok (Zernio) y LinkedIn (a mano).
 * Con `network` la pantalla es de esa red; con null es el total de todas (y los leads de todo lo orgánico).
 */
export default function SocialMedia({
  range,
  network,
  reloadToken = 0,
  onData,
}: {
  range: DateRange
  network: Network | null
  reloadToken?: number
  onData?: (d: SocialData | null) => void
}) {
  const red = network
  const [data, setData] = useState<SocialData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [detail, setDetail] = useState<Detail>(null)
  const [topSort, setTopSort] = useState<SortKey>('vistas')
  const [editingLead, setEditingLead] = useState<number | null>(null)
  const [manual, setManual] = useState<PlanRow | null>(null)
  const [mf, setMf] = useState({ url: '', vistas: '', me_gusta: '', comentarios: '', compartidos: '', guardados: '' })

  const load = useCallback(() => {
    setError(null)
    const q = new URLSearchParams({ since: range.since, until: range.until })
    if (red) q.set('red', red)
    return call<SocialData>(`/api/marketing/social?${q}`)
      .then((d) => {
        setData(d)
        onData?.(d)
      })
      .catch((e) => setError(e.message))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range.since, range.until, red])
  useEffect(() => {
    setData(null)
    onData?.(null)
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load, reloadToken])

  const saveManual = async () => {
    if (!manual) return
    const n = (v: string) => (v === '' ? 0 : Number(v))
    try {
      await call(
        '/api/marketing/social',
        json('POST', {
          plan_item_id: manual.id,
          network: manual.canal,
          formato: manual.canal === 'linkedin' ? 'post' : manual.formato.toLowerCase().startsWith('carrusel') ? 'carrusel' : 'reel',
          published_at: `${manual.fecha}T09:00:00Z`,
          url: mf.url || null,
          vistas: n(mf.vistas),
          me_gusta: n(mf.me_gusta),
          comentarios: n(mf.comentarios),
          compartidos: n(mf.compartidos),
          guardados: mf.guardados === '' ? null : Number(mf.guardados),
        })
      )
      setManual(null)
      void load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error')
    }
  }

  const k = data?.kpis
  const vd = k ? k.vistas - k.vistas_prev : 0
  const vpct = k && k.vistas_prev > 0 ? Math.round((vd / k.vistas_prev) * 100) : null
  const anyConnected = data ? Object.values(data.connected).some(Boolean) : false
  const trend = useMemo(() => (data ? buildSocialTrend(data.posts, data.accounts, data.range) : []), [data])
  const trendTotals = useMemo((): Record<string, number | null> => {
    if (!data) return {}
    const sum = (key: 'alcance' | 'me_gusta' | 'comentarios' | 'compartidos') => data.posts.reduce((s, p) => s + ((p[key] as number | null) ?? 0), 0)
    return {
      vistas: data.kpis.vistas,
      alcance: data.kpis.alcance,
      interacciones: data.kpis.interacciones,
      me_gusta: sum('me_gusta'),
      comentarios: sum('comentarios'),
      compartidos: sum('compartidos'),
      guardados: data.kpis.guardados,
      seguidores_nuevos: data.kpis.seguidores_nuevos,
    }
  }, [data])
  const top = useMemo(() => {
    if (!data) return []
    return data.posts
      .slice()
      .sort((a, b) => Number(sortValue(b, topSort)) - Number(sortValue(a, topSort)))
      .slice(0, 6)
  }, [data, topSort])
  const followDays = useMemo(() => {
    if (!data) return []
    const m = new Map<string, { fecha: string; nuevos: number; seguidores: number | null }>()
    for (const a of data.accounts) {
      const cur = m.get(a.fecha) ?? { fecha: a.fecha, nuevos: 0, seguidores: null }
      cur.nuevos += a.seguidores_nuevos ?? 0
      if (a.seguidores != null) cur.seguidores = (cur.seguidores ?? 0) + a.seguidores
      m.set(a.fecha, cur)
    }
    return Array.from(m.values()).sort((a, b) => a.fecha.localeCompare(b.fecha))
  }, [data])
  // Leads de un vistazo: en una red, por semana (desde el lunes); en el total, por canal
  const leadBreakdown = useMemo(() => {
    if (!data || !data.lead_items.length) return [] as { label: string; n: number; reunion: number; color: string }[]
    const m = new Map<string, { label: string; n: number; reunion: number; color: string; sort: string }>()
    for (const l of data.lead_items) {
      let key: string
      let label: string
      let color: string
      if (red) {
        const d = new Date(new Date(l.created_at).toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' }) + 'T12:00:00')
        d.setDate(d.getDate() - ((d.getDay() + 6) % 7))
        key = d.toISOString().slice(0, 10)
        label = `Sem. ${shortDay(key)}`
        color = '#111827'
      } else {
        key = l.channel
        label = l.channel_label
        color = CHANNEL_COLORS[l.channel as ChannelKey] ?? '#111827'
      }
      const cur = m.get(key) ?? { label, n: 0, reunion: 0, color, sort: key }
      cur.n += 1
      if (l.reunion) cur.reunion += 1
      m.set(key, cur)
    }
    const rows = Array.from(m.values())
    return red ? rows.sort((a, b) => a.sort.localeCompare(b.sort)) : rows.sort((a, b) => b.n - a.n)
  }, [data, red])
  const leadMax = Math.max(1, ...leadBreakdown.map((b) => b.n))
  const scope = red ? networkLabel(red) : 'redes'
  const insightCount = data ? data.por_formato.length + data.por_dia.length + data.por_hora.length + data.por_pilar.length + data.por_duracion.length : 0

  return (
    <div className="space-y-5">
      <ErrorBox text={error} />
      {!data && !error && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-[108px] animate-pulse rounded-2xl bg-gray-100" />
            ))}
          </div>
          <div className="h-96 animate-pulse rounded-2xl bg-gray-100" />
        </div>
      )}

      {red === 'instagram' && data && !data.connected.instagram && (
        <div className="rounded-2xl border border-dashed border-gray-300 bg-white px-5 py-4 text-sm text-gray-600">
          <p className="mb-2 font-medium text-gray-900">Instagram todavía no tiene datos</p>
          <InstagramConnect onSynced={() => void load()} />
        </div>
      )}
      {red !== 'instagram' && data && (red ? red !== 'linkedin' && !data.connected[red] : !anyConnected) && (
        <div className="rounded-2xl border border-dashed border-gray-300 bg-white px-5 py-4 text-sm text-gray-600">
          <p className="font-medium text-gray-900">{red ? `${networkLabel(red)} todavía no manda datos` : 'Las redes todavía no mandan datos'}</p>
          <p className="mt-1">
            {red === 'youtube' || red === 'tiktok'
              ? `${networkLabel(red)} llegará desde Zernio cuando esté conectado. Los leads y el calendario ya salen del CRM.`
              : 'Instagram llega de Meta y YouTube Shorts y TikTok desde Zernio. Los leads y el calendario ya salen del CRM, y los resultados de LinkedIn se apuntan a mano en cada pieza.'}
          </p>
        </div>
      )}

      {data && k && (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Kpi
              label={red ? `Leads de ${scope}` : 'Leads orgánicos'}
              value={int(k.leads)}
              sub={`${k.reuniones} en reunión · ver quiénes`}
              subClass={k.reuniones > 0 ? 'text-emerald-600' : undefined}
              onClick={() => setDetail('leads')}
            />
            <Kpi
              label="Piezas publicadas"
              value={int(k.publicadas)}
              sub={k.planificadas ? `${k.plan_publicadas} de ${k.planificadas} del calendario` : 'ver todas con sus números'}
              subClass={k.planificadas && k.plan_publicadas < k.planificadas ? 'text-amber-700' : undefined}
              onClick={() => setDetail('piezas')}
            />
            <Kpi
              label="Visualizaciones"
              value={int(k.vistas)}
              sub={vpct == null ? `interacción ${pc(k.engagement_pct)}` : `${vpct > 0 ? '+' : ''}${vpct} % vs periodo anterior · interacción ${pc(k.engagement_pct)}`}
              subClass={vpct == null ? undefined : vpct >= 0 ? 'text-emerald-600' : 'text-red-600'}
              onClick={() => setDetail('vistas')}
            />
            <Kpi
              label="Seguidores"
              value={k.seguidores != null ? int(k.seguidores) : k.seguidores_nuevos == null ? '—' : `${k.seguidores_nuevos >= 0 ? '+' : ''}${int(k.seguidores_nuevos)}`}
              sub={
                k.seguidores != null
                  ? `${k.seguidores_nuevos == null ? 'sin datos de nuevos' : `${k.seguidores_nuevos >= 0 ? '+' : ''}${int(k.seguidores_nuevos)} nuevos`} · ver por día`
                  : 'nuevos en estas fechas'
              }
              subClass={k.seguidores_nuevos != null && k.seguidores_nuevos > 0 ? 'text-emerald-600' : undefined}
              onClick={() => setDetail('seguidores')}
            />
          </div>

          <TrendChart
            key={red ?? 'todas'}
            metrics={SOCIAL_TREND_METRICS}
            points={trend}
            totals={trendTotals}
            defaultSelected={['vistas', 'interacciones']}
            note="Las cifras de cada pieza se cuentan el día en que se publicó (lo que lleva acumulado hasta hoy). Los seguidores nuevos, el día en que se ganaron."
          />

          {!red && (
            <Card className="shadow-sm">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-semibold text-gray-800">Por red</CardTitle>
                <p className="text-xs text-gray-400">«Se ve» = parte media de cada vídeo que la gente mira</p>
              </CardHeader>
              <CardContent className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-sm">
                  <thead>
                    <tr className="text-left text-[11px] uppercase tracking-wide text-gray-400">
                      <th className="py-2 font-medium">Red</th>
                      <th className="py-2 text-right font-medium">Piezas</th>
                      <th className="py-2 text-right font-medium">Vistas</th>
                      <th className="py-2 text-right font-medium">Interacciones</th>
                      <th className="py-2 text-right font-medium">Se ve</th>
                      <th className="py-2 text-right font-medium">Seguidores</th>
                      <th className="py-2 pr-2 text-right font-medium">Leads</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.redes.map((r) => (
                      <tr key={r.network} className="border-t border-gray-50">
                        <td className="py-2">
                          <span className="font-medium text-gray-900">{r.label}</span>
                          <span className="block text-xs text-gray-400">
                            {r.account ? `${r.network === 'linkedin' ? '' : '@'}${r.account.replace(/^@/, '')} · ` : ''}
                            {r.source}
                            {r.network !== 'linkedin' && !data.connected[r.network] ? ' · sin conectar' : ''}
                          </span>
                        </td>
                        <td className="py-2 text-right tabular-nums">{r.piezas}</td>
                        <td className="py-2 text-right tabular-nums">{int(r.vistas)}</td>
                        <td className="py-2 text-right tabular-nums">{int(r.interacciones)}</td>
                        <td className="py-2 text-right">
                          <Pill cls={TONE[retTone(r.retencion_pct)]}>{pc(r.retencion_pct)}</Pill>
                        </td>
                        <td className="py-2 text-right tabular-nums">
                          {r.seguidores_nuevos == null ? '—' : `${r.seguidores_nuevos >= 0 ? '+' : ''}${r.seguidores_nuevos}`}
                          {r.seguidores != null && <span className="block text-xs text-gray-400">{int(r.seguidores)} en total</span>}
                        </td>
                        <td className={cn('py-2 pr-2 text-right tabular-nums', r.leads > 0 && 'font-semibold text-emerald-700')}>{r.leads}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </CardContent>
            </Card>
          )}

          <div className="grid gap-5 lg:grid-cols-2">
            <Card className="shadow-sm">
              <CardHeader className="flex-row items-start justify-between gap-2 space-y-0 pb-2">
                <CardTitle className="text-sm font-semibold text-gray-800">Mejores piezas</CardTitle>
                <div className="flex flex-wrap justify-end gap-1">
                  {TOP_SORTS.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setTopSort(s.id)}
                      className={cn('rounded-full px-2.5 py-1 text-xs font-medium', topSort === s.id ? 'bg-gray-900 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200')}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </CardHeader>
              <CardContent>
                {top.length === 0 ? (
                  <p className="py-4 text-center text-sm text-gray-400">Sin publicaciones en estas fechas.</p>
                ) : (
                  <ul className="divide-y divide-gray-50">
                    {top.map((p) => {
                      const main =
                        topSort === 'engagement'
                          ? pc(engagement(p))
                          : topSort === 'guardados'
                          ? int(p.guardados)
                          : topSort === 'compartidos'
                          ? int(p.compartidos)
                          : int(p.vistas)
                      return (
                        <li key={`${p.network}-${p.external_id}`} className="flex items-center gap-3 py-2 text-sm">
                          <Thumb p={p} />
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-medium text-gray-900">{titleOf(p)}</p>
                            <p className="text-xs text-gray-400">
                              {networkLabel(p.network)} · {shortDay(p.published_at)}
                              {p.pilar && ` · ${p.pilar}`}
                              {topSort !== 'vistas' && ` · ${int(p.vistas)} vistas`}
                            </p>
                          </div>
                          <div className="text-right">
                            <p className="font-semibold tabular-nums">{main}</p>
                            <p className="text-xs text-gray-400">
                              {topSort === 'vistas' ? (p.tiempo_medio_s != null ? `${Math.round(p.tiempo_medio_s)} s vistos` : 'vistas') : TOP_SORTS.find((s) => s.id === topSort)?.unit}
                            </p>
                          </div>
                          {p.url && (
                            <a href={p.url} target="_blank" rel="noreferrer" className="text-gray-300 hover:text-gray-700" aria-label="Abrir publicación">
                              <ExternalLink className="h-4 w-4" />
                            </a>
                          )}
                        </li>
                      )
                    })}
                  </ul>
                )}
                {data.posts.length > top.length && (
                  <button type="button" onClick={() => setDetail('piezas')} className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-gray-500 hover:text-gray-900">
                    Ver las {data.posts.length} piezas <ArrowRight className="h-3 w-3" />
                  </button>
                )}
              </CardContent>
            </Card>

            <Card className="shadow-sm">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-semibold text-gray-800">Qué funciona</CardTitle>
                <p className="text-xs text-gray-400">Vistas medias de cada grupo frente a la media de estas fechas (1x = igual que la media)</p>
              </CardHeader>
              <CardContent className="space-y-4">
                {data.posts.length < 3 || insightCount === 0 ? (
                  <p className="py-4 text-sm text-gray-400">Hacen falta al menos 3 piezas en estas fechas para comparar. Prueba con un rango más largo.</p>
                ) : (
                  <>
                    {/* Un grupo solo no compara nada: se enseña cuando hay al menos dos */}
                    {data.por_formato.length > 1 && <Insights title="Por formato" rows={data.por_formato} />}
                    {data.por_dia.length > 1 && <Insights title="Por día de publicación" rows={data.por_dia} />}
                    {data.por_hora.length > 1 && <Insights title="Por hora de publicación" rows={data.por_hora} />}
                    {data.por_pilar.length > 1 && <Insights title="Por pilar (del calendario)" rows={data.por_pilar} />}
                    {data.por_duracion.length > 1 && (
                      <Insights
                        title="Vídeos por duración"
                        rows={data.por_duracion}
                        extra={(r) => {
                          const v = data.por_duracion.find((x) => x.label === r.label)?.retencion_pct
                          return v == null ? null : `se ve el ${v.toLocaleString('es-ES')} %`
                        }}
                      />
                    )}
                    {[data.por_formato, data.por_dia, data.por_hora, data.por_pilar, data.por_duracion].every((x) => x.length < 2) && (
                      <p className="py-4 text-sm text-gray-400">Todas las piezas de estas fechas son del mismo tipo, día y hora: aún no hay nada que comparar.</p>
                    )}
                  </>
                )}
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            <Card className="shadow-sm">
              <CardHeader className="flex-row items-start justify-between gap-2 space-y-0 pb-2">
                <div>
                  <CardTitle className="text-sm font-semibold text-gray-800">{red ? `Leads de ${scope}` : 'Leads orgánicos'}</CardTitle>
                  <p className="mt-1 text-xs text-gray-400">Pulsa la etiqueta para corregir el canal</p>
                </div>
                <Pill cls={TONE.neutral}>
                  {data.lead_items.length} · {k.reuniones} en reunión
                </Pill>
              </CardHeader>
              <CardContent className="space-y-4">
                {leadBreakdown.length > 0 && (
                  <div className="space-y-1.5 rounded-xl bg-gray-50 px-3 py-2.5">
                    <p className="text-[11px] font-medium uppercase tracking-wide text-gray-400">{red ? 'Por semana' : 'Por canal'}</p>
                    {leadBreakdown.map((b) => (
                      <div key={b.label} className="flex items-center gap-2 text-xs">
                        <span className="w-24 shrink-0 truncate text-gray-600">{b.label}</span>
                        <span className="h-2 flex-1 overflow-hidden rounded-full bg-white">
                          <span className="block h-full rounded-full" style={{ width: `${(b.n / leadMax) * 100}%`, backgroundColor: b.color }} />
                        </span>
                        <span className="w-12 shrink-0 text-right tabular-nums text-gray-700">
                          {b.n}
                          {b.reunion > 0 && <span className="text-emerald-600"> · {b.reunion}</span>}
                        </span>
                      </div>
                    ))}
                    {leadBreakdown.some((b) => b.reunion > 0) && <p className="text-[10px] text-gray-400">En verde, los que están en reunión</p>}
                  </div>
                )}
                {data.lead_items.length === 0 ? (
                  <p className="py-4 text-center text-sm text-gray-400">Ningún lead por {red ? scope : 'canales orgánicos'} en estas fechas.</p>
                ) : (
                  <ul className="max-h-[320px] divide-y divide-gray-50 overflow-auto">
                    {data.lead_items.map((l) => (
                      <li key={l.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                        <Link href={`/leads/${l.id}`} className="min-w-0 truncate font-medium text-gray-900 hover:underline">
                          {l.name}
                          {l.empresa && <span className="font-normal text-gray-500"> · {l.empresa}</span>}
                          <span className="ml-1.5 text-xs font-normal text-gray-400">{shortDay(l.created_at)}</span>
                        </Link>
                        <span className="flex shrink-0 items-center gap-1.5">
                          {l.reunion && <Pill cls={TONE.good}>Reunión</Pill>}
                          <ChannelChip label={l.channel_label} color={CHANNEL_COLORS[l.channel as ChannelKey]} onClick={() => setEditingLead(l.id)} />
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>

            <Card className="shadow-sm">
              <CardHeader className="flex-row items-start justify-between gap-2 space-y-0 pb-2">
                <div>
                  <CardTitle className="text-sm font-semibold text-gray-800">Calendario y resultados</CardTitle>
                  <p className="mt-1 text-xs text-gray-400">Cada pieza de Planificación con su publicación</p>
                </div>
                <Button asChild variant="outline" size="sm" className="h-8 rounded-xl">
                  <Link href={`/marketing?tab=plan`}>
                    <CalendarPlus className="mr-1.5 h-3.5 w-3.5" /> Planificar
                  </Link>
                </Button>
              </CardHeader>
              <CardContent>
                {data.plan.length === 0 ? (
                  <p className="py-4 text-center text-sm text-gray-400">
                    No hay piezas de {red ? scope : 'redes'} en Planificación entre el {rangeLabel(data.range)}. Si las planificas, aquí verás cada una con sus resultados y las que van atrasadas.
                  </p>
                ) : (
                  <ul className="max-h-[320px] divide-y divide-gray-50 overflow-auto">
                    {data.plan.map((p) => (
                      <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                        <span className="flex min-w-0 items-center gap-2">
                          <Pill cls={SIT[p.situacion][1]}>{SIT[p.situacion][0]}</Pill>
                          <span className="tabular-nums text-gray-400">{shortDay(p.fecha)}</span>
                          <span className="truncate font-medium text-gray-900">{p.titulo}</span>
                        </span>
                        <span className="flex items-center gap-2 text-xs text-gray-500">
                          {p.post ? (
                            <>
                              <span className="tabular-nums">
                                {int(p.post.vistas)} vistas · {int(p.post.me_gusta)} me gusta
                              </span>
                              {p.post.source === 'manual' && <Pill cls={TONE.neutral}>a mano</Pill>}
                            </>
                          ) : (
                            p.situacion === 'publicado' && (
                              <button
                                type="button"
                                className="inline-flex items-center gap-1 rounded-full border border-gray-200 px-2.5 py-1 hover:border-gray-400 hover:text-gray-900"
                                onClick={() => {
                                  setMf({ url: '', vistas: '', me_gusta: '', comentarios: '', compartidos: '', guardados: '' })
                                  setManual(p)
                                }}
                              >
                                <PencilLine className="h-3 w-3" /> Apuntar resultados
                              </button>
                            )
                          )}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          </div>

          {data.alerts.length > 0 && (
            <div className="grid gap-2 md:grid-cols-2">
              {data.alerts.map((a, i) => (
                <p key={i} className={cn('rounded-xl px-3 py-2 text-sm', TONE[a.tone])}>
                  {a.text}
                </p>
              ))}
            </div>
          )}

          {/* ── Detalle de cada tarjeta ── */}
          <Dialog open={detail === 'piezas' || detail === 'vistas'} onOpenChange={(o) => !o && setDetail(null)}>
            <DialogContent className="max-w-5xl rounded-2xl">
              <DialogHeader>
                <DialogTitle>
                  {detail === 'vistas' ? 'Visualizaciones' : 'Piezas publicadas'} · {red ? scope : 'todas las redes'}
                </DialogTitle>
                <DialogDescription>
                  {rangeLabel(data.range)} · {data.posts.length} piezas · {int(k.vistas)} vistas
                  {vpct != null ? ` (${vpct > 0 ? '+' : ''}${vpct} % vs periodo anterior)` : ''} · interacción media {pc(k.engagement_pct)}. Pulsa una columna para ordenar.
                </DialogDescription>
              </DialogHeader>
              <PostsTable key={detail} posts={data.posts} initialSort={detail === 'vistas' ? 'vistas' : 'published_at'} showNetwork={!red} />
            </DialogContent>
          </Dialog>

          <Dialog open={detail === 'leads'} onOpenChange={(o) => !o && setDetail(null)}>
            <DialogContent className="max-w-2xl rounded-2xl">
              <DialogHeader>
                <DialogTitle>{red ? `Leads de ${scope}` : 'Leads orgánicos'}</DialogTitle>
                <DialogDescription>
                  {rangeLabel(data.range)} · {data.lead_items.length} leads · {k.reuniones} en reunión. Pulsa un nombre para abrir su ficha o la etiqueta para corregir el canal.
                </DialogDescription>
              </DialogHeader>
              {data.lead_items.length === 0 ? (
                <p className="py-8 text-center text-sm text-gray-400">Ningún lead en estas fechas.</p>
              ) : (
                <ul className="max-h-[60vh] divide-y divide-gray-50 overflow-auto">
                  {data.lead_items.map((l) => (
                    <li key={l.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                      <Link href={`/leads/${l.id}`} className="min-w-0">
                        <span className="block truncate font-medium text-gray-900 hover:underline">{l.name}</span>
                        <span className="block text-xs text-gray-400">
                          {l.empresa ? `${l.empresa} · ` : ''}
                          entró el {shortDay(l.created_at)}
                          {l.estado ? ` · ${l.estado}` : ''}
                        </span>
                      </Link>
                      <span className="flex shrink-0 items-center gap-1.5">
                        {l.reunion && <Pill cls={TONE.good}>Reunión</Pill>}
                        <ChannelChip label={l.channel_label} color={CHANNEL_COLORS[l.channel as ChannelKey]} onClick={() => setEditingLead(l.id)} />
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </DialogContent>
          </Dialog>

          <Dialog open={detail === 'seguidores'} onOpenChange={(o) => !o && setDetail(null)}>
            <DialogContent className="max-w-3xl rounded-2xl">
              <DialogHeader>
                <DialogTitle>Seguidores · {red ? scope : 'todas las redes'}</DialogTitle>
                <DialogDescription>
                  {k.seguidores != null ? `${int(k.seguidores)} en total ahora · ` : ''}
                  {k.seguidores_nuevos == null ? 'sin datos de nuevos' : `${k.seguidores_nuevos >= 0 ? '+' : ''}${int(k.seguidores_nuevos)} entre el ${rangeLabel(data.range)}`}
                  {red === 'instagram' ? '. Instagram da los ganados por día de los últimos 30 días; desde ahora el CRM los va guardando.' : '.'}
                </DialogDescription>
              </DialogHeader>
              {followDays.length === 0 ? (
                <p className="py-8 text-center text-sm text-gray-400">Sin datos de seguidores en estas fechas.</p>
              ) : (
                <div className="space-y-4">
                  <ResponsiveContainer width="100%" height={220}>
                    <BarChart data={followDays} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                      <CartesianGrid stroke="#f3f4f6" vertical={false} />
                      <XAxis dataKey="fecha" tickFormatter={(v: string) => shortDay(v)} tick={{ fontSize: 11, fill: '#9CA3AF' }} axisLine={false} tickLine={false} minTickGap={20} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#9CA3AF' }} axisLine={false} tickLine={false} width={32} />
                      <Tooltip
                        content={({ active, payload, label }) =>
                          active && payload?.length ? (
                            <div className="rounded-xl bg-gray-900 px-3 py-2 text-xs text-white shadow-lg">
                              <p className="text-gray-400">{shortDay(String(label))}</p>
                              <p>
                                Nuevos: <span className="font-semibold">{int(payload[0].value as number)}</span>
                              </p>
                            </div>
                          ) : null
                        }
                      />
                      <Bar dataKey="nuevos" fill="#111827" radius={[6, 6, 0, 0]} maxBarSize={22} />
                    </BarChart>
                  </ResponsiveContainer>
                  <div className="max-h-[240px] overflow-auto">
                    <table className="w-full text-sm">
                      <thead className="sticky top-0 bg-white">
                        <tr className="text-left text-[11px] uppercase tracking-wide text-gray-400">
                          <th className="py-2 font-medium">Día</th>
                          <th className="py-2 text-right font-medium">Nuevos</th>
                          <th className="py-2 text-right font-medium">Total</th>
                        </tr>
                      </thead>
                      <tbody>
                        {followDays
                          .slice()
                          .reverse()
                          .map((d) => (
                            <tr key={d.fecha} className="border-t border-gray-50">
                              <td className="py-1.5 tabular-nums text-gray-600">{shortDay(d.fecha)}</td>
                              <td className={cn('py-1.5 text-right tabular-nums', d.nuevos > 0 && 'text-emerald-700', d.nuevos < 0 && 'text-red-600')}>
                                {d.nuevos > 0 ? '+' : ''}
                                {int(d.nuevos)}
                              </td>
                              <td className="py-1.5 text-right tabular-nums text-gray-500">{int(d.seguidores)}</td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </DialogContent>
          </Dialog>
        </>
      )}

      <AttributionDialog leadId={editingLead} onClose={() => setEditingLead(null)} onSaved={() => void load()} />

      <Dialog open={!!manual} onOpenChange={(o) => !o && setManual(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Resultados · {manual?.titulo}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="sm:col-span-2">
              <Lbl>Enlace de la publicación</Lbl>
              <input className={field} value={mf.url} onChange={(e) => setMf({ ...mf, url: e.target.value })} placeholder="https://www.linkedin.com/posts/…" />
            </label>
            {(
              [
                ['vistas', 'Impresiones / vistas'],
                ['me_gusta', 'Reacciones'],
                ['comentarios', 'Comentarios'],
                ['compartidos', 'Compartidos'],
                ['guardados', 'Guardados'],
              ] as const
            ).map(([key, label]) => (
              <label key={key}>
                <Lbl>{label}</Lbl>
                <input type="number" min={0} className={field} value={mf[key]} onChange={(e) => setMf({ ...mf, [key]: e.target.value })} />
              </label>
            ))}
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" size="sm" className="rounded-xl" onClick={() => setManual(null)}>
              Cancelar
            </Button>
            <Button size="sm" className="rounded-xl" onClick={saveManual}>
              Guardar
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
