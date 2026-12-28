import { Frases, horaReal, type SegmentoNuevo, type TokenSoniox } from '@/lib/auditoria/segmentos'
import type { Pausa } from '@/lib/auditoria/types'
import { mensajeDe, pedir } from '../pedir'

export type Parcial = { hablante: string; texto: string } | null

type Opciones = {
  reunionId: string
  grabacionId: string
  /** Hora a la que empezó la grabación */
  base: number
  pausas: () => Pausa[]
  sufijo: () => string
  alFrases: (s: SegmentoNuevo[]) => void
  alParcial: (p: Parcial) => void
  alEstado: (e: 'conectando' | 'conectado' | 'cortado', detalle: string | null) => void
  /** Se ha perdido audio que ya no se va a transcribir en directo */
  alHueco: () => void
}

type Trozo = { ms: number; pcm: Int16Array }

/** Audio sin mandar que se guarda durante un corte. Más allá se transcribe después, desde la grabación. */
const MAX_COLA = 300
const REINTENTOS = [1, 2, 5, 10, 20, 30].map((s) => s * 1000)

/** Conexión del navegador con Soniox: manda el audio y recibe las palabras. */
export class SonioxDirecto {
  private ws: WebSocket | null = null
  private frases: Frases | null = null
  private cola: Trozo[] = []
  private intentos = 0
  private sesiones = 0
  private cerrado = false
  private ping = 0
  private envio = 0
  private reintento = 0
  private alTerminar: (() => void) | null = null

  constructor(private o: Opciones) {
    void this.conectar()
  }

  /** `ms`: posición de este trozo en el audio de la grabación. Cada trozo son 100 ms. */
  audio(ms: number, pcm: Int16Array) {
    if (this.cerrado) return
    this.cola.push({ ms, pcm })
    if (this.cola.length > MAX_COLA) {
      this.cola.splice(0, this.cola.length - MAX_COLA)
      this.o.alHueco()
    }
  }

  private async conectar() {
    this.o.alEstado('conectando', null)
    let d: { clave: string; url: string; config: Record<string, unknown> }
    try {
      d = await pedir(`/api/auditorias/${this.o.reunionId}/soniox`, { method: 'POST' })
    } catch (e) {
      return this.caer(mensajeDe(e))
    }
    if (this.cerrado) return
    const ws = new WebSocket(d.url, ['soniox-api-key', d.clave])
    this.ws = ws
    ws.binaryType = 'arraybuffer'
    let inicio = -1
    ws.onopen = () => {
      ws.send(JSON.stringify(d.config))
      this.sesiones += 1
      this.frases = new Frases(
        `sx:${this.o.grabacionId}:${this.sesiones}`,
        (ms) => horaReal(this.o.base, this.o.pausas(), Math.max(0, inicio) + ms),
        this.o.sufijo()
      )
      this.o.alEstado('conectado', null)
      this.ping = window.setInterval(() => ws.readyState === 1 && ws.send('{"type":"ping"}'), 5000)
      // Tras un corte se pone al día al doble de velocidad, sin mandarlo todo de golpe
      this.envio = window.setInterval(() => {
        for (let i = 0; i < 2 && this.cola.length && ws.readyState === 1 && ws.bufferedAmount < 200_000; i++) {
          const t = this.cola.shift()!
          if (inicio < 0) inicio = t.ms
          ws.send(t.pcm.buffer)
        }
        if (this.cerrado && !this.cola.length && ws.readyState === 1) {
          window.clearInterval(this.envio)
          // Mensaje vacío: no hay más audio, devuelve lo que falte
          ws.send('')
        }
      }, 100)
    }
    ws.onmessage = (m) => {
      if (this.ws !== ws || typeof m.data !== 'string') return
      const x = JSON.parse(m.data) as { tokens?: TokenSoniox[]; finished?: boolean; error_code?: number; error_message?: string }
      if (x.error_code) return this.caer(x.error_code === 402 ? 'Soniox se ha quedado sin saldo' : `Soniox: ${x.error_message || x.error_code}`)
      if (x.tokens && this.frases) {
        this.intentos = 0
        const s = this.frases.recibir(x.tokens)
        if (s.length) this.o.alFrases(s)
        this.o.alParcial(this.frases.parcial.trim() ? { hablante: this.frases.parcialHablante, texto: this.frases.parcial.trim() } : null)
      }
      if (x.finished) this.fin()
    }
    ws.onclose = () => this.ws === ws && this.caer('Se ha cortado la transcripción')
  }

  private soltar() {
    window.clearInterval(this.ping)
    window.clearInterval(this.envio)
    const s = this.frases?.fin() ?? []
    this.frases = null
    if (s.length) this.o.alFrases(s)
    this.o.alParcial(null)
    const ws = this.ws
    this.ws = null
    if (ws && ws.readyState < 2) ws.close()
  }

  private caer(motivo: string) {
    this.soltar()
    if (this.cerrado) {
      if (this.cola.length) this.o.alHueco()
      return this.fin()
    }
    this.o.alEstado('cortado', motivo)
    if (this.sesiones) this.o.alHueco()
    this.reintento = window.setTimeout(() => void this.conectar(), REINTENTOS[Math.min(this.intentos++, REINTENTOS.length - 1)])
  }

  private fin() {
    this.soltar()
    this.alTerminar?.()
    this.alTerminar = null
  }

  /** Al pausar: que acabe de escribir lo último que se ha dicho. */
  cerrarFrase() {
    window.setTimeout(() => this.ws?.readyState === 1 && this.ws.send('{"type":"finalize"}'), 400)
  }

  /** Acaba y espera (poco) a las últimas palabras. */
  terminar(): Promise<void> {
    this.cerrado = true
    window.clearTimeout(this.reintento)
    if (!this.ws) {
      if (this.cola.length) this.o.alHueco()
      return Promise.resolve()
    }
    return new Promise((ok) => {
      const t = window.setTimeout(() => {
        this.o.alHueco()
        this.fin()
      }, 12_000)
      this.alTerminar = () => {
        window.clearTimeout(t)
        ok()
      }
    })
  }
}
