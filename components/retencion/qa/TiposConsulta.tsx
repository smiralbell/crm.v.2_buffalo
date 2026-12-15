import { useCallback, useEffect, useMemo, useState } from 'react'
import { AlertTriangle, ArrowRight, Check, ChevronDown, ChevronLeft, ChevronRight, Download, Loader2, Merge, Pencil, Plus, Sparkles, Wand2, X } from 'lucide-react'
import TutorialButton from '@/components/marketing/TutorialButton'
import { readJson } from './http'
import { num } from '@/lib/retencion/vigilancia/experiencia'
import type { InformeMes, TipoLeido } from '@/lib/retencion/vigilancia/tipos-informe'
import type { DatosMes, Ejemplo, FilaTipo } from '@/lib/retencion/vigilancia/tipos-mes'

/**
 * Tipos de consulta: el análisis del mes. Cada conversación se clasifica en el tipo de lo que la persona venía a hacer
 * y por cada tipo se ve cuántas hay, cuántas se resuelven, si la gente sale más contenta de lo que entró, si suena a persona,
 * cuántas acaban en el equipo y si se siguió la instrucción del cliente. Se puede llevar a la reunión en un Excel.
 */

type Datos = DatosMes & { cliente: string; admin: boolean }

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const nombreMes = (m: string) => `${MESES[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`
const sumaMes = (m: string, d: number) => {
  const t = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1 + d, 1))
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}`
}
const hoyMes = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' }).slice(0, 7)
const diaCorto = (iso: string) => new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })
const pct = (v: number | null | undefined) => (v == null ? '—' : `${v} %`)

const TUTORIAL = [
  {
    title: 'Qué es esto',
    body: (
      <p>
        Cada conversación que revisa la vigilancia se coloca en un <b>tipo de consulta</b>: lo que la persona venía a hacer («Pedir cita», «Saber cómo va mi caso», «Reclamar una deuda»…). Los tipos son de cada cliente y nacen de lo que la gente pregunta de verdad; pueden aparecer nuevos con el tiempo.
      </p>
    ),
  },
  {
    title: 'Cómo se lee',
    body: (
      <p>
        Arriba eliges el mes. Las cinco tarjetas son todas las consultas juntas. Debajo hay una tarjeta por tipo, de más a menos consultas, con cuántas se <b>resuelven</b>, si la gente <b>sale más contenta</b> de lo que entró, si el agente <b>suena a persona</b>, cuántas <b>acaban en el equipo</b> y si se <b>sigue la instrucción</b>. Con menos de 5 casos no hay avisos: una conversación mala no es una tendencia.
      </p>
    ),
  },
  {
    title: 'La instrucción de cada tipo',
    body: (
      <p>
        Es cómo quiere el cliente que se trate ese tipo de consulta («pedir siempre el teléfono antes de dar cita»). Se comprueba en cada conversación igual que una norma, con una cita que lo pruebe. Si el tipo no tiene, pulsa «Proponer con IA»: sale de las instrucciones de su asistente y de casos reales, pero <b>no se comprueba hasta que la confirmes</b>.
      </p>
    ),
  },
  {
    title: 'Ordenar y corregir',
    body: (
      <p>
        Si la IA ha puesto dos nombres al mismo tipo, fusiónalos; si uno sobra, archívalo; si una conversación está mal colocada, cámbiala desde sus ejemplos. Nada se borra y todo se puede deshacer. «Ordenar tipos» une los nombres nuevos con los que ya hay.
      </p>
    ),
  },
  {
    title: 'Para la reunión con el cliente',
    body: (
      <p>
        «Leer el mes con IA» escribe cómo va cada tipo, cómo suena el agente y qué conviene hablar con el cliente. «Excel» lo descarga todo en una tabla <b>sin nombres, teléfonos ni correos</b>, lista para enseñarla. Cada caso se puede abrir para comprobarlo: la IA puede equivocarse.
      </p>
    ),
  },
]

function Kpi({ titulo, valor, sub, antes }: { titulo: string; valor: string; sub?: string | null; antes?: string | null }) {
  return (
    <div className="rounded-2xl bg-white p-3 ring-1 ring-black/5">
      <p className="text-[11px] font-medium uppercase tracking-[0.05em] text-gray-400">{titulo}</p>
      <p className="mt-1 text-xl font-semibold tabular-nums text-gray-900">{valor}</p>
      {sub && <p className="mt-0.5 text-[12px] leading-snug text-gray-500">{sub}</p>}
      {antes && <p className="mt-0.5 text-[11px] text-gray-400">{antes}</p>}
    </div>
  )
}

function Dato({ t, v, sub, mal }: { t: string; v: string; sub?: string; mal?: boolean }) {
  return (
    <div className="min-w-0">
      <p className="text-[11px] text-gray-400">{t}</p>
      <p className={`text-sm font-semibold tabular-nums ${mal ? 'text-amber-700' : 'text-gray-900'}`}>{v}</p>
      {sub && <p className="truncate text-[11px] text-gray-400">{sub}</p>}
    </div>
  )
}

const satTxt = (f: FilaTipo) => (f.satisfaccion?.inicio != null && f.satisfaccion.final != null ? `${num(f.satisfaccion.inicio, true)} → ${num(f.satisfaccion.final, true)}` : '—')

function Caso({ e, admin, onAbrir, tipos, onMover }: { e: Ejemplo; admin: boolean; onAbrir?: (runId: string) => void; tipos: { id: string; nombre: string }[]; onMover: (e: Ejemplo, tipoId: string | null) => void }) {
  return (
    <div className={`rounded-xl px-3 py-2 text-[13px] leading-snug ${e.clase === 'bien' ? 'bg-emerald-50 text-emerald-900' : 'bg-gray-50 text-gray-800'}`}>
      <p>{e.resumen}</p>
      <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-gray-500">
        <span className={`rounded-full px-2 py-0.5 ${e.clase === 'bien' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>{e.por_que}</span>
        <span>
          {e.fuente}
          {e.fecha ? ` · ${diaCorto(e.fecha)}` : ''}
        </span>
        {admin && e.run_id && onAbrir && (
          <button type="button" className="inline-flex items-center gap-0.5 font-medium text-gray-700 underline-offset-2 hover:underline" onClick={() => onAbrir(e.run_id)}>
            Abrir esa revisión <ArrowRight className="h-3 w-3" />
          </button>
        )}
        {admin && e.run_id && (
          <select
            className="h-6 rounded-full border-0 bg-white px-2 text-[11px] text-gray-600 ring-1 ring-black/10"
            value=""
            aria-label="Cambiar de tipo"
            onChange={(ev) => ev.target.value && onMover(e, ev.target.value === '__ia' ? null : ev.target.value)}
          >
            <option value="">Cambiar de tipo…</option>
            {tipos.map((t) => (
              <option key={t.id} value={t.id}>
                {t.nombre}
              </option>
            ))}
            <option value="__ia">Volver a lo que dijo la IA</option>
          </select>
        )}
      </p>
    </div>
  )
}

export default function TiposConsulta({ proyectoId, isAdmin, onAbrir }: { proyectoId: string; isAdmin: boolean; onAbrir?: (runId: string) => void }) {
  const api = `/api/retencion/proyectos/${proyectoId}/tipos`
  const [mes, setMes] = useState(hoyMes())
  const [datos, setDatos] = useState<Datos | null>(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [abierto, setAbierto] = useState<string | null>(null)
  const [edit, setEdit] = useState<{ id: string; nombre: string; descripcion: string; instruccion: string } | null>(null)
  const [nuevo, setNuevo] = useState<{ nombre: string; descripcion: string; instruccion: string } | null>(null)
  const [fusion, setFusion] = useState<{ id: string; en: string } | null>(null)

  const cargar = useCallback(async () => {
    try {
      const res = await fetch(`${api}?mes=${mes}`)
      const d = await readJson<any>(res)
      if (!res.ok) throw new Error(d.error || 'No se pudo cargar')
      setDatos(d as Datos)
      setErr('')
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'No se pudo cargar')
    }
  }, [api, mes])

  useEffect(() => {
    setDatos(null)
    void cargar()
  }, [cargar])

  const leyendo = datos?.informe?.status === 'running'
  useEffect(() => {
    if (!leyendo) return
    const t = setInterval(() => void cargar(), 3000)
    return () => clearInterval(t)
  }, [leyendo, cargar])

  const post = async (key: string, body: Record<string, unknown>) => {
    setBusy(key)
    setErr('')
    try {
      const res = await fetch(api, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const d = await readJson<any>(res)
      if (!res.ok) throw new Error(d.error || 'No se pudo hacer')
      await cargar()
      return d as any
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'No se pudo hacer')
      return null
    } finally {
      setBusy(null)
    }
  }

  const informe = datos?.informe?.status === 'ok' ? (datos.informe.output as InformeMes) : null
  const leido = useMemo(() => new Map((informe?.tipos || []).map((t) => [t.nombre, t] as [string, TipoLeido])), [informe])
  const tiposActivos = useMemo(() => (datos?.tipos || []).filter((t) => t.estado === 'activo').map((t) => ({ id: t.id, nombre: t.nombre })), [datos])
  const g = datos?.global
  const a = datos?.global_antes
  const delta = (v: number | null | undefined, antes: number | null | undefined, suf = ' puntos') => (v != null && antes != null && v !== antes ? `${v > antes ? '+' : '−'}${Math.abs(v - antes)}${suf} frente al mes anterior` : null)
  const cob = datos?.cobertura
  const huecos = Boolean(cob && (cob.dias_sin_revisar.length || cob.dias_recortados || cob.aproximado || cob.sin_leer || cob.sin_verificar))

  const mover = (e: Ejemplo, tipoId: string | null) => void post('mover', { action: 'mover', fuente: e.fuente, conv_id: e.conv_id, tipo_id: tipoId })

  const guardar = async () => {
    if (!edit) return
    const d = await post('editar', { action: 'editar', id: edit.id, nombre: edit.nombre, descripcion: edit.descripcion, instruccion: edit.instruccion })
    if (d) setEdit(null)
  }

  const proponer = async (f: FilaTipo) => {
    if (!f.id) return
    const d = await post('sugerir', { action: 'sugerir', id: f.id })
    if (d?.instruccion) setEdit({ id: f.id, nombre: f.nombre, descripcion: f.descripcion, instruccion: d.instruccion })
  }

  return (
    <div className="space-y-4">
      {/* Una sola fila: mes, y las acciones */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center rounded-full bg-white ring-1 ring-black/5">
          <button type="button" className="rounded-full p-2 text-gray-500 hover:bg-gray-50" aria-label="Mes anterior" onClick={() => setMes(sumaMes(mes, -1))}>
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="min-w-[110px] text-center text-sm font-medium capitalize text-gray-900">{nombreMes(mes)}</span>
          <button type="button" className="rounded-full p-2 text-gray-500 hover:bg-gray-50 disabled:opacity-30" aria-label="Mes siguiente" disabled={mes >= hoyMes()} onClick={() => setMes(sumaMes(mes, 1))}>
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
        {datos?.en_curso && <span className="rounded-full bg-sky-50 px-2.5 py-1 text-[11px] font-medium text-sky-700">Mes en curso</span>}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <TutorialButton title="Tipos de consulta" intro="Qué se consulta, cómo se atiende y cómo sale la gente, tipo a tipo." steps={TUTORIAL} />
          {isAdmin && datos && datos.sin_agrupar.conversaciones > 0 && (
            <button type="button" disabled={busy === 'ordenar'} onClick={() => void post('ordenar', { action: 'ordenar', mes })} className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-amber-50 px-3 text-[13px] font-medium text-amber-800 ring-1 ring-amber-200 hover:bg-amber-100">
              {busy === 'ordenar' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Wand2 className="h-3.5 w-3.5" />}
              Ordenar tipos ({datos.sin_agrupar.conversaciones})
            </button>
          )}
          {isAdmin && (
            <button type="button" disabled={leyendo || busy === 'informe' || !datos?.total} onClick={() => void post('informe', { action: 'informe', mes })} className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-white px-3 text-[13px] font-medium text-gray-800 ring-1 ring-black/10 hover:bg-gray-50 disabled:opacity-50">
              {leyendo || busy === 'informe' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
              {informe ? 'Volver a leer el mes' : 'Leer el mes con IA'}
            </button>
          )}
          {isAdmin && datos && datos.total > 0 && (
            <a href={`${api}?mes=${mes}&excel=1`} className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-gray-900 px-3 text-[13px] font-medium text-white hover:bg-gray-800">
              <Download className="h-3.5 w-3.5" />
              Excel
            </a>
          )}
          {isAdmin && (
            <button type="button" onClick={() => setNuevo({ nombre: '', descripcion: '', instruccion: '' })} className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-white px-3 text-[13px] font-medium text-gray-800 ring-1 ring-black/10 hover:bg-gray-50">
              <Plus className="h-3.5 w-3.5" />
              Nuevo tipo
            </button>
          )}
        </div>
      </div>

      {err && <p className="rounded-xl bg-red-50 px-3 py-2 text-[13px] text-red-700">{err}</p>}
      {!datos && !err && (
        <p className="flex items-center gap-2 text-sm text-gray-500">
          <Loader2 className="h-4 w-4 animate-spin" /> Cargando…
        </p>
      )}

      {nuevo && (
        <div className="space-y-2 rounded-2xl bg-white p-4 ring-1 ring-black/5">
          <p className="text-sm font-medium text-gray-900">Nuevo tipo de consulta</p>
          <input className="w-full rounded-xl border-0 bg-gray-50 px-3 py-2 text-sm ring-1 ring-black/10" placeholder="Nombre (2 a 5 palabras): «Pedir cita»" value={nuevo.nombre} onChange={(e) => setNuevo({ ...nuevo, nombre: e.target.value })} />
          <input className="w-full rounded-xl border-0 bg-gray-50 px-3 py-2 text-sm ring-1 ring-black/10" placeholder="Qué entra aquí (una frase)" value={nuevo.descripcion} onChange={(e) => setNuevo({ ...nuevo, descripcion: e.target.value })} />
          <textarea className="min-h-[70px] w-full rounded-xl border-0 bg-gray-50 px-3 py-2 text-sm ring-1 ring-black/10" placeholder="Cómo quiere el cliente que se trate (opcional)" value={nuevo.instruccion} onChange={(e) => setNuevo({ ...nuevo, instruccion: e.target.value })} />
          <div className="flex gap-2">
            <button type="button" disabled={busy === 'crear' || nuevo.nombre.trim().length < 2} className="rounded-xl bg-gray-900 px-3 py-1.5 text-[13px] font-medium text-white disabled:opacity-50" onClick={async () => ((await post('crear', { action: 'crear', ...nuevo })) ? setNuevo(null) : undefined)}>
              Crear
            </button>
            <button type="button" className="rounded-xl px-3 py-1.5 text-[13px] text-gray-600 hover:bg-gray-50" onClick={() => setNuevo(null)}>
              Cancelar
            </button>
          </div>
        </div>
      )}

      {datos && huecos && cob && (
        <div className="flex items-start gap-2 rounded-2xl bg-amber-50 px-3 py-2.5 text-[13px] leading-snug text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            {cob.sin_leer > 0 && <>No se pudieron leer {cob.sin_leer} conversaciones. </>}
            {cob.dias_sin_revisar.length > 0 && <>Sin revisar: {cob.dias_sin_revisar.slice(0, 8).map(diaCorto).join(', ')}{cob.dias_sin_revisar.length > 8 ? '…' : ''}. </>}
            {cob.dias_recortados > 0 && <>{cob.dias_recortados === 1 ? '1 día tenía más conversaciones' : `${cob.dias_recortados} días tenían más conversaciones`} de las que se leen (el tope). </>}
            {cob.aproximado && <>El recuento de algún día es aproximado. </>}
            {cob.sin_verificar > 0 && !cob.aproximado && <>{cob.sin_verificar === 1 ? '1 día con el recuento sin verificar' : `${cob.sin_verificar} días con el recuento sin verificar`}. </>}
            Los números son de lo que sí se leyó.
          </p>
        </div>
      )}

      {datos && !datos.total && !err && (
        <div className="rounded-2xl bg-white p-6 text-center ring-1 ring-black/5">
          <p className="text-sm font-medium text-gray-900">No hay conversaciones revisadas en {nombreMes(mes)}</p>
          <p className="mt-1 text-[13px] text-gray-500">Los tipos aparecen solos cuando la vigilancia revisa las conversaciones del cliente. La primera vez propone unos primeros tipos a partir de su sistema.</p>
        </div>
      )}

      {datos && datos.total > 0 && g && (
        <>
          <div className="grid grid-cols-2 gap-2 lg:grid-cols-5">
            <Kpi titulo="Consultas" valor={String(datos.total)} sub={`${datos.filas.filter((f) => f.id).length} tipos`} antes={a ? `Mes anterior: ${a.total}` : null} />
            <Kpi titulo="Resueltas" valor={pct(g.pct_resueltas)} sub={delta(g.pct_resueltas, a?.pct_resueltas)} />
            <Kpi titulo="Satisfacción" valor={g.satisfaccion?.diferencia != null ? num(g.satisfaccion.diferencia, true) : '—'} sub={g.satisfaccion?.inicio != null ? `Entran ${num(g.satisfaccion.inicio, true)} · salen ${num(g.satisfaccion.final ?? 0, true)}` : undefined} antes={`Mejor ${pct(g.pct_mejoran)} · peor ${pct(g.pct_empeoran)}`} />
            <Kpi titulo="Suena a persona" valor={g.naturalidad != null ? `${num(g.naturalidad)} de 5` : '—'} sub={g.pct_robot != null ? `${g.pct_robot} % suena a robot` : undefined} />
            <Kpi titulo="Acaban en el equipo" valor={pct(g.pct_al_equipo)} sub={g.ia_no_supo ? `La IA no supo en ${g.ia_no_supo}` : undefined} />
          </div>

          {(informe || leyendo || datos.informe?.status === 'error') && (
            <div className="rounded-2xl bg-white p-4 ring-1 ring-black/5">
              <p className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-[0.05em] text-gray-400">
                <Sparkles className="h-3 w-3" /> Lectura de la IA del mes
              </p>
              {leyendo && (
                <p className="mt-2 flex items-center gap-2 text-sm text-gray-600">
                  <Loader2 className="h-4 w-4 animate-spin" /> Leyendo el mes… tarda un minuto.
                </p>
              )}
              {datos.informe?.status === 'error' && <p className="mt-2 text-sm text-red-700">{datos.informe.error}</p>}
              {informe && (
                <>
                  <p className="mt-2 text-sm leading-relaxed text-gray-700">{informe.resumen}</p>
                  {informe.para_la_reunion.length > 0 && (
                    <div className="mt-3 rounded-xl bg-emerald-50 p-3">
                      <p className="text-[12px] font-semibold text-emerald-900">Para hablar con el cliente</p>
                      <ul className="mt-1 list-disc space-y-1 pl-4 text-[13px] leading-snug text-emerald-900">
                        {informe.para_la_reunion.map((p, i) => (
                          <li key={i}>{p}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {datos.nuevos.length > 0 && (
            <p className="rounded-2xl bg-sky-50 px-3 py-2 text-[13px] text-sky-900">
              Tipos nuevos este mes: <b>{datos.nuevos.join(', ')}</b>. Revisa si alguno es el mismo que otro y fusiónalos.
            </p>
          )}

          <div className="space-y-2">
            {datos.filas.map((f) => {
              const k = f.id ?? f.nombre
              const open = abierto === k
              const l = leido.get(f.nombre)
              const especial = !f.id || f.nombre === 'Sin consulta' || f.nombre === 'Otras consultas'
              const editando = edit && edit.id === f.id
              return (
                <div key={k} className="rounded-2xl bg-white ring-1 ring-black/5">
                  <button type="button" className="flex w-full items-start gap-3 p-3 text-left sm:items-center" onClick={() => setAbierto(open ? null : k)} aria-expanded={open}>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-semibold text-gray-900">{f.nombre}</span>
                        {f.id && !f.instruccion && !especial && <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[11px] text-gray-500">{f.propuesta ? 'Instrucción por confirmar' : 'Sin instrucción'}</span>}
                        {f.id && datos.nuevos.includes(f.nombre) && <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[11px] text-sky-800">Nuevo</span>}
                        {f.estado === 'archivado' && <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[11px] text-gray-500">Archivado</span>}
                        {f.poca_muestra && !especial && <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[11px] text-gray-500">Pocos casos</span>}
                      </div>
                      <div className="mt-1.5 flex items-center gap-2">
                        <div className="h-1.5 w-full max-w-[220px] overflow-hidden rounded-full bg-gray-100">
                          <div className="h-full rounded-full bg-emerald-500" style={{ width: `${Math.max(3, f.pct)}%` }} />
                        </div>
                        <span className="shrink-0 text-[12px] tabular-nums text-gray-500">
                          {f.total} · {f.pct} %{f.antes ? ` (antes ${f.antes.total})` : ''}
                        </span>
                      </div>
                      {f.avisos.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {f.avisos.map((x) => (
                            <span key={x} className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800 ring-1 ring-amber-200">
                              {x}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                    {!especial && (
                      <div className="hidden shrink-0 grid-cols-4 gap-4 md:grid">
                        <Dato t="Resueltas" v={pct(f.pct_resueltas)} mal={f.avisos.some((x) => x.includes('resuelve'))} />
                        <Dato t="Entran → salen" v={satTxt(f)} />
                        <Dato t="Suena a persona" v={f.naturalidad != null ? `${num(f.naturalidad)} de 5` : '—'} mal={f.avisos.some((x) => x.includes('robot'))} />
                        <Dato t="Siguen instrucción" v={f.instruccion ? pct(f.pct_cumple) : '—'} mal={f.avisos.some((x) => x.includes('instrucción'))} />
                      </div>
                    )}
                    <ChevronDown className={`mt-1 h-4 w-4 shrink-0 text-gray-400 transition-transform ${open ? 'rotate-180' : ''}`} />
                  </button>

                  {open && (
                    <div className="space-y-3 border-t border-gray-100 p-3">
                      {f.descripcion && <p className="text-[13px] text-gray-600">{f.descripcion}</p>}

                      {!especial && (
                        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
                          <Dato t="Resueltas" v={pct(f.pct_resueltas)} sub={f.antes?.pct_resueltas != null ? `antes ${f.antes.pct_resueltas} %` : undefined} />
                          <Dato t="Entran → salen" v={satTxt(f)} sub={`mejor ${pct(f.pct_mejoran)} · peor ${pct(f.pct_empeoran)}`} />
                          <Dato t="Suena a persona" v={f.naturalidad != null ? `${num(f.naturalidad)} de 5` : '—'} sub={f.pct_robot != null ? `${f.pct_robot} % a robot` : undefined} />
                          <Dato t="Con problemas" v={pct(f.pct_friccion)} sub={f.friccion[0]} />
                          <Dato t="Acaban en el equipo" v={pct(f.pct_al_equipo)} sub={f.ia_no_supo ? `la IA no supo ${f.ia_no_supo}` : undefined} />
                          <Dato t="Normas" v={`${f.normas_incumplen === 1 ? '1 fallo' : `${f.normas_incumplen} fallos`}`} sub={f.dudosas ? `${f.dudosas} dudosas` : undefined} />
                        </div>
                      )}
                      {Object.keys(f.canales).length > 1 && <p className="text-[12px] text-gray-500">Canales: {Object.entries(f.canales).map(([c, n]) => `${c} ${n}`).join(' · ')}</p>}

                      {f.id && !especial && (
                        <div className="rounded-xl bg-gray-50 p-3">
                          <p className="text-[12px] font-semibold text-gray-700">Cómo debe tratarse</p>
                          {editando ? (
                            <div className="mt-2 space-y-2">
                              <input className="w-full rounded-xl border-0 bg-white px-3 py-2 text-sm ring-1 ring-black/10" value={edit.nombre} onChange={(e) => setEdit({ ...edit, nombre: e.target.value })} aria-label="Nombre" />
                              <input className="w-full rounded-xl border-0 bg-white px-3 py-2 text-sm ring-1 ring-black/10" placeholder="Qué entra aquí" value={edit.descripcion} onChange={(e) => setEdit({ ...edit, descripcion: e.target.value })} />
                              <textarea className="min-h-[90px] w-full rounded-xl border-0 bg-white px-3 py-2 text-sm ring-1 ring-black/10" placeholder="Cómo quiere el cliente que se trate: concreto y comprobable en una conversación" value={edit.instruccion} onChange={(e) => setEdit({ ...edit, instruccion: e.target.value })} />
                              <div className="flex gap-2">
                                <button type="button" disabled={busy === 'editar'} className="rounded-xl bg-gray-900 px-3 py-1.5 text-[13px] font-medium text-white disabled:opacity-50" onClick={() => void guardar()}>
                                  Guardar y confirmar
                                </button>
                                <button type="button" className="rounded-xl px-3 py-1.5 text-[13px] text-gray-600 hover:bg-white" onClick={() => setEdit(null)}>
                                  Cancelar
                                </button>
                              </div>
                            </div>
                          ) : (
                            <>
                              {f.instruccion ? (
                                <p className="mt-1 whitespace-pre-wrap text-[13px] leading-relaxed text-gray-800">{f.instruccion}</p>
                              ) : f.propuesta ? (
                                <div className="mt-1">
                                  <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-gray-800">{f.propuesta}</p>
                                  <p className="mt-1 text-[12px] text-amber-700">Propuesta sin confirmar: todavía no se comprueba en las conversaciones.</p>
                                </div>
                              ) : (
                                <p className="mt-1 text-[13px] text-gray-500">Sin instrucción: no se comprueba cómo se trata este tipo.</p>
                              )}
                              {isAdmin && (
                                <div className="mt-2 flex flex-wrap gap-2">
                                  {f.propuesta && (
                                    <button type="button" disabled={busy === 'confirmar'} className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 text-[13px] font-medium text-white disabled:opacity-50" onClick={() => void post('confirmar', { action: 'confirmar', id: f.id })}>
                                      <Check className="h-3.5 w-3.5" /> Confirmar
                                    </button>
                                  )}
                                  <button type="button" className="inline-flex items-center gap-1 rounded-xl bg-white px-3 py-1.5 text-[13px] font-medium text-gray-800 ring-1 ring-black/10" onClick={() => setEdit({ id: f.id!, nombre: f.nombre, descripcion: f.descripcion, instruccion: f.instruccion || f.propuesta })}>
                                    <Pencil className="h-3.5 w-3.5" /> {f.instruccion || f.propuesta ? 'Editar' : 'Escribir'}
                                  </button>
                                  {!f.instruccion && !f.propuesta && (
                                    <button type="button" disabled={busy === 'sugerir'} className="inline-flex items-center gap-1 rounded-xl bg-white px-3 py-1.5 text-[13px] font-medium text-gray-800 ring-1 ring-black/10 disabled:opacity-50" onClick={() => void proponer(f)}>
                                      {busy === 'sugerir' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />} Proponer con IA
                                    </button>
                                  )}
                                </div>
                              )}
                              {f.instruccion && (
                                <p className="mt-2 text-[12px] text-gray-500">
                                  La siguen {pct(f.pct_cumple)} · sí {f.instruccion_eval.si}, en parte {f.instruccion_eval.parcial}, no {f.instruccion_eval.no}
                                </p>
                              )}
                            </>
                          )}
                        </div>
                      )}

                      {l && (l.como_va || l.comunicacion || l.mejoras.length > 0) && (
                        <div className="rounded-xl bg-emerald-50/60 p-3 text-[13px] leading-snug text-emerald-950">
                          <p className="flex items-center gap-1 text-[12px] font-semibold">
                            <Sparkles className="h-3 w-3" /> Lectura de la IA
                          </p>
                          {l.como_va && <p className="mt-1">{l.como_va}</p>}
                          {l.comunicacion && (
                            <p className="mt-1">
                              <b>Comunicación:</b> {l.comunicacion}
                            </p>
                          )}
                          {l.mejoras.length > 0 && (
                            <ul className="mt-1 list-disc pl-4">
                              {l.mejoras.map((m) => (
                                <li key={m}>{m}</li>
                              ))}
                            </ul>
                          )}
                          {l.instruccion_propuesta && !f.instruccion && <p className="mt-1 text-[12px] text-emerald-800">Instrucción que propone: {l.instruccion_propuesta}</p>}
                        </div>
                      )}

                      {f.sin_resolver.length > 0 && (
                        <div>
                          <p className="text-[12px] font-semibold text-gray-700">Lo que no se resolvió</p>
                          <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[13px] text-gray-700">
                            {f.sin_resolver.map((x) => (
                              <li key={x}>{x}</li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {f.ejemplos.length > 0 && (
                        <div className="space-y-1.5">
                          <p className="text-[12px] font-semibold text-gray-700">Casos para mirar</p>
                          {f.ejemplos.map((e) => (
                            <Caso key={`${e.run_id}-${e.conv_id}-${e.por_que}`} e={e} admin={isAdmin} onAbrir={onAbrir} tipos={tiposActivos.filter((t) => t.id !== f.id)} onMover={mover} />
                          ))}
                        </div>
                      )}

                      {isAdmin && f.id && (
                        <div className="flex flex-wrap items-center gap-2 border-t border-gray-100 pt-2">
                          {fusion?.id === f.id ? (
                            <>
                              <select className="h-8 rounded-xl border-0 bg-gray-50 px-2 text-[13px] ring-1 ring-black/10" value={fusion.en} onChange={(e) => setFusion({ id: f.id!, en: e.target.value })}>
                                <option value="">Fusionar con…</option>
                                {tiposActivos
                                  .filter((t) => t.id !== f.id)
                                  .map((t) => (
                                    <option key={t.id} value={t.id}>
                                      {t.nombre}
                                    </option>
                                  ))}
                              </select>
                              <button type="button" disabled={!fusion.en || busy === 'fusionar'} className="rounded-xl bg-gray-900 px-3 py-1.5 text-[13px] font-medium text-white disabled:opacity-50" onClick={async () => ((await post('fusionar', { action: 'fusionar', id: f.id, en: fusion.en })) ? setFusion(null) : undefined)}>
                                Fusionar
                              </button>
                              <button type="button" className="rounded-xl p-1.5 text-gray-500 hover:bg-gray-50" aria-label="Cancelar" onClick={() => setFusion(null)}>
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </>
                          ) : (
                            <>
                              <button type="button" className="inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-[13px] text-gray-700 hover:bg-gray-50" onClick={() => setFusion({ id: f.id!, en: '' })}>
                                <Merge className="h-3.5 w-3.5" /> Es lo mismo que otro tipo
                              </button>
                              <button type="button" className="rounded-xl px-2.5 py-1.5 text-[13px] text-gray-700 hover:bg-gray-50" onClick={() => void post('archivar', { action: 'archivar', id: f.id })}>
                                Archivar
                              </button>
                              {f.estado === 'archivado' && (
                                <button type="button" className="rounded-xl px-2.5 py-1.5 text-[13px] text-gray-700 hover:bg-gray-50" onClick={() => void post('restaurar', { action: 'restaurar', id: f.id })}>
                                  Restaurar
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )
            })}
          </div>

          {datos.sin_agrupar.nombres.length > 0 && (
            <p className="text-[12px] text-gray-500">
              Nombres que aún no están unidos a un tipo: {datos.sin_agrupar.nombres.slice(0, 8).map((n) => `${n.nombre} (${n.veces})`).join(', ')}
              {datos.sin_agrupar.nombres.length > 8 ? '…' : ''}
            </p>
          )}
        </>
      )}
    </div>
  )
}
