import type { ChannelKey } from '@/lib/leads/analytics.types'
import type { VentasCanal, VentasStageKey } from '@/lib/ventas/config'

/** Una línea del desglose de una tarjeta: lo que se vende, su puesta en marcha y su cuota */
export type Concepto = { nombre: string; setup: number; mensual: number }

export type VentasCard = {
  id: string
  contact_id: number
  lead_id: number | null
  nombre: string
  empresa: string | null
  email: string | null
  telefono: string | null
  stage: VentasStageKey
  stage_name: string
  amount: number
  mensualidad: number | null
  /** Desglose de lo que se vende. Si hay conceptos, importe y mensualidad son su suma */
  conceptos: Concepto[]
  notas: string | null
  created_at: string
  dias_en_etapa: number | null
  ultimo_contacto: { at: string; by: string | null; medio: string | null } | null
  dias_ultimo_contacto: number | null
  reunion: { tipo: string; start: string } | null
  /** Canal agrupado (el que cuenta en métricas) */
  canal: VentasCanal
  /** «Cómo nos conoció» detallado: confirmado a mano o, si no, el automático */
  canal_detalle: ChannelKey
  canal_detalle_label: string
  /** Origen técnico del lead (por dónde entró, lo pone el sistema) */
  origen: string | null
  /** Por dónde contactó (atribución manual) */
  via: string | null
  herramienta: 'cavviar' | 'warmbly' | null
  es_prueba: boolean
  /** Cliente que repite (ampliación): mismo pipeline, otro color, no cuenta como captación */
  repite: boolean
  motivo: string | null
  motivo_nota: string | null
  /** Se está pudriendo: nadie la ha tocado en más días que el aviso de su etapa */
  parada: boolean
  dias_sin_tocar: number | null
  proximo_paso: string | null
  proximo_fecha: string | null
  /** El próximo paso ya tenía que haberse hecho */
  vencido: boolean
  responsable: string
  tags: string[]
}

export type VentasBoard = {
  pipeline_id: string
  stages: { key: VentasStageKey; name: string; avisoDias: number | null; como: string; manual: boolean }[]
  cards: VentasCard[]
  pruebas: number
}

export type CanalFila = {
  canal: VentasCanal
  label: string
  leads: number
  r1: number
  r2: number
  ganados: number
  euros: number
  coste_trimestre: number | null
  clientes_trimestre: number
}

export type VentasPanel = {
  desde: string
  hasta: string
  kpis: {
    leads: { valor: number; antes: number }
    r1: { valor: number; antes: number }
    ganados: { valor: number; antes: number }
    euros: { setup: number; mrr: number; antes: number }
    /** Clientes que repiten (ampliaciones) ganados en esas fechas: van aparte de la captación */
    repite: { ganados: number; setup: number; mrr: number }
  }
  embudo: { leads: number; r1: number; r2: number; ganados: number }
  canales: CanalFila[]
  motivos: { id: string; label: string; n: number }[]
  objetivos: { clave: string; label: string; objetivo: number | null; valor: number }[]
  period: string
}
