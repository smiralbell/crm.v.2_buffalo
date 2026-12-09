import { useEffect, useRef, useState } from 'react'
import { BookOpen, ClipboardList, Filter, GraduationCap, Lightbulb, ListChecks, Loader2, PenLine, RefreshCw, Sparkles, Square, X } from 'lucide-react'
import ws from '@/components/retencion/WatchSystemMap.module.css'
import s from './qa.module.css'
import { FanWire, FlowNode, ProgressRing } from './FlowBits'
import NormasSheet from './NormasSheet'
import { useNormasSalud } from './NormaSalud'
import NormasFuentesPanel, { useNormasFuentes, type NormasModo } from './NormasFuentesPanel'
import { filtroHecho, salidasListas } from '@/lib/retencion/qa/normas-cadena'

/** Las hojas del flujo de normas: sus cinco nodos. */
export type NormasSheetId = 'normas' | NormasModo | null

const NORMAS_MODOS: NormasModo[] = ['manual', 'tareas', 'propuestas', 'filtro', 'referencias']
const isNormasModo = (v: NormasSheetId): v is NormasModo => (NORMAS_MODOS as unknown[]).includes(v)

const SHEET_TITLE: Record<NonNullable<NormasSheetId>, [string, string]> = {
  normas: ['Lo que tiene que cumplir', 'Normas'],
  manual: ['Entrada de normas', 'A mano'],
  tareas: ['Entrada de normas', 'Desde tareas'],
  propuestas: ['Entrada de normas', 'Propuestas'],
  filtro: ['Normas', 'Filtro y unificación'],
  referencias: ['Contexto para el auditor', 'Referencias'],
}

const PASOS_TUTORIAL: { t: string; d: string }[] = [
  { t: 'Qué son las normas', d: 'Lo que el agente de IA tiene que cumplir. Cada día, Vigilancia lee las conversaciones y las llamadas y comprueba cada norma leyéndolas. Una norma buena es una sola idea, con cifras exactas, y se puede comprobar leyendo.' },
  { t: '1 · Entradas: «A mano», «Propuestas» y «Desde tareas»', d: 'Pega lo que te hayan dado (listas de normas, registros de cambios, notas de reuniones), elige las tareas del proyecto que cuentan cómo debe comportarse el agente o pasa las «Propuestas»: las normas que el cerebro, Vigilancia y los tickets sugieren por su cuenta. Puede venir largo, repetido y desordenado.' },
  { t: '2 · Filtro: sin IA y con IA', d: 'Primero quita lo vacío y lo repetido. Luego la IA lo parte en puntos de una sola idea, une los que dicen lo mismo y, con el cerebro del proyecto delante, decide si de verdad es una norma, la reescribe clara y le añade «por qué existe» y «cómo se comprueba». Lo que no se puede comprobar leyendo (cambios técnicos…) pasa a referencia.' },
  { t: '3 · Tú decides cada punto', d: 'Pestañas: Normas (se crean al aprobarlas), Referencias, Sobran, Retirar y Sin cambios. Nada cambia hasta que lo decides. Puedes editar el texto antes de aprobar.' },
  { t: '4 · Revisar las normas activas', d: 'El botón «Revisar las normas activas» vuelve a leer las normas que ya tienes: quita las repetidas o que no tienen sentido como norma, y mejora el resto con el contexto del proyecto. Las retiradas no se borran: se pueden reactivar.' },
  { t: '5 · Probar una norma antes de aprobarla', d: 'En cada norma nueva o mejorada, «Probar con conversaciones reales» lee una muestra de conversaciones que Vigilancia ya revisó y te dice qué habría pasado: «con esta norma, 3 de 20 habrían fallado», con ejemplos y su cita. Si salta demasiado, está mal escrita o el agente falla de verdad; si no se puede comprobar, es una referencia. No cambia nada: solo lee.' },
  { t: '6 · Cómo van las normas', d: 'En el nodo Normas, cada norma activa muestra cuántas veces ha avisado en los últimos 30 días, cuántos fueron falsa alarma y si nunca salta. «Revisar las activas» usa esos datos: reescribe las que dan falsas alarmas y no retira una norma solo porque nunca falle.' },
  { t: '7 · Avisos de «posiblemente desactualizada»', d: 'El cerebro se rastrea cada día. Si cambia algo del sistema (una herramienta nueva o quitada, otro flujo, otro horario) y eso afecta a una norma, se marca en ámbar con qué cambió y por qué. No se toca nada sola: la reescribes, la retiras o ignoras el aviso. Si cambias la norma, el aviso desaparece.' },
  { t: '8 · Salidas: «Normas» y «Referencias»', d: 'Las normas activas llegan a Vigilancia con su contexto. Las referencias no se valoran: solo ayudan al auditor a entender el sistema (por ejemplo, a dónde llega un error). El nodo Normas solo enseña las ya aprobadas: lo nuevo nunca llega a él sin pasar por el filtro. Un cambio suelto se apunta en «A mano».' },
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

/**
 * Flujo de normas (dentro de Configurar): dos entradas (a mano y desde tareas) → filtro con IA → normas y referencias.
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
  const salud = useNormasSalud(proyectoId)
  const desactualizadas = salud.data?.avisos.length ?? 0

  // Las normas y las referencias son el FINAL del flujo: solo se encienden cuando el filtro ha terminado y no
  // queda nada por decidir. Si no hay nada que filtrar (todo entró por otras vías), valen por lo que ya hay.
  const cadena = { cargado: Boolean(nf.data), filtrando: nf.running, fuentes: nr.manual + nr.tareas + nr.propuestasPasadas, unif: unif?.status ?? null, porDecidir: nr.porDecidir }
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
          {nf.running ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              {unif?.modo === 'todas' ? 'Revisando las normas' : 'Filtrando'} · <span className="tabular-nums">{unifPct}%</span>
            </>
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
                sub={nr.manual ? `${nr.manual} ${nr.manual === 1 ? 'texto' : 'textos'}` : 'Añadir normas'}
                state={nr.manual ? 'done' : 'idle'}
                selected={sheet === 'manual'}
                onClick={() => onSheet(sheet === 'manual' ? null : 'manual')}
              />
              <FlowNode
                icon={Lightbulb}
                title="Propuestas"
                sub={nr.propuestas ? `${nr.propuestas} esperando` : nr.propuestasPasadas ? 'Ya están en el filtro' : 'Nada esperando'}
                badge={nr.propuestas || null}
                state={nr.propuestas ? 'idle' : nr.propuestasPasadas ? 'done' : 'dim'}
                selected={sheet === 'propuestas'}
                onClick={() => onSheet(sheet === 'propuestas' ? null : 'propuestas')}
              />
              <FlowNode
                icon={ClipboardList}
                title="Desde tareas"
                sub={nr.tareas ? `${nr.tareas} ${nr.tareas === 1 ? 'tarea' : 'tareas'}` : 'Elegir tareas'}
                state={nr.tareas ? 'done' : 'idle'}
                selected={sheet === 'tareas'}
                onClick={() => onSheet(sheet === 'tareas' ? null : 'tareas')}
              />
            </div>
            <FanWire count={3} lit={[nr.manual > 0, nr.propuestas > 0 || nr.propuestasPasadas > 0, nr.tareas > 0]} />
            <FlowNode
              icon={Filter}
              title="Filtro"
              sub={
                nf.running
                  ? unif?.progress?.fase || 'Unificando'
                  : unif?.status === 'error'
                    ? 'Falló · ábrelo para ver por qué'
                    : nr.porDecidir
                      ? `${nr.porDecidir} por decidir`
                      : nr.usadas
                        ? `${nr.usadas} pasan${nr.fuera ? ` · ${nr.fuera} fuera` : ''}`
                        : 'Sin nada que filtrar'
              }
              badge={nf.running ? null : nr.porDecidir || null}
              state={nf.running ? 'running' : unif?.status === 'error' ? 'error' : filtroListo ? 'done' : nr.usadas ? 'idle' : 'dim'}
              selected={sheet === 'filtro'}
              big
              onClick={() => onSheet(sheet === 'filtro' ? null : 'filtro')}
            >
              {nf.running ? <ProgressRing value={unifPct} /> : undefined}
            </FlowNode>
            <FanWire count={2} reverse lit={[salidaLista && nr.normas > 0, salidaLista && nr.referencias > 0]} />
            <div className={s.col}>
              <FlowNode
                icon={ListChecks}
                title="Normas"
                sub={
                  nf.running
                    ? nr.normas
                      ? `${nr.normas} activas · esperando al filtro`
                      : 'Esperando al filtro'
                    : desactualizadas
                      ? `${nr.normas} activas · ${desactualizadas} con aviso`
                      : `${nr.normas} activas`
                }
                state={salidaLista && nr.normas && !desactualizadas ? 'done' : 'idle'}
                selected={sheet === 'normas'}
                onClick={() => onSheet(sheet === 'normas' ? null : 'normas')}
                tour="normas"
              />
              <FlowNode
                icon={BookOpen}
                title="Referencias"
                sub={nf.running ? 'Esperando al filtro' : nr.referencias ? `${nr.referencias} para el auditor` : 'Ninguna · ¿qué son?'}
                state={salidaLista && nr.referencias ? 'done' : 'idle'}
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
            {sheet === 'normas' && (
              <>
                <p className="text-sm text-gray-600">
                  Aquí solo están las normas ya aprobadas: las que la vigilancia comprueba en cada conversación. Todo lo nuevo (lo que añades a mano, las tareas y lo que proponen el cerebro y Vigilancia) pasa antes por el filtro, y nada cuenta hasta que lo apruebas ahí.
                </p>
                <NormasSheet proyectoId={proyectoId} isAdmin={isAdmin} salud={salud} />
              </>
            )}
            {isNormasModo(sheet) && <NormasFuentesPanel nf={nf} proyectoId={proyectoId} salud={salud} modo={sheet} isAdmin={isAdmin} onGoNormas={() => onSheet('normas')} onModo={onSheet} />}
          </div>
        </aside>
      )}

      {tutorial && <Tutorial onClose={() => setTutorial(false)} />}
    </div>
  )
}
