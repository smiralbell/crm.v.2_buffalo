import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '@/components/AuthContext'
import BrainPanel, { type BrainData, type BrainSheet } from './BrainPanel'
import NormasPanel, { type NormasSheetId } from './NormasPanel'
import GuidedTour from './GuidedTour'
import { readJson } from './http'
import VigilanciaPanel from './VigilanciaPanel'
import type { TourStep } from '@/lib/retencion/qa/types'

/** Vigilancia es la pantalla de siempre; Cerebro y Normas son los dos flujos de configuración que la alimentan. */
export type QaView = 'vigilancia' | 'cerebro' | 'normas'

export const QA_VIEWS: QaView[] = ['vigilancia', 'cerebro', 'normas']

export function isQaView(v: unknown): v is QaView {
  return (QA_VIEWS as unknown[]).includes(v)
}

/**
 * Calidad dentro de la pestaña Sistema: la vigilancia, el cerebro (con sus normas) y el tutorial.
 * Con `view` null solo se monta el tutorial (ventanas flotantes) sobre el flujo que se esté viendo.
 */
export default function QaWorkspace({
  proyectoId,
  proyectoName,
  view,
  onView,
  onGoMcp,
}: {
  proyectoId: string
  proyectoName: string
  view: QaView | null
  onView: (v: QaView) => void
  onGoMcp?: () => void
}) {
  const { user } = useAuth()
  const isAdmin = user?.role === 'admin'
  const [data, setData] = useState<BrainData | null>(null)
  const [err, setErr] = useState('')
  const [brainSheet, setBrainSheet] = useState<BrainSheet>(null)
  const [normasSheet, setNormasSheet] = useState<NormasSheetId>(null)
  const [tourForced, setTourForced] = useState(false)
  const [tourOverride, setTourOverride] = useState<TourStep | null>(null)

  const api = `/api/retencion/proyectos/${proyectoId}/cerebro`

  const load = useCallback(async () => {
    try {
      const res = await fetch(api)
      const d = await readJson<any>(res)
      if (!res.ok) throw new Error(d.error || 'Error al cargar')
      setData(d as BrainData)
      setErr('')
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Error')
    }
  }, [api])

  useEffect(() => {
    void load()
  }, [load])

  // Mientras la araña trabaja, se pregunta el progreso cada segundo y poco.
  const running = data?.brain.status === 'running'
  useEffect(() => {
    if (!running) return
    const t = setInterval(() => void load(), 1200)
    return () => clearInterval(t)
  }, [running, load])

  const setTourStep = async (step: TourStep) => {
    setTourOverride(step)
    const res = await fetch(api, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tour_step: step }) })
    if (res.ok) setData((await readJson<any>(res)) as BrainData)
    setTourOverride(null)
  }

  const start = async (completo = false) => {
    const res = await fetch(api, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'start', completo }) })
    const d = await readJson<any>(res)
    if (!res.ok) throw new Error(d.error || 'No se pudo lanzar')
    setData(d as BrainData)
  }

  const stop = async () => {
    const res = await fetch(api, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'stop' }) })
    if (res.ok) setData((await readJson<any>(res)) as BrainData)
  }

  const tourStep: TourStep = tourOverride || (tourForced && data?.brain.tour_step === 'hecho' ? 'bienvenida' : data?.brain.tour_step || 'hecho')

  return (
    <>
      {view === 'vigilancia' && (
        <div className="h-full">
          <VigilanciaPanel
            proyectoId={proyectoId}
            isAdmin={isAdmin}
            brainReady={Boolean(data?.brain.brain)}
            onGoCerebro={() => onView('cerebro')}
            onGoMcp={onGoMcp}
            onGoNormas={() => {
              // Se ve el flujo de normas entero (las dos entradas, el filtro y las salidas)
              setNormasSheet(null)
              onView('normas')
            }}
            onConfigurar={() => onView('cerebro')}
            onTutorial={() => {
              setTourForced(true)
              void setTourStep('bienvenida')
            }}
          />
        </div>
      )}
      {view === 'cerebro' && (
        <div className="h-full">
          {err && !data && <p className="mb-2 text-sm text-red-700">{err}</p>}
          <BrainPanel
            proyectoId={proyectoId}
            data={data}
            isAdmin={isAdmin}
            sheet={brainSheet}
            onSheet={setBrainSheet}
            onStart={start}
            onStop={stop}
            onSaved={setData}
            onGoMcp={onGoMcp || (() => undefined)}
            onGoNormas={() => {
              setNormasSheet('normas')
              onView('normas')
            }}
            onTutorial={() => {
              setTourForced(true)
              void setTourStep('bienvenida')
            }}
          />
        </div>
      )}

      {view === 'normas' && (
        <div className="h-full">
          <NormasPanel proyectoId={proyectoId} isAdmin={isAdmin} sheet={normasSheet} onSheet={setNormasSheet} />
        </div>
      )}

      {data && (
        <GuidedTour
          projectName={proyectoName}
          step={tourStep}
          brain={data.brain}
          isAdmin={isAdmin}
          forced={tourForced}
          onStep={(st) => {
            // Los pasos del tutorial señalan nodos del Cerebro: se abre su pantalla
            if (st !== 'bienvenida' && st !== 'hecho') onView('cerebro')
            void setTourStep(st)
          }}
          onStart={start}
          onStop={stop}
          onOpenSheet={(sh) => {
            if (sh === 'normas') {
              setNormasSheet('normas')
              onView('normas')
              return
            }
            onView('cerebro')
            setBrainSheet(sh)
          }}
          onClose={() => setTourForced(false)}
        />
      )}
    </>
  )
}
