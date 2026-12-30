import { useState } from 'react'
import { X } from 'lucide-react'
import { ATTRIBUTION_CHANNELS } from '@/lib/marketing/attribution.types'
import { RESPONSABLES, RESPONSABLE_DEFECTO, STAGE_LABEL, VENTAS_STAGES, type VentasStageKey } from '@/lib/ventas/config'

const input = 'h-9 w-full rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-gray-200'
const label = 'mb-1 block text-xs font-medium text-gray-500'

/** Canales que se ofrecen al crear a mano (los parados no salen) */
const CANALES_ALTA = ATTRIBUTION_CHANNELS.filter((c) => !['meta_ads', 'google_ads', 'cold_calling', 'youtube'].includes(c.id))

export default function NuevoLeadDialog({ etapa = 'nuevo', onClose, onCreated }: { etapa?: VentasStageKey; onClose: () => void; onCreated: (cardId: string) => void }) {
  const [f, setF] = useState<Record<string, string>>({ etapa, responsable: RESPONSABLE_DEFECTO, canal: '' })
  const [error, setError] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)
  const set = (k: string, v: string) => setF((x) => ({ ...x, [k]: v }))

  const crear = async () => {
    if (!f.nombre?.trim()) return setError('Pon el nombre')
    if (!f.canal) return setError('Elige cómo nos conoció')
    setEnviando(true)
    setError(null)
    const r = await fetch('/api/ventas/cards', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        nombre: f.nombre,
        empresa: f.empresa || null,
        email: f.email || null,
        telefono: f.telefono || null,
        canal: f.canal,
        etapa: f.etapa,
        responsable: f.responsable,
        amount: f.amount ? Number(f.amount.replace(',', '.')) : null,
        proximo_paso: f.proximo_paso || null,
        proximo_fecha: f.proximo_fecha || null,
      }),
    })
    const j = await r.json().catch(() => ({}))
    setEnviando(false)
    if (!r.ok) return setError(j.error || 'No se pudo crear')
    onCreated(j.card?.id)
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" onClick={onClose}>
      <div className="w-full max-w-lg rounded-2xl bg-white shadow-xl" onClick={(e) => e.stopPropagation()}>
        <header className="flex items-center justify-between border-b border-gray-100 px-5 py-4">
          <h3 className="text-base font-semibold text-gray-900">Nuevo lead</h3>
          <button onClick={onClose} className="rounded-lg p-2 text-gray-400 hover:bg-gray-100" aria-label="Cerrar">
            <X className="h-4 w-4" />
          </button>
        </header>
        <div className="grid grid-cols-2 gap-3 px-5 py-4">
          <label className="col-span-2 block sm:col-span-1">
            <span className={label}>Nombre *</span>
            <input autoFocus value={f.nombre || ''} onChange={(e) => set('nombre', e.target.value)} className={input} />
          </label>
          <label className="col-span-2 block sm:col-span-1">
            <span className={label}>Empresa</span>
            <input value={f.empresa || ''} onChange={(e) => set('empresa', e.target.value)} className={input} />
          </label>
          <label className="block">
            <span className={label}>Email</span>
            <input type="email" value={f.email || ''} onChange={(e) => set('email', e.target.value)} className={input} />
          </label>
          <label className="block">
            <span className={label}>Teléfono</span>
            <input value={f.telefono || ''} onChange={(e) => set('telefono', e.target.value)} className={input} />
          </label>
          <label className="block">
            <span className={label}>Cómo nos conoció *</span>
            <select value={f.canal} onChange={(e) => set('canal', e.target.value)} className={input}>
              <option value="">Elige…</option>
              {CANALES_ALTA.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className={label}>Responsable</span>
            <select value={f.responsable} onChange={(e) => set('responsable', e.target.value)} className={input}>
              {RESPONSABLES.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className={label}>Etapa</span>
            <select value={f.etapa} onChange={(e) => set('etapa', e.target.value)} className={input}>
              {VENTAS_STAGES.filter((s) => s.key !== 'perdido').map((s) => (
                <option key={s.key} value={s.key}>
                  {STAGE_LABEL[s.key]}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className={label}>Importe (€)</span>
            <input inputMode="decimal" value={f.amount || ''} onChange={(e) => set('amount', e.target.value)} className={input} />
          </label>
          <label className="block">
            <span className={label}>Próximo paso</span>
            <input placeholder="Llamar, enviar propuesta…" value={f.proximo_paso || ''} onChange={(e) => set('proximo_paso', e.target.value)} className={input} />
          </label>
          <label className="block">
            <span className={label}>Cuándo</span>
            <input type="date" value={f.proximo_fecha || ''} onChange={(e) => set('proximo_fecha', e.target.value)} className={input} />
          </label>
        </div>
        <footer className="flex items-center justify-between border-t border-gray-100 px-5 py-3">
          <span className="text-xs text-red-600">{error}</span>
          <div className="flex gap-2">
            <button onClick={onClose} className="rounded-lg px-3 py-2 text-sm text-gray-600 hover:bg-gray-100">
              Cancelar
            </button>
            <button disabled={enviando} onClick={crear} className="rounded-lg bg-gray-900 px-4 py-2 text-sm text-white disabled:opacity-40">
              Crear lead
            </button>
          </div>
        </footer>
      </div>
    </div>
  )
}
