import { useCallback, useEffect, useState } from 'react'
import { Brain, ChevronRight, Loader2 } from 'lucide-react'
import { conViabilidadActual, type EvaluacionGuardada } from '@/lib/auditoria/evaluaciones'
import type { Ficha } from '@/lib/auditoria/ficha'
import Panel from '../Panel'
import { mensajeDe, pedir } from '../pedir'
import EvaluacionDetalle from './EvaluacionDetalle'
import type { PartidaEvaluar } from './EvaluarDialog'

/** Los problemas que se han pensado a fondo y qué solución conviene en cada uno. */
export default function Evaluaciones({ reunionId, ficha, version, onEvaluar }: { reunionId: string; ficha: Ficha; version: number; onEvaluar: (p: PartidaEvaluar) => void }) {
  const [xs, setXs] = useState<EvaluacionGuardada[]>([])
  const [abierta, setAbierta] = useState<string | null>(null)
  const [quitada, setQuitada] = useState<string | null>(null)
  const [error, setError] = useState('')
  const base = `/api/auditorias/${reunionId}/evaluaciones`

  const cargar = useCallback(
    () =>
      pedir<{ evaluaciones: EvaluacionGuardada[] }>(`/api/auditorias/${reunionId}/evaluaciones`)
        .then((d) => setXs(d.evaluaciones))
        .catch(() => undefined),
    [reunionId]
  )
  useEffect(() => void cargar(), [cargar, version])
  const enMarcha = xs.some((e) => e.estado === 'en_marcha')
  useEffect(() => {
    if (!enMarcha) return
    const t = window.setInterval(() => void cargar(), 5000)
    return () => window.clearInterval(t)
  }, [enMarcha, cargar])

  const hacer = async (ruta: string, method: string, body?: unknown) => {
    setError('')
    try {
      await pedir(`${base}/${ruta}`, { method, body })
      await cargar()
    } catch (e) {
      setError(mensajeDe(e))
    }
  }
  const detalle = xs.find((e) => e.id === abierta && e.datos)

  return (
    <section className="space-y-3 rounded-3xl bg-white p-4 shadow-sm ring-1 ring-black/5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-gray-900">Cómo resolverlo</h2>
        <button className="inline-flex h-10 items-center gap-1.5 rounded-xl px-3 text-sm text-gray-600 hover:bg-gray-100 sm:h-8" onClick={() => onEvaluar({})}>
          <Brain className="h-4 w-4" /> Evaluar viabilidad
        </button>
      </div>
      {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {quitada && (
        <p className="flex items-center justify-between gap-2 rounded-xl bg-gray-100 px-3 py-2 text-sm text-gray-700">
          Evaluación quitada.
          <button
            className="font-medium text-emerald-700"
            onClick={() => {
              void hacer(quitada, 'PATCH', { quitada: false })
              setQuitada(null)
            }}
          >
            Deshacer
          </button>
        </p>
      )}
      {!xs.length && <p className="text-sm text-gray-500">Ante un problema difícil, compara varias formas de resolverlo y dice cuál conviene.</p>}
      <ul className="divide-y divide-gray-100">
        {xs.map((e) => (
          <li key={e.id} className="flex items-center gap-2 py-2">
            <span className="min-w-0 flex-1 text-sm">
              <span className="line-clamp-2 font-medium text-gray-900">{e.pregunta || e.datos?.problema || 'Sobre un trozo de la conversación'}</span>
              {e.datos && (
                <span className="block text-gray-600">
                  {e.elegida ? 'Elegida' : 'Conviene'}: {e.elegida ?? e.datos.recomendada}
                </span>
              )}
              {e.error && <span className="block text-red-700">No se ha podido evaluar: {e.error}</span>}
            </span>
            {e.estado === 'en_marcha' ? (
              <span className="flex shrink-0 items-center gap-1.5 text-sm text-emerald-700">
                <Loader2 className="h-4 w-4 animate-spin" /> Pensando
              </span>
            ) : (
              <button className="inline-flex h-9 shrink-0 items-center gap-1 rounded-xl px-2 text-sm font-medium text-emerald-700 hover:bg-emerald-50" onClick={() => (e.datos ? setAbierta(e.id) : void hacer(e.id, 'POST'))}>
                {e.datos ? 'Ver' : 'Reintentar'} <ChevronRight className="h-4 w-4" />
              </button>
            )}
          </li>
        ))}
      </ul>
      <Panel abierto={Boolean(detalle)} onCerrar={() => setAbierta(null)} titulo={detalle?.pregunta || 'Cómo resolverlo'} ancho="sm:max-w-2xl">
        {detalle && (
          <EvaluacionDetalle
            key={detalle.id}
            e={{ ...detalle, datos: conViabilidadActual(detalle.datos!, ficha) }}
            onElegir={(elegida) => void hacer(detalle.id, 'PATCH', { elegida })}
            onRepetir={() => {
              setAbierta(null)
              void hacer(detalle.id, 'POST')
            }}
            onQuitar={() => {
              setAbierta(null)
              setQuitada(detalle.id)
              void hacer(detalle.id, 'PATCH', { quitada: true })
            }}
          />
        )}
      </Panel>
    </section>
  )
}
