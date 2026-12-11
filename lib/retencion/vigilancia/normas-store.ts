import { query } from '@/lib/db'
import { ensureQaTables } from '@/lib/retencion/qa/store'
import { conChoque } from './normas-choques'
import { propuestasATextos } from './normas-filtro'
import type { Fuente, Referencia, UnifItem, UnifModo, UnifRun, UnifStats } from './normas-filtro'

/** Tablas de las fuentes de normas. Se crean solas la primera vez (idempotente). */
let ensured: Promise<void> | null = null

export function ensureNormasTables(): Promise<void> {
  if (!ensured) {
    ensured = (async () => {
      await query(`
        CREATE TABLE IF NOT EXISTS retencion_norma_fuentes (
          id          BIGSERIAL PRIMARY KEY,
          proyecto_id UUID NOT NULL,
          tipo        TEXT NOT NULL,
          ref         TEXT,
          titulo      TEXT NOT NULL DEFAULT '',
          texto       TEXT NOT NULL DEFAULT '',
          incluida    BOOLEAN NOT NULL DEFAULT TRUE,
          created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )`)
      await query(`CREATE UNIQUE INDEX IF NOT EXISTS retencion_norma_fuentes_ref ON retencion_norma_fuentes (proyecto_id, tipo, ref) WHERE ref IS NOT NULL`)
      await query(`CREATE INDEX IF NOT EXISTS retencion_norma_fuentes_proyecto ON retencion_norma_fuentes (proyecto_id, created_at)`)
      // Cambios del repositorio: la huella del archivo (para no releerlo si no ha cambiado) y cuándo pasó por el filtro
      await query(`ALTER TABLE retencion_norma_fuentes ADD COLUMN IF NOT EXISTS huella TEXT`)
      await query(`ALTER TABLE retencion_norma_fuentes ADD COLUMN IF NOT EXISTS filtrada_at TIMESTAMPTZ`)
      // Revisión diaria de la carpeta de cambios de cada proyecto
      await query(`
        CREATE TABLE IF NOT EXISTS retencion_norma_repo (
          proyecto_id  UUID PRIMARY KEY,
          auto         BOOLEAN NOT NULL DEFAULT FALSE,
          hora         INT NOT NULL DEFAULT 5,
          carpeta      TEXT,
          last_auto_at TIMESTAMPTZ,
          ultimo       JSONB
        )`)
      await query(`
        CREATE TABLE IF NOT EXISTS retencion_norma_unif (
          id           BIGSERIAL PRIMARY KEY,
          proyecto_id  UUID NOT NULL,
          status       TEXT NOT NULL DEFAULT 'running',
          progress     JSONB,
          items        JSONB NOT NULL DEFAULT '[]'::jsonb,
          stats        JSONB,
          usage        JSONB,
          error        TEXT,
          started_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          heartbeat_at TIMESTAMPTZ,
          finished_at  TIMESTAMPTZ
        )`)
      await query(`CREATE INDEX IF NOT EXISTS retencion_norma_unif_proyecto ON retencion_norma_unif (proyecto_id, started_at DESC)`)
      // fuentes = solo lo nuevo · todas = además vuelve a revisar las normas activas
      await query(`ALTER TABLE retencion_norma_unif ADD COLUMN IF NOT EXISTS modo TEXT NOT NULL DEFAULT 'fuentes'`)
      await query(`
        CREATE TABLE IF NOT EXISTS retencion_norma_refs (
          id          BIGSERIAL PRIMARY KEY,
          proyecto_id UUID NOT NULL,
          texto       TEXT NOT NULL,
          fuentes     JSONB NOT NULL DEFAULT '[]'::jsonb,
          unif_id     BIGINT,
          created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )`)
      await query(`CREATE INDEX IF NOT EXISTS retencion_norma_refs_proyecto ON retencion_norma_refs (proyecto_id, created_at)`)
    })().catch((e) => {
      ensured = null
      throw e
    })
  }
  return ensured
}

const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null)
type Row = Record<string, unknown>

/* ───────────── fuentes ───────────── */

function toFuente(r: Row): Fuente {
  return {
    id: String(r.id),
    tipo: r.tipo === 'tarea' ? 'tarea' : r.tipo === 'propuestas' ? 'propuestas' : r.tipo === 'repo' ? 'repo' : 'manual',
    ref: (r.ref as string | null) ?? null,
    titulo: String(r.titulo || ''),
    texto: String(r.texto || ''),
    incluida: r.incluida !== false,
    filtrada_at: iso(r.filtrada_at),
    created_at: iso(r.created_at) as string,
  }
}

export async function listFuentes(proyectoId: string): Promise<Fuente[]> {
  await ensureNormasTables()
  const { rows } = await query<Row>(`SELECT * FROM retencion_norma_fuentes WHERE proyecto_id = $1 ORDER BY created_at ASC, id ASC`, [proyectoId])
  return rows.map(toFuente)
}

export async function countFuentes(proyectoId: string): Promise<number> {
  await ensureNormasTables()
  const { rows } = await query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM retencion_norma_fuentes WHERE proyecto_id = $1 AND incluida`, [proyectoId])
  return rows[0]?.n ?? 0
}

/**
 * Pasa al filtro lo que el cerebro, Vigilancia y los tickets han propuesto como norma: se guardan como
 * fuentes del filtro (para que la IA las junte, las compare con las activas y las mejore) y salen de
 * la bandeja. Las que ya están dichas por una norma activa o no son norma se descartan.
 */
export async function pasarPropuestasAlFiltro(proyectoId: string): Promise<{ pasadas: number; descartadas: number; fuentes: number }> {
  await Promise.all([ensureNormasTables(), ensureQaTables()])
  const { rows } = await query<{ id: string; origen: string; propuesta: Parameters<typeof propuestasATextos>[0][number]['propuesta'] }>(
    `SELECT id, origen, propuesta FROM retencion_qa_inbox WHERE proyecto_id = $1 AND estado = 'pendiente' ORDER BY created_at`,
    [proyectoId]
  )
  if (!rows.length) return { pasadas: 0, descartadas: 0, fuentes: 0 }
  const { textos, pasan, sobran } = propuestasATextos(rows)
  const dia = new Date().toLocaleDateString('es-ES', { timeZone: 'Europe/Madrid' })
  for (let i = 0; i < textos.length; i++) {
    await query(`INSERT INTO retencion_norma_fuentes (proyecto_id, tipo, titulo, texto) VALUES ($1, 'propuestas', $2, $3)`, [
      proyectoId,
      `Propuestas pendientes · ${dia}${textos.length > 1 ? ` (${i + 1} de ${textos.length})` : ''}`,
      textos[i],
    ])
  }
  const ids = rows.map((r) => r.id)
  await query(
    `UPDATE retencion_qa_inbox SET estado = CASE WHEN propuesta->>'accion' IN ('nueva', 'modificar') AND COALESCE(propuesta->>'regla', '') <> '' THEN 'enviada' ELSE 'descartada' END, decided_at = NOW()
      WHERE proyecto_id = $1 AND estado = 'pendiente' AND id = ANY($2::bigint[])`,
    [proyectoId, ids]
  )
  return { pasadas: pasan, descartadas: sobran, fuentes: textos.length }
}

export type PropuestaPendiente = { id: string; origen: string; regla: string; area: string; canal: string; gravedad: string; accion: string; norma: string | null; motivo: string; created_at: string }

/** Propuestas que esperan pasar al filtro: cuántas hay y las más recientes (para verlas antes de pasarlas). */
export async function listPropuestasPendientes(proyectoId: string, limit = 300): Promise<{ total: number; lista: PropuestaPendiente[] }> {
  await ensureQaTables()
  const [t, l] = await Promise.all([
    query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM retencion_qa_inbox WHERE proyecto_id = $1 AND estado = 'pendiente'`, [proyectoId]),
    query<{ id: string; origen: string; propuesta: Record<string, string | null>; created_at: Date }>(
      `SELECT id, origen, propuesta, created_at FROM retencion_qa_inbox WHERE proyecto_id = $1 AND estado = 'pendiente' ORDER BY created_at DESC LIMIT $2`,
      [proyectoId, limit]
    ),
  ])
  return {
    total: t.rows[0]?.n ?? 0,
    lista: l.rows.map((r) => ({
      id: String(r.id),
      origen: r.origen,
      regla: String(r.propuesta?.regla || ''),
      area: String(r.propuesta?.area || ''),
      canal: String(r.propuesta?.canal || ''),
      gravedad: String(r.propuesta?.gravedad || 'media'),
      accion: String(r.propuesta?.accion || 'nueva'),
      norma: (r.propuesta?.norma as string | null) ?? null,
      motivo: String(r.propuesta?.motivo || ''),
      created_at: new Date(r.created_at).toISOString(),
    })),
  }
}

/** Una propuesta que no interesa: se quita de la bandeja sin pasar por el filtro. */
export async function descartarPropuesta(proyectoId: string, id: string): Promise<boolean> {
  await ensureQaTables()
  const r = await query(`UPDATE retencion_qa_inbox SET estado = 'descartada', decided_at = NOW() WHERE proyecto_id = $1 AND id = $2 AND estado = 'pendiente'`, [proyectoId, id])
  return (r.rowCount ?? 0) > 0
}

export async function addManualFuente(proyectoId: string, titulo: string, texto: string): Promise<Fuente> {
  await ensureNormasTables()
  const { rows } = await query<Row>(
    `INSERT INTO retencion_norma_fuentes (proyecto_id, tipo, titulo, texto) VALUES ($1, 'manual', $2, $3) RETURNING *`,
    [proyectoId, titulo.slice(0, 300), texto.slice(0, 200_000)]
  )
  return toFuente(rows[0])
}

export type TareaDisponible = { id: string; title: string; status: string; updated_at: string | null; added: boolean }

type TaskRow = { id: string; title: string; description: string | null; status: string; priority: string; subtasks: unknown; updated_at: Date | null; created_at: Date | null }

async function projectTasks(proyectoId: string, ids?: string[]): Promise<TaskRow[]> {
  const where = ids ? `AND id::text = ANY($2::text[])` : ''
  const params: unknown[] = ids ? [proyectoId, ids] : [proyectoId]
  try {
    return (
      await query<TaskRow>(
        `SELECT id::text, title, description, status, priority, subtasks, updated_at, created_at FROM project_dev_tasks WHERE project_id = $1 ${where} ORDER BY created_at ASC LIMIT 1000`,
        params
      )
    ).rows
  } catch {
    // Bases sin la columna de subtareas
    return (
      await query<TaskRow>(
        `SELECT id::text, title, description, status, priority, NULL AS subtasks, updated_at, created_at FROM project_dev_tasks WHERE project_id = $1 ${where} ORDER BY created_at ASC LIMIT 1000`,
        params
      )
    ).rows
  }
}

/** Las tareas del proyecto, marcando las que ya son fuente. */
export async function listTareasDisponibles(proyectoId: string): Promise<TareaDisponible[]> {
  await ensureNormasTables()
  const [tasks, added] = await Promise.all([
    projectTasks(proyectoId).catch(() => [] as TaskRow[]),
    query<{ ref: string }>(`SELECT ref FROM retencion_norma_fuentes WHERE proyecto_id = $1 AND tipo = 'tarea'`, [proyectoId]),
  ])
  const set = new Set(added.rows.map((r) => r.ref))
  return tasks.map((t) => ({ id: t.id, title: t.title, status: t.status, updated_at: iso(t.updated_at), added: set.has(t.id) }))
}

const STATUS: Record<string, string> = { pending: 'pendiente', in_progress: 'en curso', done: 'hecha' }

function subtasksText(v: unknown): string {
  if (!Array.isArray(v) || !v.length) return ''
  const lines = v
    .map((s) => (s && typeof s === 'object' ? (s as Record<string, unknown>) : {}))
    .map((s) => `- ${String(s.title ?? s.text ?? s.nombre ?? '').trim()}${s.explanation ? `: ${String(s.explanation)}` : ''}`)
    .filter((l) => l.length > 2)
  return lines.length ? `\n\nSubtareas:\n${lines.join('\n')}` : ''
}

/** Añade (o actualiza, si ya estaba) tareas del proyecto como fuente: se guarda el texto tal como está ahora. */
export async function addTareaFuentes(proyectoId: string, ids: string[] | 'todas'): Promise<number> {
  await ensureNormasTables()
  const tasks = await projectTasks(proyectoId, ids === 'todas' ? undefined : ids.slice(0, 1000))
  for (const t of tasks) {
    const texto = `Tarea ${STATUS[t.status] || t.status} · prioridad ${t.priority}.\n\n${t.description || ''}${subtasksText(t.subtasks)}`.trim()
    await query(
      `INSERT INTO retencion_norma_fuentes (proyecto_id, tipo, ref, titulo, texto, created_at)
       VALUES ($1, 'tarea', $2, $3, $4, COALESCE($5, NOW()))
       ON CONFLICT (proyecto_id, tipo, ref) WHERE ref IS NOT NULL
       DO UPDATE SET titulo = EXCLUDED.titulo, texto = EXCLUDED.texto, updated_at = NOW()`,
      [proyectoId, t.id, t.title.slice(0, 300), texto.slice(0, 200_000), t.updated_at || t.created_at]
    )
  }
  return tasks.length
}

/** Quitar una fuente. Un cambio del repositorio solo se apaga: si se borrase, la revisión de mañana lo volvería a traer. */
export async function removeFuente(proyectoId: string, id: string): Promise<void> {
  await ensureNormasTables()
  await query(`UPDATE retencion_norma_fuentes SET incluida = FALSE, updated_at = NOW() WHERE proyecto_id = $1 AND id = $2 AND tipo = 'repo'`, [proyectoId, id])
  await query(`DELETE FROM retencion_norma_fuentes WHERE proyecto_id = $1 AND id = $2 AND tipo <> 'repo'`, [proyectoId, id])
}

/** Marca las fuentes que ya han pasado por el filtro. */
export async function marcarFiltradas(proyectoId: string, ids: string[]): Promise<void> {
  if (!ids.length) return
  await ensureNormasTables()
  await query(`UPDATE retencion_norma_fuentes SET filtrada_at = NOW() WHERE proyecto_id = $1 AND id::text = ANY($2::text[])`, [proyectoId, ids])
}

export async function setFuenteIncluida(proyectoId: string, id: string, incluida: boolean): Promise<void> {
  await ensureNormasTables()
  await query(`UPDATE retencion_norma_fuentes SET incluida = $3, updated_at = NOW() WHERE proyecto_id = $1 AND id = $2`, [proyectoId, id, incluida])
}

/* ───────────── unificaciones ───────────── */

function toUnif(r: Row): UnifRun {
  return {
    id: String(r.id),
    status: (r.status as UnifRun['status']) || 'running',
    progress: (r.progress as UnifRun['progress']) ?? null,
    items: Array.isArray(r.items) ? (r.items as UnifItem[]) : [],
    stats: (r.stats as UnifStats | null) ?? null,
    usage: (r.usage as UnifRun['usage']) ?? null,
    error: (r.error as string | null) ?? null,
    modo: r.modo === 'todas' ? 'todas' : r.modo === 'cambios' ? 'cambios' : 'fuentes',
    started_at: iso(r.started_at) as string,
    finished_at: iso(r.finished_at),
  }
}

export async function startUnif(proyectoId: string, modo: UnifModo = 'fuentes'): Promise<string | null> {
  await ensureNormasTables()
  await query(
    `UPDATE retencion_norma_unif SET status = 'error', error = 'Se cortó (reinicio del servidor)', finished_at = NOW()
      WHERE proyecto_id = $1 AND status = 'running' AND COALESCE(heartbeat_at, started_at) < NOW() - INTERVAL '10 minutes'`,
    [proyectoId]
  )
  const busy = await query(`SELECT 1 FROM retencion_norma_unif WHERE proyecto_id = $1 AND status = 'running' LIMIT 1`, [proyectoId])
  if (busy.rows.length) return null
  const { rows } = await query<{ id: string }>(`INSERT INTO retencion_norma_unif (proyecto_id, modo, heartbeat_at) VALUES ($1, $2, NOW()) RETURNING id::text`, [proyectoId, modo])
  return rows[0]?.id ?? null
}

export async function unifHeartbeat(id: string, progress: UnifRun['progress'], stats?: UnifStats): Promise<void> {
  await query(`UPDATE retencion_norma_unif SET heartbeat_at = NOW(), progress = $2::jsonb, stats = COALESCE($3::jsonb, stats) WHERE id = $1`, [
    id,
    JSON.stringify(progress),
    stats ? JSON.stringify(stats) : null,
  ])
}

export async function finishUnif(id: string, r: { status: UnifRun['status']; items: UnifItem[]; usage: UnifRun['usage']; error: string | null }): Promise<void> {
  await query(
    `UPDATE retencion_norma_unif SET status = $2, items = $3::jsonb, usage = $4::jsonb, error = $5, finished_at = NOW(), heartbeat_at = NOW() WHERE id = $1`,
    [id, r.status, JSON.stringify(r.items), r.usage ? JSON.stringify(r.usage) : null, r.error]
  )
}

export async function markUnifStopped(proyectoId: string): Promise<void> {
  await ensureNormasTables()
  await query(`UPDATE retencion_norma_unif SET status = 'stopped', error = 'Parado a mano', finished_at = NOW() WHERE proyecto_id = $1 AND status = 'running'`, [proyectoId])
}

export async function latestUnif(proyectoId: string): Promise<UnifRun | null> {
  await ensureNormasTables()
  const { rows } = await query<Row>(`SELECT * FROM retencion_norma_unif WHERE proyecto_id = $1 ORDER BY started_at DESC LIMIT 1`, [proyectoId])
  return rows[0] ? toUnif(rows[0]) : null
}

/** Las últimas ejecuciones del filtro (la más nueva primero), para el Historial. */
export async function listUnif(proyectoId: string, limit = 15): Promise<UnifRun[]> {
  await ensureNormasTables()
  const { rows } = await query<Row>(`SELECT * FROM retencion_norma_unif WHERE proyecto_id = $1 ORDER BY started_at DESC LIMIT $2`, [proyectoId, limit])
  return rows.map(toUnif)
}

export async function getUnif(proyectoId: string, id: string): Promise<UnifRun | null> {
  await ensureNormasTables()
  const { rows } = await query<Row>(`SELECT * FROM retencion_norma_unif WHERE proyecto_id = $1 AND id = $2`, [proyectoId, id])
  return rows[0] ? toUnif(rows[0]) : null
}

/** Lo que se contradice y espera que alguien decida: una explicación por punto del último filtrado terminado. */
export async function contradiccionesPendientes(proyectoId: string): Promise<string[]> {
  await ensureNormasTables()
  const { rows } = await query<{ items: UnifItem[] }>(
    `SELECT items FROM retencion_norma_unif WHERE proyecto_id = $1 AND status = 'ok' ORDER BY started_at DESC LIMIT 1`,
    [proyectoId]
  )
  const items = rows[0]?.items
  return conChoque(Array.isArray(items) ? items : []).map((i) => i.choques![0].explicacion)
}

export async function saveUnifItems(id: string, items: UnifItem[]): Promise<void> {
  await query(`UPDATE retencion_norma_unif SET items = $2::jsonb WHERE id = $1`, [id, JSON.stringify(items)])
}

/* ───────────── referencias ───────────── */

function toRef(r: Row): Referencia {
  return { id: String(r.id), texto: String(r.texto), fuentes: Array.isArray(r.fuentes) ? (r.fuentes as string[]) : [], created_at: iso(r.created_at) as string }
}

export async function listRefs(proyectoId: string): Promise<Referencia[]> {
  await ensureNormasTables()
  const { rows } = await query<Row>(`SELECT * FROM retencion_norma_refs WHERE proyecto_id = $1 ORDER BY created_at ASC, id ASC`, [proyectoId])
  return rows.map(toRef)
}

/** Guarda una referencia y devuelve su id (para poder quitarla si se cambia de opinión). */
export async function addRef(proyectoId: string, texto: string, fuentes: string[], unifId: string | null): Promise<string | undefined> {
  await ensureNormasTables()
  const { rows } = await query<{ id: string }>(`INSERT INTO retencion_norma_refs (proyecto_id, texto, fuentes, unif_id) VALUES ($1, $2, $3::jsonb, $4) RETURNING id::text`, [
    proyectoId,
    texto.slice(0, 1000),
    JSON.stringify(fuentes.slice(0, 50)),
    unifId,
  ])
  return rows[0]?.id
}

export async function removeRef(proyectoId: string, id: string): Promise<void> {
  await ensureNormasTables()
  await query(`DELETE FROM retencion_norma_refs WHERE proyecto_id = $1 AND id = $2`, [proyectoId, id])
}
