import { useEffect, useState } from 'react'
import { Brain, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import type { EvaluacionGuardada } from '@/lib/auditoria/evaluaciones'
import Panel from '../Panel'
import { mensajeDe, pedir } from '../pedir'

/** Se puede partir de un trozo de la conversación, de una pregunta sugerida o de cero. */
export type PartidaEvaluar = { pregunta?: string; segs?: number[] }

export default function EvaluarDialog({ partida, reunionId, fragmento, onCerrar, onLanzada }: { partida: PartidaEvaluar | null; reunionId: string; fragmento: string; onCerrar: () => void; onLanzada: () => void }) {
  const [pregunta, setPregunta] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!partida) return
    setPregunta(partida.pregunta ?? '')
    setError('')
  }, [partida])

  const lanzar = async () => {
    if (!pregunta.trim() && !partida?.segs?.length) return setError('Escribe qué hay que resolver')
    setEnviando(true)
    setError('')
    try {
      await pedir<{ evaluacion: EvaluacionGuardada }>(`/api/auditorias/${reunionId}/evaluaciones`, { body: { pregunta: pregunta.trim(), segs: partida?.segs ?? [] } })
      onLanzada()
    } catch (e) {
      setError(mensajeDe(e))
    } finally {
      setEnviando(false)
    }
  }

  return (
    <Panel abierto={Boolean(partida)} onCerrar={onCerrar} titulo="Evaluar viabilidad" descripcion="Compara varias formas de resolverlo con todo lo que se sabe del cliente. Tarda un par de minutos y puedes seguir con la reunión.">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          void lanzar()
        }}
      >
        {fragmento && <blockquote className="rounded-xl bg-gray-50 px-3 py-2 text-sm text-gray-700">«{fragmento}»</blockquote>}
        <div className="space-y-1.5">
          <Label htmlFor="eva-pregunta">{fragmento ? 'Qué quieres saber (opcional)' : 'Qué hay que resolver'}</Label>
          <textarea
            id="eva-pregunta"
            autoFocus
            rows={4}
            maxLength={1000}
            value={pregunta}
            onChange={(e) => setPregunta(e.target.value)}
            placeholder="Por ejemplo: ¿cómo pasamos los pedidos del correo a Sage 50 si la versión es de escritorio?"
            className="w-full rounded-xl border border-input bg-background px-3 py-2 text-base sm:text-sm"
          />
        </div>
        {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <Button type="submit" disabled={enviando} className="h-11 w-full rounded-xl bg-emerald-600 hover:bg-emerald-700 sm:h-10">
          {enviando ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Brain className="mr-2 h-4 w-4" />}
          Evaluar
        </Button>
      </form>
    </Panel>
  )
}
