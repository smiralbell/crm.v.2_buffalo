import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, CalendarClock, Check, FlaskConical, Loader2, Plus, Terminal, Trash2, TrendingDown, TrendingUp } from 'lucide-react'
import ws from '@/components/retencion/WatchSystemMap.module.css'
import s from './qa.module.css'
import { readJson } from './http'
import { timeAgo } from './FlowBits'
import CopiarRegistro from './CopiarRegistro'
import type { AutoConfig, Brain, BrainPhaseId, BrainPregunta, Cobertura, PruebaItem, SpiderLogEntry } from '@/lib/retencion/qa/types'

/* ───────────── Registro en directo de un nodo ───────────── */

const NIVEL_CLASE: Record<SpiderLogEntry['nivel'], string> = { info: s.logInfo, ok: s.logOk, aviso: s.logAviso, error: s.logError }

/**
 * Lo que va haciendo el rastreo, línea a línea, como el registro de un nodo de n8n. Mientras corre se actualiza
 * solo; al terminar se queda el del último rastreo. `fases` filtra por nodo («all» enseña todo).
 */
export function NodeLog({ proyectoId, fases, runSeq, running, vacio, copiar }: { proyectoId: string; fases: BrainPhaseId[] | 'all'; runSeq: number; running: boolean; vacio?: string; copiar?: boolean }) {
  const [entries, setEntries] = useState<SpiderLogEntry[]>([])
  const after = useRef(0)
  const run = useRef(-1)
  const box = useRef<HTMLDivElement>(null)
  const pegado = useRef(true)

  useEffect(() => {
    if (run.current !== runSeq) {
      run.current = runSeq
      after.current = 0
      setEntries([])
    }
    if (!runSeq) return
    let vivo = true
    const traer = async () => {
      try {
        const r = await fetch(`/api/retencion/proyectos/${proyectoId}/cerebro?log=1&run=${runSeq}&after=${after.current}`)
        const d = await readJson<any>(r)
        if (!vivo || !r.ok) return
        const nuevas = (d.log || []) as SpiderLogEntry[]
        if (nuevas.length) {
          after.current = nuevas[nuevas.length - 1].id
          setEntries((prev) => [...prev, ...nuevas])
        }
      } catch {
        // Un fallo al pedir el registro no es grave: se vuelve a intentar en el siguiente latido.
      }
    }
    void traer()
    if (!running) {
      // Las últimas líneas se escriben justo al terminar: se pide otra vez un momento después.
      const t = setTimeout(traer, 1600)
      return () => {
        vivo = false
        clearTimeout(t)
      }
    }
    const t = setInterval(traer, 1400)
    return () => {
      vivo = false
      clearInterval(t)
    }
  }, [proyectoId, runSeq, running])

  const visibles = fases === 'all' ? entries : entries.filter((e) => fases.includes(e.fase as BrainPhaseId))

  useEffect(() => {
    const el = box.current
    if (el && pegado.current) el.scrollTop = el.scrollHeight
  }, [visibles.length])

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between">
        <p className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-[0.06em] text-gray-400">
          <Terminal className="h-3 w-3" />
          Registro{runSeq ? ` · rastreo ${runSeq}` : ''}
        </p>
        {running && (
          <span className="flex items-center gap-1.5 text-[11px] font-medium text-emerald-700">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
            En directo
          </span>
        )}
      </div>
      {copiar && runSeq > 0 && <CopiarRegistro proyectoId={proyectoId} ambito="cerebro" ejecucion={runSeq} />}
      <div
        ref={box}
        className={s.logBox}
        onScroll={(e) => {
          const el = e.currentTarget
          pegado.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24
        }}
      >
        {visibles.length ? (
          visibles.map((e) => (
            <div key={e.id} className={`${s.logLine} ${NIVEL_CLASE[e.nivel]}`}>
              <span className={s.logTime}>{new Date(e.at).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
              <span className={s.logText}>{e.texto}</span>
            </div>
          ))
        ) : (
          <p className="px-1 py-2 text-[12px] text-gray-400">{running ? 'Esperando a que este paso empiece…' : vacio || (runSeq ? 'Este paso no escribió nada en el último rastreo.' : 'Todavía no hay registro. Lanza el rastreo y aparecerá aquí.')}</p>
        )}
      </div>
    </div>
  )
}

/* ───────────── Cobertura: qué se leyó y qué no ───────────── */

function Dato({ valor, texto, malo }: { valor: string | number; texto: string; malo?: boolean }) {
  return (
    <div className={`${s.stat} ${malo ? s.statMalo : ''}`}>
      <strong>{valor}</strong>
      <span>{texto}</span>
    </div>
  )
}

export function CoberturaCard({ cob }: { cob: Cobertura | undefined }) {
  if (!cob) {
    return <p className="rounded-2xl bg-gray-50 px-3 py-2 text-[13px] text-gray-500">Este cerebro es de antes de que se midiera la cobertura. Haz un rastreo completo y aquí verás qué se leyó y qué no.</p>
  }
  const pct = cob.datos ? Math.round((cob.verificados / cob.datos) * 100) : 0
  const avisos: string[] = []
  if (cob.fuera_por_tope) avisos.push(cob.fuera_por_tope === 1 ? '1 archivo se quedó fuera por el tope de tamaño (lo menos importante).' : `${cob.fuera_por_tope} archivos se quedaron fuera por el tope de tamaño (lo menos importante).`)
  if (cob.recortados) avisos.push(cob.recortados === 1 ? '1 archivo era enorme y se leyó solo el principio.' : `${cob.recortados} archivos eran enormes y se leyó solo el principio.`)
  if (cob.fallidos.length) avisos.push(cob.fallidos.length === 1 ? '1 archivo no se pudo leer; el próximo rastreo lo reintenta.' : `${cob.fallidos.length} archivos no se pudieron leer; el próximo rastreo los reintenta.`)
  if (cob.trozos_fallidos) avisos.push(cob.trozos_fallidos === 1 ? 'Un trozo tuvo partes que la IA no pudo leer; se reintentan.' : `${cob.trozos_fallidos} trozos tuvieron partes que la IA no pudo leer; se reintentan.`)
  if (cob.arbol_truncado) avisos.push('GitHub devolvió el árbol de archivos incompleto: el repositorio es enorme.')
  if (cob.mcp_fallidas) avisos.push(cob.mcp_fallidas === 1 ? 'Una consulta al MCP falló.' : `${cob.mcp_fallidas} consultas al MCP fallaron.`)
  if (cob.sin_comprobar) avisos.push(cob.sin_comprobar === 1 ? '1 dato no se pudo comprobar contra su fuente.' : `${cob.sin_comprobar} datos no se pudieron comprobar contra su fuente.`)
  return (
    <div className="flex flex-col gap-2">
      <div className={s.stats}>
        <Dato valor={`${cob.archivos_leidos}/${cob.archivos_relevantes}`} texto="Archivos leídos" malo={cob.archivos_leidos < cob.archivos_relevantes} />
        <Dato valor={`${pct} %`} texto="Datos comprobados" malo={pct < 70} />
        <Dato valor={cob.huecos_cerrados} texto="Huecos cerrados" />
        <Dato valor={cob.trozos} texto={cob.trozos === 1 ? 'Trozo leído' : 'Trozos leídos'} />
      </div>
      <p className="text-[12px] text-gray-500">
        {cob.verificados} de {cob.datos} datos tienen su frase literal en la fuente, {cob.parciales} solo su fuente y {cob.sin_comprobar} no se pudieron comprobar · {cob.modo === 'incremental' ? 'último rastreo: solo lo nuevo' : 'último rastreo: completo'}
        {cob.archivos_extra ? ` · ${cob.archivos_extra} archivos extra para cerrar huecos` : ''}
      </p>
      {avisos.length > 0 && (
        <div className={s.list}>
          {avisos.map((a) => (
            <div key={a} className={s.li}>
              <span className="flex items-start gap-2 text-[13px]">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />
                {a}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

/* ───────────── Rastreo automático diario ───────────── */

export function AutoCard({ auto, isAdmin, onChange }: { auto: AutoConfig; isAdmin: boolean; onChange: (patch: { enabled?: boolean; hour?: number }) => void }) {
  return (
    <div className="flex flex-col gap-2 rounded-[20px] bg-gray-50 px-4 py-3">
      <div className="flex items-center justify-between gap-3">
        <span className="flex items-center gap-2 text-sm font-medium text-gray-900">
          <CalendarClock className="h-4 w-4 text-gray-500" />
          Mirar cada día si hay cambios
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={auto.enabled}
          disabled={!isAdmin}
          onClick={() => onChange({ enabled: !auto.enabled })}
          className={`relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-60 ${auto.enabled ? 'bg-emerald-500' : 'bg-gray-300'}`}
        >
          <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${auto.enabled ? 'left-[22px]' : 'left-0.5'}`} />
        </button>
      </div>
      <p className="text-[13px] text-gray-600">
        {auto.enabled
          ? `Cada día a las ${String(auto.hour).padStart(2, '0')}:00 (hora de Madrid) el cerebro compara el repositorio, el CRM y el MCP con su última versión y lee solo lo que cambió. Haya cambios o no, el cerebro se vuelve a examinar y actualiza su nota (cuesta céntimos).`
          : 'Apagado: el cerebro solo se actualiza cuando tú lanzas el rastreo.'}
      </p>
      {auto.enabled && (
        <div className="flex flex-wrap items-center gap-2 text-[13px] text-gray-600">
          <label className="flex items-center gap-2">
            A las
            <select
              value={auto.hour}
              disabled={!isAdmin}
              onChange={(e) => onChange({ hour: Number(e.target.value) })}
              className="h-8 rounded-full bg-white px-3 text-[13px] ring-1 ring-black/10"
            >
              {Array.from({ length: 24 }, (_, h) => (
                <option key={h} value={h}>
                  {String(h).padStart(2, '0')}:00
                </option>
              ))}
            </select>
          </label>
          {auto.last_at && (
            <span className="text-gray-500">
              · último repaso {timeAgo(auto.last_at)}
              {auto.last_result ? `: ${auto.last_result}` : ''}
            </span>
          )}
        </div>
      )}
    </div>
  )
}

/* ───────────── Huecos ───────────── */

export function HuecosSheet({ brain }: { brain: Brain | null | undefined }) {
  if (!brain) return <p className="text-sm text-gray-500">Lanza el rastreo para ver los huecos.</p>
  const cob = brain.cobertura
  return (
    <>
      <p className="text-sm text-gray-600">
        Un hueco es algo importante que no se ha podido saber con lo leído. Tras leer, la araña hace una <b>segunda pasada</b>: la IA mira qué archivos aún no se han leído (lo que quedó fuera por el tope y los tests, que explican qué debe hacer el sistema), elige los que pueden contestar y los lee. Los que sigan abiertos son preguntas para el cliente.
      </p>
      {cob && (
        <div className={s.stats}>
          <Dato valor={cob.huecos_cerrados} texto="Cerrados ahora" />
          <Dato valor={brain.huecos.length} texto="Siguen abiertos" malo={brain.huecos.length > 0} />
          <Dato valor={cob.archivos_extra} texto="Archivos extra leídos" />
        </div>
      )}
      {brain.huecos.length ? (
        <div className={s.list}>
          {brain.huecos.map((x, i) => (
            <div key={i} className={s.li}>
              <span className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />
                {x}
              </span>
            </div>
          ))}
        </div>
      ) : (
        <p className="rounded-2xl bg-emerald-50 px-3 py-2 text-[13px] text-emerald-800">No queda ningún hueco.</p>
      )}
    </>
  )
}

/* ───────────── Prueba: el cerebro se examina ───────────── */

const RESULTADO: Record<PruebaItem['resultado'], { texto: string; clase: string }> = {
  si: { texto: 'Bien', clase: s.tagGreen },
  parcial: { texto: 'A medias', clase: s.tagAmber },
  no: { texto: 'Mal', clase: s.tagRed },
}

export function PruebaSheet({
  proyectoId,
  brain,
  isAdmin,
  running,
  onReload,
}: {
  proyectoId: string
  brain: Brain | null | undefined
  isAdmin: boolean
  running: boolean
  onReload: () => Promise<void>
}) {
  const [preguntas, setPreguntas] = useState<BrainPregunta[] | null>(null)
  const [nueva, setNueva] = useState('')
  const [esperada, setEsperada] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [abierta, setAbierta] = useState<string | null>(null)
  const api = `/api/retencion/proyectos/${proyectoId}/cerebro`

  const cargar = () =>
    fetch(`${api}?preguntas=1`)
      .then(async (r) => (r.ok ? ((await readJson<any>(r)) as { preguntas: BrainPregunta[] }).preguntas : []))
      .then(setPreguntas)
      .catch(() => setPreguntas([]))
  useEffect(() => {
    void cargar()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [proyectoId, running])

  const post = async (body: Record<string, unknown>) => {
    setBusy(true)
    setErr('')
    try {
      const res = await fetch(api, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const d = await readJson<any>(res)
      if (!res.ok) throw new Error(d.error || 'No se pudo hacer')
      return d
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error')
      return null
    } finally {
      setBusy(false)
    }
  }

  const prueba = brain?.prueba
  const delta = prueba && prueba.anterior != null ? prueba.nota - prueba.anterior : null

  return (
    <>
      <p className="text-sm text-gray-600">
        En cada rastreo, haya cambios o no, el cerebro se examina: una IA contesta preguntas usando <b>solo</b> lo que el cerebro tiene guardado (si algo no lo tiene, pregunta a la base de conocimiento del cliente, cuando su MCP deja consultarla) y otra compara con la respuesta correcta. Es la forma de saber si el cerebro sirve. Las preguntas se sacan de los propios documentos (con una frase literal de la fuente) y tú puedes añadir las tuyas.
      </p>

      {prueba ? (
        <div className="flex flex-col gap-2 rounded-[20px] bg-gray-50 px-4 py-3">
          <div className="flex items-end justify-between gap-3">
            <p className="text-4xl font-semibold tracking-tight text-gray-900">
              {prueba.nota}
              <span className="text-lg text-gray-400"> / 100</span>
            </p>
            {delta != null && delta !== 0 && (
              <span className={`flex items-center gap-1 text-[13px] font-medium ${delta > 0 ? 'text-emerald-700' : 'text-red-700'}`}>
                {delta > 0 ? <TrendingUp className="h-4 w-4" /> : <TrendingDown className="h-4 w-4" />}
                {delta > 0 ? '+' : ''}
                {delta} desde la vez anterior
              </span>
            )}
          </div>
          <p className="text-[13px] text-gray-600">
            {prueba.aciertos} bien · {prueba.parciales} a medias · {prueba.fallos} mal · {timeAgo(prueba.at)}
          </p>
          {prueba.rag !== undefined && (
            <p className="flex items-start gap-1.5 text-[12px] text-gray-500">
              <span className={`mt-1 h-2 w-2 shrink-0 rounded-full ${prueba.rag?.contestadas ? 'bg-emerald-500' : 'bg-amber-400'}`} />
              {prueba.rag
                ? `Con su base de conocimiento (${prueba.rag.herramienta}): contestó ${prueba.rag.contestadas} de ${prueba.rag.consultas} preguntas.`
                : 'Sin base de conocimiento: su MCP no tiene una herramienta para preguntarle (está en la checklist de repositorios). La nota solo cuenta lo guardado en el cerebro.'}
            </p>
          )}
        </div>
      ) : (
        <p className="rounded-2xl bg-gray-50 px-3 py-2 text-[13px] text-gray-500">Todavía no se ha examinado este cerebro.</p>
      )}

      {isAdmin && brain && (
        <button
          type="button"
          disabled={busy || running || !preguntas?.length}
          onClick={async () => {
            if (await post({ action: 'prueba' })) await onReload()
          }}
          className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-full bg-gray-900 px-4 text-sm font-medium text-white disabled:opacity-50"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <FlaskConical className="h-4 w-4" />}
          {busy ? 'Examinando…' : 'Examinar ahora (sin volver a rastrear)'}
        </button>
      )}
      {isAdmin && brain && !busy && <CopiarRegistro proyectoId={proyectoId} ambito="examen" etiqueta="Copiar registro del examen suelto" />}

      {prueba && prueba.items.length > 0 && (
        <>
          <p className={s.secTitle}>Cómo contestó</p>
          <div className={s.list}>
            {prueba.items.map((it) => {
              const abierto = abierta === it.id
              return (
                <button key={it.id} type="button" className={`${s.li} text-left`} onClick={() => setAbierta(abierto ? null : it.id)}>
                  <span className="flex items-start justify-between gap-2">
                    <span className="font-medium">{it.pregunta}</span>
                    <span className={`${s.tag} ${RESULTADO[it.resultado].clase}`}>{RESULTADO[it.resultado].texto}</span>
                  </span>
                  {abierto && (
                    <span className="mt-1 flex flex-col gap-1 text-[13px] leading-relaxed text-gray-700">
                      <span>
                        <b>Correcta:</b> {it.esperada}
                      </span>
                      <span>
                        <b>El cerebro dijo:</b> {it.respuesta || '—'}
                      </span>
                      {it.motivo && <span className="text-gray-500">{it.motivo}</span>}
                    </span>
                  )}
                </button>
              )
            })}
          </div>
        </>
      )}

      <p className={s.secTitle}>Preguntas de control</p>
      <div className={s.list}>
        {(preguntas || []).map((p) => (
          <div key={p.id} className={s.li}>
            <span className="flex items-start justify-between gap-2">
              <span>
                <span className="font-medium">{p.pregunta}</span>
                <span className={`${s.liSub} block`}>
                  {p.esperada} · {p.origen === 'manual' ? 'escrita por ti' : 'sacada de los documentos'}
                </span>
              </span>
              {isAdmin && (
                <button
                  type="button"
                  aria-label="Quitar pregunta"
                  disabled={busy}
                  className="shrink-0 rounded-full p-1.5 text-gray-400 hover:bg-gray-100 hover:text-red-600"
                  onClick={async () => {
                    if (await post({ action: 'pregunta_del', id: p.id })) await cargar()
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </span>
          </div>
        ))}
        {preguntas && !preguntas.length && (
          <div className={s.li}>
            <span className={s.liSub}>Todavía no hay. Se preparan solas en el primer rastreo, o escribe la tuya abajo.</span>
          </div>
        )}
      </div>

      {isAdmin && (
        <div className="flex flex-col gap-2 rounded-[20px] bg-gray-50 p-3">
          <div className={ws.field}>
            <label>Pregunta</label>
            <input value={nueva} onChange={(e) => setNueva(e.target.value)} placeholder="Por ejemplo: ¿Cuándo pasa el agente a una persona?" />
          </div>
          <div className={ws.field}>
            <label>Respuesta correcta</label>
            <input value={esperada} onChange={(e) => setEsperada(e.target.value)} placeholder="Lo que tiene que contestar el cerebro" />
          </div>
          <button
            type="button"
            disabled={busy || nueva.trim().length < 10 || esperada.trim().length < 3}
            onClick={async () => {
              if (await post({ action: 'pregunta_add', pregunta: nueva, esperada })) {
                setNueva('')
                setEsperada('')
                await cargar()
              }
            }}
            className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-full border border-gray-200 bg-white px-4 text-sm font-medium text-gray-900 disabled:opacity-50"
          >
            <Plus className="h-4 w-4" />
            Añadir pregunta
          </button>
        </div>
      )}
      {err && <p className="text-sm text-red-700">{err}</p>}
      {prueba && prueba.total > 0 && prueba.fallos === 0 && prueba.parciales === 0 && (
        <p className="flex items-center gap-2 text-[13px] text-emerald-700">
          <Check className="h-4 w-4" />
          Contestó bien todas las preguntas.
        </p>
      )}
    </>
  )
}
