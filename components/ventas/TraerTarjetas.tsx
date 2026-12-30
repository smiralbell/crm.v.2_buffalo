import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { STAGE_LABEL, VENTAS_STAGES, type VentasStageKey } from '@/lib/ventas/config'
import type { PropuestaCopia } from '@/lib/ventas/migracion'
import { Cargando, eur } from '@/components/ventas/shared'

/** Elegir qué tarjetas del pipeline anterior pasan al nuevo y a qué etapa. El anterior no se toca. */
export default function TraerTarjetas({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [items, setItems] = useState<PropuestaCopia[] | null>(null)
  const [sel, setSel] = useState<Record<string, VentasStageKey | null>>({})
  const [enviando, setEnviando] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)

  useEffect(() => {
    fetch('/api/ventas/migracion')
      .then((r) => r.json())
      .then((j) => {
        const list = (j.items || []) as PropuestaCopia[]
        setItems(list)
        setSel(Object.fromEntries(list.map((i) => [i.card_id, i.sugerida ? i.etapa_nueva : null])))
      })
  }, [])

  const elegidas = Object.entries(sel).filter(([, v]) => v) as [string, VentasStageKey][]

  const copiar = async () => {
    setEnviando(true)
    const r = await fetch('/api/ventas/migracion', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items: elegidas.map(([card_id, to]) => ({ card_id, to })) }) })
    const j = await r.json().catch(() => ({}))
    setEnviando(false)
    if (!r.ok) return setMsg(j.error || 'No se pudo copiar')
    setMsg(`${j.copiadas} tarjeta(s) copiadas. El pipeline anterior sigue igual.`)
    onDone()
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" onClick={onClose}>
      <div className="flex max-h-[85vh] w-full max-w-3xl flex-col rounded-2xl bg-white shadow-xl" onClick={(e) => e.stopPropagation()}>
        <header className="flex items-start justify-between border-b border-gray-100 px-5 py-4">
          <div>
            <h3 className="text-base font-semibold text-gray-900">Traer tarjetas del pipeline anterior</h3>
            <p className="text-xs text-gray-500">Marca las que quieras pasar y su etapa nueva. Se crea una copia; el pipeline anterior no se toca.</p>
          </div>
          <button onClick={onClose} className="rounded-lg p-2 text-gray-400 hover:bg-gray-100" aria-label="Cerrar">
            <X className="h-4 w-4" />
          </button>
        </header>
        <div className="flex-1 overflow-y-auto px-5 py-3">
          {!items ? (
            <Cargando />
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wider text-gray-500">
                  <th className="pb-2 font-medium">Traer</th>
                  <th className="pb-2 font-medium">Persona</th>
                  <th className="pb-2 font-medium">Estaba en</th>
                  <th className="pb-2 font-medium">Pasa a</th>
                  <th className="pb-2 text-right font-medium">Sin mover</th>
                </tr>
              </thead>
              <tbody>
                {items.map((i) => (
                  <tr key={i.card_id} className="border-t border-gray-100">
                    <td className="py-2">
                      <input
                        type="checkbox"
                        disabled={i.ya_copiada}
                        checked={!!sel[i.card_id]}
                        onChange={(e) => setSel((s) => ({ ...s, [i.card_id]: e.target.checked ? i.etapa_nueva : null }))}
                      />
                    </td>
                    <td className="py-2">
                      <div className="font-medium text-gray-900">{i.nombre}</div>
                      <div className="text-xs text-gray-500">
                        {i.empresa || '—'}
                        {i.importe ? ` · ${eur(i.importe)}` : ''}
                        {i.ya_cliente ? ' · ya es cliente' : ''}
                        {i.ya_copiada ? ' · ya está en el nuevo' : ''}
                      </div>
                    </td>
                    <td className="py-2 text-xs text-gray-600">{i.etapa_antigua}</td>
                    <td className="py-2">
                      <select
                        value={sel[i.card_id] || i.etapa_nueva}
                        disabled={i.ya_copiada}
                        onChange={(e) => setSel((s) => ({ ...s, [i.card_id]: e.target.value as VentasStageKey }))}
                        className="h-8 rounded-lg border border-gray-200 px-2 text-xs"
                      >
                        {VENTAS_STAGES.map((s) => (
                          <option key={s.key} value={s.key}>
                            {STAGE_LABEL[s.key]}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-2 text-right text-xs tabular-nums text-gray-500">{i.dias_sin_mover} d</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        <footer className="flex items-center justify-between border-t border-gray-100 px-5 py-3">
          <span className="text-xs text-gray-500">{msg || `${elegidas.length} marcadas`}</span>
          <button disabled={!elegidas.length || enviando} onClick={copiar} className="rounded-lg bg-gray-900 px-4 py-2 text-sm text-white disabled:opacity-40">
            Copiar al pipeline nuevo
          </button>
        </footer>
      </div>
    </div>
  )
}
