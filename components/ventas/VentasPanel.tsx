import { useEffect, useState } from 'react'
import { HelpCircle, Pencil } from 'lucide-react'
import type { DateRange } from '@/lib/marketing/date-range'
import type { VentasPanel as PanelData } from '@/lib/ventas/types'
import { Barra, Caja, Cambio, Cargando, Fallo, Tabla, eur, pct } from '@/components/ventas/shared'
import CanalDonut, { costePorCliente } from '@/components/ventas/CanalDonut'

function Kpi({ label, valor, detalle, ayuda }: { label: string; valor: string; detalle?: React.ReactNode; ayuda: string }) {
  return (
    <div className="rounded-2xl border border-gray-200 bg-white p-5">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-gray-500">{label}</span>
        <span title={ayuda}>
          <HelpCircle className="h-3.5 w-3.5 text-gray-400" />
        </span>
      </div>
      <div className="mt-2 text-3xl font-bold tracking-tight text-gray-900">{valor}</div>
      <div className="mt-1">{detalle}</div>
    </div>
  )
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const mesLargo = (period: string) => {
  const [y, m] = period.split('-').map(Number)
  return m ? `${MESES[m - 1]} ${y}` : period
}

export default function VentasPanel({ range, reloadToken = 0, onPanel }: { range: DateRange; reloadToken?: number; onPanel?: (p: PanelData) => void }) {
  const [data, setData] = useState<PanelData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [editando, setEditando] = useState<string | null>(null)
  const [valorObj, setValorObj] = useState('')
  const [tick, setTick] = useState(0)
  const [verTabla, setVerTabla] = useState(false)

  useEffect(() => {
    let alive = true
    setError(null)
    fetch(`/api/ventas/panel?since=${range.since}&until=${range.until}`)
      .then(async (r) => {
        const j = await r.json()
        if (!r.ok) throw new Error(j.error || 'Error')
        return j as PanelData
      })
      .then((d) => {
        if (!alive) return
        setData(d)
        onPanel?.(d)
      })
      .catch((e) => alive && setError(e.message))
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range.since, range.until, reloadToken, tick])

  if (error) return <Fallo texto={error} />
  if (!data) return <Cargando />

  const k = data.kpis
  const tasa = pct(k.ganados.valor, k.r1.valor)
  const tasaAntes = pct(k.ganados.antes, k.r1.antes)
  const e = data.embudo
  const totMot = data.motivos.reduce((s, m) => s + m.n, 0)
  const maxMot = Math.max(1, ...data.motivos.map((m) => m.n))

  const guardarObjetivo = async (clave: string) => {
    const v = valorObj.trim() === '' ? null : Number(valorObj.replace(',', '.'))
    if (v != null && (!Number.isFinite(v) || v < 0)) return
    await fetch('/api/ventas/panel', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ period: data.period, clave, valor: v }) })
    setEditando(null)
    setTick((n) => n + 1)
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label="Leads nuevos" valor={String(k.leads.valor)} detalle={<Cambio {...k.leads} />} ayuda="Personas reales que han entrado en el pipeline en estas fechas. Las pruebas no cuentan." />
        <Kpi label="R1 hechas" valor={String(k.r1.valor)} detalle={<Cambio {...k.r1} />} ayuda="Reuniones de diagnóstico celebradas, vengan de Cal.com, de Muse o de una llamada." />
        <Kpi
          label="Tasa de cierre"
          valor={`${tasa} %`}
          detalle={<span className="text-xs text-gray-500">ganados ÷ R1 hechas · antes {tasaAntes} %</span>}
          ayuda="De cada 100 R1, cuántas acaban en cliente."
        />
        <Kpi
          label="€ ganados"
          valor={eur(k.euros.setup)}
          detalle={
            <div className="space-y-1">
              <span className="block text-xs text-gray-500">
                {k.euros.mrr ? `Clientes nuevos · + ${eur(k.euros.mrr)}/mes de mensualidad nueva` : 'Clientes nuevos (setup)'}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-yellow-100 px-2 py-0.5 text-xs font-medium text-yellow-900">
                ★ Clientes que repiten: {eur(k.repite?.setup ?? 0)}
                {k.repite?.mrr ? ` + ${eur(k.repite.mrr)}/mes` : ''}
              </span>
            </div>
          }
          ayuda="Arriba, el setup de los clientes nuevos ganados en estas fechas. En dorado, lo vendido a clientes que repiten (ampliaciones), que no cuenta en leads, R1 ni tasa de cierre."
        />
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <CanalDonut titulo="De dónde vienen los leads" sub="Leads nuevos por canal en estas fechas" filas={data.canales} medida="leads" />
        <Caja titulo="Dónde se cae la gente" sub="Todos los canales, en estas fechas">
          {[
            { l: 'Leads', v: e.leads },
            { l: 'R1 hecha', v: e.r1 },
            { l: 'R2 hecha', v: e.r2 },
            { l: 'Ganados', v: e.ganados },
          ].map((p, i, arr) => (
            <div key={p.l} className="mb-3">
              <div className="mb-1 flex justify-between text-sm">
                <span className="text-gray-700">{p.l}</span>
                <span className="tabular-nums">
                  <b>{p.v}</b>
                  {i > 0 && arr[i - 1].v > 0 && <span className="ml-2 text-xs text-gray-400">{pct(p.v, arr[i - 1].v)} % del paso anterior</span>}
                </span>
              </div>
              <Barra valor={p.v} max={Math.max(1, e.leads)} />
            </div>
          ))}
        </Caja>
      </div>

      <div>
        <button type="button" onClick={() => setVerTabla((v) => !v)} className="text-xs text-gray-500 underline hover:text-gray-800">
          {verTabla ? 'Ocultar detalle por canal' : 'Ver detalle por canal en tabla'}
        </button>
        {verTabla && (
          <Caja className="mt-3">
            <Tabla
              cabeza={['Canal', 'Leads', 'R1', 'Ganados', 'Cierre', '€ ganados', '€ / cliente']}
              filas={data.canales.map((f) => [
                <span key="c" className="font-medium">{f.label}</span>,
                f.leads,
                f.r1,
                f.ganados,
                f.r1 ? `${pct(f.ganados, f.r1)} %` : '—',
                f.euros ? eur(f.euros) : '—',
                costePorCliente(f),
              ])}
            />
          </Caja>
        )}
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <Caja titulo="Por qué no cerramos" sub={`${totMot} perdidos en los últimos 90 días`}>
          {data.motivos.length === 0 ? (
            <p className="py-6 text-center text-sm text-gray-400">Aún no hay perdidos con motivo</p>
          ) : (
            data.motivos.map((m) => (
              <div key={m.id} className="mb-3">
                <div className="mb-1 flex justify-between text-sm">
                  <span className="text-gray-700">{m.label}</span>
                  <span className="tabular-nums text-gray-500">
                    {m.n} · {pct(m.n, totMot)} %
                  </span>
                </div>
                <Barra valor={m.n} max={maxMot} color="bg-red-400" />
              </div>
            ))
          )}
        </Caja>

        <Caja titulo={`Objetivos de ${mesLargo(data.period)}`} sub="Siempre del mes entero, filtres las fechas que filtres. Pulsa el lápiz para fijarlos">
          <div className="space-y-4">
            {data.objetivos.map((o) => (
              <div key={o.clave}>
                <div className="mb-1 flex items-center justify-between text-sm">
                  <span className="text-gray-700">{o.label}</span>
                  {editando === o.clave ? (
                    <span className="flex items-center gap-1">
                      <input
                        autoFocus
                        value={valorObj}
                        onChange={(ev) => setValorObj(ev.target.value)}
                        onKeyDown={(ev) => ev.key === 'Enter' && guardarObjetivo(o.clave)}
                        className="h-7 w-20 rounded-md border border-gray-300 px-2 text-right text-sm"
                        inputMode="decimal"
                      />
                      <button onClick={() => guardarObjetivo(o.clave)} className="rounded-md bg-gray-900 px-2 py-1 text-xs text-white">
                        Guardar
                      </button>
                    </span>
                  ) : (
                    <span className="flex items-center gap-2 tabular-nums">
                      <b>{o.clave === 'euros' ? eur(o.valor) : o.valor}</b>
                      <span className="text-gray-400">/ {o.objetivo == null ? '—' : o.clave === 'euros' ? eur(o.objetivo) : o.objetivo}</span>
                      <button
                        onClick={() => {
                          setEditando(o.clave)
                          setValorObj(o.objetivo == null ? '' : String(o.objetivo))
                        }}
                        aria-label={`Fijar objetivo de ${o.label}`}
                        className="rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                    </span>
                  )}
                </div>
                <Barra valor={o.valor} max={o.objetivo || Math.max(1, o.valor)} />
              </div>
            ))}
          </div>
        </Caja>
      </div>
    </div>
  )
}
