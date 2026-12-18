
declare global {
  // eslint-disable-next-line no-var
  var __buffaloRetencionWatch: boolean | undefined
}

export function startRetencionWatchScheduler(): void {
  if (process.env.CRM_BACKGROUND_JOBS === '0') return
  if (globalThis.__buffaloRetencionWatch) return
  if (process.env.RETENCION_WATCH === '0') return
  globalThis.__buffaloRetencionWatch = true

  const tick = () => {
    // Solo queda Vigilancia: el informe del sistema, los flujos propios, las pruebas de cambios,
    // conversaciones reales y mejoras ya no se ejecutan (se quitaron de Sistema).
    // Vigilancia del cliente: revisión de cada día, informe semanal y parte de la mañana.
    void import('@/lib/retencion/vigilancia/delivery')
      .then((m) => m.runDueVigilancia())
      .catch((e) => {
        console.warn('[retencion-vigilancia]', e instanceof Error ? e.message : e)
      })

    // Normas: una vez al día mira si hay cambios nuevos apuntados en el repositorio y los pasa por el filtro.
    void import('@/lib/retencion/vigilancia/cambios-sync')
      .then((m) => m.runDueCambios())
      .catch((e) => {
        console.warn('[retencion-cambios]', e instanceof Error ? e.message : e)
      })

    // Cerebro de cada proyecto: una vez al día mira si hay cambios y lee solo lo nuevo.
    void import('@/lib/retencion/qa/auto')
      .then((m) => m.runDueSpiders())
      .catch((e) => {
        console.warn('[retencion-cerebro]', e instanceof Error ? e.message : e)
      })
  }

  setTimeout(tick, 8_000)
  setInterval(tick, 60_000)
}
