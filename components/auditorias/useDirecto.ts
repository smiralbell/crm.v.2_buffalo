import { useCallback, useEffect, useRef, useState } from 'react'
import { mezclar } from '@/lib/auditoria/segmentos'
import type { Directo } from '@/lib/auditoria/types'
import { mensajeDe, pedir } from './pedir'

const VACIO: Directo = {
  estado: 'programada',
  segmentos: [],
  quitados: [],
  rev: 0,
  grabaciones: [],
  fireflies: { configurado: false, estado: 'apagado', detalle: null },
  soniox: false,
}

/** Lo que pasa en la reunión, puesto al día cada pocos segundos (más despacio si no hay nada en marcha). */
export function useDirecto(reunionId: string, vivo: boolean) {
  const [d, setD] = useState<Directo | null>(null)
  const [error, setError] = useState('')
  const rev = useRef(0)
  const pidiendo = useRef(false)

  const refrescar = useCallback(async () => {
    if (pidiendo.current) return
    pidiendo.current = true
    try {
      const x = await pedir<Directo>(`/api/auditorias/${reunionId}/directo?desde=${rev.current}`)
      rev.current = x.rev
      setD((a) => ({ ...x, segmentos: mezclar((a ?? VACIO).segmentos, x.segmentos, x.quitados) }))
      setError('')
    } catch (e) {
      setError(mensajeDe(e))
    } finally {
      pidiendo.current = false
    }
  }, [reunionId])

  useEffect(() => {
    void refrescar()
    const t = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refrescar()
    }, vivo ? 2500 : 12_000)
    const alVolver = () => document.visibilityState === 'visible' && void refrescar()
    document.addEventListener('visibilitychange', alVolver)
    return () => {
      window.clearInterval(t)
      document.removeEventListener('visibilitychange', alVolver)
    }
  }, [refrescar, vivo])

  return { d, error, refrescar }
}
