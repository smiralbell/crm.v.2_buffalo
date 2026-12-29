import { useState } from 'react'

/** Corregir un texto corto en su sitio. */
export default function EditarTexto({ inicial, etiqueta, max = 400, filas = 2, onGuardar, onCancelar }: { inicial: string; etiqueta: string; max?: number; filas?: number; onGuardar: (t: string) => void; onCancelar: () => void }) {
  const [texto, setTexto] = useState(inicial)
  const guardar = () => (texto.trim() && texto.trim() !== inicial ? onGuardar(texto.trim()) : onCancelar())
  return (
    <div className="space-y-2">
      <textarea
        autoFocus
        aria-label={etiqueta}
        placeholder={etiqueta}
        maxLength={max}
        rows={filas}
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') onCancelar()
          // En textos largos, Intro hace un párrafo nuevo
          if (e.key === 'Enter' && !e.shiftKey && filas <= 2) {
            e.preventDefault()
            guardar()
          }
        }}
        className="w-full rounded-xl bg-gray-50 p-3 text-base ring-1 ring-black/10 sm:text-sm"
      />
      <div className="flex gap-2 text-sm">
        <button onClick={guardar} className="rounded-xl bg-emerald-600 px-3 py-2 text-white">
          Guardar
        </button>
        <button onClick={onCancelar} className="rounded-xl px-3 py-2 text-gray-600">
          Cancelar
        </button>
      </div>
    </div>
  )
}
