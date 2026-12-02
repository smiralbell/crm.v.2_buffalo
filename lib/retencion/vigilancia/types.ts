import type { BrainUsage, Gravedad } from '@/lib/retencion/qa/types'

/**
 * Vigilancia del cliente: un solo flujo al día que cuenta TODAS las conversaciones y
 * llamadas sin IA, las revisa una a una contra las normas y saca un semáforo con reglas fijas.
 */

export type Estado = 'verde' | 'naranja' | 'rojo' | 'gris'

export const ESTADO_EMOJI: Record<Estado, string> = { verde: '🟢', naranja: '🟠', rojo: '🔴', gris: '⚪' }
export const ESTADO_LABEL: Record<Estado, string> = { verde: 'Todo bien', naranja: 'A revisar', rojo: 'Problema', gris: 'Sin verificar' }

/** Cómo se leen las conversaciones de una fuente del MCP (lo detecta la IA una vez y se comprueba). */
export type SourceMap = {
  /** conversaciones, llamadas… (texto libre, para el informe) */
  fuente: string
  servidor: string
  list_tool: string
  /** Argumentos de la lista; admite {desde} {hasta} {desde_fecha} {hasta_fecha} {pagina} {offset} {limite} */
  list_args: Record<string, unknown>
  /** Ruta al array de elementos dentro de la respuesta ("" = la raíz, null = buscarlo solo) */
  items_path: string | null
  id_field: string
  date_field: string | null
  /** La herramienta ya filtra por fecha (si no, se filtra aquí con date_field) */
  date_filter: boolean
  page_mode: 'none' | 'page' | 'offset'
  page_size: number
  detail_tool: string | null
  detail_id_arg: string | null
}

export type VigMapping = {
  sources: SourceMap[]
  /** Si no se pueden contar las conversaciones de un día, por qué (y qué falta en el MCP) */
  problema: string | null
  checked_at: string | null
}

export type VigConfig = {
  enabled: boolean
  mapping: VigMapping | null
  max_conversaciones: number
  /** Modelo de OpenRouter que lee las conversaciones (null = el de por defecto) */
  model: string | null
  /** Segunda lectura de cada incumplimiento por otro auditor antes de darlo por bueno */
  verificar: boolean
}

/** Cada revisión lee las conversaciones nuevas desde la anterior: como mucho, las 200 más recientes. */
export const DEFAULT_VIG_CONFIG: VigConfig = { enabled: false, mapping: null, max_conversaciones: 200, model: null, verificar: true }

/** Una conversación o llamada del día, tal como la cuenta el recuento. */
export type CensusItem = {
  fuente: string
  id: string
  at: string | null
  /** Lo que trae la lista (por si no hay herramienta de detalle) */
  raw: unknown
}

export type Coverage = {
  verificable: boolean
  /** Por qué no se puede verificar, o qué limita la cobertura */
  motivo: string | null
  total: number
  revisadas: number
  sin_leer: number
  /** La lista llegó al tope de páginas o de conversaciones */
  truncado: boolean
  por_fuente: Record<string, number>
  /** Periodo revisado (desde la revisión anterior); falta en las revisiones antiguas */
  desde?: string
  hasta?: string
  /** Cuántas nuevas había en el periodo y si se cogieron solo las más recientes (el tope) */
  encontradas?: number
  recortado?: boolean
}

export type Veredicto = 'bien' | 'incumple' | 'dudosa' | 'error'

export type ConvReview = {
  fuente: string
  conv_id: string
  at: string | null
  veredicto: Veredicto
  normas: string[]
  gravedad: Gravedad | null
  motivo: string
  nota: number | null
  resultado: string | null
  mejora: string | null
  /** Cita literal de la conversación que prueba el incumplimiento (comprobada contra el texto) */
  evidencia?: string | null
  /** Lo que dijo la segunda lectura del incumplimiento */
  verificacion?: string | null
}

export type DayMetrics = {
  conversaciones: number
  revisadas: number
  bien: number
  incumplen: number
  dudosas: number
  sin_leer: number
  nota_media: number | null
  normas_comprobadas: number
  incidencias_abiertas: number
  incidencias_nuevas: number
  tickets_abiertos: number
  tickets_urgentes: number
  por_resultado: Record<string, number>
}

export type VigRun = {
  id: string
  day: string
  /** «prueba»: una revisión de ensayo (últimas N conversaciones); no cuenta para el semáforo, el parte ni la semana */
  trigger: 'manual' | 'cron' | 'prueba'
  status: 'running' | 'ok' | 'error' | 'stopped'
  estado: Estado | null
  razones: string[]
  coverage: Coverage | null
  metrics: DayMetrics | null
  progress: { done: number; total: number } | null
  usage: BrainUsage | null
  error: string | null
  started_at: string
  finished_at: string | null
}

export type WeeklyItem = {
  titulo: string
  detalle: string
  conversaciones: string[]
  impacto: Gravedad
  esfuerzo: Gravedad
  norma_propuesta: string | null
}

export type WeeklyOutput = {
  estado: Estado
  resumen: string
  numeros: Record<string, string | number>
  fallos: string[]
  calidad: string[]
  bien: string[]
  mejoras: WeeklyItem[]
  proximos_pasos: string[]
}

export type VigWeekly = {
  id: string
  week_start: string
  status: 'running' | 'ok' | 'error' | 'stopped'
  output: WeeklyOutput | null
  usage: BrainUsage | null
  error: string | null
  started_at: string
  finished_at: string | null
}
