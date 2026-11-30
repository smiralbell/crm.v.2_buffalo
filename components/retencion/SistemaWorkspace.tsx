import { useState } from 'react'
import { Brain, FlaskConical, Lightbulb, MessagesSquare, ShieldCheck } from 'lucide-react'
import QaWorkspace, { type QaView } from '@/components/retencion/qa/QaWorkspace'

/**
 * Pestaña Sistema: la vigilancia del cliente y los flujos de calidad (cerebro, pruebas de
 * cambios, conversaciones reales y mejoras). El «Informe del sistema» y los flujos propios
 * antiguos ya no se muestran ni se ejecutan (sus datos siguen guardados).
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

  const tabs: { id: QaView; label: string; icon: typeof Brain; tour?: string }[] = [
    { id: 'vigilancia', label: 'Vigilancia', icon: ShieldCheck },
    { id: 'cerebro', label: 'Cerebro', icon: Brain, tour: 'flujo-cerebro' },
    { id: 'cambios', label: 'Pruebas de cambios', icon: FlaskConical },
    { id: 'real', label: 'Conversaciones reales', icon: MessagesSquare },
    { id: 'mejoras', label: 'Mejoras', icon: Lightbulb },
  ]

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className="flex shrink-0 items-center gap-2 overflow-x-auto pb-1">
        {tabs.map((t) => {
          const Icon = t.icon
          return (
            <button key={t.id} type="button" className={pill(active === t.id)} onClick={() => setActive(t.id)} data-tour={t.tour}>
              <Icon className="h-3.5 w-3.5" /> {t.label}
            </button>
          )
        })}
      </div>

      <div className="relative min-h-0 flex-1">
        <QaWorkspace proyectoId={proyectoId} proyectoName={proyectoName} view={active} onView={setActive} onGoMcp={onGoMcp} />
      </div>
    </div>
  )
}
