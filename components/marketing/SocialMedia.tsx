import { useCallback, useEffect, useState } from 'react'
import { ExternalLink, Image as ImageIcon, PencilLine, Play, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'
import { NETWORKS, networkLabel, type InsightRow, type Network, type PlanRow, type SocialData } from '@/lib/marketing/social.types'
import { ErrorBox, Lbl, call, field, json, shortDay } from '@/components/marketing/shared'
import MetricoolConnect from '@/components/marketing/MetricoolConnect'

const int = (n: number | null) => (n == null ? '—' : n.toLocaleString('es-ES'))
const pc = (n: number | null) => (n == null ? '—' : `${n.toLocaleString('es-ES')} %`)
const TONE = { good: 'bg-emerald-50 text-emerald-800', warn: 'bg-amber-50 text-amber-800', bad: 'bg-red-50 text-red-700', neutral: 'bg-gray-100 text-gray-600' }
const retTone = (v: number | null) => (v == null ? 'neutral' : v >= 50 ? 'good' : v >= 35 ? 'warn' : 'bad')
const SIT: Record<PlanRow['situacion'], [string, string]> = {
  publicado: ['Publicado', TONE.good],
  programado: ['Programado', 'bg-blue-50 text-blue-800'],
  atrasado: ['Atrasado', TONE.bad],
  pendiente: ['Pendiente', TONE.neutral],
}
const ago = (iso: string | null) => {
  if (!iso) return 'sin datos todavía'
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000)
  return m < 60 ? `hace ${m} min` : m < 1440 ? `hace ${Math.round(m / 60)} h` : `hace ${Math.round(m / 1440)} días`
}
const Pill = ({ cls, children }: { cls: string; children: React.ReactNode }) => (
  <span className={cn('inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium tabular-nums', cls)}>{children}</span>
)
function Kpi({ label, value, sub, subClass }: { label: string; value: string; sub: string; subClass?: string }) {
  return (
    <div className="rounded-2xl border border-gray-200/80 bg-white px-4 py-4 shadow-sm">
      <p className="text-[11px] font-medium uppercase tracking-wide text-gray-500">{label}</p>
      <p className="mt-1.5 text-2xl font-semibold tabular-nums text-gray-900">{value}</p>
      <p className={cn('mt-1 text-xs text-gray-500', subClass)}>{sub}</p>
    </div>
  )
}
function Insights({ title, rows, extra }: { title: string; rows: InsightRow[]; extra?: (r: InsightRow) => string | null }) {
  if (!rows.length) return null
  return (
    <div>
      <p className="mb-1.5 text-xs font-medium uppercase tracking-wide text-gray-400">{title}</p>
      {rows.map((r) => (
        <div key={r.label} className="flex items-center justify-between gap-2 py-1 text-sm">
          <span className="text-gray-700">
            {r.label} <span className="text-xs text-gray-400">· {r.piezas} {r.piezas === 1 ? 'pieza' : 'piezas'}</span>
          </span>
          <span className="flex items-center gap-1.5">
            {extra?.(r) && <span className="text-xs text-gray-500">{extra(r)}</span>}
            <Pill cls={r.ratio != null && r.ratio >= 1.2 ? TONE.good : r.ratio != null && r.ratio < 0.8 ? TONE.warn : TONE.neutral}>
              {r.ratio == null ? '—' : `${r.ratio.toLocaleString('es-ES')}x la media`}
            </Pill>
          </span>
        </div>
      ))}
    </div>
  )
}

/**
 * Redes sociales: Instagram (Metricool), YouTube Shorts y TikTok (Zernio) y LinkedIn (a mano).
 * Con `network` la pantalla queda fija en esa red (página propia); sin él es el total de todas.
 */
export default function SocialMedia({ period, network }: { period: string; network?: Network | null }) {
  const fixed = network !== undefined
  const [redState, setRed] = useState<Network | null>(null)
  const red = fixed ? network ?? null : redState
  const demo = false
  const [data, setData] = useState<SocialData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [manual, setManual] = useState<PlanRow | null>(null)
  const [mf, setMf] = useState({ url: '', vistas: '', me_gusta: '', comentarios: '', compartidos: '', guardados: '' })

  const load = useCallback(() => {
    setError(null)
    const q = new URLSearchParams({ period })
    if (red) q.set('red', red)
    if (demo) q.set('demo', '1')
    return call<SocialData>(`/api/marketing/social?${q}`)
      .then(setData)
      .catch((e) => setError(e.message))
  }, [period, red, demo])
  useEffect(() => {
    setData(null)
    void load()
  }, [load])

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
  const sourceText = red === 'linkedin' ? 'LinkedIn a mano' : red === 'youtube' || red === 'tiktok' ? 'Zernio' : 'Zernio y Metricool'

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {!fixed && [null, ...NETWORKS.map((n) => n.id)].map((n) => (
            <button
              key={n ?? 'todas'}
              type="button"
              onClick={() => setRed(n as Network | null)}
              className={cn('rounded-full px-3.5 py-1.5 text-sm font-medium', red === n ? 'bg-gray-900 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200')}
            >
              {n ? networkLabel(n) : 'Todas'}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500">
          {(red === null || (red === 'instagram' && data?.connected.instagram)) && <MetricoolConnect compact onSynced={() => void load()} />}
          {red !== 'instagram' && (
            <span className="inline-flex items-center gap-1">
              <RefreshCw className="h-3.5 w-3.5" /> {sourceText} · {ago(data?.last_sync ?? null)}
            </span>
          )}
        </div>
      </div>

      <ErrorBox text={error} />
      {!data && !error && <div className="h-72 animate-pulse rounded-2xl bg-gray-100" />}
      {red === 'instagram' && data && !data.connected.instagram && (
        <div className="rounded-2xl border border-dashed border-gray-300 bg-white px-5 py-4 text-sm text-gray-600">
          <p className="mb-2 font-medium text-gray-900">Instagram todavía no tiene datos de Metricool</p>
          <MetricoolConnect onSynced={() => void load()} />
        </div>
      )}
      {red !== 'instagram' && data && (red ? red !== 'linkedin' && !data.connected[red] : !anyConnected) && (
        <div className="rounded-2xl border border-dashed border-gray-300 bg-white px-5 py-5 text-sm text-gray-600">
          <p className="font-medium text-gray-900">{red ? `${networkLabel(red)} todavía no manda datos` : 'Las redes todavía no mandan datos'}</p>
          <p className="mt-1">
            {red === 'youtube' || red === 'tiktok'
              ? `${networkLabel(red)} llegará desde Zernio cuando esté conectado. Los leads y el calendario ya salen del CRM.`
              : 'Instagram llega desde Metricool y YouTube Shorts y TikTok desde Zernio. Los leads y el calendario ya salen del CRM, y los resultados de LinkedIn se apuntan a mano en cada pieza.'}
          </p>
        </div>
      )}

      {data && k && (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Kpi label="Leads de redes" value={int(k.leads)} sub={`${k.reuniones} en reunión · del CRM`} subClass={k.reuniones > 0 ? 'text-emerald-600' : undefined} />
            <Kpi label="Piezas publicadas" value={int(k.publicadas)} sub={k.planificadas ? `${k.plan_publicadas} de ${k.planificadas} del calendario` : 'nada en el calendario'} subClass={k.planificadas && k.plan_publicadas < k.planificadas ? 'text-amber-700' : undefined} />
            <Kpi
              label="Visualizaciones"
              value={int(k.vistas)}
              sub={vpct == null ? 'sin datos del mes anterior' : `${vpct > 0 ? '+' : ''}${vpct} % vs el mes anterior`}
              subClass={vpct == null ? undefined : vpct >= 0 ? 'text-emerald-600' : 'text-red-600'}
            />
            <Kpi label="Seguidores nuevos" value={k.seguidores_nuevos == null ? '—' : `${k.seguidores_nuevos >= 0 ? '+' : ''}${int(k.seguidores_nuevos)}`} sub="en las redes conectadas" />
          </div>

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
                          {r.network !== 'linkedin' && !data.connected[r.network] && !data.demo ? ' · sin conectar' : ''}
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

          <div className="grid gap-5 lg:grid-cols-2">
            <Card className="shadow-sm">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-semibold text-gray-800">Mejores piezas del mes</CardTitle>
              </CardHeader>
              <CardContent>
                {data.top.length === 0 ? (
                  <p className="py-4 text-center text-sm text-gray-400">Sin publicaciones este mes.</p>
                ) : (
                  <ul className="divide-y divide-gray-50">
                    {data.top.map((p) => (
                      <li key={`${p.network}-${p.external_id}`} className="flex items-center gap-3 py-2 text-sm">
                        <div className="flex h-14 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-gray-100 text-gray-400">
                          {p.miniatura ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={p.miniatura} alt="" className="h-full w-full object-cover" referrerPolicy="no-referrer" />
                          ) : p.formato === 'carrusel' || p.formato === 'post' ? (
                            <ImageIcon className="h-4 w-4" />
                          ) : (
                            <Play className="h-4 w-4" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-medium text-gray-900">{p.titulo_plan || (p.texto || '').split('\n')[0] || 'Sin título'}</p>
                          <p className="text-xs text-gray-400">
                            {networkLabel(p.network)} · {shortDay(p.published_at)}
                            {p.pilar && ` · ${p.pilar}`}
                            {p.formato === 'carrusel' && p.guardados != null && ` · ${p.guardados} guardados`}
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="font-semibold tabular-nums">{int(p.vistas)}</p>
                          <p className="text-xs text-gray-400">{p.tiempo_medio_s != null ? `${Math.round(p.tiempo_medio_s)} s vistos` : 'vistas'}</p>
                        </div>
                        {p.url && (
                          <a href={p.url} target="_blank" rel="noreferrer" className="text-gray-300 hover:text-gray-700" aria-label="Abrir publicación">
                            <ExternalLink className="h-4 w-4" />
                          </a>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
            <Card className="shadow-sm">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-semibold text-gray-800">Qué funciona</CardTitle>
                <p className="text-xs text-gray-400">Vistas medias de cada grupo frente a la media del mes</p>
              </CardHeader>
              <CardContent className="space-y-4">
                {data.por_pilar.length + data.por_formato.length + data.por_duracion.length === 0 && <p className="text-sm text-gray-400">Aún no hay datos suficientes.</p>}
                <Insights title="Por pilar (del calendario)" rows={data.por_pilar} />
                <Insights title="Por formato" rows={data.por_formato} />
                <Insights
                  title="Vídeos por duración"
                  rows={data.por_duracion}
                  extra={(r) => {
                    const v = data.por_duracion.find((x) => x.label === r.label)?.retencion_pct
                    return v == null ? null : `se ve el ${v.toLocaleString('es-ES')} %`
                  }}
                />
              </CardContent>
            </Card>
          </div>

          <Card className="shadow-sm">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-semibold text-gray-800">Calendario y resultados</CardTitle>
              <p className="text-xs text-gray-400">Cada pieza de Planificación con su publicación. Si no se une sola, pon su enlace en la pieza o apunta los resultados a mano</p>
            </CardHeader>
            <CardContent>
              {data.plan.length === 0 ? (
                <p className="py-4 text-center text-sm text-gray-400">No hay piezas de redes en Planificación este mes.</p>
              ) : (
                <ul className="divide-y divide-gray-50">
                  {data.plan.map((p) => (
                    <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                      <span className="flex min-w-0 items-center gap-2">
                        <Pill cls={SIT[p.situacion][1]}>{SIT[p.situacion][0]}</Pill>
                        <span className="tabular-nums text-gray-400">{shortDay(p.fecha)}</span>
                        <span className="truncate font-medium text-gray-900">{p.titulo}</span>
                        <span className="hidden text-xs text-gray-400 sm:inline">
                          {networkLabel(p.canal)} · {p.formato}
                        </span>
                      </span>
                      <span className="flex items-center gap-2 text-xs text-gray-500">
                        {p.post ? (
                          <>
                            <span className="tabular-nums">
                              {int(p.post.vistas)} vistas · {int(p.post.me_gusta)} me gusta
                              {p.post.guardados != null ? ` · ${p.post.guardados} guardados` : ''}
                            </span>
                            {p.post.source === 'manual' && <Pill cls={TONE.neutral}>a mano</Pill>}
                          </>
                        ) : (
                          p.situacion === 'publicado' && !data.demo && (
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

          {data.alerts.length > 0 && (
            <div className="space-y-2">
              {data.alerts.map((a, i) => (
                <p key={i} className={cn('rounded-xl px-3 py-2 text-sm', TONE[a.tone])}>
                  {a.text}
                </p>
              ))}
            </div>
          )}
        </>
      )}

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
