import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, Brain, MoreHorizontal, Pencil, Plug } from 'lucide-react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import type { Segmento } from '@/lib/auditoria/segmentos'
import { mensajeDe, pedir } from './pedir'

const COLORES = ['text-emerald-700', 'text-sky-700', 'text-violet-700', 'text-amber-700', 'text-rose-700', 'text-teal-700']

const hora = (iso: string) => new Date(iso).toLocaleTimeString('es-ES', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit' })

type Viva = { hablante: string; texto: string }

/** Lo que se va diciendo. Baja sola con la conversación salvo que se suba a leer algo anterior. */
export default function Transcripcion({
  reunionId,
  segmentos,
  vivas,
  nombres,
  resaltado,
  vacio,
  onCorregido,
  onInvestigar,
  onEvaluar,
}: {
  reunionId: string
  segmentos: Segmento[]
  /** Dichas ahora mismo y todavía sin guardar */
  vivas: Viva[]
  nombres?: Record<string, string>
  /** Fragmentos a enseñar (al tocar un dato de la ficha) */
  resaltado?: number[]
  vacio: string
  onCorregido: () => void
  /** Partir de un trozo de la conversación: va con la frase de antes y la de después */
  onInvestigar: (segs: number[]) => void
  onEvaluar: (segs: number[]) => void
}) {
  const caja = useRef<HTMLDivElement>(null)
  const [abajo, setAbajo] = useState(true)
  const color = useMemo(() => {
    const m = new Map<string, string>()
    for (const s of segmentos) if (!m.has(s.hablante)) m.set(s.hablante, COLORES[m.size % COLORES.length])
    return m
  }, [segmentos])

  const cerca = useRef<Segmento[]>([])
  cerca.current = segmentos
  const partir = useCallback(
    (id: number, que: 'api' | 'viabilidad') => {
      const i = cerca.current.findIndex((s) => s.id === id)
      const segs = cerca.current.slice(Math.max(0, i - 1), i + 2).map((s) => s.id)
      if (que === 'api') onInvestigar(segs)
      else onEvaluar(segs)
    },
    [onInvestigar, onEvaluar]
  )

  const alFinal = () => caja.current?.scrollTo({ top: caja.current.scrollHeight })
  const largo = vivas.map((v) => v.texto).join('').length
  useEffect(() => {
    if (abajo) alFinal()
  }, [segmentos, largo, abajo])

  useEffect(() => {
    if (!resaltado?.length) return
    setAbajo(false)
    caja.current?.querySelector(`[data-seg="${resaltado[0]}"]`)?.scrollIntoView({ block: 'center' })
  }, [resaltado])

  return (
    <section className="relative flex h-[60vh] flex-col overflow-hidden rounded-3xl bg-white shadow-sm ring-1 ring-black/5 lg:h-[calc(100vh-17rem)] lg:min-h-[24rem]">
      <div
        ref={caja}
        onScroll={(e) => {
          const c = e.currentTarget
          setAbajo(c.scrollHeight - c.scrollTop - c.clientHeight < 60)
        }}
        className="flex-1 space-y-3 overflow-y-auto p-4"
        aria-live="off"
      >
        {!segmentos.length && !vivas.length && <p className="py-10 text-center text-sm text-gray-500">{vacio}</p>}
        {segmentos.map((s, i) => (
          <Frase
            key={s.id}
            reunionId={reunionId}
            s={s}
            nombre={nombres?.[s.hablante] || s.hablante}
            color={color.get(s.hablante) || ''}
            conNombre={segmentos[i - 1]?.hablante !== s.hablante}
            marcado={Boolean(resaltado?.includes(s.id))}
            onCorregido={onCorregido}
            onPartir={partir}
          />
        ))}
        {vivas.map((v, i) => (
          <p key={i} className="text-[15px] leading-relaxed text-gray-400">
            <span className="mr-1 text-xs font-medium">{nombres?.[v.hablante] || v.hablante}</span>
            {v.texto}
          </p>
        ))}
      </div>
      {!abajo && (
        <button
          onClick={() => {
            setAbajo(true)
            alFinal()
          }}
          className="absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-gray-900 px-4 py-2 text-sm text-white shadow-lg"
        >
          <ArrowDown className="h-4 w-4" /> Ir a lo último
        </button>
      )}
    </section>
  )
}

const Frase = memo(function Frase({
  reunionId,
  s,
  nombre,
  color,
  conNombre,
  marcado,
  onCorregido,
  onPartir,
}: {
  reunionId: string
  s: Segmento
  nombre: string
  color: string
  conNombre: boolean
  marcado: boolean
  onCorregido: () => void
  onPartir: (id: number, que: 'api' | 'viabilidad') => void
}) {
  const [texto, setTexto] = useState<string | null>(null)
  const [error, setError] = useState('')

  const guardar = async () => {
    if (!texto?.trim() || texto.trim() === s.texto) return setTexto(null)
    try {
      await pedir(`/api/auditorias/${reunionId}/segmentos`, { method: 'PATCH', body: { id: s.id, texto: texto.trim() } })
      setTexto(null)
      setError('')
      onCorregido()
    } catch (e) {
      setError(mensajeDe(e))
    }
  }

  return (
    <div data-seg={s.id} className={`group rounded-xl transition-colors ${marcado ? 'bg-amber-50 ring-8 ring-amber-50' : ''}`}>
      {conNombre && (
        <p className={`mb-0.5 text-xs font-medium ${color}`}>
          {nombre} <span className="font-normal text-gray-400">{hora(s.en)}</span>
        </p>
      )}
      {texto === null ? (
        <p className="text-[15px] leading-relaxed text-gray-800">
          {s.texto}
          <DropdownMenu>
            <DropdownMenuTrigger aria-label="Qué hacer con este fragmento" className="ml-1 inline-flex p-1.5 align-middle text-gray-300 hover:text-gray-700 data-[state=open]:opacity-100 md:opacity-0 md:focus:opacity-100 md:group-hover:opacity-100">
              <MoreHorizontal className="h-4 w-4" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="rounded-xl">
              <DropdownMenuItem onSelect={() => onPartir(s.id, 'api')}>
                <Plug className="mr-2 h-4 w-4" /> Investigar API
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => onPartir(s.id, 'viabilidad')}>
                <Brain className="mr-2 h-4 w-4" /> Evaluar viabilidad
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => window.setTimeout(() => setTexto(s.texto), 50)}>
                <Pencil className="mr-2 h-4 w-4" /> Corregir
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </p>
      ) : (
        <div className="space-y-2">
          <textarea autoFocus aria-label="Texto corregido" value={texto} onChange={(e) => setTexto(e.target.value)} rows={3} className="w-full rounded-xl bg-gray-50 p-3 text-[15px] ring-1 ring-black/10" />
          {error && <p className="text-sm text-red-700">{error}</p>}
          <div className="flex gap-2 text-sm">
            <button onClick={() => void guardar()} className="rounded-xl bg-emerald-600 px-3 py-1.5 text-white">
              Guardar
            </button>
            <button onClick={() => setTexto(null)} className="rounded-xl px-3 py-1.5 text-gray-600">
              Cancelar
            </button>
          </div>
        </div>
      )}
    </div>
  )
})
