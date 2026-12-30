import { query } from '@/lib/db'
import { ensureAuditoriaTables } from './schema'
import { MISMA_REUNION_MS, type ReunionDetectada } from './reuniones'
import type { EstadoReunion, Modalidad, Preauditoria, Reunion } from './types'

/** Lectura y escritura de las reuniones con clientes. */

type Fila = Omit<Reunion, 'inicio' | Fechas> & { inicio: Date } & Record<Fechas, Date | null>
type Fechas = 'fin' | 'preauditoria_at' | 'avisada_at' | 'empezada_at' | 'terminada_at' | 'ultimo_segmento_at'

const COLS = `r.id::text, r.lead_id, l.contact_id, COALESCE(NULLIF(c.nombre, ''), NULLIF(c.empresa, ''), c.email, 'Lead ' || r.lead_id) AS nombre,
  c.empresa, r.titulo, r.modalidad, r.inicio, r.fin, r.enlace, r.lugar, r.estado, r.primera, r.origen,
  r.preauditoria_estado, r.preauditoria, r.preauditoria_error, r.preauditoria_at, r.avisada_at, r.linkedin_texto,
  r.empezada_at, r.terminada_at, r.ultimo_segmento_at, r.fireflies_id,
  (SELECT k.clasificacion FROM auditoria_cierres k WHERE k.reunion_id = r.id) AS clasificacion`
const FROM = `FROM auditoria_reuniones r JOIN leads l ON l.id = r.lead_id JOIN contacts c ON c.id = l.contact_id`

const iso = (d: Date | null) => (d ? new Date(d).toISOString() : null)

function aDto(f: Fila): Reunion {
  return {
    ...f,
    inicio: new Date(f.inicio).toISOString(),
    fin: iso(f.fin),
    preauditoria_at: iso(f.preauditoria_at),
    avisada_at: iso(f.avisada_at),
    empezada_at: iso(f.empezada_at),
    terminada_at: iso(f.terminada_at),
    ultimo_segmento_at: iso(f.ultimo_segmento_at),
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const esUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v)

export async function leerReunion(id: string): Promise<Reunion | null> {
  if (!esUuid(id)) return null
  await ensureAuditoriaTables()
  const { rows } = await query<Fila>(`SELECT ${COLS} ${FROM} WHERE r.id = $1::uuid`, [id])
  return rows[0] ? aDto(rows[0]) : null
}

export async function listarReuniones(o: { leadId?: number; limit?: number } = {}): Promise<Reunion[]> {
  await ensureAuditoriaTables()
  const { rows } = await query<Fila>(
    `SELECT ${COLS} ${FROM}
      WHERE ($1::int IS NULL OR r.lead_id = $1) AND r.estado <> 'cancelada'
      ORDER BY r.inicio DESC LIMIT $2`,
    [o.leadId ?? null, Math.min(o.limit ?? 200, 500)]
  )
  return rows.map(aDto)
}

/** La próxima reunión del lead que todavía no ha terminado (para la alerta de su ficha). */
export async function proximaReunion(leadId: number): Promise<Reunion | null> {
  await ensureAuditoriaTables()
  const { rows } = await query<Fila>(
    `SELECT ${COLS} ${FROM}
      WHERE r.lead_id = $1 AND r.estado IN ('programada', 'en_curso')
        AND COALESCE(r.fin, r.inicio + INTERVAL '90 minutes') > NOW()
      ORDER BY r.inicio LIMIT 1`,
    [leadId]
  )
  return rows[0] ? aDto(rows[0]) : null
}

export async function crearReunionManual(input: {
  leadId: number
  titulo: string
  modalidad: Modalidad
  inicio: Date
  fin: Date | null
  enlace: string | null
  lugar: string | null
  por: string
}): Promise<string> {
  await ensureAuditoriaTables()
  const primera = await esPrimeraReunion(input.leadId, input.inicio)
  const { rows } = await query<{ id: string }>(
    `INSERT INTO auditoria_reuniones (lead_id, titulo, modalidad, modalidad_manual, inicio, fin, enlace, lugar, origen, primera, preauditoria_estado, creada_por)
     VALUES ($1, $2, $3, TRUE, $4, $5, $6, $7, 'manual', $8, $9, $10) RETURNING id::text`,
    [input.leadId, input.titulo, input.modalidad, input.inicio, input.fin, input.enlace, input.lugar, primera, primera ? 'pendiente' : 'no', input.por]
  )
  return rows[0].id
}

export async function editarReunion(
  id: string,
  p: Partial<{ titulo: string; modalidad: Modalidad; inicio: Date; fin: Date | null; enlace: string | null; lugar: string | null; estado: EstadoReunion; linkedin_texto: string | null }>
): Promise<void> {
  const sets: string[] = []
  const vals: unknown[] = [id]
  for (const [k, v] of Object.entries(p)) {
    if (v === undefined) continue
    vals.push(v)
    sets.push(`${k} = $${vals.length}`)
    if (k === 'modalidad') sets.push('modalidad_manual = TRUE')
  }
  if (!sets.length) return
  await query(`UPDATE auditoria_reuniones SET ${sets.join(', ')}, updated_at = NOW() WHERE id = $1::uuid`, vals)
}

/**
 * ¿Es la primera reunión de verdad? No lo es si ya tiene proyecto (es cliente) o si consta
 * otra anterior: grabada en Fireflies, apuntada en su historial, reservada en Cal.com o aquí.
 */
export async function esPrimeraReunion(leadId: number, inicio: Date, idPropio: string | null = null): Promise<boolean> {
  const comprobar = async (sql: string, vals: unknown[]) => {
    try {
      return (await query(sql, vals)).rows.length > 0
    } catch {
      // La tabla puede no existir todavía en esta base de datos
      return false
    }
  }
  const antes = await Promise.all([
    comprobar(`SELECT 1 FROM proyectos WHERE lead_id = $1 LIMIT 1`, [leadId]),
    comprobar(
      `SELECT 1 FROM meeting_recordings WHERE lead_id = $1 AND status <> 'ignored' AND started_at < $2::timestamptz - INTERVAL '2 hours' LIMIT 1`,
      [leadId, inicio]
    ),
    comprobar(
      `SELECT 1 FROM crm_activities a JOIN leads l ON l.contact_id = a.contact_id
        WHERE l.id = $1 AND a.kind = 'meeting'
          AND CASE WHEN a.meta->>'fecha' ~ '^\\d{4}-\\d{2}-\\d{2}T' THEN (a.meta->>'fecha')::timestamptz ELSE a.created_at END < $2::timestamptz - INTERVAL '2 hours' LIMIT 1`,
      [leadId, inicio]
    ),
    comprobar(
      `SELECT 1 FROM cal_bookings b JOIN contacts c ON LOWER(TRIM(c.email)) = LOWER(TRIM(b.attendee_email)) JOIN leads l ON l.contact_id = c.id
        WHERE l.id = $1 AND b.status = 'accepted' AND b.start_time < NOW() AND b.start_time < $2::timestamptz - INTERVAL '2 hours' LIMIT 1`,
      [leadId, inicio]
    ),
    comprobar(
      `SELECT 1 FROM auditoria_reuniones WHERE lead_id = $1 AND inicio < $2::timestamptz - INTERVAL '2 hours'
          AND estado <> 'cancelada' AND ($3::uuid IS NULL OR id <> $3::uuid) LIMIT 1`,
      [leadId, inicio, idPropio]
    ),
  ])
  return !antes.some(Boolean)
}

/** Guarda lo detectado: actualiza la reunión que ya estaba (aunque haya cambiado de hora) o la crea. */
export async function guardarDetectadas(detectadas: ReunionDetectada[]): Promise<{ nuevas: number }> {
  await ensureAuditoriaTables()
  let nuevas = 0
  for (const d of detectadas) {
    const { rows } = await query<{ id: string; fija: boolean }>(
      `SELECT id::text, (estado = 'terminada' OR quitada) AS fija FROM auditoria_reuniones
        WHERE lead_id = $1
          AND (refs && $2::text[] OR ABS(EXTRACT(EPOCH FROM (inicio - $3::timestamptz))) * 1000 <= $4)
        ORDER BY (refs && $2::text[]) DESC LIMIT 1`,
      [d.lead_id, d.refs, d.inicio, MISMA_REUNION_MS]
    )
    // Las terminadas y las que el equipo ha quitado se quedan como están
    if (rows[0]?.fija) continue
    if (rows[0]) {
      await query(
        `UPDATE auditoria_reuniones SET titulo = $2, inicio = $3::timestamptz, fin = COALESCE($4::timestamptz, fin),
                enlace = COALESCE($5, enlace), lugar = COALESCE($6, lugar),
                modalidad = CASE WHEN modalidad_manual THEN modalidad ELSE $7 END,
                refs = (SELECT ARRAY(SELECT DISTINCT x FROM unnest(refs || $8::text[]) x)),
                estado = CASE WHEN estado = 'cancelada' THEN 'programada' ELSE estado END, updated_at = NOW()
          WHERE id = $1::uuid`,
        [rows[0].id, d.titulo, d.inicio, d.fin, d.enlace, d.lugar, d.modalidad, d.refs]
      )
      continue
    }
    const primera = await esPrimeraReunion(d.lead_id, d.inicio)
    await query(
      `INSERT INTO auditoria_reuniones (lead_id, titulo, modalidad, inicio, fin, enlace, lugar, origen, refs, primera, preauditoria_estado)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [d.lead_id, d.titulo, d.modalidad, d.inicio, d.fin, d.enlace, d.lugar, d.origen, d.refs, primera, primera ? 'pendiente' : 'no']
    )
    nuevas += 1
  }
  return { nuevas }
}

/** Las que venían de un calendario y ya no están en ninguno: se han anulado. */
export async function cancelarDesaparecidas(refsVivas: string[], hasta: Date): Promise<void> {
  await query(
    `UPDATE auditoria_reuniones SET estado = 'cancelada', updated_at = NOW()
      WHERE estado = 'programada' AND origen <> 'manual' AND inicio > NOW() AND inicio < $2
        AND NOT (refs && $1::text[])`,
    [refsVivas, hasta]
  )
}

/** Quitarla a mano: aunque siga en el calendario, no vuelve a aparecer. */
export async function quitarReunion(id: string): Promise<void> {
  await query(`UPDATE auditoria_reuniones SET estado = 'cancelada', quitada = TRUE, updated_at = NOW() WHERE id = $1::uuid`, [id])
}

export async function recuperarReunion(id: string): Promise<void> {
  await query(`UPDATE auditoria_reuniones SET estado = 'programada', quitada = FALSE, updated_at = NOW() WHERE id = $1::uuid AND quitada`, [id])
}

// ——— Durante ———

export async function empezarReunion(id: string, firefliesId: string | null = null): Promise<void> {
  await query(
    `UPDATE auditoria_reuniones SET estado = 'en_curso', empezada_at = COALESCE(empezada_at, NOW()), terminada_at = NULL,
            fireflies_id = COALESCE($2, fireflies_id), updated_at = NOW()
      WHERE id = $1::uuid AND estado <> 'cancelada'`,
    [id, firefliesId]
  )
}

export async function terminarReunion(id: string): Promise<boolean> {
  const r = await query(
    `UPDATE auditoria_reuniones SET estado = 'terminada', terminada_at = COALESCE(terminada_at, NOW()), updated_at = NOW()
      WHERE id = $1::uuid AND estado IN ('programada', 'en_curso')`,
    [id]
  )
  return r.rowCount > 0
}

/** En curso, sin nadie grabando y sin que se diga nada desde hace 20 minutos, pasada su hora: ha acabado. */
export async function reunionesAcabadas(): Promise<string[]> {
  const { rows } = await query<{ id: string }>(
    `SELECT r.id::text FROM auditoria_reuniones r
      WHERE r.estado = 'en_curso' AND COALESCE(r.ultimo_segmento_at, r.empezada_at) < NOW() - INTERVAL '20 minutes'
        AND COALESCE(r.fin, r.inicio + INTERVAL '90 minutes') < NOW()
        AND NOT EXISTS (SELECT 1 FROM auditoria_grabaciones g WHERE g.reunion_id = r.id AND g.estado <> 'terminada')`
  )
  return rows.map((r) => r.id)
}

/** Videollamadas que están pasando ahora (con margen) y que podría estar transcribiendo Fireflies. */
export async function videollamadasAhora(): Promise<Reunion[]> {
  await ensureAuditoriaTables()
  const { rows } = await query<Fila>(
    `SELECT ${COLS} ${FROM}
      WHERE r.modalidad <> 'presencial' AND r.estado IN ('programada', 'en_curso')
        AND r.inicio < NOW() + INTERVAL '10 minutes' AND COALESCE(r.fin, r.inicio + INTERVAL '90 minutes') > NOW() - INTERVAL '60 minutes'
      ORDER BY r.inicio`
  )
  return rows.map(aDto)
}

export async function reunionPorFireflies(firefliesId: string): Promise<Reunion | null> {
  await ensureAuditoriaTables()
  const { rows } = await query<Fila>(`SELECT ${COLS} ${FROM} WHERE r.fireflies_id = $1 ORDER BY r.inicio DESC LIMIT 1`, [firefliesId])
  return rows[0] ? aDto(rows[0]) : null
}

/** La reunión de un lead a la que corresponde una grabación de Fireflies que empezó a esa hora. */
export async function reunionDeLeadEn(leadId: number, en: Date): Promise<Reunion | null> {
  await ensureAuditoriaTables()
  const { rows } = await query<Fila>(
    `SELECT ${COLS} ${FROM}
      WHERE r.lead_id = $1 AND r.estado <> 'cancelada' AND ABS(EXTRACT(EPOCH FROM (COALESCE(r.empezada_at, r.inicio) - $2::timestamptz))) < 5400
      ORDER BY ABS(EXTRACT(EPOCH FROM (COALESCE(r.empezada_at, r.inicio) - $2::timestamptz))) LIMIT 1`,
    [leadId, en]
  )
  return rows[0] ? aDto(rows[0]) : null
}

export async function ponerFireflies(id: string, firefliesId: string): Promise<void> {
  await query(`UPDATE auditoria_reuniones SET fireflies_id = $2, updated_at = NOW() WHERE id = $1::uuid`, [id, firefliesId])
}

// ——— Preauditoría ———

const MAX_INTENTOS = 3

/** Reserva la siguiente investigación pendiente (así no se hace dos veces a la vez). */
export async function reservarPreauditoria(id?: string): Promise<Reunion | null> {
  await ensureAuditoriaTables()
  const { rows } = await query<{ id: string }>(
    `UPDATE auditoria_reuniones SET preauditoria_estado = 'investigando', preauditoria_desde = NOW(),
            preauditoria_intentos = preauditoria_intentos + 1, preauditoria_error = NULL, updated_at = NOW()
      WHERE id = (
        SELECT id FROM auditoria_reuniones
         WHERE CASE WHEN $1::uuid IS NOT NULL THEN id = $1::uuid AND (preauditoria_estado <> 'investigando' OR preauditoria_desde < NOW() - INTERVAL '12 minutes')
               ELSE estado = 'programada' AND inicio > NOW() AND preauditoria_intentos < ${MAX_INTENTOS}
                AND (preauditoria_estado = 'pendiente'
                     OR (preauditoria_estado = 'error' AND preauditoria_desde < NOW() - INTERVAL '5 minutes')
                     OR (preauditoria_estado = 'investigando' AND preauditoria_desde < NOW() - INTERVAL '12 minutes')) END
         ORDER BY inicio LIMIT 1 FOR UPDATE SKIP LOCKED)
      RETURNING id::text`,
    [id ?? null]
  )
  return rows[0] ? leerReunion(rows[0].id) : null
}

export async function guardarPreauditoria(id: string, p: Preauditoria): Promise<void> {
  await query(
    `UPDATE auditoria_reuniones SET preauditoria = $2::jsonb, preauditoria_estado = 'lista', preauditoria_at = NOW(),
            preauditoria_error = NULL, updated_at = NOW() WHERE id = $1::uuid`,
    [id, JSON.stringify(p)]
  )
}

export async function fallarPreauditoria(id: string, error: string): Promise<void> {
  // Si ya había una buena, se conserva
  await query(
    `UPDATE auditoria_reuniones SET preauditoria_estado = CASE WHEN preauditoria IS NULL THEN 'error' ELSE 'lista' END,
            preauditoria_error = $2, updated_at = NOW() WHERE id = $1::uuid`,
    [id, error.slice(0, 500)]
  )
}

/** Primeras reuniones que empiezan dentro de la próxima media hora y no se han avisado para esa hora. */
export async function porAvisar(): Promise<Reunion[]> {
  await ensureAuditoriaTables()
  const { rows } = await query<Fila>(
    `SELECT ${COLS} ${FROM}
      WHERE r.primera AND r.estado = 'programada' AND r.inicio > NOW() AND r.inicio <= NOW() + INTERVAL '31 minutes'
        AND (r.avisada_para IS NULL OR r.avisada_para <> r.inicio)`
  )
  return rows.map(aDto)
}

export async function marcarAvisada(id: string, inicio: string): Promise<boolean> {
  const r = await query(
    `UPDATE auditoria_reuniones SET avisada_at = NOW(), avisada_para = $2 WHERE id = $1::uuid AND (avisada_para IS NULL OR avisada_para <> $2::timestamptz)`,
    [id, inicio]
  )
  return r.rowCount > 0
}
