import { useEffect, useState } from 'react'
import { Check, Search, X } from 'lucide-react'
import { ATTRIBUTION_CHANNELS } from '@/lib/marketing/attribution.types'
import { RESPONSABLES, RESPONSABLE_DEFECTO, STAGE_LABEL, VENTAS_STAGES, type VentasStageKey } from '@/lib/ventas/config'

const input = 'h-9 w-full rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-gray-200'
const label = 'mb-1 block text-xs font-medium text-gray-500'

/** Canales que se ofrecen al crear a mano (los parados no salen) */
const CANALES_ALTA = ATTRIBUTION_CHANNELS.filter((c) => !['meta_ads', 'google_ads', 'cold_calling', 'youtube'].includes(c.id))

interface LeadEncontrado {
  lead_id: number
  nombre: string
  empresa: string | null
  email: string | null
  telefono: string | null
  estado: string
  etapa: string | null
  card_id: string | null
  /** Ya es cliente: entra como «cliente que repite» */
  cliente?: boolean
}

export default function NuevoLeadDialog({ etapa = 'nuevo', onClose, onCreated }: { etapa?: VentasStageKey; onClose: () => void; onCreated: (cardId: string) => void }) {
  const [f, setF] = useState<Record<string, string>>({ etapa, responsable: RESPONSABLE_DEFECTO, canal: '' })
  const [error, setError] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)
  const set = (k: string, v: string) => setF((x) => ({ ...x, [k]: v }))
  const [modo, setModo] = useState<'buscar' | 'crear'>('buscar')
  const [q, setQ] = useState('')
  const [resultados, setResultados] = useState<LeadEncontrado[]>([])
  const [buscando, setBuscando] = useState(false)
  const [elegidos, setElegidos] = useState<LeadEncontrado[]>([])
  const [paso, setPaso] = useState<'elegir' | 'datos'>('elegir')
  const [repite, setRepite] = useState(false)
  const marcado = (id: number) => elegidos.some((x) => x.lead_id === id)
  const alternar = (l: LeadEncontrado) => setElegidos((xs) => (xs.some((x) => x.lead_id === l.lead_id) ? xs.filter((x) => x.lead_id !== l.lead_id) : [...xs, l]))

  // Busca en la base de leads mientras escribes (espera 250 ms entre teclas)
  useEffect(() => {
    if (modo !== 'buscar') return
    let vivo = true
    setBuscando(true)
    const t = setTimeout(async () => {
      const r = await fetch(`/api/ventas/buscar?q=${encodeURIComponent(q.trim())}`).catch(() => null)
      const j = r && r.ok ? await r.json().catch(() => ({})) : {}
      if (vivo) {
        setResultados(j.leads ?? [])
        setBuscando(false)
      }
    }, q.trim() ? 250 : 0)
    return () => {
      vivo = false
      clearTimeout(t)
    }
  }, [q, modo])

  const anadir = async () => {
    if (!elegidos.length) return
    setEnviando(true)
    setError(null)
    const uno = elegidos.length === 1
    let ultimo = ''
    const fallos: string[] = []
    const fallidos = new Set<number>()
    // Uno detrás de otro: si alguno falla, los demás entran igual y se dice cuál no
    for (const l of elegidos) {
      const r = await fetch('/api/ventas/cards', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lead_id: l.lead_id,
          etapa: f.etapa,
          responsable: f.responsable,
          amount: uno && f.amount ? Number(f.amount.replace(',', '.')) : null,
          proximo_paso: f.proximo_paso || null,
          proximo_fecha: f.proximo_fecha || null,
          repite,
        }),
      }).catch(() => null)
      const j = r ? await r.json().catch(() => ({})) : {}
      if (r && r.ok) ultimo = j.card?.id ?? ''
      else {
        fallidos.add(l.lead_id)
        fallos.push(`${l.nombre}${j.error ? ` (${j.error})` : ''}`)
      }
    }
    setEnviando(false)
    if (fallos.length) {
      // Los que entraron ya están en el pipeline; se quedan marcados solo los que fallaron
      setElegidos((xs) => xs.filter((x) => fallidos.has(x.lead_id)))
      return setError(`No se pudo añadir: ${fallos.join(', ')}`)
    }
    onCreated(uno ? ultimo : '')
  }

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

  const camposTarjeta = (conImporte: boolean) => (
    <>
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
        <span className={label}>Responsable</span>
        <select value={f.responsable} onChange={(e) => set('responsable', e.target.value)} className={input}>
          {RESPONSABLES.map((r) => (
            <option key={r}>{r}</option>
          ))}
        </select>
      </label>
      {conImporte && (
        <label className="block">
          <span className={label}>Importe (€)</span>
          <input inputMode="decimal" value={f.amount || ''} onChange={(e) => set('amount', e.target.value)} className={input} />
        </label>
      )}
      <label className="block">
        <span className={label}>Próximo paso</span>
        <input placeholder="Llamar, enviar propuesta…" value={f.proximo_paso || ''} onChange={(e) => set('proximo_paso', e.target.value)} className={input} />
      </label>
      <label className="col-span-2 block sm:col-span-1">
        <span className={label}>Cuándo</span>
        <input type="date" value={f.proximo_fecha || ''} onChange={(e) => set('proximo_fecha', e.target.value)} className={input} />
      </label>
    </>
  )

  const pestana = (m: 'buscar' | 'crear', texto: string) => (
    <button
      onClick={() => {
        setModo(m)
        setError(null)
      }}
      className={`flex-1 rounded-md px-3 py-1.5 text-sm ${modo === m ? 'bg-white font-medium text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
    >
      {texto}
    </button>
  )

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" onClick={onClose}>
      <div className="w-full max-w-lg rounded-2xl bg-white shadow-xl" onClick={(e) => e.stopPropagation()}>
        <header className="flex items-center justify-between border-b border-gray-100 px-5 py-4">
          <h3 className="text-base font-semibold text-gray-900">Añadir al pipeline</h3>
          <button onClick={onClose} className="rounded-lg p-2 text-gray-400 hover:bg-gray-100" aria-label="Cerrar">
            <X className="h-4 w-4" />
          </button>
        </header>
        <div className="px-5 pt-4">
          <div className="flex gap-1 rounded-lg bg-gray-100 p-1">
            {pestana('buscar', 'Buscar en mis leads')}
            {pestana('crear', 'Crear uno nuevo')}
          </div>
        </div>

        {modo === 'buscar' && paso === 'elegir' && (
          <div className="px-5 py-4">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-gray-400" />
              <input
                autoFocus
                placeholder="Filtra por nombre, empresa, email o teléfono"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                className={`${input} pl-9`}
              />
            </div>
            <p className="mt-2 text-xs text-gray-400">{q.trim() ? 'Resultados' : 'Últimos leads'} · marca los que quieras meter en el pipeline</p>
            <div className="mt-2 max-h-72 overflow-y-auto">
              {buscando && resultados.length === 0 && <p className="py-6 text-center text-sm text-gray-400">Buscando…</p>}
              {!buscando && resultados.length === 0 && (
                <p className="py-6 text-center text-sm text-gray-500">
                  No está en tus leads.{' '}
                  <button
                    className="font-medium text-gray-900 underline"
                    onClick={() => {
                      setModo('crear')
                      set('nombre', q.trim())
                    }}
                  >
                    Crearlo nuevo
                  </button>
                </p>
              )}
              {resultados.map((l) => {
                const yaEsta = Boolean(l.card_id)
                const on = marcado(l.lead_id)
                return (
                  <button
                    key={l.lead_id}
                    onClick={() => (yaEsta ? onCreated(l.card_id!) : alternar(l))}
                    className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left ${on ? 'bg-gray-100' : 'hover:bg-gray-50'}`}
                  >
                    {yaEsta ? (
                      <span className="h-4 w-4 shrink-0" />
                    ) : (
                      <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${on ? 'border-gray-900 bg-gray-900 text-white' : 'border-gray-300 bg-white'}`}>
                        {on && <Check className="h-3 w-3" />}
                      </span>
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-gray-900">
                        {l.nombre}
                        {l.empresa ? <span className="font-normal text-gray-500"> · {l.empresa}</span> : null}
                      </span>
                      <span className="block truncate text-xs text-gray-400">{[l.email, l.telefono].filter(Boolean).join(' · ') || 'Sin email ni teléfono'}</span>
                    </span>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-xs ${yaEsta ? 'bg-amber-50 text-amber-700' : l.cliente ? 'bg-yellow-400 font-semibold text-yellow-950' : 'bg-gray-100 text-gray-500'}`}
                    >
                      {yaEsta ? `Ya en ${l.etapa!.toLowerCase()} · abrir` : l.cliente ? '★ Cliente' : l.estado}
                    </span>
                  </button>
                )
              })}
            </div>
            {elegidos.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {elegidos.map((l) => (
                  <span key={l.lead_id} className="inline-flex items-center gap-1 rounded-full bg-gray-900 py-0.5 pl-2.5 pr-1 text-xs text-white">
                    {l.nombre}
                    <button onClick={() => alternar(l)} className="rounded-full p-0.5 hover:bg-white/20" aria-label={`Quitar ${l.nombre}`}>
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {modo === 'buscar' && paso === 'datos' && (
          <div className="grid grid-cols-2 gap-3 px-5 py-4">
            <div className="col-span-2 flex items-center justify-between gap-3 rounded-lg border border-gray-200 px-3 py-2">
              <span className="min-w-0 truncate text-sm text-gray-900">
                {elegidos.length === 1 ? (
                  <>
                    <span className="font-medium">{elegidos[0].nombre}</span>
                    {elegidos[0].empresa ? <span className="text-gray-500"> · {elegidos[0].empresa}</span> : null}
                  </>
                ) : (
                  <>
                    <span className="font-medium">{elegidos.length} leads</span>
                    <span className="text-gray-500"> · {elegidos.map((l) => l.nombre).join(', ')}</span>
                  </>
                )}
              </span>
              <button onClick={() => setPaso('elegir')} className="shrink-0 text-xs text-gray-500 underline">
                Cambiar
              </button>
            </div>
            {elegidos.length > 1 && <p className="col-span-2 text-xs text-gray-400">Todos entran con la misma etapa, responsable y próximo paso. El importe se pone luego en cada tarjeta.</p>}
            <label className={`col-span-2 flex cursor-pointer items-start gap-2 rounded-lg border px-3 py-2 text-sm ${repite ? 'border-yellow-400 bg-yellow-50' : 'border-gray-200'}`}>
              <input type="checkbox" checked={repite} onChange={(e) => setRepite(e.target.checked)} className="mt-0.5 h-4 w-4 accent-yellow-500" />
              <span>
                <b className="font-medium text-gray-900">★ Cliente que repite</b>
                <span className="block text-xs text-gray-500">Ya es cliente y le vendemos algo nuevo. Sale en dorado y no cuenta como lead nuevo ni en la tasa de cierre.</span>
              </span>
            </label>
            {camposTarjeta(elegidos.length === 1)}
          </div>
        )}

        {modo === 'crear' && (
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
            <label className="col-span-2 block">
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
            {camposTarjeta(true)}
          </div>
        )}

        <footer className="flex items-center justify-between border-t border-gray-100 px-5 py-3">
          <span className="text-xs text-red-600">{error}</span>
          <div className="flex gap-2">
            <button onClick={onClose} className="rounded-lg px-3 py-2 text-sm text-gray-600 hover:bg-gray-100">
              Cancelar
            </button>
            {modo === 'crear' ? (
              <button disabled={enviando} onClick={crear} className="rounded-lg bg-gray-900 px-4 py-2 text-sm text-white disabled:opacity-40">
                Crear lead
              </button>
            ) : (
              <button
                disabled={enviando || !elegidos.length}
                onClick={() => {
                  if (paso !== 'elegir') return void anadir()
                  // Si todos los elegidos ya son clientes, entran como «cliente que repite» y no por captación
                  const todosClientes = elegidos.every((l) => l.cliente)
                  setRepite(todosClientes)
                  if (todosClientes && (f.etapa === 'nuevo' || f.etapa === 'contactado')) set('etapa', 'r1_hecha')
                  setPaso('datos')
                }}
                className="rounded-lg bg-gray-900 px-4 py-2 text-sm text-white disabled:opacity-40"
              >
                {paso === 'elegir'
                  ? elegidos.length > 1
                    ? `Siguiente (${elegidos.length})`
                    : 'Siguiente'
                  : enviando
                    ? 'Añadiendo…'
                    : elegidos.length > 1
                      ? `Añadir ${elegidos.length} al pipeline`
                      : 'Añadir al pipeline'}
              </button>
            )}
          </div>
        </footer>
      </div>
    </div>
  )
}
