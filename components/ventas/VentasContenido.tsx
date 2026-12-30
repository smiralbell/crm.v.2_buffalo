import dynamic from 'next/dynamic'
import { cn } from '@/lib/utils'
import type { DateRange } from '@/lib/marketing/date-range'
import MarketingPlanCalendar from '@/components/marketing/MarketingPlanCalendar'

const BlogWorkspace = dynamic(() => import('@/components/blog/BlogWorkspace'), {
  ssr: false,
  loading: () => (
    <div className="flex justify-center py-24">
      <div className="h-6 w-6 animate-spin rounded-full border-2 border-gray-300 border-t-gray-700" />
    </div>
  ),
})

export type ContenidoVista = 'plan' | 'blog'

/** Contenido = la Planificación de siempre + el Blog de siempre, juntos. */
export default function VentasContenido({ range, vista, onVista, reloadToken = 0, demo = false }: { range: DateRange; vista: ContenidoVista; onVista: (v: ContenidoVista) => void; reloadToken?: number; demo?: boolean }) {
  return (
    <div className="space-y-5">
      <div className="inline-flex rounded-full border border-gray-200 bg-white p-0.5">
        {(
          [
            ['plan', 'Planificación'],
            ['blog', 'Blog'],
          ] as const
        ).map(([id, l]) => (
          <button key={id} type="button" onClick={() => onVista(id)} className={cn('rounded-full px-4 py-1.5 text-sm font-medium', vista === id ? 'bg-gray-900 text-white' : 'text-gray-600 hover:text-gray-900')}>
            {l}
          </button>
        ))}
      </div>
      {demo ? (
        <div className="rounded-2xl border border-dashed border-gray-300 bg-white p-6 text-sm text-gray-500">
          <b className="text-gray-700">{vista === 'plan' ? 'Aquí va el calendario de Planificación de siempre' : 'Aquí va el Blog de siempre'}</b>
          {vista === 'plan'
            ? ', el mismo que hoy está en Marketing → Planificación, sin cambios.'
            : ': artículos, temas, calendario, crear y editar, igual que hoy.'}{' '}
          En la demo no se enseña porque no hay base de datos.
        </div>
      ) : vista === 'plan' ? (
        <MarketingPlanCalendar key={`plan-${reloadToken}`} range={range} />
      ) : (
        <BlogWorkspace />
      )}
    </div>
  )
}
