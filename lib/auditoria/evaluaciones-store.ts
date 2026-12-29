import { query } from '@/lib/db'
import type { Evaluacion, EvaluacionGuardada } from './evaluaciones'
import { ensureAuditoriaTables } from './schema'

type Fila = Omit<EvaluacionGuardada, 'created_at'> & { created_at: Date; reunion_id: string }
const COLS = `id::text, reunion_id::text, pregunta, segs, estado, error, datos, elegida, creada_por, created_at`
const aDto = (f: Fila): EvaluacionGuardada & { reunion_id: string } => ({ ...f, segs: f.segs || [], created_at: new Date(f.created_at).toISOString() })

export async function listarEvaluaciones(reunionId: string): Promise<EvaluacionGuardada[]> {
  await ensureAuditoriaTables()
  const { rows } = await query<Fila>(`SELECT ${COLS} FROM auditoria_evaluaciones WHERE reunion_id = $1::uuid AND NOT quitada ORDER BY created_at DESC LIMIT 50`, [reunionId])
  return rows.map(aDto)
}

export async function leerEvaluacion(id: string): Promise<(EvaluacionGuardada & { reunion_id: string }) | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null
  await ensureAuditoriaTables()
  const { rows } = await query<Fila>(`SELECT ${COLS} FROM auditoria_evaluaciones WHERE id = $1::uuid AND NOT quitada`, [id])
  return rows[0] ? aDto(rows[0]) : null
}

export async function crearEvaluacion(p: { reunionId: string; pregunta: string; segs: number[]; por: string }): Promise<string> {
  await ensureAuditoriaTables()
  const { rows } = await query<{ id: string }>(
    `INSERT INTO auditoria_evaluaciones (reunion_id, pregunta, segs, creada_por) VALUES ($1::uuid, $2, $3::jsonb, $4) RETURNING id::text`,
    [p.reunionId, p.pregunta, JSON.stringify(p.segs), p.por]
  )
  return rows[0].id
}

export async function reservarEvaluacion(id: string): Promise<boolean> {
  const r = await query(
    `UPDATE auditoria_evaluaciones SET estado = 'en_marcha', desde = NOW(), error = NULL, intentos = intentos + 1
      WHERE id = $1::uuid AND NOT quitada AND (estado <> 'en_marcha' OR desde IS NULL OR desde < NOW() - INTERVAL '10 minutes')`,
    [id]
  )
  return r.rowCount > 0
}

export async function guardarEvaluacion(id: string, datos: Evaluacion): Promise<void> {
  // Si se repite, lo elegido solo se mantiene mientras siga siendo una de las alternativas
  await query(
    `UPDATE auditoria_evaluaciones SET datos = $2::jsonb, estado = 'lista', error = NULL, intentos = 0,
            elegida = CASE WHEN elegida = ANY($3::text[]) THEN elegida END WHERE id = $1::uuid`,
    [id, JSON.stringify(datos), datos.alternativas.map((a) => a.nombre)]
  )
}

export async function fallarEvaluacion(id: string, error: string): Promise<void> {
  await query(`UPDATE auditoria_evaluaciones SET estado = CASE WHEN datos IS NULL THEN 'error' ELSE 'lista' END, error = $2 WHERE id = $1::uuid`, [id, error.slice(0, 300)])
}

export async function elegirAlternativa(id: string, nombre: string | null): Promise<void> {
  await query(`UPDATE auditoria_evaluaciones SET elegida = $2 WHERE id = $1::uuid`, [id, nombre])
}

export async function quitarEvaluacion(id: string, quitada: boolean, reunionId: string): Promise<void> {
  await query(`UPDATE auditoria_evaluaciones SET quitada = $2 WHERE id = $1::uuid AND reunion_id = $3::uuid`, [id, quitada, reunionId])
}

export async function evaluacionColgada(): Promise<string | null> {
  const { rows } = await query<{ id: string }>(
    `SELECT id::text FROM auditoria_evaluaciones WHERE estado = 'en_marcha' AND NOT quitada AND desde < NOW() - INTERVAL '10 minutes' AND intentos < 3 LIMIT 1`
  )
  return rows[0]?.id ?? null
}
