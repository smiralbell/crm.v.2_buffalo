import type { Pool, PoolClient } from 'pg'
import { z } from 'zod'
import { listCrmUsers } from '@/lib/crm-users'
import { getPool } from '@/lib/db'
import { isIsoDay } from '@/lib/marketing/date-range'
import type { Objetivo, ObjetivoPersona, ObjetivoTarea } from '@/lib/objetivos/types'

/*
 * Objetivos del equipo (Dashboard). Dos tablas NUEVAS, mismo SQL en
 * prisma/CREATE_OBJETIVOS_EQUIPO.sql. Borrar = deleted_at, para poder deshacerlo.
 */
const SQL_CREATE = `
CREATE TABLE IF NOT EXISTS objetivos_equipo (
  id            SERIAL PRIMARY KEY,
  titulo        TEXT NOT NULL,
  fecha_limite  DATE NOT NULL,
  created_by    TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at    TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS objetivos_equipo_tareas (
  id           SERIAL PRIMARY KEY,
  objetivo_id  INTEGER NOT NULL REFERENCES objetivos_equipo (id),
  titulo       TEXT NOT NULL,
  persona_id   INTEGER,
  persona      TEXT,
  hecha        BOOLEAN NOT NULL DEFAULT FALSE,
  hecha_at     TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at   TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_objetivos_equipo_tareas_objetivo ON objetivos_equipo_tareas (objetivo_id);`

let ensured: Promise<void> | null = null

export function ensureObjetivosTables(): Promise<void> {
  if (!ensured) {
    ensured = getPool()
      .query(SQL_CREATE)
      .then(() => undefined)
      .catch((e) => {
        ensured = null
        throw e
      })
  }
  return ensured
}

const tareaInput = z.object({
  titulo: z.string().trim().min(1, 'Escribe qué hay que hacer en cada tarea').max(300, 'La tarea es demasiado larga'),
  persona_id: z.number().int().positive().nullable(),
})
const titulo = z.string().trim().min(1, 'Ponle un título al objetivo').max(200, 'El título es demasiado largo')
const fecha = z.string().refine(isIsoDay, 'Elige una fecha límite')

export const objetivoCreateInput = z.object({
  titulo,
  fecha_limite: fecha,
  tareas: z.array(tareaInput).max(100, 'Máximo 100 tareas por objetivo'),
})
/** Al editar: las tareas con id se cambian, las que no lo llevan se añaden y solo se quitan las de `quitar`. */
export const objetivoUpdateInput = z.object({
  titulo,
  fecha_limite: fecha,
  tareas: z.array(tareaInput.extend({ id: z.number().int().positive().optional() })).max(100, 'Máximo 100 tareas por objetivo'),
  quitar: z.array(z.number().int().positive()).max(100),
})
export const tareaCreateInput = tareaInput
export const tareaToggleInput = z.object({ hecha: z.boolean() })

export async function listObjetivoPersonas(): Promise<ObjetivoPersona[]> {
  return (await listCrmUsers())
    .filter((u) => u.active)
    .map((u) => ({ id: u.id, name: u.name }))
    .sort((a, b) => a.name.localeCompare(b.name, 'es'))
}

async function personaName(id: number | null): Promise<string | null> {
  if (id == null) return null
  return (await listCrmUsers()).find((u) => u.id === id)?.name ?? null
}

const TAREA_COLS = 'id, titulo, persona_id, persona, hecha'

async function readObjetivos(db: Pool | PoolClient, id?: number): Promise<Objetivo[]> {
  const params = id == null ? [] : [id]
  const objetivos = await db.query<Omit<Objetivo, 'tareas'>>(
    `SELECT id, titulo, fecha_limite::text AS fecha_limite FROM objetivos_equipo
     WHERE deleted_at IS NULL ${id == null ? '' : 'AND id = $1'} ORDER BY id`,
    params
  )
  const tareas = await db.query<ObjetivoTarea & { objetivo_id: number }>(
    `SELECT objetivo_id, ${TAREA_COLS} FROM objetivos_equipo_tareas
     WHERE deleted_at IS NULL ${id == null ? '' : 'AND objetivo_id = $1'} ORDER BY id`,
    params
  )
  return objetivos.rows.map((o) => ({
    ...o,
    tareas: tareas.rows.filter((t) => t.objetivo_id === o.id).map(({ objetivo_id: _o, ...t }) => t),
  }))
}

export async function listObjetivos(): Promise<Objetivo[]> {
  await ensureObjetivosTables()
  return readObjetivos(getPool())
}

async function transaction<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect()
  try {
    await client.query('BEGIN')
    const out = await fn(client)
    await client.query('COMMIT')
    return out
  } catch (e) {
    await client.query('ROLLBACK').catch(() => undefined)
    throw e
  } finally {
    client.release()
  }
}

const SQL_INSERT_TAREA = `INSERT INTO objetivos_equipo_tareas (objetivo_id, titulo, persona_id, persona) VALUES ($1, $2, $3, $4)`

export async function createObjetivo(input: z.infer<typeof objetivoCreateInput>, createdBy: string): Promise<Objetivo> {
  await ensureObjetivosTables()
  const names = new Map((await listCrmUsers()).map((u) => [u.id, u.name]))
  return transaction(async (c) => {
    const { rows } = await c.query<{ id: number }>(
      `INSERT INTO objetivos_equipo (titulo, fecha_limite, created_by) VALUES ($1, $2, $3) RETURNING id`,
      [input.titulo, input.fecha_limite, createdBy]
    )
    const id = rows[0].id
    for (const t of input.tareas) {
      await c.query(SQL_INSERT_TAREA, [id, t.titulo, t.persona_id, t.persona_id ? names.get(t.persona_id) ?? null : null])
    }
    return (await readObjetivos(c, id))[0]
  })
}

export async function updateObjetivo(id: number, input: z.infer<typeof objetivoUpdateInput>): Promise<Objetivo | null> {
  await ensureObjetivosTables()
  const names = new Map((await listCrmUsers()).map((u) => [u.id, u.name]))
  return transaction(async (c) => {
    const r = await c.query(
      `UPDATE objetivos_equipo SET titulo = $2, fecha_limite = $3, updated_at = NOW() WHERE id = $1 AND deleted_at IS NULL`,
      [id, input.titulo, input.fecha_limite]
    )
    if (!r.rowCount) return null
    for (const t of input.tareas) {
      const name = t.persona_id ? names.get(t.persona_id) ?? null : null
      if (t.id) {
        // Si la persona ya no es usuario del CRM, se conserva el nombre guardado
        await c.query(
          `UPDATE objetivos_equipo_tareas
           SET titulo = $3, persona = CASE WHEN persona_id IS NOT DISTINCT FROM $4::int THEN COALESCE($5, persona) ELSE $5 END, persona_id = $4::int
           WHERE id = $1 AND objetivo_id = $2 AND deleted_at IS NULL`,
          [t.id, id, t.titulo, t.persona_id, name]
        )
      } else {
        await c.query(SQL_INSERT_TAREA, [id, t.titulo, t.persona_id, name])
      }
    }
    if (input.quitar.length) {
      await c.query(
        `UPDATE objetivos_equipo_tareas SET deleted_at = NOW() WHERE objetivo_id = $1 AND id = ANY($2::int[]) AND deleted_at IS NULL`,
        [id, input.quitar]
      )
    }
    return (await readObjetivos(c, id))[0] ?? null
  })
}

export async function deleteObjetivo(id: number): Promise<boolean> {
  await ensureObjetivosTables()
  const r = await getPool().query(`UPDATE objetivos_equipo SET deleted_at = NOW() WHERE id = $1 AND deleted_at IS NULL`, [id])
  return !!r.rowCount
}

export async function addObjetivoTarea(objetivoId: number, input: z.infer<typeof tareaCreateInput>): Promise<ObjetivoTarea | null> {
  await ensureObjetivosTables()
  const { rows } = await getPool().query<ObjetivoTarea>(
    `INSERT INTO objetivos_equipo_tareas (objetivo_id, titulo, persona_id, persona)
     SELECT id, $2, $3::int, $4 FROM objetivos_equipo WHERE id = $1 AND deleted_at IS NULL
     RETURNING ${TAREA_COLS}`,
    [objetivoId, input.titulo, input.persona_id, await personaName(input.persona_id)]
  )
  return rows[0] ?? null
}

export async function toggleObjetivoTarea(id: number, hecha: boolean): Promise<ObjetivoTarea | null> {
  await ensureObjetivosTables()
  const { rows } = await getPool().query<ObjetivoTarea>(
    `UPDATE objetivos_equipo_tareas SET hecha = $2::boolean, hecha_at = CASE WHEN $2::boolean THEN NOW() END
     WHERE id = $1 AND deleted_at IS NULL RETURNING ${TAREA_COLS}`,
    [id, hecha]
  )
  return rows[0] ?? null
}
