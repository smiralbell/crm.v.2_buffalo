import { query } from '@/lib/db'
import { ensureVigTables } from './store'
import type { Analisis, Contacto, ConvReview, ExamenRevisor, Hallazgo } from './types'

/** Lo que la revisión necesita mirar de días anteriores, y el examen del revisor. */

/** Cuántas conversaciones hubo cada día revisado antes de `antes` (para saber qué es lo normal). */
export async function historialVolumen(proyectoId: string, antes: string): Promise<{ day: string; total: number }[]> {
  await ensureVigTables()
  const { rows } = await query<{ day: string; total: number | null }>(
    `SELECT DISTINCT ON (day) to_char(day, 'YYYY-MM-DD') AS day, (coverage->>'total')::int AS total
       FROM retencion_vig_runs
      WHERE proyecto_id = $1 AND day < $2::date AND day >= $2::date - 45 AND status = 'ok' AND trigger <> 'prueba'
        AND (coverage->>'verificable')::boolean IS TRUE
      ORDER BY day DESC, started_at DESC`,
    [proyectoId, antes]
  )
  return rows.filter((r) => r.total != null).map((r) => ({ day: r.day, total: Number(r.total) }))
}

export type PromesaPendiente = { fuente: string; conv_id: string; at: string | null; analisis: Analisis; contacto: Contacto | null }

/** Conversaciones de las últimas tres semanas con alguna promesa que ya ha vencido y no se ha comprobado. */
export async function promesasVencidas(proyectoId: string, hasta: Date): Promise<PromesaPendiente[]> {
  await ensureVigTables()
  const { rows } = await query<{ fuente: string; conv_id: string; at: Date | null; analisis: Analisis; contacto: Contacto | null }>(
    `SELECT DISTINCT ON (c.fuente, c.conv_id) c.fuente, c.conv_id, c.at, c.analisis, c.contacto
       FROM retencion_vig_convs c JOIN retencion_vig_runs r ON r.id = c.run_id
      WHERE c.proyecto_id = $1 AND r.trigger <> 'prueba' AND r.started_at > NOW() - INTERVAL '21 days'
        AND c.analisis->'promesas' @> '[{"estado":"pendiente"}]'::jsonb
      ORDER BY c.fuente, c.conv_id, c.run_id DESC`,
    [proyectoId]
  )
  return rows
    .filter((r) => r.analisis?.promesas?.some((p) => p.estado === 'pendiente' && Date.parse(p.vence) <= hasta.getTime()))
    .map((r) => ({ ...r, at: r.at ? new Date(r.at).toISOString() : null }))
}

export async function guardarPromesas(proyectoId: string, fuente: string, convId: string, promesas: Analisis['promesas']): Promise<void> {
  await query(
    `UPDATE retencion_vig_convs SET analisis = jsonb_set(analisis, '{promesas}', $4::jsonb)
      WHERE proyecto_id = $1 AND fuente = $2 AND conv_id = $3 AND analisis IS NOT NULL`,
    [proyectoId, fuente, convId, JSON.stringify(promesas)]
  )
}

/** Los fallos de los últimos días (la última revisión de cada conversación), para ver cuáles se repiten. */
export async function convsRecientes(proyectoId: string, dias = 7): Promise<ConvReview[]> {
  await ensureVigTables()
  const { rows } = await query<{ fuente: string; conv_id: string; hallazgos: Hallazgo[] | null; contacto: Contacto | null }>(
    `SELECT DISTINCT ON (c.fuente, c.conv_id) c.fuente, c.conv_id, c.hallazgos, c.contacto
       FROM retencion_vig_convs c JOIN retencion_vig_runs r ON r.id = c.run_id
      WHERE c.proyecto_id = $1 AND r.trigger <> 'prueba' AND r.started_at > NOW() - make_interval(days => $2)
      ORDER BY c.fuente, c.conv_id, c.run_id DESC`,
    [proyectoId, dias]
  )
  return rows.map((r) => ({ ...r, at: null, veredicto: 'incumple', normas: [], gravedad: null, motivo: '', nota: null, resultado: null, mejora: null }))
}

export async function getExamenRevisor(proyectoId: string): Promise<ExamenRevisor | null> {
  await ensureVigTables()
  const { rows } = await query<{ resultado: ExamenRevisor }>(`SELECT resultado FROM retencion_vig_examen WHERE proyecto_id = $1`, [proyectoId])
  return rows[0]?.resultado ?? null
}

export async function saveExamenRevisor(proyectoId: string, e: ExamenRevisor): Promise<void> {
  await ensureVigTables()
  await query(
    `INSERT INTO retencion_vig_examen (proyecto_id, resultado, updated_at) VALUES ($1, $2::jsonb, NOW())
     ON CONFLICT (proyecto_id) DO UPDATE SET resultado = EXCLUDED.resultado, updated_at = NOW()`,
    [proyectoId, JSON.stringify(e)]
  )
}
