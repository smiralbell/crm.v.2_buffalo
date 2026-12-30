import { useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'

type R = { id: string; title: string | null; started_at: string | null; created_at: string; participants?: { name?: string | null; email?: string | null }[] | null }

/** Reuniones grabadas con Fireflies que nadie ha enlazado: se eligen y pasan a este lead. */
export default function EnlazarFireflies({ leadId, onEnlazada }: { leadId: number; onEnlazada: () => void }) {
  const [lista, setLista] = useState<R[] | null>(null)
  const [busca, setBusca] = useState('')
  const [enlazando, setEnlazando] = useState('')
  const [error, setError] = useState('')
  useEffect(() => {
    let vivo = true
    fetch('/api/integrations/fireflies/meetings?unmatched=1&limit=50')
      .then(async (r) => ({ ok: r.ok, d: await r.json().catch(() => ({})) }))
      .then(({ ok, d }) => {
        if (!vivo) return
        setLista(ok && Array.isArray(d.meetings) ? d.meetings : [])
        if (!ok) setError('No se han podido cargar las reuniones de Fireflies.')
      })
      .catch(() => vivo && (setLista([]), setError('No se han podido cargar las reuniones de Fireflies.')))
    return () => {
      vivo = false
    }
  }, [])

  const enlazar = async (id: string) => {
    setEnlazando(id)
    setError('')
    try {
      const res = await fetch(`/api/integrations/fireflies/meetings/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'link', lead_id: leadId }) })
      if (!res.ok) throw new Error()
      onEnlazada()
    } catch {
      setError('No se ha podido enlazar. Vuelve a intentarlo.')
      setEnlazando('')
    }
  }

  if (!lista) return <p className="flex items-center gap-2 text-xs text-gray-500"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Buscando reuniones de Fireflies sin enlazar…</p>
  if (!lista.length) return error ? <p className="text-xs text-red-600">{error}</p> : null
  const q = busca.trim().toLowerCase()
  const visibles = lista.filter((r) => !q || [r.title, ...(r.participants ?? []).flatMap((p) => [p.name, p.email])].some((x) => x?.toLowerCase().includes(q)))
  return (
    <div className="space-y-2">
      <p className="text-xs font-medium text-gray-600">O enlaza una de Fireflies que no tiene lead</p>
      {lista.length > 6 && <input value={busca} onChange={(e) => setBusca(e.target.value)} aria-label="Buscar reunión" placeholder="Buscar por título o persona" className="h-9 w-full rounded-xl border border-gray-200 bg-white px-3 text-base sm:text-sm" />}
      <ul className="max-h-52 divide-y divide-gray-100 overflow-y-auto rounded-xl bg-white ring-1 ring-black/5">
        {visibles.map((r) => (
          <li key={r.id} className="flex items-center gap-2 px-3 py-2 text-sm">
            <span className="min-w-0 flex-1">
              <span className="block truncate text-gray-900">{r.title || 'Reunión'}</span>
              <span className="block text-xs text-gray-500">{new Date(r.started_at || r.created_at).toLocaleString('es-ES', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
            </span>
            <button type="button" disabled={Boolean(enlazando)} onClick={() => void enlazar(r.id)} className="shrink-0 rounded-full bg-gray-100 px-3 py-1.5 text-xs font-medium text-gray-800 hover:bg-gray-200 disabled:opacity-50">
              {enlazando === r.id ? 'Enlazando…' : 'Enlazar'}
            </button>
          </li>
        ))}
        {!visibles.length && <li className="px-3 py-3 text-sm text-gray-500">Ninguna coincide.</li>}
      </ul>
      {error && <p className="text-xs text-red-600">{error}</p>}
    </div>
  )
}
