import { useState } from 'react'
import { Loader2, Trash2, Undo2 } from 'lucide-react'
import type { Vaciado } from '@/lib/retencion/vigilancia/normas-vaciar'

const fecha = (iso: string) => new Date(iso).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
const boton = 'inline-flex h-10 items-center justify-center gap-1.5 rounded-full px-4 text-[13px] font-medium disabled:opacity-50'

/**
 * Dejar las normas a cero, con doble confirmación (primero se explica qué sale, luego se confirma) y con
 * «Deshacer» a la vista hasta que se vuelve a vaciar.
 */
export default function VaciarNormas({
  activas,
  hayAlgo,
  ultimo,
  busy,
  onVaciar,
  onDeshacer,
}: {
  /** Normas activas ahora mismo */
  activas: number
  /** Queda algo que vaciar (normas, retiradas o propuestas) */
  hayAlgo: boolean
  ultimo: Vaciado | null
  busy: boolean
  onVaciar: () => Promise<boolean>
  onDeshacer: (id: string) => Promise<boolean>
}) {
  const [paso, setPaso] = useState<0 | 1 | 2>(0)
  const cuantas = activas === 1 ? 'la norma' : `las ${activas} normas`

  return (
    <div className="flex flex-col gap-2">
      {ultimo && !activas && paso === 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-gray-50 px-3 py-2 text-[13px] text-gray-600 ring-1 ring-black/5">
          <span>
            {ultimo.autor} vació las normas el {fecha(ultimo.cuando)} ({ultimo.normas} {ultimo.normas === 1 ? 'norma' : 'normas'}).
          </span>
          <button type="button" className={`${boton} bg-white text-gray-900 ring-1 ring-black/10`} disabled={busy} onClick={() => void onDeshacer(ultimo.id)}>
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Undo2 className="h-3.5 w-3.5" />}
            Deshacer
          </button>
        </div>
      )}
      {hayAlgo && paso === 0 && (
        <button type="button" className="inline-flex items-center gap-1.5 self-start text-[12px] text-gray-400 hover:text-red-700" onClick={() => setPaso(1)}>
          <Trash2 className="h-3.5 w-3.5" />
          Vaciar todas las normas
        </button>
      )}
      {paso > 0 && (
        <div role="alertdialog" aria-label="Vaciar todas las normas" className="flex flex-col gap-2 rounded-2xl bg-red-50 p-3 text-[13px] text-red-900 ring-1 ring-red-100">
          {paso === 1 ? (
            <>
              <p className="font-semibold">¿Vaciar todas las normas?</p>
              <p>
                Salen {activas ? cuantas : 'las normas'}, las referencias y las propuestas por decidir. La vigilancia dejará de comprobar normas hasta que apruebes otras. Tus textos y
                tareas se quedan.
              </p>
            </>
          ) : (
            <>
              <p className="font-semibold">Última confirmación</p>
              <p>Vas a dejar este proyecto sin ninguna norma. Podrás deshacerlo desde aquí.</p>
            </>
          )}
          <div className="flex flex-wrap gap-2">
            {paso === 1 ? (
              <button type="button" className={`${boton} bg-white text-red-800 ring-1 ring-red-200`} onClick={() => setPaso(2)}>
                Continuar
              </button>
            ) : (
              <button
                type="button"
                className={`${boton} bg-red-600 text-white`}
                disabled={busy}
                onClick={async () => {
                  if (await onVaciar()) setPaso(0)
                }}
              >
                {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                Sí, vaciar todo
              </button>
            )}
            <button type="button" className={`${boton} text-gray-600`} disabled={busy} onClick={() => setPaso(0)}>
              Cancelar
            </button>
          </div>
        </div>
      )}
      {ultimo && activas > 0 && paso === 0 && (
        <button type="button" className="inline-flex items-center gap-1.5 self-start text-[12px] text-gray-400 hover:text-gray-700 disabled:opacity-50" disabled={busy} onClick={() => void onDeshacer(ultimo.id)}>
          <Undo2 className="h-3.5 w-3.5" />
          Recuperar las {ultimo.normas} que vaciaste el {fecha(ultimo.cuando)}
        </button>
      )}
    </div>
  )
}
