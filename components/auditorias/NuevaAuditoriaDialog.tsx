import { useEffect, useState } from 'react'
import { useRouter } from 'next/router'
import { Loader2, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'
import type { Modalidad, Reunion } from '@/lib/auditoria/types'
import { mensajeDe, pedir } from './pedir'

type Opcion = { id: number; nombre: string; detalle: string }

function ahoraLocal(): string {
  const d = new Date()
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset())
  return d.toISOString().slice(0, 16)
}

/** Crear una auditoría a mano: para reuniones que no están en el calendario o empezar ahora mismo. */
export default function NuevaAuditoriaDialog({
  open,
  onOpenChange,
  lead,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  /** Desde la ficha del lead ya se sabe quién es */
  lead?: { id: number; nombre: string }
}) {
  const router = useRouter()
  const [elegido, setElegido] = useState<Opcion | null>(null)
  const [busca, setBusca] = useState('')
  const [opciones, setOpciones] = useState<Opcion[] | null>(null)
  const [modalidad, setModalidad] = useState<Modalidad>('videollamada')
  const [inicio, setInicio] = useState('')
  const [sitio, setSitio] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) return
    setElegido(lead ? { id: lead.id, nombre: lead.nombre, detalle: '' } : null)
    setBusca('')
    setModalidad('videollamada')
    setInicio(ahoraLocal())
    setSitio('')
    setError('')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, lead?.id])

  useEffect(() => {
    if (!open || elegido) return
    const ctrl = new AbortController()
    const t = window.setTimeout(() => {
      pedir<{ leads?: { id: number; contact?: { nombre: string | null; empresa: string | null; email: string | null } | null }[] }>(
        `/api/leads?pageSize=8&search=${encodeURIComponent(busca.trim())}`,
        { signal: ctrl.signal }
      )
        .then((d) =>
          setOpciones(
            (d.leads || []).map((l) => ({
              id: l.id,
              nombre: l.contact?.nombre || l.contact?.empresa || l.contact?.email || `Lead ${l.id}`,
              detalle: l.contact?.empresa || l.contact?.email || '',
            }))
          )
        )
        .catch(() => undefined)
    }, 220)
    return () => {
      window.clearTimeout(t)
      ctrl.abort()
    }
  }, [open, busca, elegido])

  const crear = async () => {
    if (!elegido) return setError('Elige con quién es la reunión')
    if (!inicio) return setError('Pon el día y la hora')
    setGuardando(true)
    setError('')
    try {
      const s = sitio.trim()
      const { reunion } = await pedir<{ reunion: Reunion }>('/api/auditorias', {
        body: {
          lead_id: elegido.id,
          modalidad,
          inicio: new Date(inicio).toISOString(),
          enlace: modalidad === 'videollamada' && s ? s : null,
          lugar: modalidad === 'presencial' && s ? s : null,
        },
      })
      await router.push(`/leads/auditorias/${reunion.id}`)
      onOpenChange(false)
    } catch (e) {
      setError(mensajeDe(e))
    } finally {
      setGuardando(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="rounded-2xl">
        <DialogHeader>
          <DialogTitle>Nueva auditoría</DialogTitle>
          <DialogDescription>Para una reunión que no está en el calendario o para empezar ahora mismo.</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="aud-lead">Con quién</Label>
            {elegido ? (
              <div className="flex items-center justify-between gap-2 rounded-xl bg-gray-50 px-3 py-2.5 text-sm">
                <span className="min-w-0 truncate font-medium text-gray-900">{elegido.nombre}</span>
                {!lead && (
                  <button type="button" className="shrink-0 text-xs font-medium text-gray-500 hover:text-gray-900" onClick={() => setElegido(null)}>
                    Cambiar
                  </button>
                )}
              </div>
            ) : (
              <>
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                  <Input id="aud-lead" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Busca un lead por nombre o correo" className="rounded-xl pl-9" />
                </div>
                <div className="max-h-44 overflow-y-auto rounded-xl ring-1 ring-black/5">
                  {(opciones ?? []).map((o) => (
                    <button key={o.id} type="button" onClick={() => setElegido(o)} className="block w-full px-3 py-2 text-left text-sm hover:bg-gray-50">
                      <span className="block truncate font-medium text-gray-900">{o.nombre}</span>
                      {o.detalle && <span className="block truncate text-xs text-gray-500">{o.detalle}</span>}
                    </button>
                  ))}
                  {!opciones?.length && <p className="px-3 py-3 text-sm text-gray-500">{opciones ? 'No hay leads con ese nombre.' : 'Cargando…'}</p>}
                </div>
              </>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2">
            {(['videollamada', 'presencial'] as const).map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={modalidad === m}
                onClick={() => {
                  setModalidad(m)
                  setSitio('')
                }}
                className={cn(
                  'rounded-xl px-3 py-2.5 text-sm font-medium ring-1 transition',
                  modalidad === m ? 'bg-emerald-50 text-emerald-800 ring-emerald-300' : 'text-gray-600 ring-black/10 hover:bg-gray-50'
                )}
              >
                {m === 'videollamada' ? 'Videollamada' : 'Presencial'}
              </button>
            ))}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="aud-inicio">Día y hora</Label>
            <Input id="aud-inicio" type="datetime-local" value={inicio} onChange={(e) => setInicio(e.target.value)} className="rounded-xl" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="aud-sitio">{modalidad === 'videollamada' ? 'Enlace de la videollamada (opcional)' : 'Dirección (opcional)'}</Label>
            <Input
              id="aud-sitio"
              value={sitio}
              onChange={(e) => setSitio(e.target.value)}
              placeholder={modalidad === 'videollamada' ? 'https://meet.google.com/…' : 'Calle, número y ciudad'}
              className="rounded-xl"
            />
          </div>
          {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        </div>

        <DialogFooter>
          <Button className="rounded-xl" onClick={() => void crear()} disabled={guardando}>
            {guardando && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Crear auditoría
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
