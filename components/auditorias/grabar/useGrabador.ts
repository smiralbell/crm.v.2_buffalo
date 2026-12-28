import { useEffect, useState, useSyncExternalStore } from 'react'
import { grabador } from './grabador'
import { alCambiarSalida, reanudarSalida, type Pendientes } from './salida'

export const useGrabador = () => useSyncExternalStore(grabador.suscribir, grabador.leer, grabador.servidor)

export function useSalida(): Pendientes {
  const [p, setP] = useState<Pendientes>({ cuantos: 0, fallo: null })
  useEffect(() => {
    const quitar = alCambiarSalida(setP)
    void reanudarSalida()
    return quitar
  }, [])
  return p
}

export function reloj(ms: number): string {
  const s = Math.floor(ms / 1000)
  const h = Math.floor(s / 3600)
  const dos = (n: number) => String(n).padStart(2, '0')
  return h ? `${h}:${dos(Math.floor(s / 60) % 60)}:${dos(s % 60)}` : `${dos(Math.floor(s / 60))}:${dos(s % 60)}`
}
