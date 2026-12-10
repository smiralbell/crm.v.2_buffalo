import { useState } from 'react'
import { Check, Loader2, Undo2, X } from 'lucide-react'
import s from './qa.module.css'
import type { ConvReview } from '@/lib/retencion/vigilancia/types'
import type { SugerenciaNorma } from '@/lib/retencion/vigilancia/correcciones'

/** «Esto estaba bien»: marcar una conversación como correcta, deshacerlo y aclarar la norma. */

export type AccionesCorreccion = {
  ocupado: boolean
  /** Lo último que se marcó, para poder deshacerlo y aclarar la norma aunque la ficha ya no se vea */
  aviso: { id: string; nombre: string; sugerencias: SugerenciaNorma[] } | null
  onCorregir: (c: ConvReview, explicacion: string) => Promise<void>
  onDeshacer: (correccionId: string) => Promise<void>
  onAclarar: (codigo: string, aclaracion: string) => Promise<boolean>
  onCerrarAviso: () => void
}

const campo = 'w-full resize-y rounded-xl border border-gray-200 bg-white px-3 py-2 text-[13px] leading-relaxed text-gray-800 outline-none focus:border-emerald-500'

/** En la ficha de cada conversación: el botón (si falla o hay duda) o cómo se corrigió. */
export function CorregirConv({ conv, acciones }: { conv: ConvReview; acciones: AccionesCorreccion }) {
  const [abierto, setAbierto] = useState(false)
  const [porque, setPorque] = useState('')

  if (conv.correccion) {
    return (
      <span className="mt-1 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-[12.5px] leading-relaxed text-emerald-900">
        <span className="min-w-0">
          <b>Marcada como correcta</b> por {conv.correccion.autor || 'la dirección'}
          {conv.correccion.explicacion ? `: ${conv.correccion.explicacion}` : '.'}
        </span>
        <button type="button" className="inline-flex shrink-0 items-center gap-1 font-medium underline disabled:opacity-50" disabled={acciones.ocupado} onClick={() => void acciones.onDeshacer(conv.correccion!.id)}>
          <Undo2 className="h-3.5 w-3.5" /> Deshacer
        </button>
      </span>
    )
  }
  if (conv.veredicto !== 'incumple' && conv.veredicto !== 'dudosa') return null
  if (!abierto) {
    return (
      <button
        type="button"
        onClick={() => setAbierto(true)}
        className="mt-1 inline-flex w-fit items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-[12.5px] font-medium text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-50"
      >
        <Check className="h-3.5 w-3.5" /> Está bien, no es un fallo
      </button>
    )
  }
  return (
    <span className="mt-1 flex flex-col gap-2 rounded-2xl bg-emerald-50/60 p-3">
      <label className="text-[12.5px] font-medium text-gray-800">
        ¿Por qué está bien?
        <span className="block font-normal text-gray-500">Con esto aprende para no volver a marcarlo.</span>
      </label>
      <textarea className={campo} rows={2} maxLength={600} autoFocus value={porque} onChange={(e) => setPorque(e.target.value)} placeholder="Por ejemplo: ya se había presentado como asistente en el mensaje anterior" />
      <span className="flex flex-wrap gap-2">
        <button type="button" className={s.btn} disabled={acciones.ocupado} onClick={() => void acciones.onCorregir(conv, porque.trim()).then(() => setAbierto(false))}>
          {acciones.ocupado ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />} Marcar como correcta
        </button>
        <button type="button" className="text-[12.5px] text-gray-500 underline" onClick={() => setAbierto(false)}>
          Cancelar
        </button>
      </span>
    </span>
  )
}

function Aclarar({ sugerencia, acciones }: { sugerencia: SugerenciaNorma; acciones: AccionesCorreccion }) {
  const [texto, setTexto] = useState(sugerencia.aclaracion.slice(0, 300))
  const [estado, setEstado] = useState<'preguntando' | 'hecho' | 'no'>('preguntando')
  if (estado === 'no') return null
  if (estado === 'hecho') return <p className="text-[12.5px] text-emerald-800">✓ Escrito en la norma {sugerencia.codigo}. La próxima revisión ya la usa.</p>
  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-white p-3 ring-1 ring-emerald-100">
      <p className="text-[12.5px] font-medium text-gray-900">¿Lo escribo en la norma {sugerencia.codigo} para que no se confunda más?</p>
      <p className="text-[12px] text-gray-500">{sugerencia.regla}</p>
      <label className="text-[12px] text-gray-600">
        No es fallo si…
        <textarea className={`${campo} mt-1`} rows={2} maxLength={300} value={texto} onChange={(e) => setTexto(e.target.value)} />
      </label>
      <span className="flex flex-wrap gap-2">
        <button type="button" className={s.btn} disabled={acciones.ocupado || texto.trim().length < 5} onClick={() => void acciones.onAclarar(sugerencia.codigo, texto.trim()).then((ok) => ok && setEstado('hecho'))}>
          Sí, aclarar la norma
        </button>
        <button type="button" className="text-[12.5px] text-gray-500 underline" onClick={() => setEstado('no')}>
          No hace falta
        </button>
      </span>
    </div>
  )
}

/** Encima de la lista: confirma lo marcado, deja deshacerlo y ofrece aclarar la norma. */
export function AvisoCorreccion({ acciones }: { acciones: AccionesCorreccion }) {
  const a = acciones.aviso
  if (!a) return null
  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-emerald-50 p-3" role="status">
      <div className="flex items-start justify-between gap-2">
        <p className="text-[13px] text-emerald-900">
          <b>{a.nombre}</b> ya cuenta como correcta. He rehecho las cifras del día y lo tendré en cuenta en las próximas revisiones.{' '}
          <button type="button" className="font-medium underline" disabled={acciones.ocupado} onClick={() => void acciones.onDeshacer(a.id)}>
            Deshacer
          </button>
        </p>
        <button type="button" aria-label="Cerrar aviso" className="shrink-0 rounded-full p-1 text-emerald-800 hover:bg-emerald-100" onClick={acciones.onCerrarAviso}>
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
      {a.sugerencias.map((x) => (
        <Aclarar key={`${a.id}-${x.codigo}`} sugerencia={x} acciones={acciones} />
      ))}
    </div>
  )
}
