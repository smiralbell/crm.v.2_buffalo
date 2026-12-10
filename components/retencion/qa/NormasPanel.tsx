import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, BookOpen, ClipboardList, Filter, FolderGit2, GraduationCap, History, Lightbulb, ListChecks, Loader2, PenLine, RefreshCw, Sparkles, Square, X } from 'lucide-react'
import ws from '@/components/retencion/WatchSystemMap.module.css'
import s from './qa.module.css'
import { FanWire, FlowNode, ProgressRing } from './FlowBits'
import NormasSheet from './NormasSheet'
import { useNormasSalud } from './NormaSalud'
import NormasFuentesPanel, { useNormasFuentes, type NormasModo } from './NormasFuentesPanel'
import { filtroHecho, salidasListas } from '@/lib/retencion/qa/normas-cadena'
import { UNIF_PASOS, type UnifItem, type UnifRun } from '@/lib/retencion/vigilancia/normas-filtro'
import { readJson } from './http'
import { usd } from './BrainPanel'

/** Las hojas del flujo de normas: sus nodos y el historial. */
export type NormasSheetId = 'normas' | 'historial' | NormasModo | null

const NORMAS_MODOS: NormasModo[] = ['manual', 'tareas', 'repo', 'propuestas', 'filtro', 'referencias']
const isNormasModo = (v: NormasSheetId): v is NormasModo => (NORMAS_MODOS as unknown[]).includes(v)

const SHEET_TITLE: Record<NonNullable<NormasSheetId>, [string, string]> = {
  normas: ['Lo que tiene que cumplir', 'Normas'],
  historial: ['Ejecuciones anteriores del filtro', 'Historial'],
  manual: ['Entrada de normas', 'A mano'],
  tareas: ['Entrada de normas', 'Desde tareas'],
  repo: ['Entrada de normas', 'Repositorio'],
  propuestas: ['Entrada de normas', 'Propuestas'],
  filtro: ['Normas', 'Filtro y unificación'],
  referencias: ['Contexto para el auditor', 'Referencias'],
}

const PASOS_TUTORIAL: { t: string; d: string }[] = [
  { t: 'Qué son las normas', d: 'Lo que el agente de IA tiene que cumplir. Cada día, Vigilancia lee las conversaciones y las llamadas y comprueba cada norma leyéndolas. Una norma buena es una sola idea, con cifras exactas, y se puede comprobar leyendo.' },
  { t: '1 · Entradas: «A mano», «Propuestas», «Desde tareas» y «Repositorio»', d: 'Pega lo que te hayan dado (listas de normas, notas de reuniones), elige las tareas del proyecto que cuentan cómo debe comportarse el agente, pasa las «Propuestas» (lo que el cerebro, Vigilancia y los tickets sugieren) o trae los cambios del repositorio. Puede venir largo, repetido y desordenado.' },
  { t: 'Repositorio: la carpeta de cambios', d: '«Buscar cambios ahora» encuentra la carpeta de cambios (cambios, registro de cambios, changelog…) y trae un cambio por archivo. Con «Revisar cada día» lo hace solo a la hora que elijas y pasa lo nuevo por el filtro. Cada cambio se lee una vez. Si la carpeta se llama de otra forma, escríbela ahí mismo.' },
  { t: '2 · Filtro: sin IA y con IA', d: 'Primero quita lo vacío y lo repetido. Luego la IA lo parte en puntos de una sola idea, une los que dicen lo mismo y, con el cerebro del proyecto delante, decide si de verdad es una norma, la reescribe clara y le añade «por qué existe» y «cómo se comprueba». Lo que no se puede comprobar leyendo (cambios técnicos…) pasa a referencia.' },
  { t: '3 · Tú decides cada punto', d: 'Pestañas: Normas (se crean al aprobarlas), Referencias, Sobran, Retirar y Sin cambios. Nada cambia hasta que lo decides. Puedes editar el texto antes de aprobar. Si un cambio nuevo deshace uno anterior, el filtro propone cambiar o retirar la norma antigua.' },
  { t: 'Contradicciones: la alerta roja', d: 'Si algo nuevo no se puede cumplir a la vez que una norma que ya tienes (por ejemplo «habla de usted» cuando había «tutea»), sale una alerta roja. Eliges «Vale lo nuevo» (sustituye a la antigua), «Vale lo de antes» o «No se contradicen». Hasta que no decides, no se aprueba, ni con «Aprobar todas». El WhatsApp de la mañana también se lo recuerda a los socios.' },
  { t: '4 · Revisar las normas activas', d: 'El botón «Revisar las normas activas» vuelve a leer las normas que ya tienes: quita las repetidas o que no tienen sentido como norma, y mejora el resto con el contexto del proyecto. Las retiradas no se borran: se pueden reactivar.' },
  { t: '5 · Probar una norma antes de aprobarla', d: 'En cada norma nueva o mejorada, «Probar con conversaciones reales» lee una muestra de conversaciones que Vigilancia ya revisó y te dice qué habría pasado: «con esta norma, 3 de 20 habrían fallado», con ejemplos y su cita. Si salta demasiado, está mal escrita o el agente falla de verdad; si no se puede comprobar, es una referencia. No cambia nada: solo lee.' },
  { t: '6 · Cómo van las normas', d: 'En el nodo Normas, cada norma activa muestra cuántas veces ha avisado en los últimos 30 días, cuántos fueron falsa alarma y si nunca salta. «Revisar las activas» usa esos datos: reescribe las que dan falsas alarmas y no retira una norma solo porque nunca falle.' },
  { t: '7 · Avisos de «posiblemente desactualizada»', d: 'El cerebro se rastrea cada día. Si cambia algo del sistema (una herramienta nueva o quitada, otro flujo, otro horario) y eso afecta a una norma, se marca en ámbar con qué cambió y por qué. No se toca nada sola: la reescribes, la retiras o ignoras el aviso. Si cambias la norma, el aviso desaparece.' },
  { t: '8 · Historial', d: 'El botón «Historial» lista las últimas ejecuciones del filtro. Al elegir una, el mapa enseña lo que dio cada nodo entonces: cuántas fuentes entraron, qué hizo cada paso del filtro (con su coste) y qué normas y referencias salieron. «Volver al actual» te devuelve al estado de ahora.' },
  { t: '9 · Salidas: «Normas» y «Referencias»', d: 'Las normas activas llegan a Vigilancia con su contexto. Las referencias no se valoran: solo ayudan al auditor a entender el sistema (por ejemplo, a dónde llega un error). El nodo Normas solo enseña las ya aprobadas: lo nuevo nunca llega a él sin pasar por el filtro. Un cambio suelto se apunta en «A mano».' },
  { t: '10 · Empezar de cero', d: 'En el nodo Normas, debajo de la lista, «Vaciar todas las normas» quita las normas, las referencias y las propuestas por decidir. Pide confirmación dos veces. Tus textos y tareas se quedan para volver a filtrarlos, y ahí mismo tienes «Deshacer».' },
]

function Tutorial({ onClose }: { onClose: () => void }) {
  return (
    <div className={s.tourBackdrop} onClick={onClose}>
      <div className={s.tourModal} role="dialog" aria-label="Tutorial de las normas" onClick={(e) => e.stopPropagation()}>
        <span className={s.eyebrow}>Normas</span>
        <h2 className="text-2xl font-semibold tracking-tight text-gray-900">Cómo funcionan las normas</h2>
        <div className="flex max-h-[55vh] flex-col gap-4 overflow-y-auto pr-1">
          {PASOS_TUTORIAL.map((p) => (
            <div key={p.t} className="flex flex-col gap-0.5">
              <p className="text-sm font-semibold text-gray-900">{p.t}</p>
              <p className="text-sm text-gray-500">{p.d}</p>
            </div>
          ))}
        </div>
        <button type="button" className="inline-flex h-11 items-center justify-center rounded-full bg-gray-900 px-5 text-sm font-medium text-white" onClick={onClose}>
          Entendido
        </button>
      </div>
    </div>
  )
}

const fechaCorta = (iso: string | null) => (iso ? new Date(iso).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—')
const MODO_TEXTO: Record<UnifRun['modo'], string> = { fuentes: 'Solo lo nuevo', todas: 'Revisó también las activas', cambios: 'Cambios del repositorio' }
const ESTADO_UNIF: Record<UnifRun['status'], string> = { running: 'En curso', ok: 'Terminó', error: 'Falló', stopped: 'Parado' }
const cuenta = (r: UnifRun, tipo: UnifItem['tipo']) => r.items.filter((i) => i.tipo === tipo && i.accion !== 'retirar')
const retirar = (r: UnifRun) => r.items.filter((i) => i.accion === 'retirar')

/** Las últimas ejecuciones del filtro: se elige una y el mapa enseña lo que dio cada nodo. */
function HistorialNormas({ proyectoId, activo, onPick }: { proyectoId: string; activo: string | null; onPick: (r: UnifRun) => void }) {
  const [runs, setRuns] = useState<UnifRun[] | null>(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    let vivo = true
    fetch(`/api/retencion/proyectos/${proyectoId}/normas-fuentes?historial=1`)
      .then(async (r) => {
        const d = await readJson<any>(r)
        if (!r.ok) throw new Error(d.error || 'Error')
        if (vivo) setRuns(d.runs as UnifRun[])
      })
      .catch((e) => vivo && setErr(e instanceof Error ? e.message : 'Error'))
    return () => {
      vivo = false
    }
  }, [proyectoId])
  if (err) return <p className="text-sm text-red-600">{err}</p>
  if (!runs) return <p className="flex items-center gap-2 text-sm text-gray-500"><Loader2 className="h-4 w-4 animate-spin" />Cargando…</p>
  if (!runs.length) return <p className="text-sm text-gray-500">Todavía no hay ejecuciones del filtro. Pulsa «Filtrar las fuentes» y aparecerá aquí.</p>
  return (
    <>
      <p className="text-sm text-gray-600">Elige una ejecución y el mapa te enseña, nodo a nodo, lo que dio cada uno.</p>
      <div className={s.list}>
        {runs.map((r) => (
          <button key={r.id} type="button" onClick={() => onPick(r)} className={`${s.li} text-left ${activo === r.id ? 'ring-2 ring-gray-900' : ''}`}>
            <span className="flex items-center justify-between gap-2">
              <span className="font-medium">{fechaCorta(r.started_at)}</span>
              <span className={s.tag}>{ESTADO_UNIF[r.status]}</span>
            </span>
            <span className={s.liSub}>
              {MODO_TEXTO[r.modo]} · {r.stats ? `${r.stats.usadas} de ${r.stats.fuentes} fuentes · ` : ''}
              {cuenta(r, 'norma').length} normas · {cuenta(r, 'referencia').length} referencias
              {r.usage?.cost_usd != null ? ` · ${usd(r.usage.cost_usd)}` : ''}
              {r.error ? ` · ${r.error.slice(0, 120)}` : ''}
            </span>
          </button>
        ))}
      </div>
    </>
  )
}

/** Lo que hizo cada paso del filtro en una ejecución antigua. */
function FiltroReplay({ run }: { run: UnifRun }) {
  const st = run.stats
  const pasos = run.progress?.pasos ?? []
  return (
    <div className="flex flex-col gap-3">
      <div className="rounded-2xl bg-white p-4 ring-1 ring-black/5">
        <p className="text-sm font-medium text-gray-900">
          {fechaCorta(run.started_at)} · {ESTADO_UNIF[run.status]} · {MODO_TEXTO[run.modo].toLowerCase()}
        </p>
        <p className="mt-1 text-[12px] text-gray-500">
          {run.usage ? `Modelo ${run.usage.model} · ${run.usage.calls} llamadas · ${usd(run.usage.cost_usd)}` : 'Sin datos de coste'}
          {st ? ` · ${st.fuentes} fuentes (${st.usadas} usadas, ${st.repetidas} repetidas, ${st.vacias} vacías) · ${st.extraidos} puntos sacados` : ''}
        </p>
        {run.error && <p className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-[12px] text-amber-900">{run.error}</p>}
      </div>
      {UNIF_PASOS.map((p) => {
        const hecho = pasos.find((x) => x.id === p.id)
        return (
          <div key={p.id} className="rounded-2xl bg-gray-50 px-3 py-2 text-[13px]">
            <p className="font-medium text-gray-900">
              {p.titulo} <span className="text-[11px] font-normal text-gray-400">· {hecho ? hecho.estado.replace('_', ' ') : 'sin datos'}</span>
            </p>
            <p className="text-gray-600">{hecho?.detalle || p.que}</p>
          </div>
        )
      })}
    </div>
  )
}

/** Los puntos que dio una ejecución antigua (normas, referencias o lo que sobraba), con lo que se decidió. */
function PuntosReplay({ run, tipo }: { run: UnifRun; tipo: 'norma' | 'referencia' }) {
  const lista = tipo === 'norma' ? [...cuenta(run, 'norma'), ...retirar(run)] : cuenta(run, 'referencia')
  if (!lista.length) return <p className="text-sm text-gray-500">Esa ejecución no dio ningún punto de este tipo.</p>
  return (
    <div className="flex flex-col gap-1.5">
      {lista.map((i) => (
        <div key={i.id} className="rounded-xl bg-white px-3 py-2 text-[13px] ring-1 ring-black/5">
          <p className="text-gray-900">{i.regla}</p>
          <p className="mt-0.5 text-[11px] text-gray-400">
            {i.accion === 'retirar' ? 'Proponía retirarla' : i.accion === 'modificar' ? 'Mejora de una norma' : i.accion === 'ya_existe' ? 'Ya existía' : 'Nueva'} · {i.decision === 'pendiente' ? 'sin decidir' : `decidida: ${i.decision}`}
            {i.motivo ? ` · ${i.motivo.slice(0, 140)}` : ''}
          </p>
        </div>
      ))}
    </div>
  )
}

/**
 * Flujo de normas (dentro de Configurar): las entradas (a mano, propuestas, tareas y repositorio) → filtro con IA → normas y referencias.
 * Tiene sus propios botones: filtrar las fuentes, revisar las normas activas, parar y tutorial.
 */
export default function NormasPanel({
  proyectoId,
  isAdmin,
  sheet,
  onSheet,
}: {
  proyectoId: string
  isAdmin: boolean
  sheet: NormasSheetId
  onSheet: (s: NormasSheetId) => void
}) {
  const nf = useNormasFuentes(proyectoId)
  const nr = nf.resumen
  const unif = nf.data?.unif
  const unifPct = unif?.progress ? Math.round((unif.progress.done / Math.max(1, unif.progress.total)) * 100) : 0
  const [tutorial, setTutorial] = useState(false)
  // Una ejecución antigua elegida en el Historial: el mapa enseña lo que dio cada nodo
  const [replay, setReplay] = useState<UnifRun | null>(null)
  useEffect(() => setReplay(null), [proyectoId])
  useEffect(() => {
    if (nf.running) setReplay(null)
  }, [nf.running])
  const salud = useNormasSalud(proyectoId)
  const desactualizadas = salud.data?.avisos.length ?? 0

  // Las normas y las referencias son el FINAL del flujo: solo se encienden cuando el filtro ha terminado y no
  // queda nada por decidir. Si no hay nada que filtrar (todo entró por otras vías), valen por lo que ya hay.
  const cadena = { cargado: Boolean(nf.data), filtrando: nf.running, fuentes: nr.manual + nr.tareas + nr.cambios + nr.propuestasPasadas, unif: unif?.status ?? null, porDecidir: nr.porDecidir }
  const filtroListo = filtroHecho(cadena)
  const cadenaLista = salidasListas(cadena)
  const [salidaLista, setSalidaLista] = useState(false)
  const yaEsperaba = useRef(false)
  useEffect(() => {
    if (!nf.data) return
    if (!cadenaLista) {
      yaEsperaba.current = true
      setSalidaLista(false)
      return
    }
    // Al abrir la pantalla ya está todo hecho: no hay nada que animar. Si venía de ejecutarse, el filtro se
    // pone en verde primero y las cajas finales se encienden un momento después, una detrás de otra.
    if (!yaEsperaba.current) {
      setSalidaLista(true)
      return
    }
    const t = setTimeout(() => setSalidaLista(true), 700)
    return () => clearTimeout(t)
  }, [cadenaLista, nf.data])

  const lanzar = (modo: 'fuentes' | 'todas') => {
    onSheet('filtro')
    void nf.post(`unificar-${modo}`, { action: 'unificar', modo })
  }

  return (
    <div className={`${s.canvas} rounded-[28px]`}>
      {nf.running && (
        <div className={s.track}>
          <div className={s.trackFill} style={{ width: `${unifPct}%` }} />
        </div>
      )}

      <div className={s.topbar}>
        <span className={s.pill}>
          {replay ? (
            <>
              <History className="h-3.5 w-3.5" />
              Viendo el filtro del {fechaCorta(replay.started_at)} · {ESTADO_UNIF[replay.status]}
            </>
          ) : nf.running ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              {unif?.modo === 'todas' ? 'Revisando las normas' : 'Filtrando'} · <span className="tabular-nums">{unifPct}%</span>
            </>
          ) : nr.choques > 0 ? (
            <button type="button" className="flex items-center gap-1.5 text-red-700" onClick={() => onSheet('filtro')}>
              <AlertTriangle className="h-3.5 w-3.5" />
              {nr.choques} {nr.choques === 1 ? 'contradicción por revisar' : 'contradicciones por revisar'}
            </button>
          ) : (
            <>
              <span className={`h-2 w-2 rounded-full ${nr.normas ? 'bg-emerald-500' : 'bg-gray-300'}`} />
              {nr.normas} {nr.normas === 1 ? 'norma activa' : 'normas activas'}
              {nr.porDecidir > 0 && <span className="text-gray-400">· {nr.porDecidir} por decidir en el filtro</span>}
              {nr.propuestas > 0 && <span className="text-gray-400">· {nr.propuestas} propuestas sin pasar al filtro</span>}
            </>
          )}
        </span>
        <div className="flex items-center gap-2">
          {replay && (
            <button type="button" className={`${s.btn} ${s.btnDark}`} onClick={() => setReplay(null)}>
              <X className="h-3.5 w-3.5" />
              Volver al actual
            </button>
          )}
          <button type="button" className={s.btn} onClick={() => onSheet(sheet === 'historial' ? null : 'historial')}>
            <History className="h-3.5 w-3.5" />
            Historial
          </button>
          <button type="button" className={s.btn} onClick={() => setTutorial(true)}>
            <GraduationCap className="h-3.5 w-3.5" />
            Tutorial
          </button>
          {isAdmin && nf.running && (
            <button type="button" className={s.btn} disabled={nf.busy === 'parar'} onClick={() => void nf.post('parar', { action: 'parar' })}>
              <Square className="h-3 w-3" />
              Parar
            </button>
          )}
          {isAdmin && !nf.running && nr.normas > 0 && (
            <button
              type="button"
              className={s.btn}
              disabled={nf.busy === 'unificar-todas'}
              title="Vuelve a leer las normas que ya están activas: quita las repetidas o que no se pueden comprobar y mejora el resto con el contexto del proyecto"
              onClick={() => lanzar('todas')}
            >
              {nf.busy === 'unificar-todas' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
              Revisar las activas
            </button>
          )}
          {isAdmin && (
            <button type="button" className={`${s.btn} ${s.btnDark}`} disabled={nf.running || !nr.usadas || nf.busy === 'unificar-fuentes'} onClick={() => lanzar('fuentes')}>
              {nf.running || nf.busy === 'unificar-fuentes' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
              Filtrar las fuentes
            </button>
          )}
        </div>
      </div>

      <div className={s.scroll}>
        <div className={s.flows}>
          <span className={s.flowLabel}>Normas: lo que tiene que cumplir</span>
          <div className={s.map}>
            <div className={s.col}>
              <FlowNode
                icon={PenLine}
                title="A mano"
                sub={replay ? 'Entró en el filtro' : nr.manual ? `${nr.manual} ${nr.manual === 1 ? 'texto' : 'textos'}` : 'Añadir normas'}
                state={replay ? 'dim' : nr.manual ? 'done' : 'idle'}
                selected={sheet === 'manual'}
                onClick={() => onSheet(sheet === 'manual' ? null : 'manual')}
              />
              <FlowNode
                icon={Lightbulb}
                title="Propuestas"
                sub={replay ? 'Entró en el filtro' : nr.propuestas ? `${nr.propuestas} esperando` : nr.propuestasPasadas ? 'Ya están en el filtro' : 'Nada esperando'}
                badge={replay ? null : nr.propuestas || null}
                state={replay ? 'dim' : nr.propuestas ? 'idle' : nr.propuestasPasadas ? 'done' : 'dim'}
                selected={sheet === 'propuestas'}
                onClick={() => onSheet(sheet === 'propuestas' ? null : 'propuestas')}
              />
              <FlowNode
                icon={ClipboardList}
                title="Desde tareas"
                sub={replay ? 'Entró en el filtro' : nr.tareas ? `${nr.tareas} ${nr.tareas === 1 ? 'tarea' : 'tareas'}` : 'Elegir tareas'}
                state={replay ? 'dim' : nr.tareas ? 'done' : 'idle'}
                selected={sheet === 'tareas'}
                onClick={() => onSheet(sheet === 'tareas' ? null : 'tareas')}
              />
              <FlowNode
                icon={FolderGit2}
                title="Repositorio"
                sub={
                  replay
                    ? 'Entró en el filtro'
                    : nf.data?.cambios?.ultimo?.error
                      ? 'No se pudo leer · ábrelo'
                      : nr.cambiosNuevos
                        ? `${nr.cambiosNuevos} ${nr.cambiosNuevos === 1 ? 'cambio nuevo' : 'cambios nuevos'}`
                        : nr.cambios
                          ? `${nr.cambios} ${nr.cambios === 1 ? 'cambio' : 'cambios'}${nf.data?.cambios?.auto ? ' · cada día' : ''}`
                          : nf.data?.cambios?.auto
                            ? 'Revisa cada día'
                            : 'Leer los cambios'
                }
                badge={replay ? null : nr.cambiosNuevos || null}
                state={replay ? 'dim' : nf.data?.cambios?.ultimo?.error ? 'error' : nr.cambios && !nr.cambiosNuevos ? 'done' : 'idle'}
                selected={sheet === 'repo'}
                onClick={() => onSheet(sheet === 'repo' ? null : 'repo')}
              />
            </div>
            <FanWire count={4} lit={replay ? [true, true, true, true] : [nr.manual > 0, nr.propuestas > 0 || nr.propuestasPasadas > 0, nr.tareas > 0, nr.cambios > 0]} />
            <FlowNode
              icon={Filter}
              title="Filtro"
              sub={
                replay
                  ? replay.status === 'error'
                    ? 'Falló'
                    : replay.status === 'stopped'
                      ? 'Parado a mano'
                      : `${replay.stats?.extraidos ?? replay.items.length} puntos sacados`
                  : nf.running
                  ? unif?.progress?.fase || 'Unificando'
                  : unif?.status === 'error'
                    ? 'Falló · ábrelo para ver por qué'
                    : nr.choques
                    ? `${nr.choques} ${nr.choques === 1 ? 'contradicción' : 'contradicciones'} por revisar`
                    : nr.porDecidir
                      ? `${nr.porDecidir} por decidir`
                      : nr.usadas
                        ? `${nr.usadas} pasan${nr.fuera ? ` · ${nr.fuera} fuera` : ''}`
                        : 'Sin nada que filtrar'
              }
              badge={replay || nf.running ? null : nr.porDecidir || null}
              state={replay ? (replay.status === 'ok' ? 'done' : replay.status === 'error' ? 'error' : 'dim') : nf.running ? 'running' : unif?.status === 'error' || nr.choques ? 'error' : filtroListo ? 'done' : nr.usadas ? 'idle' : 'dim'}
              selected={sheet === 'filtro'}
              big
              onClick={() => onSheet(sheet === 'filtro' ? null : 'filtro')}
            >
              {!replay && nf.running ? <ProgressRing value={unifPct} /> : undefined}
            </FlowNode>
            <FanWire count={2} reverse lit={replay ? [cuenta(replay, 'norma').length > 0, cuenta(replay, 'referencia').length > 0] : [salidaLista && nr.normas > 0, salidaLista && nr.referencias > 0]} />
            <div className={s.col}>
              <FlowNode
                icon={ListChecks}
                title="Normas"
                sub={
                  replay
                    ? `${cuenta(replay, 'norma').length} propuestas${retirar(replay).length ? ` · ${retirar(replay).length} a retirar` : ''}`
                    : nf.running
                    ? nr.normas
                      ? `${nr.normas} activas · esperando al filtro`
                      : 'Esperando al filtro'
                    : desactualizadas
                      ? `${nr.normas} activas · ${desactualizadas} con aviso`
                      : `${nr.normas} activas`
                }
                state={replay ? (cuenta(replay, 'norma').length ? 'done' : 'dim') : salidaLista && nr.normas && !desactualizadas ? 'done' : 'idle'}
                selected={sheet === 'normas'}
                onClick={() => onSheet(sheet === 'normas' ? null : 'normas')}
                tour="normas"
              />
              <FlowNode
                icon={BookOpen}
                title="Referencias"
                sub={replay ? `${cuenta(replay, 'referencia').length} para el auditor` : nf.running ? 'Esperando al filtro' : nr.referencias ? `${nr.referencias} para el auditor` : 'Ninguna · ¿qué son?'}
                state={replay ? (cuenta(replay, 'referencia').length ? 'done' : 'dim') : salidaLista && nr.referencias ? 'done' : 'idle'}
                selected={sheet === 'referencias'}
                onClick={() => onSheet(sheet === 'referencias' ? null : 'referencias')}
              />
            </div>
          </div>
        </div>
      </div>

      {sheet && (
        <aside className={`${ws.sheet} ${sheet === 'normas' || sheet === 'filtro' ? ws.sheetWide : ''}`} data-sheet>
          <div className={ws.sheetHead}>
            <div>
              <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-gray-400">{SHEET_TITLE[sheet][0]}</p>
              <h3 className="mt-0.5 text-lg font-semibold text-gray-900">{SHEET_TITLE[sheet][1]}</h3>
            </div>
            <button type="button" className={ws.hudBtn} onClick={() => onSheet(null)} aria-label="Cerrar">
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className={ws.sheetBody}>
            {sheet === 'historial' && (
              <HistorialNormas
                proyectoId={proyectoId}
                activo={replay?.id ?? null}
                onPick={(r) => {
                  setReplay(r)
                  onSheet(null)
                }}
              />
            )}
            {replay && sheet === 'filtro' && <FiltroReplay run={replay} />}
            {replay && (sheet === 'normas' || sheet === 'referencias') && (
              <>
                <p className="text-sm text-gray-600">Lo que dio esa ejecución del filtro (no es el estado de ahora).</p>
                <PuntosReplay run={replay} tipo={sheet === 'normas' ? 'norma' : 'referencia'} />
              </>
            )}
            {!replay && sheet === 'normas' && (
              <>
                <p className="text-sm text-gray-600">
                  Aquí solo están las normas ya aprobadas: las que la vigilancia comprueba en cada conversación. Todo lo nuevo (lo que añades a mano, las tareas y lo que proponen el cerebro y Vigilancia) pasa antes por el filtro, y nada cuenta hasta que lo apruebas ahí.
                </p>
                <NormasSheet
                  proyectoId={proyectoId}
                  isAdmin={isAdmin}
                  salud={salud}
                  onCambio={() => {
                    void nf.load()
                    void salud.reload()
                  }}
                />
              </>
            )}
            {replay && isNormasModo(sheet) && sheet !== 'filtro' && (
              <p className="text-sm text-gray-600">De cada entrada no se guarda qué había en ese momento: solo lo que llegó al filtro. Mira el nodo Filtro para ver qué hizo con ello, o pulsa «Volver al actual» para editar las entradas.</p>
            )}
            {!replay && isNormasModo(sheet) && <NormasFuentesPanel nf={nf} proyectoId={proyectoId} salud={salud} modo={sheet} isAdmin={isAdmin} onGoNormas={() => onSheet('normas')} onModo={onSheet} />}
          </div>
        </aside>
      )}

      {tutorial && <Tutorial onClose={() => setTutorial(false)} />}
    </div>
  )
}
