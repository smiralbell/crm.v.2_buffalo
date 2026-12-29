import { query } from '@/lib/db'
import { clavePrograma, type ApiGuardada, type CorreoFabricante, type InvestigacionApi } from './apis'
import { ensureAuditoriaTables } from './schema'

/** Biblioteca de APIs: una investigación por programa, compartida entre todas las auditorías. */

type Fila = Omit<ApiGuardada, 'investigada_at' | 'created_at' | 'pedidas' | 'usos'> & { investigada_at: Date | null; created_at: Date; pedidas: string[] | null; usos: ApiGuardada['usos'] | null }

const COLS = `a.id::text, a.programa, a.url, a.pedidas, a.estado, a.error, a.datos, a.correo, a.investigada_at, a.created_at,
  (SELECT jsonb_agg(jsonb_build_object('reunion_id', r.id, 'lead_id', r.lead_id, 'nombre', COALESCE(NULLIF(TRIM(c.empresa), ''), NULLIF(TRIM(c.nombre), ''), 'Lead ' || r.lead_id)) ORDER BY u.created_at DESC)
     FROM auditoria_api_usos u JOIN auditoria_reuniones r ON r.id = u.reunion_id JOIN leads l ON l.id = r.lead_id LEFT JOIN contacts c ON c.id = l.contact_id
    WHERE u.api_id = a.id) AS usos`

const aDto = (f: Fila): ApiGuardada => ({
  ...f,
  pedidas: f.pedidas || [],
  usos: f.usos || [],
  investigada_at: f.investigada_at ? new Date(f.investigada_at).toISOString() : null,
  created_at: new Date(f.created_at).toISOString(),
})

export async function listarApis(o: { reunionId?: string; ids?: string[] } = {}): Promise<ApiGuardada[]> {
  await ensureAuditoriaTables()
  const { rows } = await query<Fila>(
    `SELECT ${COLS} FROM auditoria_apis a
      WHERE ($1::uuid IS NULL OR EXISTS (SELECT 1 FROM auditoria_api_usos u WHERE u.api_id = a.id AND u.reunion_id = $1::uuid))
        AND ($2::uuid[] IS NULL OR a.id = ANY($2::uuid[]))
      ORDER BY COALESCE(a.investigada_at, a.created_at) DESC LIMIT 500`,
    [o.reunionId ?? null, o.ids ?? null]
  )
  return rows.map(aDto)
}

export const leerApi = async (id: string): Promise<ApiGuardada | null> => (/^[0-9a-f-]{36}$/i.test(id) ? ((await listarApis({ ids: [id] }))[0] ?? null) : null)

export async function apiDePrograma(programa: string): Promise<ApiGuardada | null> {
  await ensureAuditoriaTables()
  const { rows } = await query<Fila>(`SELECT ${COLS} FROM auditoria_apis a WHERE a.clave = $1`, [clavePrograma(programa)])
  return rows[0] ? aDto(rows[0]) : null
}

/** Crea el programa en la biblioteca o suma las operaciones que ahora interesan. */
export async function apuntarPrograma(p: { programa: string; url: string | null; operaciones: string[]; por: string }): Promise<ApiGuardada> {
  await ensureAuditoriaTables()
  await query(
    `INSERT INTO auditoria_apis (clave, programa, url, pedidas, creada_por) VALUES ($1, $2, $3, $4::text[], $5)
     ON CONFLICT (clave) DO UPDATE SET url = COALESCE(EXCLUDED.url, auditoria_apis.url),
       pedidas = ARRAY(SELECT DISTINCT x FROM UNNEST(auditoria_apis.pedidas || EXCLUDED.pedidas) x)`,
    [clavePrograma(p.programa), p.programa, p.url, p.operaciones, p.por]
  )
  return (await apiDePrograma(p.programa))!
}

export async function apuntarUso(apiId: string, reunionId: string): Promise<void> {
  await query(`INSERT INTO auditoria_api_usos (api_id, reunion_id) VALUES ($1::uuid, $2::uuid) ON CONFLICT DO NOTHING`, [apiId, reunionId])
}

/** Reserva la investigación. Una que lleva 12 minutos se da por colgada (servidor reiniciado). */
export async function reservarApi(id: string): Promise<boolean> {
  const r = await query(
    `UPDATE auditoria_apis SET estado = 'en_marcha', desde = NOW(), error = NULL, intentos = intentos + 1
      WHERE id = $1::uuid AND (estado <> 'en_marcha' OR desde IS NULL OR desde < NOW() - INTERVAL '12 minutes')`,
    [id]
  )
  return r.rowCount > 0
}

export async function guardarApi(id: string, datos: InvestigacionApi): Promise<void> {
  // Lo anterior no se pierde: se guardan las 5 últimas versiones
  await query(
    `UPDATE auditoria_apis SET anteriores = CASE WHEN datos IS NULL THEN anteriores ELSE (
              SELECT COALESCE(jsonb_agg(x ORDER BY n), '[]'::jsonb) FROM (
                SELECT x, n FROM jsonb_array_elements(jsonb_build_array(jsonb_build_object('en', investigada_at, 'datos', datos)) || anteriores) WITH ORDINALITY t(x, n) WHERE n <= 5) s) END,
            datos = $2::jsonb, estado = 'lista', error = NULL, investigada_at = NOW(), intentos = 0 WHERE id = $1::uuid`,
    [id, JSON.stringify(datos)]
  )
}

/** Cambios a mano (marcar como probado): no cuentan como investigación nueva. */
export async function editarApi(id: string, datos: InvestigacionApi): Promise<void> {
  await query(`UPDATE auditoria_apis SET datos = $2::jsonb WHERE id = $1::uuid`, [id, JSON.stringify(datos)])
}

export async function fallarApi(id: string, error: string): Promise<void> {
  await query(`UPDATE auditoria_apis SET estado = CASE WHEN datos IS NULL THEN 'error' ELSE 'lista' END, error = $2 WHERE id = $1::uuid`, [id, error.slice(0, 300)])
}

export async function guardarCorreo(id: string, correo: CorreoFabricante): Promise<void> {
  await query(`UPDATE auditoria_apis SET correo = $2::jsonb WHERE id = $1::uuid`, [id, JSON.stringify(correo)])
}

export async function apiColgada(): Promise<string | null> {
  const { rows } = await query<{ id: string }>(
    `SELECT id::text FROM auditoria_apis WHERE estado = 'en_marcha' AND desde < NOW() - INTERVAL '12 minutes' AND intentos < 3 LIMIT 1`
  )
  return rows[0]?.id ?? null
}
