import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { CalendarClock, MapPin, Plus, Search, Video } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { MODALIDAD_LABEL, type Reunion } from '@/lib/auditoria/types'
import { finPrevisto } from '@/lib/auditoria/reuniones'
import { EstadoAuditoria } from './EstadoAuditoria'
import NuevaAuditoriaDialog from './NuevaAuditoriaDialog'
import { fechaHora, mensajeDe, pedir } from './pedir'
import { TutorialLista } from './tutoriales'

type Ver = 'proximas' | 'pasadas' | 'todas'

const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

export default function ListaAuditorias() {
  const [reuniones, setReuniones] = useState<Reunion[] | null>(null)
  const [error, setError] = useState('')
  const [busca, setBusca] = useState('')
  const [ver, setVer] = useState<Ver>('proximas')
  const [modalidad, setModalidad] = useState('')
  const [nueva, setNueva] = useState(false)

  useEffect(() => {
    let vivo = true
    const cargar = () =>
      pedir<{ reuniones: Reunion[] }>('/api/auditorias')
        .then((d) => {
          if (!vivo) return
          setReuniones(d.reuniones)
          setError('')
        })
        .catch((e) => vivo && setError(mensajeDe(e)))
    void cargar()
    const t = window.setInterval(() => void cargar(), 30_000)
    return () => {
      vivo = false
      window.clearInterval(t)
    }
  }, [])

  const filas = useMemo(() => {
    const q = sinTildes(busca.trim())
    const ahora = Date.now()
    const out = (reuniones || []).filter((r) => {
      const pasada = r.estado === 'terminada' || (r.estado !== 'en_curso' && finPrevisto(new Date(r.inicio), r.fin ? new Date(r.fin) : null).getTime() < ahora)
      if (ver !== 'todas' && pasada !== (ver === 'pasadas')) return false
      if (modalidad && r.modalidad !== modalidad) return false
      return !q || sinTildes(`${r.nombre} ${r.empresa || ''} ${r.titulo}`).includes(q)
    })
    return ver === 'proximas' ? out.reverse() : out
  }, [reuniones, busca, ver, modalidad])

  const campo = 'h-9 min-w-0 rounded-full bg-white px-3 text-sm text-gray-700 ring-1 ring-black/10'

  return (
    <div className="w-full space-y-4">
      <div className="flex items-center gap-2">
        <div className="relative min-w-0 flex-1 sm:max-w-xs">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <Input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar" aria-label="Buscar auditorías" className="h-9 rounded-full pl-9" />
        </div>
        <select aria-label="Cuándo" value={ver} onChange={(e) => setVer(e.target.value as Ver)} className={campo}>
          <option value="proximas">Próximas</option>
          <option value="pasadas">Pasadas</option>
          <option value="todas">Todas</option>
        </select>
        <select aria-label="Modalidad" value={modalidad} onChange={(e) => setModalidad(e.target.value)} className={`${campo} hidden sm:block`}>
          <option value="">Cualquier tipo</option>
          <option value="videollamada">Videollamada</option>
          <option value="presencial">Presencial</option>
        </select>
        <div className="hidden flex-1 sm:block" />
        <TutorialLista />
        <Button size="sm" className="shrink-0 rounded-xl" onClick={() => setNueva(true)}>
          <Plus className="h-4 w-4 sm:mr-1.5" />
          <span className="sr-only sm:not-sr-only">Nueva</span>
        </Button>
      </div>

      {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {!reuniones && !error && <div className="h-40 animate-pulse rounded-2xl bg-white ring-1 ring-black/5" />}
      {reuniones && !filas.length && (
        <div className="rounded-2xl bg-white px-6 py-14 text-center ring-1 ring-black/5">
          <CalendarClock className="mx-auto h-6 w-6 text-gray-400" />
          <p className="mt-3 text-sm font-medium text-gray-900">{busca || modalidad ? 'Nada con esos filtros' : ver === 'pasadas' ? 'Todavía no hay reuniones pasadas' : 'No hay reuniones a la vista'}</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-gray-500">
            Las reuniones con leads aparecen solas desde Google Calendar, Cal.com y cold calling. También puedes crear una con «Nueva».
          </p>
        </div>
      )}
      {filas.length > 0 && (
        <ul className="divide-y divide-black/5 overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-black/5">
          {filas.map((r) => (
            <li key={r.id}>
              <Link href={`/leads/auditorias/${r.id}`} className="flex items-center gap-3 px-4 py-3.5 transition hover:bg-gray-50 sm:px-5">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700" title={MODALIDAD_LABEL[r.modalidad]}>
                  {r.modalidad === 'presencial' ? <MapPin className="h-4 w-4" /> : <Video className="h-4 w-4" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-gray-900">{r.empresa && r.empresa !== r.nombre ? `${r.nombre} · ${r.empresa}` : r.nombre}</span>
                  <span className="block truncate text-xs text-gray-500">
                    <span className="sm:hidden">{fechaHora(r.inicio)} · </span>
                    {r.titulo}
                  </span>
                </span>
                <span className="hidden shrink-0 text-sm tabular-nums text-gray-600 sm:block">{fechaHora(r.inicio)}</span>
                <EstadoAuditoria r={r} />
              </Link>
            </li>
          ))}
        </ul>
      )}
      <NuevaAuditoriaDialog open={nueva} onOpenChange={setNueva} />
    </div>
  )
}
