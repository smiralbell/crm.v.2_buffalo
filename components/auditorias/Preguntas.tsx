import { useEffect, useState } from 'react'
import { Brain, Check, Clock, Loader2, Pencil, Plus, Quote, Sparkles, X } from 'lucide-react'
import { preguntasEnCola, prioridad, type Accion, type Ficha, type Pregunta } from '@/lib/auditoria/ficha'
import EditarTexto from './EditarTexto'

const boton = 'inline-flex h-10 items-center gap-1.5 rounded-xl px-3 text-sm text-gray-600 hover:bg-gray-100 sm:h-8 sm:px-2.5'

/** Tres preguntas como mucho: lo que más falta por saber ahora mismo. */
export default function Preguntas({
  ficha,
  analizando,
  onAccion,
  onMas,
  onVer,
  onEvaluar,
}: {
  ficha: Ficha
  analizando: boolean
  onAccion: (a: Accion) => void
  onMas: () => Promise<void>
  onVer: (segs: number[]) => void
  onEvaluar: (p: Pregunta) => void
}) {
  const [pidiendo, setPidiendo] = useState(false)
  const [creando, setCreando] = useState(false)
  const [historial, setHistorial] = useState(false)
  // Las pospuestas vuelven solas al cumplirse su hora
  const [, tic] = useState(0)
  useEffect(() => {
    const t = window.setInterval(() => tic((n) => n + 1), 20_000)
    return () => window.clearInterval(t)
  }, [])

  const cola = preguntasEnCola(ficha)
  const visibles = cola.slice(0, 3)
  const ahora = Date.now()
  const pospuestas = ficha.preguntas.filter((p) => p.estado === 'abierta' && p.hasta && new Date(p.hasta).getTime() > ahora)
  const cerradas = ficha.preguntas.filter((p) => p.estado === 'respondida' || p.estado === 'descartada').reverse()

  return (
    <section className="space-y-3 rounded-3xl bg-white p-4 shadow-sm ring-1 ring-black/5">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-sm font-semibold text-gray-900">Para preguntar ahora</h2>
        {analizando && !pidiendo && <span className="flex items-center gap-1.5 text-xs text-gray-400"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Escuchando</span>}
        <button className={boton} onClick={() => setCreando(true)}>
          <Plus className="h-4 w-4" /> Apuntar una
        </button>
        <button
          className={boton}
          disabled={pidiendo}
          onClick={async () => {
            setPidiendo(true)
            await onMas()
            setPidiendo(false)
          }}
        >
          {pidiendo ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />} Más preguntas
        </button>
      </div>
      {creando && (
        <EditarTexto
          inicial=""
          etiqueta="Pregunta para no olvidar"
          max={240}
          onCancelar={() => setCreando(false)}
          onGuardar={(texto) => {
            onAccion({ que: 'pregunta_crear', texto })
            setCreando(false)
          }}
        />
      )}
      {!visibles.length && !creando && <p className="text-sm text-gray-500">Nada urgente por preguntar. Según hable el cliente irán saliendo aquí.</p>}
      <ul className="space-y-2">
        {visibles.map((p) => (
          <Tarjeta key={p.id} p={p} onAccion={onAccion} onVer={onVer} onEvaluar={onEvaluar} />
        ))}
      </ul>
      {(cola.length > 3 || pospuestas.length > 0 || cerradas.length > 0) && (
        <button className="py-2 text-left text-xs text-gray-500 underline-offset-2 hover:underline" aria-expanded={historial} onClick={() => setHistorial(!historial)}>
          {[cola.length > 3 && `${cola.length - 3} en espera`, pospuestas.length && `${pospuestas.length} para luego`, cerradas.length && `${cerradas.length} resueltas o descartadas`].filter(Boolean).join(' · ')}
        </button>
      )}
      {historial && (
        <ul className="space-y-2 border-t border-gray-100 pt-3 text-sm text-gray-600">
          {[...cola.slice(3), ...pospuestas, ...cerradas].map((p) => (
            <li key={p.id} className="flex items-start gap-2">
              <span className="min-w-0 flex-1">
                {p.texto}
                <span className="block text-xs text-gray-400">
                  {p.estado === 'respondida' ? `Respondida${p.respuesta ? `: ${p.respuesta}` : ''}` : p.estado === 'descartada' ? 'Descartada' : p.hasta && new Date(p.hasta).getTime() > ahora ? 'Para luego' : 'En espera'}
                </span>
              </span>
              {(p.estado !== 'abierta' || p.hasta) && (
                <button className="shrink-0 text-xs font-medium text-emerald-700" onClick={() => onAccion({ que: 'pregunta_abrir', id: p.id })}>
                  Volver a poner
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function Tarjeta({ p, onAccion, onVer, onEvaluar }: { p: Pregunta; onAccion: (a: Accion) => void; onVer: (segs: number[]) => void; onEvaluar: (p: Pregunta) => void }) {
  const [editando, setEditando] = useState(false)
  const alta = prioridad(p) === 'alta'
  return (
    <li className={`rounded-2xl p-3 ${alta ? 'bg-red-50/70' : 'bg-amber-50/70'}`}>
      {editando ? (
        <EditarTexto
          inicial={p.texto}
          etiqueta="Pregunta"
          max={240}
          onCancelar={() => setEditando(false)}
          onGuardar={(texto) => {
            onAccion({ que: 'pregunta_editar', id: p.id, texto })
            setEditando(false)
          }}
        />
      ) : (
        <>
          <p className="flex items-start gap-2 text-[15px] font-medium leading-snug text-gray-900">
            <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${alta ? 'bg-red-500' : 'bg-amber-400'}`} title={alta ? 'Prioridad alta' : 'Prioridad media'}>
              <span className="sr-only">{alta ? 'Prioridad alta' : 'Prioridad media'}</span>
            </span>
            {p.texto}
          </p>
          {p.motivo && (
            <p className="mt-1 pl-[1.125rem] text-xs text-gray-600">
              {p.clase === 'bloqueo' ? 'Puede bloquear el proyecto. ' : p.clase === 'contradiccion' ? 'No cuadra. ' : ''}
              {p.motivo}
            </p>
          )}
          <div className="-ml-1 mt-1 flex flex-wrap items-center pl-2.5">
            <button className={boton} onClick={() => onAccion({ que: 'pregunta_respondida', id: p.id })}>
              <Check className="h-4 w-4" /> Respondida
            </button>
            <button className={boton} title="Vuelve a salir en 10 minutos" onClick={() => onAccion({ que: 'pregunta_posponer', id: p.id })}>
              <Clock className="h-4 w-4" /> Luego
            </button>
            <button className={boton} onClick={() => onAccion({ que: 'pregunta_descartar', id: p.id })}>
              <X className="h-4 w-4" /> Descartar
            </button>
            <button className={boton} aria-label="Corregir la pregunta" onClick={() => setEditando(true)}>
              <Pencil className="h-4 w-4" />
            </button>
            {p.clase === 'bloqueo' && (
              <button className={boton} aria-label="Evaluar cómo resolverlo" title="Evaluar cómo resolverlo" onClick={() => onEvaluar(p)}>
                <Brain className="h-4 w-4" />
              </button>
            )}
            {p.segs.length > 0 && (
              <button className={boton} aria-label="Ver de dónde sale" title="Ver de dónde sale" onClick={() => onVer(p.segs)}>
                <Quote className="h-4 w-4" />
              </button>
            )}
          </div>
        </>
      )}
    </li>
  )
}
