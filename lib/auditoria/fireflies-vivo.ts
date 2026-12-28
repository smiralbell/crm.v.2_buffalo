import { io, type Socket } from 'socket.io-client'
import { firefliesGraphql, isFirefliesConfigured, type FirefliesTranscript } from '@/lib/integrations/fireflies/client'
import { mismaSala, type SegmentoNuevo } from './segmentos'
import { guardarSegmentos, sustituirSegmentos, todosLosSegmentos } from './segmentos-store'
import { empezarReunion, ponerFireflies, reunionDeLeadEn, reunionPorFireflies, terminarReunion, videollamadasAhora } from './store'
import type { EstadoFireflies, Reunion } from './types'

/**
 * Transcripción en directo de Fireflies (Realtime API, en beta). Las conexiones viven en el
 * servidor: aunque nadie tenga la sala abierta, lo que se dice se va guardando.
 */

type Conexion = {
  socket: Socket | null
  transcriptId: string
  estado: EstadoFireflies['estado']
  detalle: string | null
  intentos: number
  /** Hora de inicio de la reunión en Fireflies: sus tiempos van en segundos desde ahí */
  base: number
  pendientes: Map<string, SegmentoNuevo>
  reloj: NodeJS.Timeout | null
  reintento: NodeJS.Timeout | null
}

type Activa = { id: string; title: string | null; meeting_link: string | null; start_time: string | null; state: string | null }

const g = globalThis as unknown as {
  __ffVivo?: { conexiones: Map<string, Conexion>; mirado: number; mirando: Promise<void> | null; fallo: string | null }
}
const vivo = () => (g.__ffVivo ??= { conexiones: new Map(), mirado: 0, mirando: null, fallo: null })

const ESPERAS = [10, 30, 60, 120, 300].map((s) => s * 1000)

async function activas(): Promise<Activa[]> {
  // Fireflies solo deja ver las reuniones de otras personas del equipo a los administradores de su cuenta
  const correos = (process.env.FIREFLIES_LIVE_EMAILS || '').split(/[,;\s]+/).filter(Boolean)
  const pedir = (email: string | null) =>
    firefliesGraphql<{ active_meetings: Activa[] | null }>(
      `query Activas($input: ActiveMeetingsInput) { active_meetings(input: $input) { id title meeting_link start_time state } }`,
      { input: { ...(email ? { email } : {}), states: ['active'] } }
    ).then((d) => d.active_meetings || [])
  const listas = await Promise.all((correos.length ? correos : [null]).map(pedir))
  const m = new Map(listas.flat().map((a) => [a.id, a]))
  return Array.from(m.values())
}

/** Qué reunión activa de Fireflies es cuál de las nuestras: por la sala y, si no hay enlace, si es la única que cuadra. */
export function emparejar(reuniones: Pick<Reunion, 'id' | 'enlace' | 'titulo'>[], activasFf: Pick<Activa, 'id' | 'title' | 'meeting_link'>[]): Map<string, string> {
  const out = new Map<string, string>()
  const libres = new Set(activasFf.map((a) => a.id))
  const titulo = (s: string | null) => (s || '').trim().toLowerCase()
  for (const prueba of [
    (r: (typeof reuniones)[number], a: (typeof activasFf)[number]) => mismaSala(r.enlace, a.meeting_link),
    (r: (typeof reuniones)[number], a: (typeof activasFf)[number]) => Boolean(titulo(r.titulo)) && titulo(r.titulo) === titulo(a.title) && !(r.enlace && a.meeting_link),
  ]) {
    for (const r of reuniones) {
      if (out.has(r.id)) continue
      const a = activasFf.find((x) => libres.has(x.id) && prueba(r, x))
      if (a) {
        out.set(r.id, a.id)
        libres.delete(a.id)
      }
    }
  }
  return out
}

async function vaciar(reunionId: string, c: Conexion) {
  c.reloj = null
  const segs = Array.from(c.pendientes.values())
  c.pendientes.clear()
  try {
    await guardarSegmentos(reunionId, 'fireflies', segs)
  } catch (e) {
    console.warn('[fireflies-vivo] guardar', e instanceof Error ? e.message : e)
    // Vuelven a la cola, sin pisar lo que haya llegado después
    for (const s of segs) if (!c.pendientes.has(s.clave)) c.pendientes.set(s.clave, s)
    c.reloj ??= setTimeout(() => void vaciar(reunionId, c), 3000)
  }
}

function recibir(reunionId: string, c: Conexion, raw: unknown) {
  const sobre = (raw && typeof raw === 'object' ? raw : {}) as { payload?: Record<string, unknown> }
  const p = (sobre.payload ?? sobre) as { chunk_id?: string | number; text?: string; speaker_name?: string; start_time?: number }
  const texto = String(p.text || '').trim()
  if (p.chunk_id === undefined || !texto) return
  const clave = `ff:${c.transcriptId}:${p.chunk_id}`
  const en = Number.isFinite(Number(p.start_time)) && c.base ? c.base + Number(p.start_time) * 1000 : Date.now()
  // La primera hora que se apuntó vale: así un trozo corregido no cambia de sitio
  const previo = c.pendientes.get(clave)
  c.pendientes.set(clave, { clave, hablante: p.speaker_name?.trim() || 'Sin identificar', texto, idioma: null, en: previo?.en ?? new Date(en).toISOString() })
  c.reloj ??= setTimeout(() => void vaciar(reunionId, c), 900)
}

function conectar(reunionId: string, a: Pick<Activa, 'id' | 'start_time'>) {
  const v = vivo()
  const antes = v.conexiones.get(reunionId)
  if (antes && antes.transcriptId === a.id && (antes.estado === 'conectado' || antes.estado === 'conectando' || antes.reintento)) return
  if (antes) desconectar(reunionId)
  const inicio = a.start_time ? Date.parse(a.start_time) : NaN
  const c: Conexion = {
    socket: null,
    transcriptId: a.id,
    estado: 'conectando',
    detalle: null,
    intentos: 0,
    base: Number.isNaN(inicio) ? 0 : inicio,
    pendientes: new Map(),
    reloj: null,
    reintento: null,
  }
  v.conexiones.set(reunionId, c)
  abrir(reunionId, c)
}

function abrir(reunionId: string, c: Conexion) {
  c.estado = 'conectando'
  const s = io('wss://api.fireflies.ai', {
    path: '/ws/realtime',
    auth: { token: `Bearer ${process.env.FIREFLIES_API_KEY?.trim()}`, transcriptId: c.transcriptId },
    transports: ['websocket'],
    // Los reintentos los llevamos aquí, espaciados: Fireflies limita las conexiones por reunión
    reconnection: false,
    timeout: 20_000,
  })
  c.socket = s
  let caido = false
  const caer = (motivo: string, definitivo = false) => {
    if (caido || vivo().conexiones.get(reunionId) !== c) return
    caido = true
    s.removeAllListeners()
    s.disconnect()
    c.socket = null
    c.estado = 'error'
    c.detalle = motivo
    if (definitivo || c.intentos >= 12) return
    c.reintento = setTimeout(() => {
      c.reintento = null
      abrir(reunionId, c)
    }, ESPERAS[Math.min(c.intentos++, ESPERAS.length - 1)])
  }
  const mensaje = (x: unknown) => (x && typeof x === 'object' && 'message' in x ? String((x as { message: unknown }).message) : String(x ?? 'sin detalle'))
  const listo = () => {
    c.estado = 'conectado'
    c.detalle = null
    void empezarReunion(reunionId, c.transcriptId).catch(() => undefined)
  }
  s.on('auth.success', listo)
  s.on('connection.established', listo)
  s.on('auth.failed', (x) => caer(`Fireflies no acepta la clave: ${mensaje(x)}`, true))
  s.on('connection.error', (x) => caer(`Fireflies: ${mensaje(x)}`))
  s.on('server.error', (x) => caer(`Fireflies: ${mensaje(x)}`))
  s.on('connect_error', (x) => caer(`No se ha podido conectar con Fireflies: ${mensaje(x)}`))
  s.on('disconnect', () => caer('Fireflies ha cortado la conexión'))
  s.on('transcription.broadcast', (x) => {
    if (c.estado !== 'conectado') listo()
    c.intentos = 0
    recibir(reunionId, c, x)
  })
}

export function desconectar(reunionId: string) {
  const c = vivo().conexiones.get(reunionId)
  if (!c) return
  vivo().conexiones.delete(reunionId)
  if (c.reintento) clearTimeout(c.reintento)
  c.socket?.removeAllListeners()
  c.socket?.disconnect()
  if (c.pendientes.size) void vaciar(reunionId, c)
}

/** Busca si alguna de nuestras videollamadas está ahora en Fireflies y se conecta. Como mucho, una consulta cada `minMs`. */
export async function buscarEnFireflies(minMs = 45_000): Promise<void> {
  if (!isFirefliesConfigured()) return
  const v = vivo()
  if (v.mirando) return v.mirando
  if (Date.now() - v.mirado < minMs) return
  v.mirando = (async () => {
    const todas = await videollamadasAhora()
    const ids = new Set(todas.map((r) => r.id))
    for (const id of Array.from(v.conexiones.keys())) if (!ids.has(id)) desconectar(id)
    const faltan = todas.filter((r) => v.conexiones.get(r.id)?.estado !== 'conectado')
    if (!faltan.length) return
    v.mirado = Date.now()
    try {
      const ff = await activas()
      v.fallo = null
      emparejar(faltan, ff).forEach((ffId, reunionId) => conectar(reunionId, ff.find((a) => a.id === ffId)!))
    } catch (e) {
      v.fallo = e instanceof Error ? e.message : String(e)
      console.warn('[fireflies-vivo]', v.fallo)
    }
  })().finally(() => {
    v.mirando = null
  })
  return v.mirando
}

export function estadoFireflies(reunionId: string): EstadoFireflies {
  if (!isFirefliesConfigured()) return { configurado: false, estado: 'apagado', detalle: 'Falta FIREFLIES_API_KEY' }
  const v = vivo()
  const c = v.conexiones.get(reunionId)
  if (c) return { configurado: true, estado: c.estado, detalle: c.detalle }
  return v.fallo ? { configurado: true, estado: 'error', detalle: `Fireflies no ha contestado: ${v.fallo.slice(0, 160)}` } : { configurado: true, estado: 'buscando', detalle: null }
}

/** Pide al bot de Fireflies que entre en la videollamada (como mucho 3 veces cada 20 minutos). */
export async function invitarFireflies(r: Reunion): Promise<void> {
  if (!r.enlace) throw new Error('Falta el enlace de la videollamada')
  const d = await firefliesGraphql<{ addToLiveMeeting: { success: boolean } | null }>(
    `mutation Entrar($link: String!, $title: String, $language: String) {
       addToLiveMeeting(meeting_link: $link, title: $title, language: $language) { success }
     }`,
    { link: r.enlace, title: r.titulo, language: process.env.FIREFLIES_LANGUAGE?.trim() || 'es' }
  )
  if (!d.addToLiveMeeting?.success) throw new Error('Fireflies no ha podido entrar en la reunión')
  vivo().mirado = 0
}

/**
 * Llega la transcripción definitiva (webhook). Si la del directo tiene huecos o no la hubo, se usa
 * esta. Devuelve la reunión a la que pertenece.
 */
export async function transcripcionDefinitiva(t: FirefliesTranscript, leadId: number | null, empezo: Date | null): Promise<Reunion | null> {
  const r = (await reunionPorFireflies(t.id)) ?? (leadId && empezo ? await reunionDeLeadEn(leadId, empezo) : null)
  if (!r) return null
  if (!r.fireflies_id) await ponerFireflies(r.id, t.id)
  const base = empezo?.getTime() ?? Date.parse(r.empezada_at || r.inicio)
  const segs: SegmentoNuevo[] = (t.sentences || [])
    .map((s, i) => ({
      clave: `ffd:${t.id}:${s.index ?? i}`,
      hablante: s.speaker_name?.trim() || 'Sin identificar',
      texto: (s.text || s.raw_text || '').trim(),
      idioma: null,
      en: new Date(base + (Number(s.start_time) || i) * 1000).toISOString(),
    }))
    .filter((s) => s.texto)
  const yaHay = await todosLosSegmentos(r.id)
  const largo = (xs: { texto: string }[]) => xs.reduce((n, s) => n + s.texto.length, 0)
  const definitiva = yaHay.length > 0 && segs.length > 0 && yaHay.some((s) => s.fuente === 'fireflies')
  // Con lo que se ha transcrito aquí (Soniox) no se mezcla: sería la misma conversación dos veces
  const propia = largo(yaHay.filter((s) => s.fuente !== 'fireflies'))
  if (propia < largo(segs) * 0.6 && (!definitiva || largo(yaHay) < largo(segs) * 0.85)) {
    await sustituirSegmentos(r.id, 'fireflies', segs, { fuente: 'fireflies' })
  }
  desconectar(r.id)
  await terminarReunion(r.id)
  return r
}
