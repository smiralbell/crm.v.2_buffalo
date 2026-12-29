import { useEffect, useState } from 'react'
import { Loader2, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { ApiGuardada } from '@/lib/auditoria/apis'
import Panel from '../Panel'
import { mensajeDe, pedir } from '../pedir'

/** Por dónde se empieza: un programa ya conocido o un trozo de la conversación. */
export type PartidaApi = { programa?: string; operaciones?: string[]; segs?: number[] }
export type ApiLanzada = { api: ApiGuardada; recuperada: boolean; investigando: boolean }

export default function InvestigarApiDialog({
  partida,
  reunionId,
  fragmento = '',
  onCerrar,
  onLanzada,
}: {
  partida: PartidaApi | null
  reunionId?: string
  fragmento?: string
  onCerrar: () => void
  onLanzada: (x: ApiLanzada) => void
}) {
  const [programa, setPrograma] = useState('')
  const [url, setUrl] = useState('')
  const [ops, setOps] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState('')
  const deFragmento = Boolean(partida?.segs?.length && !partida.programa)

  useEffect(() => {
    if (!partida) return
    setPrograma(partida.programa ?? '')
    setUrl('')
    setOps((partida.operaciones ?? []).join('\n'))
    setError('')
  }, [partida])

  const lanzar = async () => {
    setError('')
    if (!programa.trim() && !deFragmento) return setError('Escribe el nombre del programa')
    setEnviando(true)
    try {
      onLanzada(
        await pedir<ApiLanzada>('/api/apis', {
          body: {
            programa: programa.trim() || undefined,
            url: url.trim() || null,
            operaciones: ops.split('\n').map((o) => o.trim()).filter(Boolean).slice(0, 10),
            reunion_id: reunionId ?? null,
            segs: partida?.segs ?? [],
          },
        })
      )
    } catch (e) {
      setError(mensajeDe(e))
    } finally {
      setEnviando(false)
    }
  }

  return (
    <Panel abierto={Boolean(partida)} onCerrar={onCerrar} titulo="Investigar API" descripcion="Tarda unos minutos. Puedes seguir con la reunión: el resultado aparece solo.">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          void lanzar()
        }}
      >
        {deFragmento && fragmento && <blockquote className="rounded-xl bg-gray-50 px-3 py-2 text-sm text-gray-700">«{fragmento}»</blockquote>}
        <div className="space-y-1.5">
          <Label htmlFor="api-programa">Programa{deFragmento ? ' (si lo dejas vacío, se saca de lo que se ha dicho)' : ''}</Label>
          <Input id="api-programa" autoFocus={!deFragmento} value={programa} maxLength={80} onChange={(e) => setPrograma(e.target.value)} placeholder="Por ejemplo, Sage 50" className="rounded-xl" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="api-ops">Qué hay que poder hacer, una cosa por línea (opcional)</Label>
          <textarea id="api-ops" value={ops} rows={3} onChange={(e) => setOps(e.target.value)} placeholder={'Crear pedidos en borrador\nLeer clientes'} className="w-full rounded-xl border border-input bg-background px-3 py-2 text-base sm:text-sm" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="api-url">Su web o documentación (opcional)</Label>
          <Input id="api-url" type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" className="rounded-xl" />
        </div>
        {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <Button type="submit" disabled={enviando} className="h-11 w-full rounded-xl bg-emerald-600 hover:bg-emerald-700 sm:h-10">
          {enviando ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Search className="mr-2 h-4 w-4" />}
          Investigar
        </Button>
      </form>
    </Panel>
  )
}
