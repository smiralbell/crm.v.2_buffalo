import type { Pausa } from './types'

/** Transcripción por trozos: tipos y reglas puras (las usan el navegador y el servidor). */

export type Segmento = {
  id: number
  /** Número de versión: la pantalla pide solo lo que ha cambiado desde la última */
  rev: number
  fuente: 'fireflies' | 'soniox' | 'audio'
  hablante: string
  texto: string
  idioma: string | null
  /** Cuándo se dijo */
  en: string
}

export type SegmentoNuevo = {
  /** Única en la reunión: el mismo trozo corregido por la transcripción se actualiza, no se repite */
  clave: string
  hablante: string
  texto: string
  idioma: string | null
  en: string
}

/** Lo que manda Soniox por cada palabra o trozo de palabra. */
export type TokenSoniox = {
  text: string
  is_final?: boolean
  speaker?: string
  language?: string
  start_ms?: number
}

const MAX = 420
const CORTE = 220

/**
 * Convierte el chorro de palabras de Soniox en frases por persona. Una frase se cierra cuando
 * cambia quien habla, hay una pausa (<end>) o se hace larga y acaba en punto.
 */
export class Frases {
  private n = 0
  private texto = ''
  private hablante = ''
  private idiomas: Record<string, number> = {}
  private inicioMs = 0
  parcial = ''
  parcialHablante = ''

  constructor(
    private prefijo: string,
    /** Hora real de un milisegundo de audio */
    private hora: (ms: number) => number,
    /** Distingue a las personas de cada conexión: tras un corte, «Persona 1» puede ser otra */
    private sufijo = ''
  ) {}

  recibir(tokens: TokenSoniox[]): SegmentoNuevo[] {
    const out: SegmentoNuevo[] = []
    this.parcial = ''
    for (const t of tokens) {
      if (/^<\w+>$/.test(t.text.trim())) {
        if (t.is_final !== false) this.cerrar(out)
        continue
      }
      if (!t.is_final) {
        this.parcial += t.text
        this.parcialHablante = this.nombre(t.speaker) || this.parcialHablante
        continue
      }
      const h = this.nombre(t.speaker) || this.hablante || `Persona 1${this.sufijo}`
      if (this.texto && h !== this.hablante) this.cerrar(out)
      if (!this.texto) {
        this.hablante = h
        this.inicioMs = t.start_ms ?? this.inicioMs
      }
      this.texto += t.text
      if (t.language) this.idiomas[t.language] = (this.idiomas[t.language] || 0) + t.text.length
      if (this.texto.length > MAX || (this.texto.length > CORTE && /[.!?…]\s*$/.test(this.texto))) this.cerrar(out)
    }
    if (this.texto && this.parcial && this.parcialHablante === this.hablante) this.parcial = this.texto + this.parcial
    else if (this.texto && !this.parcial) {
      this.parcial = this.texto
      this.parcialHablante = this.hablante
    }
    return out
  }

  /** Al pausar o terminar: lo que quedaba a medias. */
  fin(): SegmentoNuevo[] {
    const out: SegmentoNuevo[] = []
    this.cerrar(out)
    this.parcial = ''
    return out
  }

  private nombre(speaker: string | undefined): string {
    return speaker ? `Persona ${speaker}${this.sufijo}` : ''
  }

  private cerrar(out: SegmentoNuevo[]) {
    const texto = this.texto.replace(/\s+/g, ' ').trim()
    if (texto) {
      const idioma = Object.entries(this.idiomas).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
      out.push({
        clave: `${this.prefijo}:${this.n++}`,
        hablante: this.hablante,
        texto,
        idioma,
        en: new Date(this.hora(this.inicioMs)).toISOString(),
      })
    }
    this.texto = ''
    this.idiomas = {}
  }
}

/** '', b, c, d… según el número de conexión (0, 1, 2…). */
export const sufijoDeSesion = (n: number): string => (n <= 0 ? '' : n < 26 ? String.fromCharCode(97 + n) : `-${n}`)

/** Primera conexión sin usar, para que nadie nuevo se quede con la etiqueta de otra persona. */
export function siguienteSesion(hablantes: string[]): number {
  let n = 0
  for (const h of hablantes) {
    const m = h.match(/^Persona \d+(?:([b-z])|-(\d+))?(?: \(nueva\))?$/)
    if (m) n = Math.max(n, 1 + (m[1] ? m[1].charCodeAt(0) - 97 : Number(m[2] || 0)))
  }
  return n
}

/** El audio no tiene las pausas: para saber a qué hora se dijo algo hay que sumarlas. */
export function horaReal(base: number, pausas: Pausa[], ms: number): number {
  return pausas.reduce((t, [en, dura]) => (ms >= en ? t + dura : t), base + ms)
}

/**
 * Al repasar el audio, las personas se numeran de nuevo. Se les devuelve la etiqueta que ya tenían
 * en el directo (la de quien hablaba a esa hora), para no cambiar los nombres que se hayan puesto.
 */
export function conservarHablantes<T extends { hablante: string; en: string; texto: string }>(viejos: { hablante: string; en: string }[], nuevos: T[]): T[] {
  if (!viejos.length) return nuevos
  const horas = viejos.map((v) => ({ h: v.hablante, t: Date.parse(v.en) })).sort((a, b) => a.t - b.t)
  const votos = new Map<string, Map<string, number>>()
  let i = 0
  for (const n of [...nuevos].sort((a, b) => a.en.localeCompare(b.en))) {
    const t = Date.parse(n.en)
    while (i + 1 < horas.length && Math.abs(horas[i + 1].t - t) <= Math.abs(horas[i].t - t)) i++
    if (Math.abs(horas[i].t - t) > 4000) continue
    const m = votos.get(n.hablante) ?? new Map<string, number>()
    m.set(horas[i].h, (m.get(horas[i].h) || 0) + n.texto.length)
    votos.set(n.hablante, m)
  }
  const pares = Array.from(votos).flatMap(([nuevo, m]) => Array.from(m).map(([viejo, peso]) => ({ nuevo, viejo, peso })))
  const nombre = new Map<string, string>()
  const usados = new Set<string>()
  for (const p of pares.sort((a, b) => b.peso - a.peso)) {
    if (nombre.has(p.nuevo) || usados.has(p.viejo)) continue
    nombre.set(p.nuevo, p.viejo)
    usados.add(p.viejo)
  }
  // Quien no se reconoce no puede quedarse con la etiqueta de otra persona
  const conocidos = new Set(viejos.map((v) => v.hablante))
  return nuevos.map((n) => ({ ...n, hablante: nombre.get(n.hablante) ?? (conocidos.has(n.hablante) ? `${n.hablante} (nueva)` : n.hablante) }))
}

/** Mezcla lo recién llegado con lo que ya hay en pantalla, sin repetir y en orden. */
export function mezclar(actuales: Segmento[], nuevos: Segmento[], quitados: number[] = []): Segmento[] {
  if (!nuevos.length && !quitados.length) return actuales
  const m = new Map(actuales.map((s) => [s.id, s]))
  for (const s of nuevos) if ((m.get(s.id)?.rev ?? -1) < s.rev) m.set(s.id, s)
  for (const id of quitados) m.delete(id)
  return Array.from(m.values()).sort((a, b) => a.en.localeCompare(b.en) || a.id - b.id)
}

export function transcripcionEnTexto(segs: Segmento[], nombres: Record<string, string> = {}): string {
  return segs.map((s) => `[#${s.id}] ${nombres[s.hablante] || s.hablante}: ${s.texto}`).join('\n')
}

/** ¿Es la misma videollamada? Se compara la sala, no los parámetros del enlace. */
export function mismaSala(a: string | null | undefined, b: string | null | undefined): boolean {
  const sala = (u: string | null | undefined) => {
    try {
      const x = new URL(String(u))
      const host = x.hostname.replace(/^www\./, '')
      const zoom = /zoom\.(us|com)$/.test(host) && x.pathname.match(/\d{9,}/)?.[0]
      return zoom ? `zoom:${zoom}` : `${host}${x.pathname.replace(/\/+$/, '')}`.toLowerCase()
    } catch {
      return null
    }
  }
  const x = sala(a)
  return Boolean(x) && x === sala(b)
}
