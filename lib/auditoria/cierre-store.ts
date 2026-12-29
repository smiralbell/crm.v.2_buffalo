import { query } from '@/lib/db'
import type { Cierre, EstadoCierre } from './cierre'
import { ensureAuditoriaTables } from './schema'

export type FilaCierre = {
  estado: 'en_marcha' | 'lista' | 'error'
  error: string | null
  datos: Cierre | null
  hay_anterior: boolean
  version: number
  rev: number
  generado_at: string | null
  editado_at: string | null
  editado_por: string | null
}

export async function leerCierre(reunionId: string): Promise<FilaCierre | null> {
  await ensureAuditoriaTables()
  const { rows } = await query<Omit<FilaCierre, 'rev' | 'generado_at' | 'editado_at'> & { rev: string; generado_at: Date | null; editado_at: Date | null }>(
    `SELECT estado, error, datos, anterior IS NOT NULL AS hay_anterior, version, rev, generado_at, editado_at, editado_por FROM auditoria_cierres WHERE reunion_id = $1::uuid`,
    [reunionId]
  )
  const f = rows[0]
  return f ? { ...f, rev: Number(f.rev), generado_at: f.generado_at?.toISOString() ?? null, editado_at: f.editado_at?.toISOString() ?? null } : null
}

/** Hasta dónde llega lo dicho: sirve para saber si el acta se ha quedado atrás. */
export async function revActual(reunionId: string): Promise<number> {
  const { rows } = await query<{ rev: string }>(`SELECT COALESCE(MAX(rev), 0) AS rev FROM auditoria_segmentos WHERE reunion_id = $1::uuid`, [reunionId])
  return Number(rows[0]?.rev ?? 0)
}

export async function reservarCierre(reunionId: string): Promise<boolean> {
  await ensureAuditoriaTables()
  const r = await query(
    `INSERT INTO auditoria_cierres (reunion_id, estado, desde, intentos) VALUES ($1::uuid, 'en_marcha', NOW(), 1)
     ON CONFLICT (reunion_id) DO UPDATE SET estado = 'en_marcha', desde = NOW(), error = NULL, intentos = auditoria_cierres.intentos + 1
       WHERE auditoria_cierres.estado <> 'en_marcha' OR auditoria_cierres.desde < NOW() - INTERVAL '10 minutes'`,
    [reunionId]
  )
  return r.rowCount > 0
}

/** Guarda el acta nueva sobre la versión de la que partía. false: alguien la ha editado mientras tanto. */
export async function guardarCierre(reunionId: string, p: { datos: Cierre; version: number; rev: number; clasificacion: EstadoCierre }): Promise<boolean> {
  const r = await query(
    `UPDATE auditoria_cierres SET anterior = datos, datos = $2::jsonb, version = version + 1, rev = $3, clasificacion = $4, estado = 'lista', error = NULL, intentos = 0, generado_at = NOW()
      WHERE reunion_id = $1::uuid AND version = $5`,
    [reunionId, JSON.stringify(p.datos), p.rev, p.clasificacion, p.version]
  )
  return r.rowCount > 0
}

export async function fallarCierre(reunionId: string, error: string): Promise<void> {
  await query(`UPDATE auditoria_cierres SET estado = CASE WHEN datos IS NULL THEN 'error' ELSE 'lista' END, error = $2 WHERE reunion_id = $1::uuid`, [reunionId, error.slice(0, 300)])
}

export async function cambiarCierre(reunionId: string, por: string, fn: (c: Cierre) => Cierre): Promise<Cierre | null> {
  for (let i = 0; i < 8; i++) {
    const f = await leerCierre(reunionId)
    if (!f?.datos) return null
    const datos = fn(f.datos)
    const r = await query(`UPDATE auditoria_cierres SET datos = $2::jsonb, version = version + 1, editado_at = NOW(), editado_por = $3 WHERE reunion_id = $1::uuid AND version = $4`, [
      reunionId,
      JSON.stringify(datos),
      por,
      f.version,
    ])
    if (r.rowCount) return datos
  }
  throw new Error('El acta está cambiando a la vez en varios sitios')
}

/** Vuelve a la versión de antes de la última actualización (y se puede volver a deshacer). */
export async function deshacerCierre(reunionId: string, por: string): Promise<boolean> {
  const r = await query(
    `UPDATE auditoria_cierres SET datos = anterior, anterior = datos, version = version + 1, editado_at = NOW(), editado_por = $2 WHERE reunion_id = $1::uuid AND anterior IS NOT NULL`,
    [reunionId, por]
  )
  return r.rowCount > 0
}

export async function ponerClasificacion(reunionId: string, c: EstadoCierre): Promise<void> {
  await query(`UPDATE auditoria_cierres SET clasificacion = $2 WHERE reunion_id = $1::uuid AND clasificacion IS DISTINCT FROM $2`, [reunionId, c])
}

/**
 * Reuniones terminadas que hay que cerrar solas: con algo dicho o apuntado, la ficha al día y sin audio por
 * transcribir (si eso se atasca, a los 30 minutos se cierra con lo que haya). Las ya cerradas se rehacen solo
 * si ha llegado la transcripción definitiva y nadie ha tocado el acta.
 */
export async function reunionesPorCerrar(): Promise<string[]> {
  const { rows } = await query<{ id: string }>(
    `SELECT r.id::text FROM auditoria_reuniones r LEFT JOIN auditoria_cierres k ON k.reunion_id = r.id
      WHERE r.estado = 'terminada' AND r.terminada_at > NOW() - INTERVAL '3 days'
        AND (EXISTS (SELECT 1 FROM auditoria_segmentos s WHERE s.reunion_id = r.id AND NOT s.sustituido) OR jsonb_array_length(COALESCE(r.ficha->'datos', '[]'::jsonb)) > 0)
        AND (r.terminada_at < NOW() - INTERVAL '30 minutes' OR (
              NOT EXISTS (SELECT 1 FROM auditoria_segmentos s WHERE s.reunion_id = r.id AND NOT s.sustituido AND s.rev > r.ficha_rev)
          AND NOT EXISTS (SELECT 1 FROM auditoria_grabaciones g WHERE g.reunion_id = r.id AND (g.estado <> 'terminada' OR g.transcripcion_estado = 'en_marcha'))))
        AND (k.reunion_id IS NULL
          OR (k.estado = 'error' AND k.intentos < 4 AND k.desde < NOW() - INTERVAL '5 minutes')
          OR (k.estado = 'en_marcha' AND k.intentos < 4 AND k.desde < NOW() - INTERVAL '10 minutes')
          OR (k.estado = 'lista' AND k.editado_at IS NULL AND k.generado_at < NOW() - INTERVAL '5 minutes' AND k.intentos < 4
              AND k.rev < COALESCE((SELECT MIN(s.rev) FROM auditoria_segmentos s WHERE s.reunion_id = r.id AND NOT s.sustituido), 0)))
      ORDER BY r.terminada_at LIMIT 3`
  )
  return rows.map((r) => r.id)
}
