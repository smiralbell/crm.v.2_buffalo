import { Fragment, useCallback, useEffect, useState } from 'react'
import { AlertTriangle, Calendar, ChevronDown, ChevronRight, Euro, Mail, RefreshCw, Target } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'
import {
  REPLY_TYPES,
  THRESHOLDS,
  higherIsBetter,
  lowerIsBetter,
  type EmailOutreachData,
  type Tone,
} from '@/lib/marketing/email-outreach.types'
import { ErrorBox, call, field, json } from '@/components/marketing/shared'

const eur = (n: number | null) => (n == null ? '—' : n.toLocaleString('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }))
const pc = (n: number | null) => (n == null ? '—' : `${n.toLocaleString('es-ES')} %`)
const TONE: Record<Tone, string> = {
  good: 'bg-emerald-50 text-emerald-800',
  warn: 'bg-amber-50 text-amber-800',
  bad: 'bg-red-50 text-red-700',
  neutral: 'bg-gray-100 text-gray-600',
}
const ago = (iso: string | null) => {
  if (!iso) return 'sin datos todavía'
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000)
  return m < 60 ? `hace ${m} min` : m < 1440 ? `hace ${Math.round(m / 60)} h` : `hace ${Math.round(m / 1440)} días`
}
const dur = (min: number | null) => (min == null ? '—' : min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`)

function Kpi({ label, value, sub, subClass }: { label: string; value: string; sub: string; subClass?: string }) {
  return (
    <div className="rounded-2xl border border-gray-200/80 bg-white px-4 py-4 shadow-sm">
      <p className="text-[11px] font-medium uppercase tracking-wide text-gray-500">{label}</p>
      <p className="mt-1.5 text-2xl font-semibold tabular-nums text-gray-900">{value}</p>
      <p className={cn('mt-1 text-xs text-gray-500', subClass)}>{sub}</p>
    </div>
  )
}
const Pill = ({ tone, children }: { tone: Tone; children: React.ReactNode }) => (
  <span className={cn('inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium tabular-nums', TONE[tone])}>{children}</span>
)

/** Email outreach con datos de Warmbly. Lo que manda es la reunión, no la apertura. */
export default function EmailOutreach({ period }: { period: string }) {
  const [nicho, setNicho] = useState<string | null>(null)
  const [demo, setDemo] = useState(false)
  const [data, setData] = useState<EmailOutreachData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [goalOpen, setGoalOpen] = useState(false)
  const [goal, setGoal] = useState('')

  const load = useCallback(() => {
    setError(null)
    const q = new URLSearchParams({ period })
    if (nicho) q.set('nicho', nicho)
    if (demo) q.set('demo', '1')
    return call<EmailOutreachData>(`/api/marketing/email-outreach?${q}`)
      .then(setData)
      .catch((e) => setError(e.message))
  }, [period, nicho, demo])
  useEffect(() => {
    setData(null)
    void load()
  }, [load])

  const saveGoal = async () => {
    try {
      await call('/api/marketing/email-outreach', json('PUT', { period, reuniones_objetivo: goal === '' ? null : Number(goal) }))
      setGoalOpen(false)
      void load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error')
    }
  }

  const k = data?.kpis
  const f = data?.funnel
  const s = data?.salud
  const delta = k ? k.reuniones - k.reuniones_prev : 0
  const nichos = data?.nichos ?? []

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {[null, ...nichos].map((n) => (
            <button
              key={n ?? 'todos'}
              type="button"
              onClick={() => setNicho(n)}
              className={cn('rounded-full px-3.5 py-1.5 text-sm font-medium', nicho === n ? 'bg-gray-900 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200')}
            >
              {n ?? 'Todos'}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500">
          <span className="inline-flex items-center gap-1">
            <RefreshCw className="h-3.5 w-3.5" /> Warmbly · {demo ? 'ejemplo' : ago(data?.last_sync ?? null)}
          </span>
          {data?.demo && <Pill tone="warn">Datos de ejemplo</Pill>}
          <Button variant="outline" size="sm" className="rounded-xl" onClick={() => setDemo((d) => !d)}>
            {demo ? 'Ver datos reales' : 'Ver ejemplo'}
          </Button>
          {!demo && (
            <Button
              variant="outline"
              size="sm"
              className="rounded-xl"
              onClick={() => {
                setGoal(k?.objetivo_reuniones != null ? String(k.objetivo_reuniones) : '')
                setGoalOpen(true)
              }}
            >
              <Target className="mr-1 h-4 w-4" /> Objetivo
            </Button>
          )}
        </div>
      </div>

      <ErrorBox text={error} />
      {!data && !error && <div className="h-72 animate-pulse rounded-2xl bg-gray-100" />}
      {data && !data.demo && !data.connected && (
        <div className="rounded-2xl border border-dashed border-gray-300 bg-white px-5 py-5 text-sm text-gray-600">
          <p className="font-medium text-gray-900">Warmbly todavía no está conectado</p>
          <p className="mt-1">
            Las reuniones, propuestas y costes ya salen del CRM. Los envíos, respuestas y la salud de los buzones aparecerán cuando Warmbly empiece a mandar
            datos (lo conecta Santi). Mientras tanto puedes pulsar «Ver ejemplo».
          </p>
        </div>
      )}

      {data && k && f && s && (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Kpi
              label="Reuniones agendadas"
              value={String(k.reuniones)}
              sub={
                data.nicho
                  ? `de este nicho${k.objetivo_reuniones != null ? ` · objetivo total ${k.objetivo_reuniones}` : ''}`
                  : `${delta === 0 ? 'Igual que' : `${delta > 0 ? '+' : ''}${delta} vs`} el mes anterior${k.objetivo_reuniones != null ? ` · objetivo ${k.objetivo_reuniones}` : ''}`
              }
              subClass={!data.nicho && delta > 0 ? 'text-emerald-600' : !data.nicho && delta < 0 ? 'text-red-600' : undefined}
            />
            <Kpi label="Respuestas positivas" value={String(k.positivas)} sub={k.tasa_positiva == null ? 'sin envíos' : `${pc(k.tasa_positiva)} de los contactos`} />
            <Kpi label="Coste por reunión" value={eur(k.coste_reunion)} sub={k.gasto > 0 ? `${eur(k.gasto)} invertidos` : 'sin costes apuntados'} subClass={k.gasto > 0 ? undefined : 'text-amber-700'} />
            <Kpi label="Propuestas · clientes" value={`${k.propuestas} · ${k.clientes}`} sub="del embudo del CRM" />
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            <Card className="shadow-sm">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-semibold text-gray-800">Embudo del canal</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {(
                  [
                    ['Contactados', f.contactados, 'bg-blue-500'],
                    ['Respondieron', f.respondieron, 'bg-blue-500'],
                    ['Positivas', f.positivas, 'bg-blue-500'],
                    ['Reunión', f.reunion, 'bg-emerald-500'],
                    ['Propuesta', f.propuesta, 'bg-emerald-500'],
                  ] as const
                ).map(([l, v, c]) => (
                  <div key={l} className="grid grid-cols-[110px_1fr_44px] items-center gap-2 text-sm">
                    <span className="text-gray-500">{l}</span>
                    <div className="h-4 overflow-hidden rounded bg-gray-100">
                      <div className={cn('h-full rounded', c)} style={{ width: `${f.contactados ? Math.max(v ? 2 : 0, Math.min(100, (v / f.contactados) * 100)) : 0}%` }} />
                    </div>
                    <b className="text-right font-semibold tabular-nums">{v}</b>
                  </div>
                ))}
                <p className="pt-1 text-xs text-gray-400">
                  {f.reuniones_por_100 == null ? 'Sin contactos este mes' : `${f.reuniones_por_100.toLocaleString('es-ES')} reuniones por cada 100 contactos`} · las aperturas no se usan
                </p>
              </CardContent>
            </Card>
            <Card className="shadow-sm">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-semibold text-gray-800">Salud de los envíos</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2.5 text-sm">
                {(
                  [
                    ['Rebotes', pc(s.rebotes_pct), lowerIsBetter(s.rebotes_pct, THRESHOLDS.rebotes), 'Verde por debajo del 2 %, rojo por encima del 5 %'],
                    ['Bajas', pc(s.bajas_pct), lowerIsBetter(s.bajas_pct, THRESHOLDS.bajas), 'Sobre los contactos del mes'],
                    [
                      'Buzones sanos',
                      s.buzones_total ? `${s.buzones_sanos} de ${s.buzones_total}` : '—',
                      s.buzones_total ? higherIsBetter((s.buzones_sanos / s.buzones_total) * 100, THRESHOLDS.buzones) : 'neutral',
                      'Estado que da Warmbly',
                    ],
                    ['Envíos por buzón al día', s.envios_buzon_dia == null ? '—' : `${s.envios_buzon_dia} de ${s.limite_buzon_dia}`, 'neutral', 'Media de hoy'],
                    ['Contactos con email personal', pc(s.personal_pct), higherIsBetter(s.personal_pct, THRESHOLDS.personal), 'Los que no son info@, oficina@…'],
                  ] as [string, string, Tone, string][]
                ).map(([l, v, t, tip]) => (
                  <div key={l} className="flex items-center justify-between gap-2" title={tip}>
                    <span className="text-gray-600">{l}</span>
                    <Pill tone={t}>{v}</Pill>
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>

          <Card className="shadow-sm">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-semibold text-gray-800">Por nicho y campaña</CardTitle>
              <p className="text-xs text-gray-400">Pulsa una campaña para ver cada email de la secuencia y las versiones A/B</p>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              {data.campaigns.length === 0 ? (
                <p className="py-4 text-center text-sm text-gray-400">Sin campañas con envíos este mes.</p>
              ) : (
                <table className="w-full min-w-[640px] text-sm">
                  <thead>
                    <tr className="text-left text-[11px] uppercase tracking-wide text-gray-400">
                      <th className="py-2 font-medium">Campaña</th>
                      <th className="py-2 text-right font-medium">Contactos</th>
                      <th className="py-2 text-right font-medium">Respuesta</th>
                      <th className="py-2 text-right font-medium">Positivas</th>
                      <th className="py-2 text-right font-medium">Reuniones</th>
                      <th className="py-2 text-right font-medium">Rebotes</th>
                      <th className="py-2 pr-2 text-right font-medium">€ / reunión</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.campaigns.map((c) => (
                      <Fragment key={c.campaign_id}>
                        <tr className="cursor-pointer border-t border-gray-50 hover:bg-gray-50" onClick={() => setOpen(open === c.campaign_id ? null : c.campaign_id)}>
                          <td className="py-2">
                            <span className="inline-flex items-center gap-1 font-medium text-gray-900">
                              {open === c.campaign_id ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                              {c.nicho}
                            </span>
                            <span className="block pl-5 text-xs text-gray-400">{c.campaign_name}</span>
                          </td>
                          <td className="py-2 text-right tabular-nums">{c.contactos}</td>
                          <td className="py-2 text-right tabular-nums">{pc(c.tasa_respuesta)}</td>
                          <td className="py-2 text-right tabular-nums">{c.positivas}</td>
                          <td className={cn('py-2 text-right tabular-nums', c.reuniones > 0 && 'font-semibold text-emerald-700')}>{c.reuniones}</td>
                          <td className="py-2 text-right tabular-nums">{c.enviados ? pc(Math.round((c.rebotes / c.enviados) * 1000) / 10) : '—'}</td>
                          <td className="py-2 pr-2 text-right tabular-nums">{eur(c.coste_reunion)}</td>
                        </tr>
                        {open === c.campaign_id && (
                          <tr>
                            <td colSpan={7} className="bg-gray-50/70 px-4 py-3">
                              {(data.steps[c.campaign_id] ?? []).length === 0 ? (
                                <p className="text-xs text-gray-400">Warmbly no ha mandado el detalle por email de la secuencia.</p>
                              ) : (
                                <div className="space-y-1.5">
                                  {data.steps[c.campaign_id].map((st) => (
                                    <div key={`${st.paso}-${st.variante}`} className="grid grid-cols-[90px_1fr_90px_80px] items-center gap-2 text-xs">
                                      <span className="font-medium text-gray-700">
                                        Email {st.paso}
                                        {st.variante !== 'A' || data.steps[c.campaign_id].some((x) => x.paso === st.paso && x.variante !== 'A') ? ` · ${st.variante}` : ''}
                                      </span>
                                      <span className="truncate text-gray-500">{st.asunto || '(seguimiento)'}</span>
                                      <span className="text-right tabular-nums text-gray-600">{st.enviados} enviados</span>
                                      <span className="text-right font-medium tabular-nums">{pc(st.tasa_respuesta)}</span>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    ))}
                  </tbody>
                </table>
              )}
            </CardContent>
          </Card>

          <div className="grid gap-5 lg:grid-cols-2">
            <Card className="shadow-sm">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-semibold text-gray-800">Tipos de respuesta</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="flex flex-wrap gap-1.5">
                  {REPLY_TYPES.filter((t) => t.id !== 'otra' || data.replies.otra > 0).map((t) => (
                    <Pill key={t.id} tone={t.tone as Tone}>
                      {t.label} {data.replies[t.id] ?? 0}
                    </Pill>
                  ))}
                </div>
                <p className="mt-3 text-sm text-gray-600">
                  Tiempo medio en contestar a una positiva: <b className="font-semibold text-gray-900">{dur(data.respuesta_media_min)}</b>
                </p>
              </CardContent>
            </Card>
            <Card className="shadow-sm">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-semibold text-gray-800">Avisos</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {data.alerts.length === 0 && <p className="text-sm text-gray-400">Nada que destacar.</p>}
                {data.alerts.map((a, i) => {
                  const Icon = a.icon === 'mail' ? Mail : a.icon === 'calendar' ? Calendar : a.icon === 'cost' ? Euro : AlertTriangle
                  return (
                    <div key={i} className={cn('flex gap-2 rounded-xl px-3 py-2 text-sm', TONE[a.tone])}>
                      <Icon className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>{a.text}</span>
                    </div>
                  )
                })}
              </CardContent>
            </Card>
          </div>
        </>
      )}

      <Dialog open={goalOpen} onOpenChange={setGoalOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Objetivo de reuniones por email</DialogTitle>
          </DialogHeader>
          <input type="number" min={0} className={field} value={goal} onChange={(e) => setGoal(e.target.value)} placeholder="6" aria-label="Reuniones al mes" />
          <div className="flex justify-end gap-2">
            <Button variant="outline" size="sm" className="rounded-xl" onClick={() => setGoalOpen(false)}>
              Cancelar
            </Button>
            <Button size="sm" className="rounded-xl" onClick={saveGoal}>
              Guardar
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
