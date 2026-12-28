import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/router'
import { ArrowLeft, MapPin, MoreHorizontal, Trash2, User, Video } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import type { Modalidad, Reunion } from '@/lib/auditoria/types'
import { EstadoAuditoria } from './EstadoAuditoria'
import PreauditoriaPanel from './PreauditoriaPanel'
import { TutorialSala } from './tutoriales'
import { fechaHora, mensajeDe, pedir } from './pedir'

/** La sala de una reunión con un cliente. */
export default function Sala({ inicial }: { inicial: Reunion }) {
  const router = useRouter()
  const [r, setR] = useState(inicial)
  const [error, setError] = useState('')

  const recargar = useCallback(async () => {
    const d = await pedir<{ reunion: Reunion }>(`/api/auditorias/${inicial.id}`)
    setR(d.reunion)
  }, [inicial.id])

  // Mientras se investiga, la pantalla se pone al día sola
  const esperando = r.preauditoria_estado === 'investigando' || r.preauditoria_estado === 'pendiente'
  useEffect(() => {
    if (!esperando) return
    const t = window.setInterval(() => void recargar().catch(() => undefined), 5000)
    return () => window.clearInterval(t)
  }, [esperando, recargar])

  const cambiar = async (body: Record<string, unknown>) => {
    setError('')
    try {
      setR((await pedir<{ reunion: Reunion }>(`/api/auditorias/${r.id}`, { method: 'PATCH', body })).reunion)
    } catch (e) {
      setError(mensajeDe(e))
    }
  }

  const quitar = async () => {
    if (!window.confirm('¿Quitar esta auditoría? Se puede recuperar justo después desde esta misma pantalla.')) return
    try {
      await pedir(`/api/auditorias/${r.id}`, { method: 'DELETE' })
      setR({ ...r, estado: 'cancelada' })
    } catch (e) {
      setError(mensajeDe(e))
    }
  }

  const sitio = r.modalidad === 'videollamada' ? r.enlace : r.lugar

  return (
    <div className="w-full space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" size="icon" className="hidden shrink-0 rounded-xl md:inline-flex" aria-label="Volver" onClick={() => router.push('/leads/auditorias')}>
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <div className="min-w-0 flex-1 basis-52">
          <h1 className="truncate text-lg font-semibold text-gray-900">{r.titulo}</h1>
          <p className="truncate text-sm text-gray-500">{fechaHora(r.inicio)}</p>
        </div>
        <EstadoAuditoria r={r} />
        <select
          aria-label="Modalidad de la reunión"
          value={r.modalidad}
          onChange={(e) => void cambiar({ modalidad: e.target.value as Modalidad })}
          className="h-9 rounded-full bg-white px-3 text-sm text-gray-700 ring-1 ring-black/10"
        >
          <option value="videollamada">Videollamada</option>
          <option value="presencial">Presencial</option>
          {r.modalidad === 'sin_definir' && <option value="sin_definir">Sin definir</option>}
        </select>
        <TutorialSala />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="icon" className="h-9 w-9 rounded-xl" aria-label="Más opciones">
              <MoreHorizontal className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="rounded-xl">
            <DropdownMenuItem asChild>
              <Link href={`/leads/${r.lead_id}`}>
                <User className="mr-2 h-4 w-4" /> Ver la ficha del lead
              </Link>
            </DropdownMenuItem>
            {sitio && (
              <DropdownMenuItem asChild>
                <a href={/^https?:/.test(sitio) ? sitio : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(sitio)}`} target="_blank" rel="noopener noreferrer">
                  {r.modalidad === 'videollamada' ? <Video className="mr-2 h-4 w-4" /> : <MapPin className="mr-2 h-4 w-4" />}
                  {r.modalidad === 'videollamada' ? 'Abrir la videollamada' : 'Ver la dirección'}
                </a>
              </DropdownMenuItem>
            )}
            {r.estado !== 'cancelada' && (
              <DropdownMenuItem onSelect={() => void quitar()} className="text-red-700">
                <Trash2 className="mr-2 h-4 w-4" /> Quitar la auditoría
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {r.estado === 'cancelada' && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-gray-100 px-4 py-3 text-sm text-gray-700">
          Esta reunión está anulada o quitada: no se investiga ni se avisa.
          <Button size="sm" variant="outline" className="rounded-xl" onClick={() => void cambiar({ recuperar: true })}>
            Recuperar
          </Button>
        </div>
      )}

      <PreauditoriaPanel key={r.id} r={r} onCambio={setR} />
    </div>
  )
}
