import { createHash, timingSafeEqual } from 'crypto'
import type { NextApiRequest } from 'next'
import { query } from '@/lib/db'
import { AFECTACIONES, afectacionEmpeora, type Afectacion, type IncidentFields } from '@/lib/retencion/incident-fields'

export type IncidentStatus = 'open' | 'solved' | 'deleted'

export type IncidentRow = {
  id: string
  proyecto_id: string
  error_text: string
  error_hash: string
  payload: unknown
  /** Los cuatro campos que explican el error. Null en las incidencias antiguas o si no los mandan. */
  explicacion: string | null
  posible_solucion: string | null
  afectacion: Afectacion | null
  afectacion_detalle: string | null
  status: IncidentStatus
  occurrences: number
  last_seen_at: Date
  solved_at: Date | null
  created_at: Date
}

const COLS = `id::text, proyecto_id::text, error_text, error_hash, payload,
            explicacion, posible_solucion, afectacion, afectacion_detalle, status,
            occurrences, last_seen_at, solved_at, created_at`

/** De menos a más grave, para comparar en SQL. Constante propia: no lleva nada de fuera. */
const NIVELES = `ARRAY[${AFECTACIONES.map((a) => `'${a}'`).join(',')}]::text[]`

function envSecret(name: string): string | null {
  return process.env[name]?.trim() || null
}

export function incidentsWebhookToken(): string | null {
  return envSecret('RETENCION_INCIDENTS_TOKEN') || envSecret('INGEST_TOKEN') || 'buf-incidents-2026'
}

export function incidentsWebhookUrl(): string {
  const base = (
    process.env.NEXT_PUBLIC_BASE_URL ||
    process.env.APP_BASE_URL ||
    ''
  ).replace(/\/$/, '')
  return `${base || 'https://TU_CRM'}/api/webhooks/incidents`
}

export function incidentsBearerMatches(req: NextApiRequest): boolean {
  const expected = incidentsWebhookToken()
  if (!expected) return false
  const provided = (req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim()
  if (!provided) return false
  const a = createHash('sha256').update(provided).digest()
  const b = createHash('sha256').update(expected).digest()
  return timingSafeEqual(a, b)
}

let incidentsEnsured = false
export async function ensureIncidentsTable(): Promise<void> {
  if (incidentsEnsured) return
  await query(`
    CREATE TABLE IF NOT EXISTS retencion_incidents (
      id            BIGSERIAL PRIMARY KEY,
      proyecto_id   UUID NOT NULL,
      error_text    TEXT NOT NULL,
      error_hash    TEXT NOT NULL,
      payload       JSONB,
      status        TEXT NOT NULL DEFAULT 'open',
      occurrences   INT NOT NULL DEFAULT 1,
      last_seen_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      solved_at     TIMESTAMPTZ,
      created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `)
  await query(`
    CREATE INDEX IF NOT EXISTS retencion_incidents_proyecto_created
      ON retencion_incidents (proyecto_id, created_at DESC)
  `)
  await query(`
    CREATE UNIQUE INDEX IF NOT EXISTS retencion_incidents_open_hash
      ON retencion_incidents (proyecto_id, error_hash)
      WHERE status = 'open'
  `)
  await query(`
    ALTER TABLE retencion_incidents
      ADD COLUMN IF NOT EXISTS last_nagged_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS explicacion TEXT,
      ADD COLUMN IF NOT EXISTS posible_solucion TEXT,
      ADD COLUMN IF NOT EXISTS afectacion TEXT,
      ADD COLUMN IF NOT EXISTS afectacion_detalle TEXT
  `)
  incidentsEnsured = true
}

export function normalizeIncidentError(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim()
}

export function incidentErrorHash(error: string): string {
  const norm = normalizeIncidentError(error).toLowerCase()
  return createHash('sha256').update(norm).digest('hex').slice(0, 32)
}

/**
 * Suma una vez a la incidencia abierta con ese error, si la hay.
 * La explicación y la solución se quedan con lo último que llegó; la afectación, con la peor.
 */
async function bumpOpenIncident(
  proyectoId: string,
  hash: string,
  f: IncidentFields,
  payload: unknown
): Promise<{ incident: IncidentRow; escalated: boolean } | null> {
  const { rows } = await query<IncidentRow & { afectacion_antes: Afectacion | null }>(
    `WITH antes AS (
       SELECT id AS antes_id, afectacion AS afectacion_antes
         FROM retencion_incidents
        WHERE proyecto_id = $1::uuid AND error_hash = $2 AND status = 'open'
        FOR UPDATE
     )
     UPDATE retencion_incidents i
        SET occurrences = occurrences + 1,
            last_seen_at = NOW(),
            payload = $3::jsonb,
            explicacion = COALESCE($4::text, explicacion),
            posible_solucion = COALESCE($5::text, posible_solucion),
            afectacion = (${NIVELES})[GREATEST(array_position(${NIVELES}, afectacion), array_position(${NIVELES}, $6::text))],
            afectacion_detalle = CASE
              WHEN $7::text IS NOT NULL
               AND COALESCE(array_position(${NIVELES}, $6::text), 0) >= COALESCE(array_position(${NIVELES}, afectacion), 0)
              THEN $7::text ELSE afectacion_detalle END
       FROM antes
      WHERE i.id = antes.antes_id
     RETURNING ${COLS}, afectacion_antes`,
    [proyectoId, hash, JSON.stringify(payload ?? null), f.explicacion, f.posibleSolucion, f.afectacion, f.afectacionDetalle]
  )
  if (!rows[0]) return null
  const { afectacion_antes, ...incident } = rows[0]
  return { incident, escalated: afectacionEmpeora(afectacion_antes, incident.afectacion) }
}

export async function ingestIncident(input: {
  proyectoId: string
  fields: IncidentFields
  payload: unknown
}): Promise<{ incident: IncidentRow; notified: boolean; duplicate: boolean; escalated: boolean }> {
  await ensureIncidentsTable()
  const f = input.fields
  if (!f.error.trim()) throw new Error('Falta el campo error')
  const hash = incidentErrorHash(f.error)
  const repetida = (b: { incident: IncidentRow; escalated: boolean }) => ({ ...b, notified: b.escalated, duplicate: true })

  const existing = await bumpOpenIncident(input.proyectoId, hash, f, input.payload)
  if (existing) return repetida(existing)

  try {
    const inserted = await query<IncidentRow>(
      `INSERT INTO retencion_incidents
         (proyecto_id, error_text, error_hash, payload, explicacion, posible_solucion, afectacion, afectacion_detalle, status)
       VALUES ($1::uuid, $2, $3, $4::jsonb, $5, $6, $7, $8, 'open')
       RETURNING ${COLS}`,
      [
        input.proyectoId,
        f.error,
        hash,
        JSON.stringify(input.payload ?? null),
        f.explicacion,
        f.posibleSolucion,
        f.afectacion,
        f.afectacionDetalle,
      ]
    )
    const incident = inserted.rows[0]
    if (!incident) throw new Error('No se pudo guardar la incidencia')
    return { incident, notified: true, duplicate: false, escalated: false }
  } catch (e) {
    // Otro envío igual la ha creado a la vez: se suma a esa
    const code = e && typeof e === 'object' ? (e as { code?: string }).code : ''
    if (code !== '23505') throw e
    const again = await bumpOpenIncident(input.proyectoId, hash, f, input.payload)
    if (!again) throw e
    return repetida(again)
  }
}

export async function listIncidents(proyectoId: string): Promise<IncidentRow[]> {
  await ensureIncidentsTable()
  const { rows } = await query<IncidentRow>(
    `SELECT ${COLS}
       FROM retencion_incidents
      WHERE proyecto_id = $1::uuid AND status <> 'deleted'
      ORDER BY (status = 'open') DESC,
               CASE WHEN status = 'open' THEN COALESCE(array_position(${NIVELES}, afectacion), 0) END DESC,
               last_seen_at DESC
      LIMIT 200`,
    [proyectoId]
  )
  return rows
}

export async function markIncidentSolved(proyectoId: string, id: string): Promise<IncidentRow | null> {
  await ensureIncidentsTable()
  const { rows } = await query<IncidentRow>(
    `UPDATE retencion_incidents
        SET status = 'solved', solved_at = NOW()
      WHERE id = $1 AND proyecto_id = $2::uuid AND status = 'open'
      RETURNING ${COLS}`,
    [id, proyectoId]
  )
  return rows[0] ?? null
}

export async function listOpenIncidentsForWatch(proyectoId: string, limit = 20): Promise<IncidentRow[]> {
  await ensureIncidentsTable()
  const { rows } = await query<IncidentRow>(
    `SELECT ${COLS}
       FROM retencion_incidents
      WHERE proyecto_id = $1::uuid AND status = 'open'
      ORDER BY last_seen_at DESC
      LIMIT $2`,
    [proyectoId, limit]
  )
  return rows
}

/** Incidencias nuevas o actualizadas desde la última pasada del cron. */
export async function listIncidentsSince(
  proyectoId: string,
  sinceIso: string | null,
  limit = 40
): Promise<IncidentRow[]> {
  if (!sinceIso) return listOpenIncidentsForWatch(proyectoId, limit)
  await ensureIncidentsTable()
  const { rows } = await query<IncidentRow>(
    `SELECT ${COLS}
       FROM retencion_incidents
      WHERE proyecto_id = $1::uuid
        AND (last_seen_at > $2::timestamptz OR created_at > $2::timestamptz)
      ORDER BY last_seen_at DESC
      LIMIT $3`,
    [proyectoId, sinceIso, limit]
  )
  return rows
}

export type IncidentStats = {
  open: number
  solved: number
  deleted: number
  /** Avisos recibidos en total (suma de ocurrencias, sin las eliminadas) */
  occurrences: number
  /** La incidencia que más veces ha llegado */
  max_occurrences: number
}

export async function incidentStats(proyectoId: string): Promise<IncidentStats> {
  await ensureIncidentsTable()
  const { rows } = await query<{ status: string; n: number; occ: number; max_occ: number }>(
    `SELECT status, COUNT(*)::int AS n, COALESCE(SUM(occurrences), 0)::int AS occ,
            COALESCE(MAX(occurrences), 0)::int AS max_occ
       FROM retencion_incidents
      WHERE proyecto_id = $1::uuid
      GROUP BY status`,
    [proyectoId]
  )
  const by = (st: string) => rows.find((r) => r.status === st)
  const live = rows.filter((r) => r.status !== 'deleted')
  return {
    open: by('open')?.n ?? 0,
    solved: by('solved')?.n ?? 0,
    deleted: by('deleted')?.n ?? 0,
    occurrences: live.reduce((a, r) => a + r.occ, 0),
    max_occurrences: live.reduce((a, r) => Math.max(a, r.max_occ), 0),
  }
}

/** Elimina una incidencia de la lista (se guarda como eliminada para el recuento). */
export async function deleteIncident(proyectoId: string, id: string): Promise<boolean> {
  await ensureIncidentsTable()
  const { rowCount } = await query(
    `UPDATE retencion_incidents
        SET status = 'deleted', solved_at = COALESCE(solved_at, NOW())
      WHERE id = $1 AND proyecto_id = $2::uuid AND status <> 'deleted'`,
    [id, proyectoId]
  )
  return (rowCount ?? 0) > 0
}
