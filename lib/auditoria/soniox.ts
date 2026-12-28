import { conservarHablantes, Frases, horaReal, siguienteSesion, sufijoDeSesion, type SegmentoNuevo, type TokenSoniox } from './segmentos'
import { cambiarGrabacion, indiceAudio, leerGrabacion, trozoAudio } from './grabaciones'
import { hablantesDeOtras, segmentosDeGrabacion, sustituirSegmentos } from './segmentos-store'
import type { Reunion } from './types'

/** Soniox: transcripción propia en catalán y castellano a la vez, con quién habla. */

const region = () => (process.env.SONIOX_REGION?.trim().toLowerCase() === 'eu' ? 'eu' : '')
const API = () => (region() ? 'https://api.eu.soniox.com' : 'https://api.soniox.com')
export const urlSonioxDirecto = () =>
  region() ? 'wss://stt-rt.eu.soniox.com/transcribe-websocket' : 'wss://stt-rt.soniox.com/transcribe-websocket'

const clave = () => process.env.SONIOX_API_KEY?.trim() || ''
export const haySoniox = () => Boolean(clave())

async function pedir<T>(ruta: string, o: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API()}${ruta}`, {
    ...o,
    signal: AbortSignal.timeout(120_000),
    headers: { Authorization: `Bearer ${clave()}`, ...(o.headers || {}) },
  })
  if (!res.ok) throw new Error(`Soniox ${res.status}: ${(await res.text()).slice(0, 200)}`)
  return (res.status === 204 ? undefined : await res.json()) as T
}

/** Contexto para que acierte los nombres propios del cliente y de los programas. */
export function contextoSoniox(r: Reunion) {
  const p = r.preauditoria
  const terminos = [r.nombre, r.empresa, 'Buffalo AI', ...(p?.areas.find((a) => a.clave === 'tecnologia')?.puntos.map((x) => x.texto) ?? [])]
  return {
    general: [
      { key: 'domain', value: 'Reunión de consultoría de automatización e inteligencia artificial' },
      { key: 'organization', value: r.empresa || r.nombre },
    ],
    text: (p?.parrafos.join(' ') || '').slice(0, 4000),
    terms: terminos.filter((t): t is string => Boolean(t) && t!.length <= 60).slice(0, 40),
  }
}

/** Configuración común del directo y del repaso. */
const IDIOMAS = { language_hints: ['ca', 'es'], enable_speaker_diarization: true, enable_language_identification: true }

export function configDirecto(r: Reunion) {
  return {
    model: process.env.SONIOX_MODEL?.trim() || 'stt-rt-v6',
    audio_format: 'pcm_s16le',
    sample_rate: 16000,
    num_channels: 1,
    enable_endpoint_detection: true,
    ...IDIOMAS,
    context: contextoSoniox(r),
  }
}

/** Clave de un solo uso para el navegador: la nuestra no sale del servidor. */
export async function claveTemporal(): Promise<string> {
  const d = await pedir<{ api_key: string }>('/v1/auth/temporary-api-key', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ usage_type: 'transcribe_websocket', expires_in_seconds: 60, single_use: true }),
  })
  return d.api_key
}

const g = globalThis as unknown as { __repasos?: Set<string> }
/** Repasos que lleva este servidor ahora mismo. */
export const repasando = () => (g.__repasos ??= new Set())

const esperar = (ms: number) => new Promise((ok) => setTimeout(ok, ms))

/**
 * Vuelve a transcribir una grabación entera desde el audio guardado: rellena los cortes del
 * directo y separa mejor a las personas. En Soniox no queda nada: se borran el audio y el texto.
 */
export async function transcribirGrabacion(r: Reunion, grabacionId: string): Promise<void> {
  const gr = await leerGrabacion(r.id, grabacionId)
  if (!gr) throw new Error('Esa grabación ya no existe')
  if (repasando().has(gr.id)) return
  repasando().add(gr.id)
  let archivo = ''
  let trabajo = ''
  try {
    await cambiarGrabacion(gr.id, { transcripcion_estado: 'en_marcha', transcripcion_error: null })
    const trozos: Buffer[] = []
    for (const t of await indiceAudio(gr.id)) trozos.push(await trozoAudio(gr.id, t.seq))
    if (!trozos.length) throw new Error('No hay audio guardado')
    const form = new FormData()
    const ext = gr.mime.includes('mp4') ? 'mp4' : gr.mime.includes('ogg') ? 'ogg' : 'webm'
    form.append('file', new Blob([Buffer.concat(trozos)], { type: gr.mime }), `reunion.${ext}`)
    archivo = (await pedir<{ id: string }>('/v1/files', { method: 'POST', body: form })).id
    trabajo = (
      await pedir<{ id: string }>('/v1/transcriptions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: process.env.SONIOX_MODEL_ASYNC?.trim() || 'stt-async-v6', file_id: archivo, ...IDIOMAS, context: contextoSoniox(r) }),
      })
    ).id
    for (let i = 0; ; i++) {
      const e = await pedir<{ status: string; error_message?: string }>(`/v1/transcriptions/${trabajo}`)
      if (e.status === 'completed') break
      if (e.status === 'error') throw new Error(e.error_message || 'Soniox no ha podido transcribir el audio')
      if (i > 360) throw new Error('Soniox tarda demasiado')
      await esperar(5000)
    }
    const { tokens } = await pedir<{ tokens: TokenSoniox[] }>(`/v1/transcriptions/${trabajo}/transcript`)
    const f = new Frases(`au:${gr.id}`, (ms) => horaReal(Date.parse(gr.iniciada_at), gr.pausas, ms), sufijoDeSesion(siguienteSesion(await hablantesDeOtras(r.id, gr.id))))
    const frases: SegmentoNuevo[] = [...f.recibir(tokens.map((t) => ({ ...t, is_final: true }))), ...f.fin()]
    const segs = conservarHablantes(await segmentosDeGrabacion(gr.id), frases)
    if (!segs.length) throw new Error('En el audio no se entiende ninguna voz')
    await sustituirSegmentos(r.id, 'audio', segs, { grabacionId: gr.id })
    await cambiarGrabacion(gr.id, { transcripcion_estado: 'lista' })
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    console.warn('[soniox]', gr.id, msg)
    await cambiarGrabacion(gr.id, { transcripcion_estado: 'error', transcripcion_error: msg.slice(0, 300) })
  } finally {
    repasando().delete(gr.id)
    if (trabajo) await pedir(`/v1/transcriptions/${trabajo}`, { method: 'DELETE' }).catch(() => undefined)
    if (archivo) await pedir(`/v1/files/${archivo}`, { method: 'DELETE' }).catch(() => undefined)
  }
}
