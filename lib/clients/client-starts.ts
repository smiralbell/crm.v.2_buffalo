import { getPool } from '@/lib/db'

/**
 * Cuándo pasó cada lead a ser cliente, sin contar pagos (eso lo añade Analítica con la 1ª factura cobrada):
 *  - tiene proyecto Buffalo en marcha (Gestión de proyectos): fecha de inicio, puesta en marcha o alta;
 *  - ha firmado (estado «cerrado» o «activo»): primera vez que su tarjeta llegó a CONTRATO FIRMADO o más allá,
 *    o, si no hay registro, la última actualización del lead.
 * Cliente = lo primero que pase de: proyecto, firma o pago.
 */
export async function loadClientStarts(): Promise<Map<number, number>> {
  const out = new Map<number, number>()
  const keep = (id: number, d: Date | string | null) => {
    if (d == null) return
    const ms = new Date(d).getTime()
    if (Number.isNaN(ms)) return
    const cur = out.get(id)
    if (cur == null || ms < cur) out.set(id, ms)
  }
  const pool = getPool()

  const projects = await pool.query<{ lead_id: number; at: Date }>(
    `SELECT lead_id, COALESCE(fecha_inicio_real::timestamp, launched_at::timestamp, created_at) AS at
       FROM proyectos
      WHERE es_buffalo = TRUE AND lead_id IS NOT NULL AND status <> 'churned'`
  )
  for (const r of projects.rows) keep(r.lead_id, r.at)

  const signed = await pool.query<{ id: number; contact_id: number; updated_at: Date }>(
    `SELECT id, contact_id, updated_at FROM leads WHERE estado IN ('cerrado', 'activo')`
  )
  if (signed.rows.length) {
    const firstSigned = new Map<number, Date>()
    try {
      const { rows } = await pool.query<{ contact_id: number; at: Date }>(
        `SELECT contact_id, MIN(at) AS at FROM marketing_stage_events
          WHERE contact_id = ANY($1::int[])
            AND (upper(to_stage) ~ '(CONTRATO.*FIRM|FACTURA|ONBOARDING|DESARROLLO|ACTIVO|CERRADO|GANADO)')
          GROUP BY contact_id`,
        [signed.rows.map((r) => r.contact_id)]
      )
      for (const r of rows) firstSigned.set(r.contact_id, r.at)
    } catch {
      // Sin tabla de movimientos: se usa la fecha del lead
    }
    for (const r of signed.rows) keep(r.id, firstSigned.get(r.contact_id) ?? r.updated_at)
  }
  return out
}
