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
