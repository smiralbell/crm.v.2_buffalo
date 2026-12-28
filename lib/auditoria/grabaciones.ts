import { query } from '@/lib/db'
import { ensureAuditoriaTables } from './schema'
import type { Grabacion, Pausa } from './types'

/** Grabaciones hechas desde el CRM: el audio se guarda en trozos según llega. */

type Fila = Omit<Grabacion, 'iniciada_at' | 'terminada_at' | 'bytes'> & { iniciada_at: Date; terminada_at: Date | null; bytes: string }

const COLS = `id::text, orden, estado, fuente, mime, iniciada_at, terminada_at, duracion_ms, bytes, huecos, transcripcion_estado, transcripcion_error, audio_borrado, pausas`

const aDto = (f: Fila): Grabacion => ({
  ...f,
  bytes: Number(f.bytes),
  iniciada_at: new Date(f.iniciada_at).toISOString(),
  terminada_at: f.terminada_at ? new Date(f.terminada_at).toISOString() : null,
})

export async function listarGrabaciones(reunionId: string): Promise<Grabacion[]> {
  await ensureAuditoriaTables()
  const { rows } = await query<Fila>(`SELECT ${COLS} FROM auditoria_grabaciones WHERE reunion_id = $1::uuid ORDER BY orden`, [reunionId])
  return rows.map(aDto)
}

export async function leerGrabacion(reunionId: string, id: string): Promise<Grabacion | null> {
  await ensureAuditoriaTables()
  const { rows } = await query<Fila>(`SELECT ${COLS} FROM auditoria_grabaciones WHERE reunion_id = $1::uuid AND id = $2::uuid`, [reunionId, id])
  return rows[0] ? aDto(rows[0]) : null
}

export async function crearGrabacion(reunionId: string, p: { id: string; fuente: Grabacion['fuente']; mime: string; iniciada: Date; por: string }): Promise<Grabacion | null> {
  await ensureAuditoriaTables()
  // El identificador lo pone el navegador: así puede empezar a grabar sin internet y repetir el envío
  const r = await query(
    `INSERT INTO auditoria_grabaciones (id, reunion_id, orden, fuente, mime, creada_por, iniciada_at)
     SELECT $5::uuid, $1::uuid, COALESCE(MAX(orden), 0) + 1, $2, $3, $4, $6 FROM auditoria_grabaciones WHERE reunion_id = $1::uuid
     ON CONFLICT (id) DO NOTHING`,
    [reunionId, p.fuente, p.mime, p.por, p.id, p.iniciada]
  )
  if (!r.rowCount) return leerGrabacion(reunionId, p.id)
  await query(
    `UPDATE auditoria_reuniones SET estado = 'en_curso', empezada_at = COALESCE(empezada_at, NOW()), terminada_at = NULL, updated_at = NOW()
      WHERE id = $1::uuid AND estado <> 'cancelada'`,
    [reunionId]
  )
  return leerGrabacion(reunionId, p.id)
}

/** Guarda un trozo. Repetirlo no hace nada: el navegador insiste hasta que se le confirma. */
export async function guardarTrozo(grabacionId: string, seq: number, datos: Buffer, duracionMs: number): Promise<void> {
  await query(
    `WITH nuevo AS (
       INSERT INTO auditoria_audio (grabacion_id, seq, datos, bytes) VALUES ($1::uuid, $2, $3, $4)
       ON CONFLICT (grabacion_id, seq) DO NOTHING RETURNING bytes)
     UPDATE auditoria_grabaciones SET bytes = bytes + COALESCE((SELECT bytes FROM nuevo), 0),
            duracion_ms = GREATEST(duracion_ms, $5), ultimo_trozo_at = NOW(),
            transcripcion_estado = CASE WHEN transcripcion_estado = 'en_marcha' THEN transcripcion_estado ELSE 'no' END
      WHERE id = $1::uuid`,
    [grabacionId, seq, datos, datos.length, duracionMs]
  )
}

export async function cambiarGrabacion(
  id: string,
  p: Partial<{ estado: Grabacion['estado']; duracion_ms: number; huecos: boolean; pausas: Pausa[]; transcripcion_estado: Grabacion['transcripcion_estado']; transcripcion_error: string | null }>
): Promise<void> {
  const sets: string[] = []
  const vals: unknown[] = [id]
  for (const [k, v] of Object.entries(p)) {
    if (v === undefined) continue
    vals.push(k === 'pausas' ? JSON.stringify(v) : v)
    sets.push(k === 'duracion_ms' ? `duracion_ms = GREATEST(duracion_ms, $${vals.length})` : k === 'huecos' ? `huecos = huecos OR $${vals.length}` : k === 'pausas' ? `pausas = $${vals.length}::jsonb` : `${k} = $${vals.length}`)
  }
  if (p.estado === 'terminada') sets.push('terminada_at = COALESCE(terminada_at, NOW())')
  if (!sets.length) return
  await query(`UPDATE auditoria_grabaciones SET ${sets.join(', ')} WHERE id = $1::uuid`, vals)
}

export async function indiceAudio(grabacionId: string): Promise<{ seq: number; bytes: number }[]> {
  return (await query<{ seq: number; bytes: number }>(`SELECT seq, bytes FROM auditoria_audio WHERE grabacion_id = $1::uuid ORDER BY seq`, [grabacionId])).rows
}

export async function trozoAudio(grabacionId: string, seq: number): Promise<Buffer> {
  return (await query<{ datos: Buffer }>(`SELECT datos FROM auditoria_audio WHERE grabacion_id = $1::uuid AND seq = $2`, [grabacionId, seq])).rows[0]?.datos ?? Buffer.alloc(0)
}

/** Quita solo el audio (ocupa sitio y es la voz del cliente); la transcripción se queda. */
export async function borrarAudio(grabacionId: string): Promise<void> {
  await query(`DELETE FROM auditoria_audio WHERE grabacion_id = $1::uuid`, [grabacionId])
  await query(`UPDATE auditoria_grabaciones SET bytes = 0, audio_borrado = TRUE WHERE id = $1::uuid`, [grabacionId])
}

/** Se cerró el navegador sin parar: pasados unos minutos sin trozos, la grabación se da por terminada. */
export async function cerrarGrabacionesPerdidas(): Promise<void> {
  await query(
    `UPDATE auditoria_grabaciones SET estado = 'terminada', terminada_at = COALESCE(ultimo_trozo_at, iniciada_at), huecos = TRUE
      WHERE (estado = 'grabando' AND COALESCE(ultimo_trozo_at, iniciada_at) < NOW() - INTERVAL '15 minutes')
         OR (estado = 'pausada' AND COALESCE(ultimo_trozo_at, iniciada_at) < NOW() - INTERVAL '6 hours')`
  )
}

/** Terminadas, con cortes en el directo y sin repasar: se transcriben otra vez desde el audio. */
export async function grabacionPorRepasar(): Promise<{ id: string; reunion_id: string } | null> {
  const { rows } = await query<{ id: string; reunion_id: string }>(
    `SELECT id::text, reunion_id::text FROM auditoria_grabaciones
      WHERE estado = 'terminada' AND huecos AND transcripcion_estado = 'no' AND NOT audio_borrado AND bytes > 0
        AND ultimo_trozo_at BETWEEN NOW() - INTERVAL '7 days' AND NOW() - INTERVAL '30 seconds'
      ORDER BY ultimo_trozo_at LIMIT 1`
  )
  return rows[0] ?? null
}

/** Tras reiniciar el servidor, un repaso a medias no va a acabar: se vuelve a poner en cola. */
export async function soltarRepasos(enMarcha: string[]): Promise<void> {
  await query(`UPDATE auditoria_grabaciones SET transcripcion_estado = 'no', huecos = TRUE WHERE transcripcion_estado = 'en_marcha' AND NOT (id = ANY($1::uuid[]))`, [enMarcha])
}
