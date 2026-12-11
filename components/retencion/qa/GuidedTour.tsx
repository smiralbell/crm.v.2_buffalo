import { useEffect, useState } from 'react'
import { Brain as BrainIcon, CheckCircle2, GraduationCap, ListChecks, Loader2, Play, Radar, ShieldCheck, Square, Smile } from 'lucide-react'
import s from './qa.module.css'
import type { BrainPublic, TourStep } from '@/lib/retencion/qa/types'

/**
 * Tutorial guiado de la calidad de un proyecto: ventanas que van indicando el siguiente
 * paso desde el principio (fuentes → rastreo → cerebro listo → normas).
 */

const NUMBERED: TourStep[] = ['fuentes', 'rastreo', 'cerebro']

function Dots({ step }: { step: TourStep }) {
  const idx = NUMBERED.indexOf(step)
  return (
    <div className={s.dots} aria-label={`Paso ${idx + 1} de ${NUMBERED.length}`}>
      {NUMBERED.map((k, i) => (
        <span key={k} className={`${s.dot} ${i === idx ? s.dotOn : i < idx ? s.dotDone : ''}`} />
      ))}
    </div>
  )
}

/** Anillo que resalta un elemento de la pantalla (data-tour="…"). */
function Spotlight({ target }: { target: string | null }) {
  const [rect, setRect] = useState<DOMRect | null>(null)
  useEffect(() => {
    if (!target) {
      setRect(null)
      return
    }
    const find = () => {
      const el = document.querySelector(`[data-tour="${target}"]`)
      setRect(el ? el.getBoundingClientRect() : null)
    }
    find()
    const t = setInterval(find, 400)
    window.addEventListener('resize', find)
    return () => {
      clearInterval(t)
      window.removeEventListener('resize', find)
    }
  }, [target])
  if (!rect) return null
  const pad = 8
  return (
    <div
      className={s.spot}
      style={{ left: rect.left - pad, top: rect.top - pad, width: rect.width + pad * 2, height: rect.height + pad * 2 }}
      aria-hidden
    />
  )
}

export default function GuidedTour({
  projectName,
  step,
  brain,
  isAdmin,
  forced,
  onStep,
  onStart,
  onStop,
  onOpenSheet,
  onClose,
}: {
  projectName: string
  step: TourStep
  brain: BrainPublic | null
  isAdmin: boolean
  /** Abierto a mano con «Tutorial» aunque ya estuviera hecho. */
  forced: boolean
  onStep: (s: TourStep) => void
  onStart: () => Promise<void>
  onStop: () => Promise<void>
  onOpenSheet: (s: 'repo' | 'cerebro' | 'normas' | null) => void
  onClose: () => void
}) {
  const [hidden, setHidden] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [finished, setFinished] = useState(false)

  // Cada paso nuevo se vuelve a mostrar aunque se cerrara el anterior (mientras el tutorial esté abierto)
  useEffect(() => {
    setErr('')
    setHidden(false)
  }, [step, forced])

  // El tutorial NUNCA sale solo: solo después de pulsar «Tutorial», y hasta que se cierra
  if (!isAdmin || !forced || hidden) return null
  if (step === 'hecho' && !finished) return null

  const later = () => {
    setHidden(true)
    onClose()
  }

  // «flujo1» era el antiguo paso del flujo de cambios: ahora se cierra el tutorial en las normas
  if (finished || step === 'flujo1') {
    return (
      <div className={s.tourFloat} role="dialog" aria-label="Todo listo">
        <span className={s.eyebrow}>Listo</span>
        <h3 className="text-lg font-semibold tracking-tight text-gray-900">Todo en marcha</h3>
        <p className="text-sm text-gray-500">Las normas que ha propuesto el cerebro te esperan en «Normas». Apruébalas: Vigilancia revisará cada conversación contra ellas.</p>
        <div className="flex gap-2">
          <button
            type="button"
            className="inline-flex h-10 flex-1 items-center justify-center rounded-full bg-gray-900 px-4 text-sm font-medium text-white"
            onClick={() => {
              setFinished(false)
              if (step !== 'hecho') onStep('hecho')
              onOpenSheet('normas')
              onClose()
            }}
          >
            Abrir las normas
          </button>
          <button type="button" className={s.btn} onClick={() => { setFinished(false); if (step !== 'hecho') onStep('hecho'); onClose() }}>
            Cerrar
          </button>
        </div>
      </div>
    )
  }

  if (step === 'bienvenida') {
    return (
      <div className={s.tourBackdrop}>
        <div className={s.tourModal} role="dialog" aria-label="Bienvenida">
          <span className={s.eyebrow}>Calidad · {projectName}</span>
          <h2 className="text-2xl font-semibold tracking-tight text-gray-900">Vamos a enseñarle este sistema a Buffalo</h2>
          <div className="flex flex-col gap-4">
            <div className={s.stepRow}>
              <span className={s.stepNum}><Radar className="h-4 w-4" /></span>
              <div>
                <p className="text-sm font-semibold text-gray-900">El cerebro</p>
                <p className="text-sm text-gray-500">Una araña lee el repositorio y los MCP enteros y entiende cómo funciona todo.</p>
              </div>
            </div>
            <div className={s.stepRow}>
              <span className={s.stepNum}><ListChecks className="h-4 w-4" /></span>
              <div>
                <p className="text-sm font-semibold text-gray-900">Las normas</p>
                <p className="text-sm text-gray-500">Lo que el agente tiene que cumplir. Es un flujo aparte, dentro de «Configurar» (junto al cerebro): entran a mano o desde las tareas del proyecto, pasan por un filtro que quita lo repetido, lo entiende con el cerebro delante y separa normas de referencias, y las apruebas tú. El cerebro también propone las suyas.</p>
              </div>
            </div>
            <div className={s.stepRow}>
              <span className={s.stepNum}><ShieldCheck className="h-4 w-4" /></span>
              <div>
                <p className="text-sm font-semibold text-gray-900">Vigilancia</p>
                <p className="text-sm text-gray-500">Cada día lee las conversaciones nuevas y, si algo falla, propone la mejora. Si el MCP del cliente deja consultar su base de conocimiento, también comprueba que los precios, horarios y demás datos que dio el agente sean los correctos. Mientras corre, cada nodo se enciende en su paso con su porcentaje. En cada día ves cuántos contactos hubo y cuántos se revisaron y, en cada caso, quién es, qué norma falló y la frase. En el nodo WhatsApp eliges cuándo se manda el parte (cada día, solo algunos días de la semana o cada varios días, y a qué hora) y a quién llega: a los socios, a otros números o a los dos. Llega un mensaje corto por empresa: cómo fue el día, qué es lo que más falla, qué hacer y cómo se fue la gente. Si hay normas que se contradicen, a los socios les avisa en ese mismo mensaje. Los socios pueden preguntarle al agente «¿cuáles son las dudosas?», pedir «informe» (el PDF de todos los clientes) o «informe» y el cliente, y hasta cambiarle el horario («mándame el parte a las 9»).</p>
              </div>
            </div>
            <div className={s.stepRow}>
              <span className={s.stepNum}><ListChecks className="h-4 w-4" /></span>
              <div>
                <p className="text-sm font-semibold text-gray-900">Cuatro preguntas a cada conversación</p>
                <p className="text-sm text-gray-500">1) ¿La persona salió bien atendida? 2) ¿La IA hizo lo que tiene mandado? Se compara con su prompt, leído de su sistema en ese momento, y con tus normas. 3) ¿Pasó por detrás lo que tenía que pasar? Si había que guardar una cita o mandar un correo, entra a mirar si está; si no se puede ver, lo dice. 4) ¿Esto lo habría dicho una persona? Señala la frase y propone cómo decirlo. Todo fallo trae la frase que lo prueba.</p>
              </div>
            </div>
            <div className={s.stepRow}>
              <span className={s.stepNum}><ShieldCheck className="h-4 w-4" /></span>
              <div>
                <p className="text-sm font-semibold text-gray-900">Qué hacer cada mañana</p>
                <p className="text-sm text-gray-500">Cada cliente sale con un color. Rojo, «Hacer hoy»: alguien se ha quedado sin atender, el sistema no hizo algo, una promesa no se cumplió o de repente no escribe nadie. Ámbar, «Mejorar cuando podáis»: algo sonó raro o se podía hacer mejor. Verde: todo bien. En «Estado del día» tienes la lista de tareas, y si un fallo se repite tres veces, el cambio del prompt ya escrito para copiarlo.</p>
              </div>
            </div>
            <div className={s.stepRow}>
              <span className={s.stepNum}><GraduationCap className="h-4 w-4" /></span>
              <div>
                <p className="text-sm font-semibold text-gray-900">Antes de fiarte, examina al revisor</p>
                <p className="text-sm text-gray-500">En el nodo «Revisión una a una», pulsa «Examinar al revisor». Inventa 10 conversaciones, 5 bien hechas y 5 con un fallo escondido. Está listo si acierta las 10. Si falla alguna, ábrela para ver en qué se equivocó. Vuelve a examinarlo cuando cambien las normas o el prompt.</p>
              </div>
            </div>
            <div className={s.stepRow}>
              <span className={s.stepNum}><ShieldCheck className="h-4 w-4" /></span>
              <div>
                <p className="text-sm font-semibold text-gray-900">Ayer, hoy, pruebas e historial</p>
                <p className="text-sm text-gray-500">«Revisar ayer» lee el día entero (es lo que hace solo a las 5:30 y lo que cuenta para el parte). «Revisar hoy» lee lo que lleva el día hasta ahora, para verlo en directo, y no sustituye al de ayer. Al terminar una revisión a mano o una prueba, el resultado también sale por WhatsApp (marcado como tal; se apaga en el nodo WhatsApp). En «Historial», al elegir una ejecución antigua, los nodos enseñan lo que dio cada uno entonces: qué contó el recuento de cada fuente (conversaciones, mensajes, llamadas), con qué normas se revisó y qué se mandó por WhatsApp. Si el día no sale verde, «Estado del día» propone qué hacer.</p>
                <p className="text-sm text-gray-500">¿Algo marcado como fallo estaba bien? En «Estado del día», pulsa «Está bien, no es un fallo» en esa conversación y di por qué. Se rehacen las cifras, la IA lo tiene en cuenta en las siguientes revisiones y te ofrece escribir la excepción en la norma. También vale por WhatsApp: «fallos» y el cliente, y luego «la 2 está bien porque…». Se puede deshacer.</p>
              </div>
            </div>
            <div className={s.stepRow}>
              <span className={s.stepNum}><Smile className="h-4 w-4" /></span>
              <div>
                <p className="text-sm font-semibold text-gray-900">Cómo lo vivieron las personas</p>
                <p className="text-sm text-gray-500">En «Estado del día», cinco preguntas ya contestadas: 1) ¿sale más contento? (de −1 a 1; aviso si baja la media o más del 15 % sale peor), 2) ¿consiguió lo que buscaba? (aviso por debajo del 70 %), 3) ¿le costó? (aviso si sube más de un 30 %), 4) ¿suena a persona? (aviso por debajo de 3,5 sobre 5) y 5) ¿cuántas acaban en el equipo y por qué? (aviso si sube «la IA no supo»). Los avisos comparan los últimos 7 días con los 7 anteriores. Cada conversación cae en un grupo y la suma da el total (quien no contestó tiene el suyo). En cada una puedes abrir quién está detrás.</p>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="inline-flex h-11 flex-1 items-center justify-center rounded-full bg-gray-900 px-5 text-sm font-medium text-white"
              onClick={() => {
                onOpenSheet(null)
                onStep('fuentes')
              }}
            >
              Empezar
            </button>
            <button type="button" className={s.btn} style={{ height: 44 }} onClick={later}>
              Ahora no
            </button>
          </div>
        </div>
      </div>
    )
  }

  if (step === 'fuentes') {
    return (
      <>
        <Spotlight target="fuentes" />
        <div className={s.tourFloat} role="dialog" aria-label="Paso 1: fuentes">
          <div className="flex items-center justify-between">
            <span className={s.eyebrow}>Paso 1 · Fuentes</span>
            <Dots step={step} />
          </div>
          <h3 className="text-lg font-semibold tracking-tight text-gray-900">Dile dónde mirar</h3>
          <p className="text-sm text-gray-500">
            El CRM y los MCP ya están conectados. Pulsa <b className="text-gray-800">Repositorio</b> y elige el del proyecto en la lista de GitHub.
          </p>
          <div className="flex gap-2">
            <button type="button" className={s.btn} onClick={() => onOpenSheet('repo')}>
              Abrir repositorio
            </button>
            <button
              type="button"
              className={`${s.btn} ${s.btnDark} flex-1 justify-center`}
              onClick={() => {
                onOpenSheet(null)
                onStep('rastreo')
              }}
            >
              Siguiente
            </button>
          </div>
          <button type="button" className="self-start text-[12px] text-gray-400 hover:text-gray-600" onClick={later}>
            Seguir más tarde
          </button>
        </div>
      </>
    )
  }

  if (step === 'rastreo') {
    const running = brain?.status === 'running'
    const failed = brain?.status === 'error'
    const stopped = brain?.status === 'stopped'
    const current = brain?.phases.find((p) => p.status === 'running')
    return (
      <>
        <Spotlight target={running ? null : 'lanzar'} />
        <div className={s.tourFloat} role="dialog" aria-label="Paso 2: rastreo">
          <div className="flex items-center justify-between">
            <span className={s.eyebrow}>Paso 2 · Rastreo</span>
            <Dots step={step} />
          </div>
          {running ? (
            <>
              <div className="flex items-end justify-between">
                <h3 className="text-lg font-semibold tracking-tight text-gray-900">La araña está trabajando</h3>
                <span className="text-3xl font-semibold tabular-nums tracking-tight text-gray-900">{brain?.progress ?? 0}%</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-gray-100">
                <div className="h-full rounded-full bg-emerald-500 transition-all duration-500" style={{ width: `${brain?.progress ?? 0}%` }} />
              </div>
              <p className="truncate text-sm text-gray-500">{current?.detail || 'Preparando…'}</p>
              <div className="flex items-center justify-between gap-2">
                <p className="text-[12px] text-gray-400">Puedes seguir trabajando. Te aviso al terminar.</p>
                <button type="button" className={s.btn} disabled={busy} onClick={() => void onStop()}>
                  <Square className="h-3 w-3" />
                  Parar
                </button>
              </div>
            </>
          ) : (
            <>
              <h3 className="text-lg font-semibold tracking-tight text-gray-900">{failed ? 'El rastreo falló' : stopped ? 'Rastreo parado' : 'Lanza la araña'}</h3>
              <p className="text-sm text-gray-500">
                {failed
                  ? brain?.error || 'Revisa las fuentes y vuelve a intentarlo.'
                  : stopped
                  ? 'Lo has parado. Cuando quieras, lánzalo otra vez desde el principio.'
                  : 'Lee las fuentes por trozos con un modelo barato, comprueba cada dato contra su fuente, intenta cerrar lo que falta y se examina con preguntas. Verás cada nodo encenderse mientras trabaja; pulsa uno para ver su registro en directo, paso a paso. Si algo te extraña, «Copiar registro» lo copia entero para que lo revise alguien (también está en Normas y en Vigilancia). Tarda unos minutos y cuesta céntimos. Después, cada día a las 4:00 mirará sola si hay cambios.'}
              </p>
              <button
                type="button"
                disabled={busy}
                className="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-gray-900 px-5 text-sm font-medium text-white disabled:opacity-50"
                onClick={async () => {
                  setBusy(true)
                  setErr('')
                  try {
                    await onStart()
                  } catch (e) {
                    setErr(e instanceof Error ? e.message : 'Error')
                  } finally {
                    setBusy(false)
                  }
                }}
              >
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
                {failed || stopped ? 'Lanzar otra vez' : 'Lanzar ahora'}
              </button>
              {err && <p className="text-sm text-red-700">{err}</p>}
            </>
          )}
        </div>
      </>
    )
  }

  if (step === 'cerebro') {
    const b = brain?.brain
    return (
      <div className={s.tourBackdrop}>
        <div className={s.tourModal} role="dialog" aria-label="Cerebro listo">
          <div className="flex items-center justify-between">
            <span className={s.eyebrow}>Paso 3 · Cerebro</span>
            <Dots step={step} />
          </div>
          <div className="flex items-center gap-3">
            <CheckCircle2 className="h-9 w-9 text-emerald-500" />
            <h2 className="text-2xl font-semibold tracking-tight text-gray-900">El cerebro está listo</h2>
          </div>
          {b && <p className="text-sm leading-relaxed text-gray-600">{b.resumen}</p>}
          {b && (
            <div className={s.stats}>
              <div className={s.stat}><strong>{b.entradas.length}</strong><span>Entradas</span></div>
              <div className={s.stat}><strong>{b.agentes.length}</strong><span>Agentes</span></div>
              <div className={s.stat}><strong>{b.herramientas.length}</strong><span>Herramientas</span></div>
              <div className={s.stat}><strong>{b.normas_propuestas.length}</strong><span>Normas</span></div>
            </div>
          )}
          {b && b.huecos.length > 0 && (
            <p className="text-[13px] text-amber-700">Hay {b.huecos.length} cosas que no ha podido saber. Las verás en el nodo Huecos.</p>
          )}
          {b?.prueba && <p className="text-[13px] text-gray-600">Nota del examen del cerebro: <b>{b.prueba.nota} / 100</b>. Los detalles, en el nodo Prueba.</p>}
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="inline-flex h-11 flex-1 items-center justify-center rounded-full bg-gray-900 px-5 text-sm font-medium text-white"
              onClick={() => {
                onStep('hecho')
                setFinished(true)
              }}
            >
              Siguiente: las normas
            </button>
            <button
              type="button"
              className={s.btn}
              style={{ height: 44 }}
              onClick={() => {
                onOpenSheet('cerebro')
                setHidden(true)
              }}
            >
              <BrainIcon className="h-4 w-4" />
              Ver el cerebro
            </button>
          </div>
        </div>
      </div>
    )
  }


  return null
}
