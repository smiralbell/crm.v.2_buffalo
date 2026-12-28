import { sufijoDeSesion, type SegmentoNuevo } from '@/lib/auditoria/segmentos'
import type { Grabacion, Pausa } from '@/lib/auditoria/types'
import { encolar } from './salida'
import { SonioxDirecto, type Parcial } from './soniox-directo'

/**
 * El grabador. Vive fuera de las pantallas: se puede ir a otra página del CRM y sigue grabando.
 * - MediaRecorder comprime el audio y lo suelta cada 5 segundos: eso es lo que se guarda.
 * - A la vez, el audio en crudo (16 kHz) va a Soniox para transcribirlo en directo.
 */

export type EstadoGrabador = {
  fase: 'parado' | 'preparando' | 'grabando' | 'pausado' | 'cerrando'
  reunionId: string | null
  titulo: string
  fuente: Grabacion['fuente']
  /** Audio grabado, sin contar las pausas */
  ms: number
  nivel: number
  /** Lleva un rato sin oírse nada */
  silencio: boolean
  transcripcion: 'apagada' | 'conectando' | 'conectado' | 'cortado'
  detalle: string | null
  parcial: Parcial
  /** Frases recién dichas, hasta que lleguen del servidor */
  recientes: SegmentoNuevo[]
  error: string | null
}

const PARADO: EstadoGrabador = {
  fase: 'parado',
  reunionId: null,
  titulo: '',
  fuente: 'micro',
  ms: 0,
  nivel: 0,
  silencio: false,
  transcripcion: 'apagada',
  detalle: null,
  parcial: null,
  recientes: [],
  error: null,
}

const TROZO_MS = 5000
/** Una grabación muy larga se parte sola en varias, sin perder nada, para que se pueda abrir y repasar */
const PARTIR_MS = 4 * 60 * 60_000

// Junta los canales, baja a 16 kHz (media de las muestras) y entrega trozos de 100 ms con su volumen
const WORKLET = `
class Pcm extends AudioWorkletProcessor {
  constructor() { super(); this.paso = sampleRate / 16000; this.acc = 0; this.n = 0; this.pos = 0; this.out = new Int16Array(1600); this.i = 0; this.pico = 0 }
  process(entradas) {
    const canales = entradas[0]
    const largo = canales.length ? canales[0].length : 128
    for (let k = 0; k < largo; k++) {
      let v = 0
      for (const c of canales) v += c[k]
      if (canales.length) v /= canales.length
      this.acc += v; this.n++; this.pos++
      if (this.pos >= this.paso) {
        this.pos -= this.paso
        const x = Math.max(-1, Math.min(1, this.acc / this.n))
        this.acc = 0; this.n = 0
        if (Math.abs(x) > this.pico) this.pico = Math.abs(x)
        this.out[this.i++] = x < 0 ? x * 32768 : x * 32767
        if (this.i === 1600) {
          const b = this.out
          this.port.postMessage({ pcm: b, pico: this.pico }, [b.buffer])
          this.out = new Int16Array(1600); this.i = 0; this.pico = 0
        }
      }
    }
    return true
  }
}
registerProcessor('pcm', Pcm)`

const FORMATOS = ['audio/webm;codecs=opus', 'audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/webm']

export function puedeGrabar(): string | null {
  if (typeof window === 'undefined') return null
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) return 'Para grabar hace falta abrir el CRM con https://'
  if (typeof MediaRecorder === 'undefined' || typeof AudioWorkletNode === 'undefined') return 'Este navegador no puede grabar. Usa Chrome, Edge o Safari al día.'
  return null
}
export const puedePestana = () => typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices && 'getDisplayMedia' in navigator.mediaDevices)

function errorDePermiso(e: unknown, fuente: Grabacion['fuente']): string {
  const n = e instanceof DOMException ? e.name : ''
  if (n === 'NotAllowedError') return fuente === 'pestana' ? 'No se ha compartido la pestaña o el micrófono está bloqueado. Dale permiso y vuelve a intentarlo.' : 'El micrófono está bloqueado. Dale permiso en el candado de la barra de direcciones y vuelve a intentarlo.'
  if (n === 'NotFoundError') return 'No se encuentra ningún micrófono. Conecta uno y vuelve a intentarlo.'
  if (n === 'NotReadableError') return 'Otra aplicación está usando el micrófono. Ciérrala y vuelve a intentarlo.'
  return e instanceof Error ? e.message : 'No se ha podido empezar a grabar'
}

class Grabador {
  estado: EstadoGrabador = PARADO
  private oyentes = new Set<() => void>()
  private ctx: AudioContext | null = null
  private destino: MediaStreamAudioDestinationNode | null = null
  private nodo: AudioWorkletNode | null = null
  private pistas: MediaStreamTrack[] = []
  private grabadora: MediaRecorder | null = null
  private soniox: SonioxDirecto | null = null
  private conTranscripcion = false
  private id = ''
  private mime = ''
  private inicio = 0
  /** Trozos de 100 ms de la grabación en curso */
  private trozos = 0
  /** Escrituras de audio pendientes de la grabación en curso */
  private escrito: { fin: Promise<unknown> } = { fin: Promise.resolve() }
  private pausas: Pausa[] = []
  private pausadoEn = 0
  private sesiones = 0
  private callado = 0
  private despierta: WakeLockSentinel | null = null
  private partiendo = false

  suscribir = (f: () => void) => {
    this.oyentes.add(f)
    return () => void this.oyentes.delete(f)
  }
  leer = () => this.estado
  servidor = () => PARADO

  private poner(p: Partial<EstadoGrabador>) {
    this.estado = { ...this.estado, ...p }
    this.oyentes.forEach((f) => f())
  }

  async empezar(p: { reunionId: string; titulo: string; fuente: Grabacion['fuente']; transcribir: boolean; previas: number }): Promise<void> {
    if (this.estado.fase !== 'parado') {
      this.poner({ error: 'Ya hay una grabación en marcha. Termínala antes de empezar otra.' })
      return
    }
    const no = puedeGrabar()
    this.poner({ ...PARADO, fase: 'preparando', reunionId: p.reunionId, titulo: p.titulo, fuente: p.fuente })
    try {
      if (no) throw new Error(no)
      this.sesiones = p.previas
      this.conTranscripcion = p.transcribir
      this.mime = FORMATOS.find((f) => MediaRecorder.isTypeSupported(f)) || ''
      if (!this.mime) throw new Error('Este navegador no graba en un formato compatible. Usa Chrome, Edge o Safari al día.')
      const ctx = new AudioContext()
      this.ctx = ctx
      this.destino = ctx.createMediaStreamDestination()
      const url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }))
      await ctx.audioWorklet.addModule(url).finally(() => URL.revokeObjectURL(url))
      this.nodo = new AudioWorkletNode(ctx, 'pcm', { numberOfOutputs: 0 })
      this.nodo.port.onmessage = (m: MessageEvent<{ pcm: Int16Array; pico: number }>) => this.sonido(m.data.pcm, m.data.pico)

      if (p.fuente === 'pestana') await this.abrirPestana()
      await this.abrirMicro()
      await ctx.resume()
      this.arrancar()
      this.poner({ fase: 'grabando' })
      window.addEventListener('beforeunload', this.alCerrar)
      document.addEventListener('visibilitychange', this.despertar)
      void this.despertar()
    } catch (e) {
      this.soltar()
      this.poner({ ...PARADO, error: errorDePermiso(e, p.fuente) })
    }
  }

  private conectar(stream: MediaStream) {
    const s = this.ctx!.createMediaStreamSource(new MediaStream(stream.getAudioTracks()))
    s.connect(this.destino!)
    s.connect(this.nodo!)
    this.pistas.push(...stream.getTracks())
  }

  private async abrirPestana() {
    const s = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 1 }, audio: { suppressLocalAudioPlayback: false } as MediaTrackConstraints })
    if (!s.getAudioTracks().length) {
      s.getTracks().forEach((t) => t.stop())
      throw new Error('Falta el sonido de la videollamada: elige la pestaña donde está y marca «Compartir también el audio de la pestaña».')
    }
    this.conectar(s)
    s.getAudioTracks()[0].onended = () => {
      if (this.estado.fase === 'grabando') this.poner({ error: 'Se ha dejado de compartir la pestaña: ahora solo se graba tu micrófono. Para volver a oír al cliente, termina y empieza otra grabación.' })
    }
  }

  private async abrirMicro() {
    const pestana = this.estado.fuente === 'pestana'
    const s = await navigator.mediaDevices.getUserMedia({
      // En una sala interesa oír a todos: sin filtros que quiten las voces lejanas
      audio: { echoCancellation: pestana, noiseSuppression: pestana, autoGainControl: true },
    })
    this.conectar(s)
    s.getAudioTracks()[0].onended = () => {
      if (this.estado.fase !== 'grabando' && this.estado.fase !== 'pausado') return
      // Se ha desenchufado: se intenta con el que quede
      void this.abrirMicro().catch(() => this.poner({ error: 'Se ha perdido el micrófono. Conéctalo y pulsa Pausar y Seguir.' }))
    }
  }

  /** Abre una grabación nueva sobre el mismo sonido. */
  private arrancar() {
    this.id = crypto.randomUUID()
    this.inicio = Date.now()
    this.trozos = 0
    this.pausas = []
    this.callado = 0
    this.enviar('POST', '/grabaciones', { id: this.id, fuente: this.estado.fuente, mime: this.mime, iniciada_at: new Date(this.inicio).toISOString() })
    if (!this.conTranscripcion) this.cambiar({ huecos: true })
    const id = this.id
    const reunionId = this.estado.reunionId!
    let seq = 0
    let ultimo = 0
    const escrito = { fin: Promise.resolve() as Promise<unknown> }
    this.escrito = escrito
    const g = new MediaRecorder(this.destino!.stream, { mimeType: this.mime, audioBitsPerSecond: 32_000 })
    g.ondataavailable = (e) => {
      if (!e.data.size) return
      const n = seq++
      // Al partir una grabación larga, el último trozo llega cuando ya cuenta la siguiente
      const ms = this.id === id ? this.trozos * 100 : ultimo
      ultimo = ms
      escrito.fin = escrito.fin.then(async () =>
        encolar({ reunionId, metodo: 'POST', ruta: `/grabaciones/${id}/audio?seq=${n}&ms=${ms}`, audio: await e.data.arrayBuffer() })
      )
    }
    g.onerror = () => this.poner({ error: 'El navegador ha dejado de grabar. Termina y empieza otra grabación: lo anterior está guardado.' })
    g.start(TROZO_MS)
    this.grabadora = g
    if (this.conTranscripcion) this.abrirSoniox()
  }

  private abrirSoniox() {
    const base = this.inicio
    const pausas = this.pausas
    const id = this.id
    const reunionId = this.estado.reunionId!
    let hueco = false
    this.soniox = new SonioxDirecto({
      reunionId,
      grabacionId: id,
      base,
      pausas: () => pausas,
      sufijo: () => sufijoDeSesion(this.sesiones++),
      alFrases: (segmentos) => {
        void encolar({ reunionId, metodo: 'POST', ruta: '/segmentos', json: { grabacion_id: id, segmentos } })
        this.poner({ recientes: [...this.estado.recientes, ...segmentos].slice(-40) })
      },
      alParcial: (parcial) => this.poner({ parcial }),
      alEstado: (transcripcion, detalle) => this.poner({ transcripcion, detalle }),
      alHueco: () => {
        if (hueco) return
        hueco = true
        void encolar({ reunionId, metodo: 'PATCH', ruta: `/grabaciones/${id}`, json: { huecos: true } })
      },
    })
  }

  private sonido(pcm: Int16Array, pico: number) {
    if (this.estado.fase !== 'grabando') return
    this.soniox?.audio(this.trozos * 100, pcm)
    this.trozos += 1
    this.callado = pico < 0.004 ? this.callado + 1 : 0
    // La pantalla se pone al día 5 veces por segundo
    if (this.trozos % 2 === 0) this.poner({ ms: this.trozos * 100, nivel: pico, silencio: this.callado > 200 })
    if (this.trozos * 100 >= PARTIR_MS && !this.partiendo) {
      this.partiendo = true
      void this.cerrarActual().finally(() => (this.partiendo = false))
      this.arrancar()
    }
  }

  pausar() {
    if (this.estado.fase !== 'grabando') return
    this.grabadora?.requestData()
    this.grabadora?.pause()
    this.pausadoEn = Date.now()
    this.soniox?.cerrarFrase()
    this.poner({ fase: 'pausado', nivel: 0, silencio: false })
    this.cambiar({ estado: 'pausada', duracion_ms: this.trozos * 100 })
  }

  async seguir() {
    if (this.estado.fase !== 'pausado') return
    await this.ctx?.resume()
    if (!this.pistas.some((t) => t.kind === 'audio' && t.readyState === 'live')) {
      try {
        await this.abrirMicro()
      } catch (e) {
        this.poner({ error: errorDePermiso(e, 'micro') })
        return
      }
    }
    this.pausas.push([this.trozos * 100, Date.now() - this.pausadoEn])
    this.grabadora?.resume()
    this.callado = 0
    this.poner({ fase: 'grabando', error: null })
    this.cambiar({ estado: 'grabando', pausas: this.pausas })
    void this.despertar()
  }

  async terminar(): Promise<void> {
    if (this.estado.fase !== 'grabando' && this.estado.fase !== 'pausado') return
    this.poner({ fase: 'cerrando', nivel: 0 })
    await this.cerrarActual()
    this.soltar()
    this.poner({ ...PARADO, recientes: this.estado.recientes, reunionId: this.estado.reunionId })
  }

  /** Cierra la grabación en curso: último trozo de audio, últimas palabras y aviso al servidor. */
  private async cerrarActual() {
    const { grabadora, soniox, id, pausas, escrito } = this
    const reunionId = this.estado.reunionId!
    const duracion = this.trozos * 100
    const parada = new Promise<void>((ok) => {
      if (!grabadora || grabadora.state === 'inactive') return ok()
      grabadora.addEventListener('stop', () => window.setTimeout(ok, 50), { once: true })
      window.setTimeout(ok, 4000)
    })
    if (grabadora && grabadora.state !== 'inactive') grabadora.stop()
    this.soniox = null
    await Promise.all([parada, soniox?.terminar()])
    await escrito.fin
    await encolar({ reunionId, metodo: 'PATCH', ruta: `/grabaciones/${id}`, json: { estado: 'terminada', duracion_ms: duracion, pausas } })
  }

  private enviar(metodo: 'POST' | 'PATCH', ruta: string, json: unknown) {
    void encolar({ reunionId: this.estado.reunionId!, metodo, ruta, json })
  }
  private cambiar(json: unknown) {
    this.enviar('PATCH', `/grabaciones/${this.id}`, json)
  }

  private soltar() {
    this.pistas.forEach((t) => {
      t.onended = null
      t.stop()
    })
    this.pistas = []
    void this.ctx?.close().catch(() => undefined)
    this.ctx = this.destino = this.nodo = this.grabadora = null
    window.removeEventListener('beforeunload', this.alCerrar)
    document.removeEventListener('visibilitychange', this.despertar)
    void this.despierta?.release().catch(() => undefined)
    this.despierta = null
  }

  private alCerrar = (e: BeforeUnloadEvent) => {
    e.preventDefault()
    e.returnValue = ''
  }

  /** Que el móvil no apague la pantalla: al bloquearse deja de grabar. */
  private despertar = async () => {
    if (document.visibilityState !== 'visible' || this.estado.fase === 'parado') return
    if (this.ctx?.state !== 'running') void this.ctx?.resume().catch(() => undefined)
    try {
      if (!this.despierta || this.despierta.released) this.despierta = await navigator.wakeLock.request('screen')
    } catch {
      /* no todos los navegadores lo tienen */
    }
  }

  quitarError = () => this.poner({ error: null })
  /** Lo que ya ha llegado del servidor deja de pintarse como reciente. */
  limpiarRecientes = (hay: Set<string>) => {
    const r = this.estado.recientes.filter((s) => !hay.has(`${s.en}|${s.texto}`))
    if (r.length !== this.estado.recientes.length) this.poner({ recientes: r })
  }
}

const g = globalThis as unknown as { __grabador?: Grabador }
export const grabador = (g.__grabador ??= new Grabador())
