import { query } from '@/lib/db'
import { ensureVigTables } from './store'
import type { Hallazgo } from './types'

/**
 * Estadísticas por norma: cuántas veces se ha incumplido de verdad, cuántas fueron falsa alarma
 * y cuáles no saltan nunca. Salen de lo que Vigilancia ya guarda (nada se calcula con IA):
 * cada conversación revisada trae sus «hallazgos» (un código de norma por cada fallo o duda) y,
 * si hubo fallo, si un segundo auditor lo confirmó.
 */

export const STATS_DIAS = 30
/** Menos conversaciones revisadas que esto y no se puede decir que una norma «no salta nunca». */
export const MIN_CONVS_PARA_JUZGAR = 40
/** Con menos avisos que esto no se juzga si la norma da falsas alarmas. */
export const MIN_AVISOS_PARA_JUZGAR = 4

export type ConvStatRow = {
  veredicto: string
  verificacion: string | null
  hallazgos: Hallazgo[] | null
  at: string | null
  /** Normas que la dirección dio por mal marcadas en esta conversación */
  corregidas?: string[] | null
}

export type NormaStats = {
  code: string
  /** Conversaciones donde la norma dio un aviso (fallo o duda). */
  avisos: number
  /** El fallo se confirmó (veredicto «incumple»). */
  confirmados: number
  /** Falsa alarma: no lo confirmó un segundo auditor, o la dirección dijo que estaba bien. */
  falsas_alarmas: number
  /** El resto: dudas sin resolver. */
  dudas: number
  ultimo: string | null
}

export type StatsProyecto = {
  dias: number
  /** Conversaciones revisadas en la ventana (sin repetir). */
  revisadas: number
  porNorma: Record<string, NormaStats>
}

/** Lo que se manda a la pantalla por cada norma. */
export type NormaSalud = { stats: NormaStats | null; salud: SaludNorma; lectura: string }

export type SaludNorma = 'sin_datos' | 'no_salta' | 'falsas_alarmas' | 'salta_mucho' | 'normal'

const NO_CONFIRMO = /no lo confirmó/i

/** Agrupa las conversaciones ya leídas de la base de datos. Pura: se prueba sin base de datos. */
export function statsDesdeFilas(rows: ConvStatRow[], dias = STATS_DIAS): StatsProyecto {
  const porNorma: Record<string, NormaStats> = {}
  for (const r of rows) {
    const falsa = !!r.verificacion && NO_CONFIRMO.test(r.verificacion)
    const vistos = new Set<string>()
    for (const h of r.hallazgos || []) {
      const code = (h.codigo || '').trim()
      if (!code || vistos.has(code)) continue
      vistos.add(code)
      const s = (porNorma[code] ||= { code, avisos: 0, confirmados: 0, falsas_alarmas: 0, dudas: 0, ultimo: null })
      s.avisos++
      if (falsa) s.falsas_alarmas++
      else if (r.veredicto === 'incumple') s.confirmados++
      else s.dudas++
      if (r.at && (!s.ultimo || r.at > s.ultimo)) s.ultimo = r.at
    }
    for (const corregida of r.corregidas || []) {
      const code = corregida.trim()
      if (!code || vistos.has(code)) continue
      vistos.add(code)
      const s = (porNorma[code] ||= { code, avisos: 0, confirmados: 0, falsas_alarmas: 0, dudas: 0, ultimo: null })
      s.avisos++
      s.falsas_alarmas++
      if (r.at && (!s.ultimo || r.at > s.ultimo)) s.ultimo = r.at
    }
  }
  return { dias, revisadas: rows.length, porNorma }
}

/**
 * Qué dicen los números de una norma. «no_salta»: con suficientes conversaciones revisadas
 * nunca ha avisado (puede ser buena señal o una norma que no se puede comprobar leyendo).
 * «falsas_alarmas»: la mayoría de sus avisos no se confirman. «salta_mucho»: avisa en más de
 * una de cada cuatro conversaciones.
 */
export function saludNorma(stats: NormaStats | undefined, revisadas: number): SaludNorma {
  const avisos = stats?.avisos ?? 0
  if (avisos === 0) return revisadas >= MIN_CONVS_PARA_JUZGAR ? 'no_salta' : 'sin_datos'
  if (revisadas < 10) return 'sin_datos'
  if (avisos >= MIN_AVISOS_PARA_JUZGAR && (stats?.falsas_alarmas ?? 0) / avisos >= 0.6) return 'falsas_alarmas'
  if (avisos >= MIN_AVISOS_PARA_JUZGAR && avisos / revisadas > 0.25) return 'salta_mucho'
  return 'normal'
}

/** Una frase para el administrador. */
export function lecturaStats(stats: NormaStats | undefined, revisadas: number, dias = STATS_DIAS): string {
  const salud = saludNorma(stats, revisadas)
  const avisos = stats?.avisos ?? 0
  if (salud === 'sin_datos') return `Todavía hay pocas conversaciones revisadas (${revisadas}) para valorarla.`
  if (salud === 'no_salta') return `No ha avisado en ninguna de las ${revisadas} conversaciones revisadas en ${dias} días.`
  const partes = [`${avisos} ${avisos === 1 ? 'aviso' : 'avisos'} en ${revisadas} conversaciones (${dias} días)`]
  if (stats?.confirmados) partes.push(`${stats.confirmados} confirmados`)
  if (stats?.falsas_alarmas) partes.push(`${stats.falsas_alarmas} falsas alarmas`)
  if (stats?.dudas) partes.push(`${stats.dudas} sin resolver`)
  return partes.join(' · ')
}

/** Lo que se le cuenta a la IA al revisar las normas activas. Vacío si no hay datos que valgan. */
export function datosParaIA(stats: NormaStats | undefined, revisadas: number): string | null {
  const salud = saludNorma(stats, revisadas)
  if (salud === 'sin_datos') return null
  return lecturaStats(stats, revisadas)
}

/** Conversaciones revisadas de los últimos días, una sola vez cada una (la última revisión manda). */
export async function listConvStatRows(proyectoId: string, dias = STATS_DIAS): Promise<ConvStatRow[]> {
  await ensureVigTables()
  const { rows } = await query<{ veredicto: string; verificacion: string | null; hallazgos: Hallazgo[] | null; at: Date | string | null; corregidas: string[] | null }>(
    `SELECT DISTINCT ON (c.fuente, c.conv_id) c.veredicto, c.verificacion, c.hallazgos, COALESCE(c.at, r.started_at) AS at, c.correccion->'codigos' AS corregidas
       FROM retencion_vig_convs c
       JOIN retencion_vig_runs r ON r.id = c.run_id
      WHERE c.proyecto_id = $1
        AND r.trigger <> 'prueba'
        AND r.status = 'ok'
        AND c.veredicto <> 'error'
        AND COALESCE(c.at, r.started_at) >= NOW() - ($2::int * INTERVAL '1 day')
      ORDER BY c.fuente, c.conv_id, c.run_id DESC`,
    [proyectoId, dias]
  )
  return rows.map((r) => ({
    veredicto: r.veredicto,
    verificacion: r.verificacion,
    hallazgos: Array.isArray(r.hallazgos) ? r.hallazgos : null,
    at: r.at ? new Date(r.at).toISOString() : null,
    corregidas: Array.isArray(r.corregidas) ? r.corregidas : null,
  }))
}

export async function getStatsProyecto(proyectoId: string, dias = STATS_DIAS): Promise<StatsProyecto> {
  return statsDesdeFilas(await listConvStatRows(proyectoId, dias), dias)
}
