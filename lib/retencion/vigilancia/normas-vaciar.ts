import { query } from '@/lib/db'
import { cerrarAvisosAbiertos, reabrirAvisos } from '@/lib/retencion/qa/norma-avisos'
import { ensureQaTables } from '@/lib/retencion/qa/store'
import type { UnifItem } from './normas-filtro'
import { ensureNormasTables } from './normas-store'

/**
 * Vaciar las normas de un proyecto para empezar de cero: salen las normas, las referencias, las propuestas
 * sin decidir, los puntos del filtro por decidir y los avisos. Los textos y las tareas que metió el equipo se
 * quedan. No se pierde nada: se apunta cómo estaba todo y se puede deshacer.
 */

export type Vaciado = { id: string; autor: string; cuando: string; normas: number; referencias: number; propuestas: number }

type Datos = {
  normas: { id: string; estado: string }[]
  propuestas: { id: string; estado: string; origen_ref: string | null }[]
  referencias: { texto: string; fuentes: unknown; unif_id: string | null; created_at: string }[]
  filtro: { id: string; items: UnifItem[] } | null
  fuentes: string[]
  avisos: string[]
  /** Cambios del repositorio que ya habían pasado por el filtro: al vaciar vuelven a estar sin leer */
  cambios?: string[]
}

/** Un motivo que se le puede enseñar tal cual a la persona. */
export class VaciarError extends Error {}

let ensured: Promise<void> | null = null

function ensureVaciadoTables(): Promise<void> {
  if (!ensured) {
    ensured = (async () => {
      await Promise.all([ensureQaTables(), ensureNormasTables()])
      await query(`
        CREATE TABLE IF NOT EXISTS retencion_norma_vaciados (
          id           BIGSERIAL PRIMARY KEY,
          proyecto_id  UUID NOT NULL,
          datos        JSONB NOT NULL,
          autor        TEXT,
          created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          deshecho_at  TIMESTAMPTZ
        )`)
      await query(`CREATE INDEX IF NOT EXISTS retencion_norma_vaciados_proyecto ON retencion_norma_vaciados (proyecto_id, created_at DESC)`)
    })().catch((e) => {
      ensured = null
      throw e
    })
  }
  return ensured
}

const porDecidir = (items: UnifItem[]) => items.filter((i) => i.decision === 'pendiente').length

function resumen(r: { id: string; autor: string | null; created_at: Date | string; datos: Datos }): Vaciado {
  const d = r.datos
  return {
    id: String(r.id),
    autor: r.autor || 'Alguien',
    cuando: new Date(r.created_at).toISOString(),
    normas: d.normas.filter((n) => n.estado === 'activa').length,
    referencias: d.referencias.length,
    propuestas: d.propuestas.filter((p) => p.estado === 'pendiente').length + (d.filtro ? porDecidir(d.filtro.items) : 0),
  }
}

export async function vaciarNormas(proyectoId: string, autor: string): Promise<Vaciado> {
  await ensureVaciadoTables()
  const enMarcha = await query(
    `SELECT 1 FROM retencion_norma_unif WHERE proyecto_id = $1 AND status = 'running' AND COALESCE(heartbeat_at, started_at) > NOW() - INTERVAL '10 minutes' LIMIT 1`,
    [proyectoId]
  )
  if (enMarcha.rows.length) throw new VaciarError('El filtro está en marcha. Páralo o espera a que termine.')

  const [normas, propuestas, referencias, filtros, fuentes, avisos] = await Promise.all([
    query<Datos['normas'][number]>(`SELECT id::text, estado FROM retencion_qa_rules WHERE proyecto_id = $1 AND estado <> 'vaciada'`, [proyectoId]),
    // Las del cerebro salen todas (también las ya decididas) para que un rastreo nuevo pueda volver a proponerlas.
    query<Datos['propuestas'][number]>(
      `SELECT id::text, estado, origen_ref FROM retencion_qa_inbox WHERE proyecto_id = $1 AND estado <> 'vaciada' AND (estado = 'pendiente' OR origen = 'cerebro')`,
      [proyectoId]
    ),
    query<Datos['referencias'][number]>(`SELECT texto, fuentes, unif_id::text, created_at FROM retencion_norma_refs WHERE proyecto_id = $1`, [proyectoId]),
    query<{ id: string; items: UnifItem[] }>(`SELECT id::text, items FROM retencion_norma_unif WHERE proyecto_id = $1 ORDER BY started_at DESC LIMIT 1`, [proyectoId]),
    query<{ id: string }>(`SELECT id::text FROM retencion_norma_fuentes WHERE proyecto_id = $1 AND tipo = 'propuestas' AND incluida`, [proyectoId]),
    // La tabla de avisos puede no existir todavía.
    query<{ id: string }>(`SELECT id::text FROM retencion_qa_norma_avisos WHERE proyecto_id = $1 AND estado = 'abierto'`, [proyectoId]).catch(() => ({ rows: [] as { id: string }[] })),
  ])

  const cambios = await query<{ id: string }>(`SELECT id::text FROM retencion_norma_fuentes WHERE proyecto_id = $1 AND tipo = 'repo' AND filtrada_at IS NOT NULL`, [proyectoId])

  const ultimo = filtros.rows[0]
  const filtro = ultimo && Array.isArray(ultimo.items) && porDecidir(ultimo.items) ? { id: ultimo.id, items: ultimo.items } : null
  const datos: Datos = {
    normas: normas.rows,
    propuestas: propuestas.rows,
    referencias: referencias.rows,
    filtro,
    fuentes: fuentes.rows.map((f) => f.id),
    avisos: avisos.rows.map((a) => a.id),
    cambios: cambios.rows.map((c) => c.id),
  }
  if (!datos.normas.length && !datos.referencias.length && !datos.filtro && !datos.fuentes.length && !datos.propuestas.some((p) => p.estado === 'pendiente')) {
    throw new VaciarError('No hay nada que vaciar.')
  }

  // Primero se apunta cómo estaba todo: si algo falla a medias, se puede deshacer.
  const ins = await query<{ id: string; autor: string | null; created_at: Date; datos: Datos }>(
    `INSERT INTO retencion_norma_vaciados (proyecto_id, datos, autor) VALUES ($1, $2::jsonb, $3) RETURNING id::text, autor, created_at, datos`,
    [proyectoId, JSON.stringify(datos), autor.slice(0, 120)]
  )

  if (datos.normas.length) {
    await query(`UPDATE retencion_qa_rules SET estado = 'vaciada', updated_at = NOW() WHERE proyecto_id = $1 AND id = ANY($2::bigint[])`, [proyectoId, datos.normas.map((n) => n.id)])
  }
  if (datos.propuestas.length) {
    await query(
      `UPDATE retencion_qa_inbox SET estado = 'vaciada', origen_ref = CASE WHEN origen = 'cerebro' THEN NULL ELSE origen_ref END WHERE proyecto_id = $1 AND id = ANY($2::bigint[])`,
      [proyectoId, datos.propuestas.map((p) => p.id)]
    )
  }
  if (datos.referencias.length) await query(`DELETE FROM retencion_norma_refs WHERE proyecto_id = $1`, [proyectoId])
  if (datos.filtro) {
    const items = datos.filtro.items.map((i) => (i.decision === 'pendiente' ? { ...i, decision: 'descartada' as const } : i))
    await query(`UPDATE retencion_norma_unif SET items = $3::jsonb WHERE proyecto_id = $1 AND id = $2`, [proyectoId, datos.filtro.id, JSON.stringify(items)])
  }
  if (datos.fuentes.length) await query(`UPDATE retencion_norma_fuentes SET incluida = FALSE, updated_at = NOW() WHERE proyecto_id = $1 AND id = ANY($2::bigint[])`, [proyectoId, datos.fuentes])
  if (datos.avisos.length) await cerrarAvisosAbiertos(proyectoId)
  if (datos.cambios?.length) await query(`UPDATE retencion_norma_fuentes SET filtrada_at = NULL WHERE proyecto_id = $1 AND id = ANY($2::bigint[])`, [proyectoId, datos.cambios])

  return resumen(ins.rows[0])
}

/** El último vaciado que todavía se puede deshacer. */
export async function ultimoVaciado(proyectoId: string): Promise<Vaciado | null> {
  await ensureVaciadoTables()
  const { rows } = await query<{ id: string; autor: string | null; created_at: Date; datos: Datos }>(
    `SELECT id::text, autor, created_at, datos FROM retencion_norma_vaciados WHERE proyecto_id = $1 AND deshecho_at IS NULL ORDER BY created_at DESC, id DESC LIMIT 1`,
    [proyectoId]
  )
  return rows[0] ? resumen(rows[0]) : null
}

/** Deja todo como estaba antes de vaciar. Lo que se haya creado después se queda también. */
export async function deshacerVaciado(proyectoId: string, id: string): Promise<void> {
  await ensureVaciadoTables()
  // Se marca primero: dos clics seguidos no recuperan las cosas dos veces.
  const { rows } = await query<{ datos: Datos }>(
    `UPDATE retencion_norma_vaciados SET deshecho_at = NOW() WHERE proyecto_id = $1 AND id = $2 AND deshecho_at IS NULL RETURNING datos`,
    [proyectoId, id]
  )
  const d = rows[0]?.datos
  if (!d) throw new VaciarError('Ese vaciado ya estaba deshecho.')
  try {
    for (const estado of Array.from(new Set(d.normas.map((n) => n.estado)))) {
      await query(`UPDATE retencion_qa_rules SET estado = $3, updated_at = NOW() WHERE proyecto_id = $1 AND id = ANY($2::bigint[]) AND estado = 'vaciada'`, [
        proyectoId,
        d.normas.filter((n) => n.estado === estado).map((n) => n.id),
        estado,
      ])
    }
    for (const p of d.propuestas) {
      // Si un rastreo posterior ya la volvió a proponer, la antigua vuelve sin su referencia (no puede haber dos iguales).
      await query(
        `UPDATE retencion_qa_inbox AS i SET estado = $3,
            origen_ref = COALESCE(i.origen_ref, CASE WHEN EXISTS (SELECT 1 FROM retencion_qa_inbox o WHERE o.proyecto_id = i.proyecto_id AND o.origen = i.origen AND o.origen_ref = $4::text) THEN NULL ELSE $4::text END)
          WHERE i.proyecto_id = $1 AND i.id = $2 AND i.estado = 'vaciada'`,
        [proyectoId, p.id, p.estado, p.origen_ref]
      )
    }
    for (const r of d.referencias) {
      await query(`INSERT INTO retencion_norma_refs (proyecto_id, texto, fuentes, unif_id, created_at) VALUES ($1, $2, $3::jsonb, $4, $5)`, [
        proyectoId,
        r.texto,
        JSON.stringify(r.fuentes ?? []),
        r.unif_id,
        r.created_at,
      ])
    }
    if (d.filtro) await query(`UPDATE retencion_norma_unif SET items = $3::jsonb WHERE proyecto_id = $1 AND id = $2`, [proyectoId, d.filtro.id, JSON.stringify(d.filtro.items)])
    if (d.fuentes.length) await query(`UPDATE retencion_norma_fuentes SET incluida = TRUE, updated_at = NOW() WHERE proyecto_id = $1 AND id = ANY($2::bigint[])`, [proyectoId, d.fuentes])
    await reabrirAvisos(proyectoId, d.avisos)
    if (d.cambios?.length) await query(`UPDATE retencion_norma_fuentes SET filtrada_at = NOW() WHERE proyecto_id = $1 AND id = ANY($2::bigint[])`, [proyectoId, d.cambios])
  } catch (e) {
    await query(`UPDATE retencion_norma_vaciados SET deshecho_at = NULL WHERE proyecto_id = $1 AND id = $2`, [proyectoId, id]).catch(() => undefined)
    throw e
  }
}
