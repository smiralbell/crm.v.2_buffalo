import { runDueWatches } from '@/lib/retencion/watch-agent'
import { runDueFlujos } from '@/lib/retencion/flujos/scheduler'

declare global {
  // eslint-disable-next-line no-var
  var __buffaloRetencionWatch: boolean | undefined
}

export function startRetencionWatchScheduler(): void {
  if (globalThis.__buffaloRetencionWatch) return
  if (process.env.RETENCION_WATCH === '0') return
  globalThis.__buffaloRetencionWatch = true

  const tick = () => {
    void runDueWatches().catch((e) => {
      console.warn('[retencion-watch]', e instanceof Error ? e.message : e)
    })
    void runDueFlujos().catch((e) => {
      console.warn('[retencion-flujos]', e instanceof Error ? e.message : e)
    })
    // Vigilancia del cliente: revisión de cada día, informe semanal y parte de la mañana.
    void import('@/lib/retencion/vigilancia/delivery')
      .then((m) => m.runDueVigilancia())
      .catch((e) => {
        console.warn('[retencion-vigilancia]', e instanceof Error ? e.message : e)
      })
    // Calidad: tickets y repositorio del flujo de cambios.
    void import('@/lib/retencion/qa/flow1')
      .then((m) => m.runDueQa())
      .catch((e) => {
        console.warn('[retencion-qa]', e instanceof Error ? e.message : e)
      })
  }

  setTimeout(tick, 8_000)
  setInterval(tick, 60_000)
}
