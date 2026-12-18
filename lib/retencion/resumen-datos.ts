import { query } from '@/lib/db'
import { dominioDeCorreo, limpiarDominio } from './marca'
import { resumirProyecto, SIN_DATOS, type DatosResumen, type ResumenProyecto } from './resumen'
import type { Coverage, DayMetrics, Estado } from './vigilancia/types'

/**
 * Una tabla que aún no existe (se crean al usarlas) es que no hay nada: sale vacía.
 * Cualquier otro fallo se lanza: decir «nada abierto» sin haberlo podido mirar sería mentir.
 */
async function filas<T extends Record<string, unknown>>(sql: string, ids: string[]): Promise<T[]> {
  try {
    return (await query<T>(sql, [ids])).rows
  } catch (e) {
    if ((e as { code?: string })?.code === '42P01') return []
    throw e
  }
}

const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null)

/** El estado de ahora de varios proyectos, con una consulta por tabla. */
export async function resumenDeProyectos(ids: string[]): Promise<Map<string, ResumenProyecto>> {
  if (!ids.length) return new Map()
  const [incidencias, tickets, mcp, config, revisiones, consultas] = await Promise.all([
    filas<{ id: string; n: number }>(
      `SELECT proyecto_id::text AS id, COUNT(*)::int AS n FROM retencion_incidents
        WHERE proyecto_id::text = ANY($1::text[]) AND status = 'open' GROUP BY 1`,
      ids
    ),
    filas<{ id: string; n: number; urgentes: number }>(
      `SELECT project_id::text AS id, COUNT(*)::int AS n, COUNT(*) FILTER (WHERE priority IN ('high','critical'))::int AS urgentes
         FROM tickets WHERE project_id::text = ANY($1::text[]) AND status IN ('open','in_progress') GROUP BY 1`,
      ids
    ),
    filas<{ id: string; n: number; fallo: number; pendiente: number }>(
      `SELECT proyecto_id::text AS id, COUNT(*)::int AS n, COUNT(*) FILTER (WHERE estado IN ('error','bloqueado'))::int AS fallo,
              COUNT(*) FILTER (WHERE estado = 'pendiente')::int AS pendiente
         FROM retencion_mcp_servers WHERE proyecto_id::text = ANY($1::text[]) GROUP BY 1`,
      ids
    ),
    filas<{ id: string }>(`SELECT proyecto_id::text AS id FROM retencion_vig_config WHERE proyecto_id::text = ANY($1::text[]) AND enabled`, ids),
    // La última terminada; una prueba solo cuenta si no hay ninguna de verdad (como elegirRevision)
    filas<{ id: string; day: string; at: Date; estado: Estado | null; razones: unknown; coverage: Coverage | null; metrics: DayMetrics | null }>(
      `SELECT DISTINCT ON (proyecto_id) proyecto_id::text AS id, day::text AS day, COALESCE(finished_at, started_at) AS at,
              estado, razones, coverage, metrics
         FROM retencion_vig_runs
        WHERE proyecto_id::text = ANY($1::text[]) AND status = 'ok'
        ORDER BY proyecto_id, (trigger = 'prueba'), day DESC, started_at DESC`,
      ids
    ),
    filas<{ id: string; at: Date }>(
      `SELECT proyecto_id::text AS id, MAX(at) AS at FROM retencion_vig_convs
        WHERE proyecto_id::text = ANY($1::text[]) AND at <= NOW() GROUP BY 1`,
      ids
    ),
  ])

  return new Map(
    ids.map((id) => {
      const de = <T extends { id: string }>(l: T[]) => l.find((x) => x.id === id)
      const t = de(tickets)
      const m = de(mcp)
      const r = de(revisiones)
      const datos: DatosResumen = {
        ...SIN_DATOS,
        incidencias: de(incidencias)?.n ?? 0,
        tickets: t?.n ?? 0,
        tickets_urgentes: t?.urgentes ?? 0,
        mcp: m?.n ?? 0,
        mcp_con_fallo: m?.fallo ?? 0,
        mcp_sin_sesion: m?.pendiente ?? 0,
        ultima_consulta: iso(de(consultas)?.at),
        vigilancia_activa: Boolean(de(config)),
        revision: r
          ? {
              dia: r.day,
              at: iso(r.at) as string,
              estado: r.estado,
              razones: Array.isArray(r.razones) ? (r.razones as string[]) : [],
              total: r.coverage?.total ?? null,
              revisadas: r.coverage?.revisadas ?? null,
              verificable: r.coverage?.verificable !== false,
              motivo: r.coverage?.motivo ?? null,
              avisos: (r.metrics?.incumplen ?? 0) + (r.metrics?.dudosas ?? 0),
            }
          : null,
      }
      return [id, resumirProyecto(datos)]
    })
  )
}

/* ───────────── la web de cada cliente ───────────── */

let ensured: Promise<unknown> | null = null
function ensureMarca() {
  ensured ??= query(`
    CREATE TABLE IF NOT EXISTS retencion_marca (
      proyecto_id UUID PRIMARY KEY,
      dominio     TEXT NOT NULL,
      updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`).catch((e) => {
    ensured = null
    throw e
  })
  return ensured
}

/** La web puesta a mano o, si no hay, la del correo de empresa del contacto. */
export async function dominiosDeCliente(ids: string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map()
  await ensureMarca().catch(() => undefined)
  const [puestos, correos] = await Promise.all([
    filas<{ id: string; dominio: string }>(`SELECT proyecto_id::text AS id, dominio FROM retencion_marca WHERE proyecto_id::text = ANY($1::text[])`, ids),
    filas<{ id: string; lead: string | null; proyecto: string | null }>(
      `SELECT p.id::text AS id, cl.email AS lead, cp.email AS proyecto
         FROM proyectos p
         LEFT JOIN leads l ON l.id = p.lead_id
         LEFT JOIN contacts cl ON cl.id = l.contact_id
         LEFT JOIN contacts cp ON cp.id = p.contact_id
        WHERE p.id::text = ANY($1::text[])`,
      ids
    ),
  ])
  const out = new Map<string, string>()
  for (const c of correos) {
    const d = dominioDeCorreo(c.lead) || dominioDeCorreo(c.proyecto)
    if (d) out.set(c.id, d)
  }
  for (const p of puestos) {
    const d = limpiarDominio(p.dominio)
    if (d) out.set(p.id, d)
  }
  return out
}

/** Guarda la web puesta a mano; null la quita y vuelve a la del correo. */
export async function guardarDominio(proyectoId: string, dominio: string | null): Promise<void> {
  await ensureMarca()
  if (!dominio) {
    await query(`DELETE FROM retencion_marca WHERE proyecto_id = $1::uuid`, [proyectoId])
    return
  }
  await query(
    `INSERT INTO retencion_marca (proyecto_id, dominio) VALUES ($1::uuid, $2)
     ON CONFLICT (proyecto_id) DO UPDATE SET dominio = EXCLUDED.dominio, updated_at = NOW()`,
    [proyectoId, dominio]
  )
}
