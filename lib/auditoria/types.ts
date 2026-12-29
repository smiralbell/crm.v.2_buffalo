/** Tipos de las auditorías con clientes. Sin dependencias de servidor: los usan también las pantallas. */

export type Modalidad = 'videollamada' | 'presencial' | 'sin_definir'
export type EstadoReunion = 'programada' | 'en_curso' | 'terminada' | 'cancelada'
export type EstadoPreauditoria = 'no' | 'pendiente' | 'investigando' | 'lista' | 'error'

export type Fuente = { titulo: string; url: string }

export const AREAS_PREAUDITORIA = [
  { clave: 'origen', nombre: 'Origen del contacto' },
  { clave: 'empresa', nombre: 'Empresa' },
  { clave: 'web', nombre: 'Página web' },
  { clave: 'producto', nombre: 'Producto y venta' },
  { clave: 'departamentos', nombre: 'Departamentos' },
  { clave: 'tecnologia', nombre: 'Tecnología' },
  { clave: 'procesos', nombre: 'Procesos internos' },
  { clave: 'oportunidades', nombre: 'Oportunidades' },
] as const
export type AreaPreauditoria = (typeof AREAS_PREAUDITORIA)[number]['clave']

/** confirmado: lo dice una fuente. deducido: lo suponemos nosotros. */
export type PuntoPreauditoria = { texto: string; certeza: 'confirmado' | 'deducido'; url: string | null }

export type Preauditoria = {
  /** Como mucho 4: es lo que llega por WhatsApp */
  parrafos: string[]
  areas: { clave: AreaPreauditoria; puntos: PuntoPreauditoria[] }[]
  web: string | null
  linkedin: string | null
  fuentes: Fuente[]
  /** Lo que no se ha podido averiguar y conviene preguntar */
  por_preguntar: string[]
  /** false: no se pudo buscar en internet y solo se ha usado lo que hay en el CRM */
  con_internet: boolean
}

export type Reunion = {
  id: string
  lead_id: number
  contact_id: number | null
  nombre: string
  empresa: string | null
  titulo: string
  modalidad: Modalidad
  inicio: string
  fin: string | null
  enlace: string | null
  lugar: string | null
  estado: EstadoReunion
  primera: boolean
  origen: 'google' | 'cal' | 'coldcall' | 'manual'
  preauditoria_estado: EstadoPreauditoria
  preauditoria: Preauditoria | null
  preauditoria_error: string | null
  preauditoria_at: string | null
  avisada_at: string | null
  linkedin_texto: string | null
  empezada_at: string | null
  terminada_at: string | null
  ultimo_segmento_at: string | null
  fireflies_id: string | null
  /** En qué punto quedó al cerrarse; null si no tiene acta */
  clasificacion?: import('./cierre').EstadoCierre | null
}

export type Grabacion = {
  id: string
  orden: number
  estado: 'grabando' | 'pausada' | 'terminada'
  /** micro: presencial. pestana: la videollamada (audio de la pestaña y micro) */
  fuente: 'micro' | 'pestana'
  mime: string
  iniciada_at: string
  terminada_at: string | null
  duracion_ms: number
  bytes: number
  /** Hubo cortes: la transcripción en directo no está completa */
  huecos: boolean
  audio_borrado: boolean
  transcripcion_estado: 'no' | 'en_marcha' | 'lista' | 'error'
  transcripcion_error: string | null
  /** [milisegundo de audio en el que se pausó, cuánto duró la pausa] */
  pausas: Pausa[]
}

export type Pausa = [number, number]

export type EstadoFireflies = {
  configurado: boolean
  estado: 'apagado' | 'buscando' | 'conectando' | 'conectado' | 'error'
  detalle: string | null
}

/** Lo que la sala pregunta cada pocos segundos mientras hay reunión. */
export type Directo = {
  estado: EstadoReunion
  segmentos: import('./segmentos').Segmento[]
  quitados: number[]
  rev: number
  grabaciones: Grabacion[]
  fireflies: EstadoFireflies
  soniox: boolean
  /** Solo viene si ha cambiado desde la versión que tiene la pantalla */
  ficha?: import('./ficha').Ficha
  ficha_version: number
  analizando: boolean
  analisis_error: string | null
  /** Hay IA configurada para rellenar la ficha */
  ia: boolean
}

export const MODALIDAD_LABEL: Record<Modalidad, string> = {
  videollamada: 'Videollamada',
  presencial: 'Presencial',
  sin_definir: 'Sin definir',
}

export const ESTADO_REUNION_LABEL: Record<EstadoReunion, string> = {
  programada: 'Programada',
  en_curso: 'En curso',
  terminada: 'Terminada',
  cancelada: 'Cancelada',
}
