import { useState } from 'react'
import { ArrowLeft, Brain, ListChecks } from 'lucide-react'
import QaWorkspace, { type QaView } from '@/components/retencion/qa/QaWorkspace'

/**
 * Pestaña Sistema. Lo primero que se ve es Vigilancia (cada día lee las conversaciones nuevas contra las
 * normas y propone la mejora de cada fallo). El botón «Configurar» abre los dos flujos de los que depende,
 * cada uno por separado y con sus propios botones: Cerebro (cómo funciona el sistema) y Normas (lo que tiene
 * que cumplir). Los flujos antiguos (informe del sistema, flujos propios, pruebas de cambios, conversaciones
 * reales y mejoras) ya no se muestran ni se ejecutan; sus datos siguen guardados.
 */
export default function SistemaWorkspace({
  proyectoId,
  proyectoName,
  onGoMcp,
}: {
  proyectoId: string
  proyectoName: string
  onGoMcp?: () => void
}) {
  // La vigilancia del cliente es lo primero que se ve
  const [active, setActive] = useState<QaView>('vigilancia')

  const pill = (isActive: boolean) =>
    `inline-flex shrink-0 items-center gap-2 rounded-full border-2 px-3.5 h-9 text-xs font-medium transition-colors ${
      isActive
        ? 'border-gray-900 bg-gray-900 text-white'
        : 'border-white bg-white text-gray-700 shadow-sm hover:border-gray-200'
    }`

  const flujos: { id: QaView; label: string; icon: typeof Brain; tour?: string }[] = [
    { id: 'cerebro', label: 'Cerebro', icon: Brain, tour: 'flujo-cerebro' },
    { id: 'normas', label: 'Normas', icon: ListChecks, tour: 'flujo-normas' },
  ]

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      {/* Solo al configurar: volver a Vigilancia y cambiar entre los dos flujos. En Vigilancia no hay nada encima del mapa. */}
      {active !== 'vigilancia' && (
        <div className="flex shrink-0 items-center gap-2 overflow-x-auto pb-1">
          <button type="button" className={pill(false)} onClick={() => setActive('vigilancia')}>
            <ArrowLeft className="h-3.5 w-3.5" /> Vigilancia
          </button>
          <span className="h-5 w-px shrink-0 bg-gray-200" aria-hidden />
          {flujos.map((t) => {
            const Icon = t.icon
            return (
              <button key={t.id} type="button" className={pill(active === t.id)} onClick={() => setActive(t.id)} data-tour={t.tour}>
                <Icon className="h-3.5 w-3.5" /> {t.label}
              </button>
            )
          })}
        </div>
      )}

      <div className="relative min-h-0 flex-1">
        <QaWorkspace proyectoId={proyectoId} proyectoName={proyectoName} view={active} onView={setActive} onGoMcp={onGoMcp} />
      </div>
    </div>
  )
}
