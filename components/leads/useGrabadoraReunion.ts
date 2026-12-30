import { useCallback, useEffect, useRef, useState } from 'react'

/** Cada 5 minutos se cierra un trozo y se manda a transcribir: sin límite de duración y sin jugárselo todo al final. */
const SEGUNDOS_POR_TROZO = 300

export type TrozoAudio = { grabacion: string; inicio: string; n: number; segundos: number; ultimo: boolean; blob: Blob }

/** Graba con el micrófono y se puede pausar, reanudar y finalizar. */
export function useGrabadoraReunion(onTrozo: (t: TrozoAudio) => void) {
  const [estado, setEstado] = useState<'parada' | 'grabando' | 'pausada'>('parada')
  const [segundos, setSegundos] = useState(0)
  const [error, setError] = useState('')
  const avisar = useRef(onTrozo)
  avisar.current = onTrozo
  const rec = useRef<MediaRecorder | null>(null)
  const stream = useRef<MediaStream | null>(null)
  const despierta = useRef<WakeLockSentinel | null>(null)
  const actual = useRef({ grabacion: '', inicio: '', n: 0, total: 0, delTrozo: 0, ultimo: false })

  const abrirTrozo = useCallback(() => {
    if (!stream.current) return
    const mime = ['audio/webm;codecs=opus', 'audio/mp4'].find((m) => MediaRecorder.isTypeSupported(m))
    const r = new MediaRecorder(stream.current, { ...(mime ? { mimeType: mime } : {}), audioBitsPerSecond: 32000 })
    const partes: Blob[] = []
    const a = actual.current
    a.n += 1
    a.delTrozo = 0
    const n = a.n
    r.ondataavailable = (e) => e.data.size && partes.push(e.data)
    r.onstop = () => {
      avisar.current({ grabacion: a.grabacion, inicio: a.inicio, n, segundos: a.delTrozo, ultimo: a.ultimo, blob: new Blob(partes, { type: r.mimeType || 'audio/webm' }) })
      if (!a.ultimo) return abrirTrozo()
      stream.current?.getTracks().forEach((t) => t.stop())
      stream.current = null
      rec.current = null
      void despierta.current?.release().catch(() => undefined)
      despierta.current = null
      setEstado('parada')
    }
    r.start(1000)
    rec.current = r
  }, [])

  const finalizar = useCallback(() => {
    const r = rec.current
    if (!r || r.state === 'inactive') return
    actual.current.ultimo = true
    r.stop()
  }, [])

  const empezar = useCallback(async () => {
    setError('')
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ audio: true })
    } catch {
      return setError('No se puede usar el micrófono. Revisa el permiso del navegador.')
    }
    // Si se desconecta el micrófono, lo grabado hasta ahí se guarda
    stream.current.getAudioTracks()[0]?.addEventListener('ended', finalizar)
    actual.current = { grabacion: crypto.randomUUID(), inicio: new Date().toISOString(), n: 0, total: 0, delTrozo: 0, ultimo: false }
    setSegundos(0)
    abrirTrozo()
    setEstado('grabando')
    // En el móvil, con la pantalla apagada se deja de grabar
    despierta.current = (await navigator.wakeLock?.request('screen').catch(() => null)) ?? null
  }, [abrirTrozo, finalizar])

  const pausar = useCallback(() => {
    if (rec.current?.state !== 'recording') return
    rec.current.pause()
    setEstado('pausada')
  }, [])

  const reanudar = useCallback(() => {
    if (rec.current?.state !== 'paused') return
    rec.current.resume()
    setEstado('grabando')
  }, [])

  useEffect(() => {
    if (estado !== 'grabando') return
    let antes = Date.now()
    const t = window.setInterval(() => {
      const ahora = Date.now()
      const a = actual.current
      a.total += (ahora - antes) / 1000
      a.delTrozo += (ahora - antes) / 1000
      antes = ahora
      setSegundos(Math.floor(a.total))
      if (a.delTrozo >= SEGUNDOS_POR_TROZO && rec.current?.state === 'recording') rec.current.stop()
    }, 500)
    return () => window.clearInterval(t)
  }, [estado])

  useEffect(() => {
    if (estado === 'parada') return
    const avisa = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', avisa)
    return () => window.removeEventListener('beforeunload', avisa)
  }, [estado])

  // Al salir de la ficha se suelta el micrófono y lo grabado sale como último trozo
  useEffect(() => finalizar, [finalizar])

  return { estado, segundos, error, empezar, pausar, reanudar, finalizar }
}
