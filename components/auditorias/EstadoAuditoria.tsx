import { cn } from '@/lib/utils'
import { CLASIFICACION } from '@/lib/auditoria/cierre'
import type { Reunion } from '@/lib/auditoria/types'

const CORTO = { presupuestar: 'Para presupuestar', cliente: 'Falta información', tecnica: 'Falta comprobar', reformular: 'Reformular' } as const

/** En qué punto está, con punto de color: verde listo, ámbar en marcha, gris sin hacer. */
export function estadoVisible(r: Reunion, ahora = Date.now()): { texto: string; punto: string } {
  if (r.estado === 'cancelada') return { texto: 'Cancelada', punto: 'bg-gray-300' }
  if (r.estado === 'en_curso') return { texto: 'En directo', punto: 'bg-red-500 motion-safe:animate-pulse' }
  if (r.estado === 'terminada') return r.clasificacion ? { texto: CORTO[r.clasificacion], punto: CLASIFICACION[r.clasificacion].punto } : { texto: 'Terminada', punto: 'bg-gray-400' }
  if (r.preauditoria_estado === 'lista') return { texto: 'Preparada', punto: 'bg-emerald-500' }
  if (r.preauditoria_estado === 'pendiente' || r.preauditoria_estado === 'investigando') {
    return Date.parse(r.inicio) > ahora || r.preauditoria_estado === 'investigando'
      ? { texto: 'Investigando', punto: 'bg-amber-500 motion-safe:animate-pulse' }
      : { texto: 'Programada', punto: 'bg-gray-400' }
  }
  if (r.preauditoria_estado === 'error') return { texto: 'Por revisar', punto: 'bg-amber-500' }
  return { texto: 'Programada', punto: 'bg-gray-400' }
}

export function EstadoAuditoria({ r }: { r: Reunion }) {
  const e = estadoVisible(r)
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-gray-50 px-2.5 py-1 text-xs font-medium text-gray-700">
      <span className={cn('h-1.5 w-1.5 rounded-full', e.punto)} />
      {e.texto}
    </span>
  )
}
