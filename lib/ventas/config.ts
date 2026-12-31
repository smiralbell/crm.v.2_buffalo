/**
 * Pipeline de ventas 2027: etapas, canales y reglas. Solo constantes y funciones puras
 * (se usan en el servidor y en el navegador).
 */
import type { ChannelKey } from '@/lib/leads/analytics.types'

export const VENTAS_PIPELINE_NAME = 'VENTAS 2027'

/** Desde cuándo cuentan las métricas nuevas (lo anterior no ensucia los números). */
export const VENTAS_DESDE = '2027-01-01'

export type VentasStageKey =
  | 'nuevo'
  | 'contactado'
  | 'r1_agendada'
  | 'r1_hecha'
  | 'r2_agendada'
  | 'propuesta'
  | 'negociacion'
  | 'ganado'
  | 'perdido'

export type VentasStage = {
  key: VentasStageKey
  /** Nombre de la columna en pipeline_stages (es lo que se guarda en pipeline_cards.stage) */
  name: string
  rank: number
  /** Días sin movimiento a partir de los cuales la tarjeta sale como parada (null = sin aviso por días) */
  avisoDias: number | null
  /** Cómo llega una tarjeta a esta etapa */
  como: string
  manual: boolean
}

export const VENTAS_STAGES: VentasStage[] = [
  { key: 'nuevo', name: 'NUEVO', rank: 1, avisoDias: 2, como: 'Web y email entran solos', manual: false },
  { key: 'contactado', name: 'CONTACTADO', rank: 2, avisoDias: 7, como: 'Al registrar un contacto', manual: false },
  { key: 'r1_agendada', name: 'R1 AGENDADA', rank: 3, avisoDias: null, como: 'Al aparecer en el calendario', manual: false },
  { key: 'r1_hecha', name: 'R1 HECHA', rank: 4, avisoDias: 4, como: 'Al pasar la hora y llegar la grabación', manual: false },
  { key: 'r2_agendada', name: 'R2 AGENDADA', rank: 5, avisoDias: null, como: 'Al aparecer en el calendario', manual: false },
  { key: 'propuesta', name: 'PROPUESTA PRESENTADA', rank: 6, avisoDias: 5, como: 'Al hacerse la R2', manual: false },
  { key: 'negociacion', name: 'NEGOCIACIÓN', rank: 7, avisoDias: 7, como: 'Lo decides tú', manual: true },
  { key: 'ganado', name: 'GANADO', rank: 8, avisoDias: null, como: 'Al firmar o cobrar', manual: false },
  { key: 'perdido', name: 'PERDIDO', rank: 0, avisoDias: null, como: 'Siempre con motivo', manual: true },
]

export const STAGE_LABEL: Record<VentasStageKey, string> = {
  nuevo: 'Nuevo',
  contactado: 'Contactado',
  r1_agendada: 'R1 agendada',
  r1_hecha: 'R1 hecha',
  r2_agendada: 'R2 agendada',
  propuesta: 'Propuesta presentada',
  negociacion: 'Negociación',
  ganado: 'Ganado',
  perdido: 'Perdido',
}

export const STAGE_BY_KEY = new Map(VENTAS_STAGES.map((s) => [s.key, s]))

const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .trim()

const STAGE_BY_NAME = new Map(VENTAS_STAGES.map((s) => [norm(s.name), s]))

export function stageOfName(name: string | null | undefined): VentasStage | null {
  if (!name) return null
  return STAGE_BY_NAME.get(norm(name)) ?? null
}

export function stageName(key: VentasStageKey): string {
  return STAGE_BY_KEY.get(key)!.name
}

/** Totales de un desglose: la puesta en marcha y la cuota de la tarjeta son la suma de sus conceptos. */
export function sumaConceptos(conceptos: { setup: number; mensual: number }[]): { setup: number; mensual: number } {
  const r = (n: number) => Math.round(n * 100) / 100
  return {
    setup: r(conceptos.reduce((s, c) => s + (Number(c.setup) || 0), 0)),
    mensual: r(conceptos.reduce((s, c) => s + (Number(c.mensual) || 0), 0)),
  }
}

/** La tarjeta ya terminó: está en Ganado o en Perdido. */
export function esCerrada(stage: string | null | undefined): boolean {
  const k = stageOfName(stage)?.key
  return k === 'ganado' || k === 'perdido'
}

/**
 * De las tarjetas de un contacto (de la más reciente a la más antigua), la que manda:
 * la abierta si hay una; si todas están cerradas, la más reciente.
 */
export function tarjetaDelContacto<T extends { stage: string }>(cards: T[]): T | null {
  return cards.find((c) => !esCerrada(c.stage)) ?? cards[0] ?? null
}

/** Rango de una columna por su nombre (0 si es Perdido o no es de este pipeline). */
export function stageRankOfName(name: string | null | undefined): number {
  return stageOfName(name)?.rank ?? 0
}

// ——— Canales ———

export type VentasCanal = 'email' | 'google' | 'ia' | 'redes' | 'red' | 'paid' | 'otros'

export const VENTAS_CANALES: { id: VentasCanal; label: string; activo: boolean }[] = [
  { id: 'email', label: 'Email', activo: true },
  { id: 'google', label: 'Google (SEO y blog)', activo: true },
  { id: 'ia', label: 'IA (GEO)', activo: true },
  { id: 'redes', label: 'Redes sociales', activo: true },
  { id: 'red', label: 'Red y recomendación', activo: true },
  // Se enseña cuando vuelva a haber anuncios (NEXT_PUBLIC_VENTAS_PAID=1)
  { id: 'paid', label: 'Paid', activo: process.env.NEXT_PUBLIC_VENTAS_PAID === '1' },
  { id: 'otros', label: 'Otros', activo: true },
]

export const canalLabel = (c: VentasCanal) => VENTAS_CANALES.find((x) => x.id === c)?.label ?? 'Otros'

/** Agrupa los canales detallados del CRM en los canales de ventas. */
export function ventasCanalOf(ch: ChannelKey): VentasCanal {
  switch (ch) {
    case 'email':
      return 'email'
    case 'web':
      return 'google'
    case 'ai_search':
      return 'ia'
    case 'instagram':
    case 'linkedin':
    case 'youtube':
    case 'tiktok':
      return 'redes'
    case 'referral':
    case 'event':
    case 'whatsapp':
      return 'red'
    case 'meta_ads':
    case 'google_ads':
      return 'paid'
    default:
      return 'otros'
  }
}

/** Cavviar o Warmbly, si se sabe (por el origen o por la etiqueta de la tarjeta). */
export function herramientaEmail(origen: string | null | undefined, tags: string[] = []): 'cavviar' | 'warmbly' | null {
  const t = `${origen || ''} ${tags.join(' ')}`.toLowerCase()
  if (t.includes('cavviar')) return 'cavviar'
  if (t.includes('warmbly')) return 'warmbly'
  return null
}

/** Etiquetas de tarjeta que usa ventas */
export const TAG_PRUEBA = 'ventas:prueba'
export const tagHerramienta = (h: 'cavviar' | 'warmbly') => `herramienta:${h}`

/** Lo que parece una prueba (solo para proponerlo: nunca se marca solo). */
export function pareceprueba(nombre: string | null | undefined, email: string | null | undefined): boolean {
  const t = `${nombre || ''} ${email || ''}`.toLowerCase()
  return /\bprueba\b|\btest\b|test@|dummy|example\.com/.test(t)
}

// ——— Contactos ———

export const MEDIOS_CONTACTO = [
  { id: 'whatsapp', label: 'WhatsApp' },
  { id: 'llamada', label: 'Llamada' },
  { id: 'email', label: 'Email' },
  { id: 'linkedin', label: 'LinkedIn' },
  { id: 'otro', label: 'Otro' },
] as const

export type MedioContacto = (typeof MEDIOS_CONTACTO)[number]['id']

/** Días entre una fecha y ahora (redondeado hacia abajo). */
export function diasDesde(iso: string | null | undefined, now = new Date()): number | null {
  if (!iso) return null
  const t = new Date(iso).getTime()
  if (Number.isNaN(t)) return null
  return Math.max(0, Math.floor((now.getTime() - t) / 86_400_000))
}

/**
 * ¿Se está pudriendo? (como en Pipedrive): nadie la ha tocado en más días que el aviso de su etapa.
 * «Tocar» = moverla, apuntar un contacto o editarla. El contador vuelve a cero con cualquiera de esas cosas.
 */
export function estaParada(stage: VentasStage | null, diasSinTocar: number | null): boolean {
  if (!stage || stage.avisoDias == null) return false
  return diasSinTocar != null && diasSinTocar > stage.avisoDias
}

// ——— Responsables ———
export const RESPONSABLES = ['Sergi', 'Ekaitz', 'Santi', 'Eddy'] as const
export const RESPONSABLE_DEFECTO = 'Sergi'
export const iniciales = (n: string | null | undefined) =>
  (n || RESPONSABLE_DEFECTO)
    .split(/\s+/)
    .map((x) => x[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()
