import type { Modalidad } from './types'

/** Reglas puras para reconocer las reuniones de un lead (sin red ni base de datos). */

export type FuenteReunion = 'google' | 'cal' | 'coldcall'

export type Candidata = {
  fuente: FuenteReunion
  /** Identificador estable en su origen: aunque cambie la hora, es la misma reunión */
  ref: string
  lead_id: number
  titulo: string
  inicio: Date
  fin: Date | null
  enlace: string | null
  lugar: string | null
}

export type ReunionDetectada = Omit<Candidata, 'fuente' | 'ref'> & {
  origen: FuenteReunion
  refs: string[]
  modalidad: Modalidad
}

/** Dos avisos del mismo lead a menos de 90 minutos son la misma reunión. */
export const MISMA_REUNION_MS = 90 * 60_000

const VIDEO = /(meet\.google\.com|zoom\.(us|com)|teams\.(microsoft|live)\.com|whereby\.com|webex\.com|app\.cal\.com\/video|cal\.com\/video|jit\.si|integrations:)/i
const URL_VIDEO = /https?:\/\/[^\s<>"')]*(meet\.google\.com|zoom\.(?:us|com)|teams\.(?:microsoft|live)\.com|whereby\.com|webex\.com|cal\.com\/video|jit\.si)[^\s<>"')]*/i
const PRESENCIAL = /\b(presencial|en persona|visita|en (su|tu|la|nuestra|vuestra) oficina|inperson|in person)\b/i

export function enlaceDeVideo(...textos: (string | null | undefined)[]): string | null {
  for (const t of textos) {
    const m = t?.match(URL_VIDEO)
    if (m) return m[0]
  }
  return null
}

/**
 * Google Calendar añade un enlace de Meet aunque la reunión sea en persona: si hay una
 * dirección física, manda la dirección.
 */
export function modalidadDe(r: { enlace?: string | null; lugar?: string | null; titulo?: string | null }): Modalidad {
  const lugar = (r.lugar || '').trim()
  if (PRESENCIAL.test(r.titulo || '') || PRESENCIAL.test(lugar)) return 'presencial'
  if (lugar && !VIDEO.test(lugar) && !/^https?:\/\//i.test(lugar) && !/^(online|video|telef|tel[eé]f|google meet|phone)/i.test(lugar)) return 'presencial'
  if (r.enlace || VIDEO.test(lugar) || /^(online|video|google meet)/i.test(lugar)) return 'videollamada'
  return 'sin_definir'
}

const ORDEN: Record<FuenteReunion, number> = { google: 0, cal: 1, coldcall: 2 }

/** Junta lo que dicen Google, Cal.com y cold calling de la misma reunión del mismo lead. */
export function juntarCandidatas(cands: Candidata[]): ReunionDetectada[] {
  const out: ReunionDetectada[] = []
  const orden = [...cands].sort((a, b) => ORDEN[a.fuente] - ORDEN[b.fuente] || a.inicio.getTime() - b.inicio.getTime())
  for (const c of orden) {
    const igual = out.find((r) => r.lead_id === c.lead_id && Math.abs(r.inicio.getTime() - c.inicio.getTime()) <= MISMA_REUNION_MS)
    if (igual) {
      igual.refs.push(c.ref)
      igual.enlace ||= c.enlace
      igual.lugar ||= c.lugar
      igual.fin ||= c.fin
      igual.modalidad = modalidadDe(igual)
      continue
    }
    const { fuente, ref, ...resto } = c
    out.push({ ...resto, origen: fuente, refs: [ref], modalidad: modalidadDe(c) })
  }
  return out.sort((a, b) => a.inicio.getTime() - b.inicio.getTime())
}

export const AVISO_ANTES_MS = 30 * 60_000

/**
 * ¿Toca mandar ya el aviso? 30 minutos antes. Si a esa hora la investigación no ha
 * terminado se espera un poco, pero a 10 minutos de empezar sale con lo que haya.
 */
export function tocaAvisar(r: { inicio: Date; lista: boolean; ahora: Date }): boolean {
  const falta = r.inicio.getTime() - r.ahora.getTime()
  if (falta <= 0 || falta > AVISO_ANTES_MS) return false
  return r.lista || falta <= 10 * 60_000
}

/** La reunión se da por pasada una hora y media después de empezar si no se sabe cuándo acaba. */
export function finPrevisto(inicio: Date, fin: Date | null): Date {
  return fin && fin.getTime() > inicio.getTime() ? fin : new Date(inicio.getTime() + 90 * 60_000)
}

export function cuandoEs(inicio: Date, ahora = new Date()): string {
  const dia = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(d)
  const hora = inicio.toLocaleTimeString('es-ES', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit' })
  const dias = Math.round((Date.parse(dia(inicio)) - Date.parse(dia(ahora))) / 86_400_000)
  if (dias === 0) return `hoy a las ${hora}`
  if (dias === 1) return `mañana a las ${hora}`
  return `${inicio.toLocaleDateString('es-ES', { timeZone: 'Europe/Madrid', weekday: 'long', day: 'numeric', month: 'long' })} a las ${hora}`
}
