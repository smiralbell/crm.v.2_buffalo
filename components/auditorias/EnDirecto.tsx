import { useEffect, useMemo } from 'react'
import type { Reunion } from '@/lib/auditoria/types'
import BarraGrabacion from './BarraGrabacion'
import Grabaciones from './Grabaciones'
import Transcripcion from './Transcripcion'
import { grabador } from './grabar/grabador'
import { useGrabador } from './grabar/useGrabador'
import { useDirecto } from './useDirecto'

/** Durante la reunión: grabar y ver lo que se dice. */
export default function EnDirecto({ r, onEstado }: { r: Reunion; onEstado: () => void }) {
  const g = useGrabador()
  const aqui = g.reunionId === r.id
  const { d, error, refrescar } = useDirecto(r.id, r.estado === 'en_curso' || (aqui && g.fase !== 'parado'))

  // Empezar o terminar cambia el estado de la reunión: se avisa a la sala
  const estado = d?.estado
  useEffect(() => {
    if (estado && estado !== r.estado) onEstado()
  }, [estado, r.estado, onEstado])

  const claves = useMemo(() => new Set((d?.segmentos ?? []).map((s) => `${s.en}|${s.texto}`)), [d?.segmentos])
  useEffect(() => {
    if (aqui) grabador.limpiarRecientes(claves)
  }, [aqui, claves, g.recientes])
  const vivas = useMemo(() => (aqui ? [...g.recientes.filter((s) => !claves.has(`${s.en}|${s.texto}`)), ...(g.parcial ? [g.parcial] : [])] : []), [aqui, g.recientes, g.parcial, claves])

  if (!d) return <p className="py-10 text-center text-sm text-gray-500">{error || 'Cargando…'}</p>
  return (
    <div className="space-y-4">
      <BarraGrabacion r={r} d={d} onCambio={() => void refrescar()} />
      {error && <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800">{error}</p>}
      <Transcripcion
        reunionId={r.id}
        segmentos={d.segmentos}
        vivas={vivas}
        vacio={r.estado === 'terminada' ? 'De esta reunión no hay transcripción.' : 'Aquí irá saliendo lo que se diga, con quién lo dice.'}
        onCorregido={() => void refrescar()}
      />
      <Grabaciones reunionId={r.id} grabaciones={d.grabaciones} soniox={d.soniox} onCambio={() => void refrescar()} />
    </div>
  )
}
