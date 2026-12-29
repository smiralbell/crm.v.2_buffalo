import { useCallback, useEffect, useRef, useState } from 'react'
import { AccionSchema, aplicarAccion, fichaVacia, type Accion, type Ficha } from '@/lib/auditoria/ficha'
import { mezclar } from '@/lib/auditoria/segmentos'
import type { Directo } from '@/lib/auditoria/types'
import { mensajeDe, pedir } from './pedir'

export type DirectoConFicha = Directo & { ficha: Ficha }
type Guardada = { ficha: Ficha; version: number }

/** Lo que pasa en la reunión, puesto al día cada pocos segundos (más despacio si no hay nada en marcha). */
export function useDirecto(reunionId: string, vivo: boolean) {
  const [d, setD] = useState<DirectoConFicha | null>(null)
  const [error, setError] = useState('')
  const rev = useRef(0)
  const version = useRef(-1)
  const pidiendo = useRef(false)
  /** Cambios a mano sin confirmar: mientras tanto no se acepta la ficha del servidor, que aún no los tiene */
  const enviando = useRef(0)

  const refrescar = useCallback(async () => {
    if (pidiendo.current) return
    pidiendo.current = true
    try {
      const x = await pedir<Directo>(`/api/auditorias/${reunionId}/directo?desde=${rev.current}&ficha=${version.current}`)
      rev.current = x.rev
      const nueva = enviando.current || x.ficha_version < version.current ? undefined : x.ficha
      if (nueva) version.current = x.ficha_version
      setD((a) => ({ ...x, segmentos: mezclar(a?.segmentos ?? [], x.segmentos, x.quitados), ficha: nueva ?? a?.ficha ?? fichaVacia() }))
      setError('')
    } catch (e) {
      setError(mensajeDe(e))
    } finally {
      pidiendo.current = false
    }
  }, [reunionId])

  useEffect(() => {
    void refrescar()
    const t = window.setInterval(
      () => {
        if (document.visibilityState === 'visible') void refrescar()
      },
      vivo ? 2500 : 12_000
    )
    const alVolver = () => document.visibilityState === 'visible' && void refrescar()
    document.addEventListener('visibilitychange', alVolver)
    return () => {
      window.clearInterval(t)
      document.removeEventListener('visibilitychange', alVolver)
    }
  }, [refrescar, vivo])

  const recibirFicha = useCallback((g: Guardada) => {
    if (g.version < version.current) return
    version.current = g.version
    setD((a) => a && { ...a, ficha: g.ficha })
  }, [])

  /** Corregir a mano: se ve al momento y se guarda detrás. */
  const accion = useCallback(
    async (a: Accion) => {
      const p = AccionSchema.safeParse(a)
      if (!p.success) return
      setD((x) => x && { ...x, ficha: aplicarAccion(x.ficha, p.data) })
      enviando.current += 1
      try {
        const g = await pedir<Guardada>(`/api/auditorias/${reunionId}/ficha`, { method: 'PATCH', body: a })
        setError('')
        if (enviando.current === 1) recibirFicha(g)
      } catch (e) {
        setError(mensajeDe(e))
        // No se ha guardado: se vuelve a lo que tiene el servidor
        version.current = -1
      } finally {
        enviando.current -= 1
      }
    },
    [reunionId, recibirFicha]
  )

  const masPreguntas = useCallback(async () => {
    try {
      recibirFicha(await pedir<Guardada>(`/api/auditorias/${reunionId}/ficha`, { method: 'POST' }))
      setError('')
    } catch (e) {
      setError(mensajeDe(e))
    }
  }, [reunionId, recibirFicha])

  return { d, error, refrescar, accion, masPreguntas }
}
