import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ClipboardCheck, Plus } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import NuevaAuditoriaDialog from '@/components/auditorias/NuevaAuditoriaDialog'
import { EstadoAuditoria } from '@/components/auditorias/EstadoAuditoria'
import { fechaHora, pedir } from '@/components/auditorias/pedir'
import { MODALIDAD_LABEL, type Reunion } from '@/lib/auditoria/types'

/** Las reuniones de auditoría del lead, con acceso a cada una. */
export default function LeadAuditorias({ leadId, nombre }: { leadId: number; nombre: string }) {
  const [reuniones, setReuniones] = useState<Reunion[] | null>(null)
  const [fallo, setFallo] = useState(false)
  const [nueva, setNueva] = useState(false)

  useEffect(() => {
    const ctrl = new AbortController()
    setFallo(false)
    pedir<{ reuniones: Reunion[] }>(`/api/auditorias?lead_id=${leadId}`, { signal: ctrl.signal })
      .then((d) => setReuniones(d.reuniones))
      .catch(() => !ctrl.signal.aborted && setFallo(true))
    return () => ctrl.abort()
  }, [leadId])

  return (
    <Card className="border-gray-200 shadow-sm">
      <CardHeader className="flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="flex items-center gap-2 text-sm font-semibold text-gray-700">
          <ClipboardCheck className="h-4 w-4" />
          Auditorías
        </CardTitle>
        <button
          type="button"
          onClick={() => setNueva(true)}
          className="inline-flex h-8 items-center gap-1 rounded-full px-3 text-xs font-medium text-gray-600 ring-1 ring-black/10 hover:bg-gray-50"
        >
          <Plus className="h-3.5 w-3.5" /> Nueva
        </button>
      </CardHeader>
      <CardContent className="space-y-1.5">
        {fallo && <p className="text-sm text-red-700">No se han podido cargar. Recarga la página.</p>}
        {!fallo && reuniones?.length === 0 && (
          <p className="text-sm text-gray-500">Ninguna todavía. Las reuniones del calendario aparecen aquí solas.</p>
        )}
        {reuniones?.map((r) => (
          <Link key={r.id} href={`/leads/auditorias/${r.id}`} className="block rounded-xl px-3 py-2.5 ring-1 ring-black/5 transition hover:bg-gray-50">
            <span className="flex items-center justify-between gap-2">
              <span className="min-w-0 truncate text-sm font-medium text-gray-900">{r.titulo}</span>
              <EstadoAuditoria r={r} />
            </span>
            <span className="mt-0.5 block text-xs text-gray-500">
              {fechaHora(r.inicio)} · {MODALIDAD_LABEL[r.modalidad]}
            </span>
          </Link>
        ))}
      </CardContent>
      <NuevaAuditoriaDialog open={nueva} onOpenChange={setNueva} lead={{ id: leadId, nombre }} />
    </Card>
  )
}
