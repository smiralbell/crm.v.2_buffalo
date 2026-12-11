import { query } from '@/lib/db'
import { upgradeBrain } from './brain-format'
import {
  DEFAULT_FLOW1,
  TOUR_STEPS,
  initialPhases,
  type Brain,
  type AutoConfig,
  type BrainPhase,
  type BrainPregunta,
  type BrainPublic,
  type BrainPhaseId,
  type SpiderLogEntry,
  type SpiderLogLevel,
  type BrainStatus,
  type BrainUsage,
  type Flow1Config,
  type ReportConfig,
  type ReportKind,
  type ReportOutput,
  type ReportRun,
  type WhatsappConfig,
  type Flow1Public,
  type Gravedad,
  type InboxItem,
  type InboxOrigen,
  type Norma,
  type Propuesta,
  type TourStep,
} from './types'

/**
 * Tablas de calidad (retención). Se crean solas la primera vez, como el resto del módulo.
 * El SQL equivalente está en prisma/CREATE_RETENCION_QA.sql.
 */
let ensured: Promise<void> | null = null

export function ensureQaTables(): Promise<void> {
  if (!ensured) {
    ensured = (async () => {
      await query(`
        CREATE TABLE IF NOT EXISTS retencion_qa_brain (
          proyecto_id         UUID PRIMARY KEY,
          status              TEXT NOT NULL DEFAULT 'idle',
          progress            INT NOT NULL DEFAULT 0,
          phases              JSONB NOT NULL DEFAULT '[]'::jsonb,
          brain               JSONB,
          version             INT NOT NULL DEFAULT 0,
          error               TEXT,
          repo_source         TEXT,
          repo_branch         TEXT,
          retell_key_enc      TEXT,
          tour_step           TEXT NOT NULL DEFAULT 'bienvenida',
          flow1               JSONB,
          flow1_configured    BOOLEAN NOT NULL DEFAULT FALSE,
          last_ticket_scan_at TIMESTAMPTZ,
          last_repo_sha       TEXT,
          last_repo_scan_at   TIMESTAMPTZ,
          started_at          TIMESTAMPTZ,
          finished_at         TIMESTAMPTZ,
          updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )`)
      await query(`
        CREATE TABLE IF NOT EXISTS retencion_qa_rules (
          id           BIGSERIAL PRIMARY KEY,
          proyecto_id  UUID NOT NULL,
          code         TEXT NOT NULL,
          regla        TEXT NOT NULL,
          area         TEXT,
          canal        TEXT,
          gravedad     TEXT NOT NULL DEFAULT 'media',
          estado       TEXT NOT NULL DEFAULT 'activa',
          origen_tipo  TEXT NOT NULL,
          origen_ref   TEXT,
          created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )`)
      await query(`CREATE UNIQUE INDEX IF NOT EXISTS retencion_qa_rules_code ON retencion_qa_rules (proyecto_id, code)`)
      // Por qué existe cada norma y cómo se comprueba (lo escribe el flujo de normas; el auditor las lee).
      await query(`ALTER TABLE retencion_qa_rules ADD COLUMN IF NOT EXISTS contexto TEXT`)
      await query(`ALTER TABLE retencion_qa_rules ADD COLUMN IF NOT EXISTS como_comprobar TEXT`)
      await query(`
        CREATE TABLE IF NOT EXISTS retencion_qa_inbox (
          id           BIGSERIAL PRIMARY KEY,
          proyecto_id  UUID NOT NULL,
          origen       TEXT NOT NULL,
          origen_ref   TEXT,
          titulo       TEXT NOT NULL,
          texto        TEXT NOT NULL,
          propuesta    JSONB NOT NULL,
          estado       TEXT NOT NULL DEFAULT 'pendiente',
          rule_id      BIGINT,
          created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          decided_at   TIMESTAMPTZ
        )`)
      await query(
        `CREATE UNIQUE INDEX IF NOT EXISTS retencion_qa_inbox_ref ON retencion_qa_inbox (proyecto_id, origen, origen_ref) WHERE origen_ref IS NOT NULL`
      )
      await query(`CREATE INDEX IF NOT EXISTS retencion_qa_inbox_proyecto ON retencion_qa_inbox (proyecto_id, created_at DESC)`)
      await query(`ALTER TABLE retencion_qa_brain ADD COLUMN IF NOT EXISTS usage JSONB`)
      await query(`ALTER TABLE retencion_qa_brain ADD COLUMN IF NOT EXISTS facts JSONB`)
      // Qué leyó el último rastreo (commit y huellas), para que el siguiente lea solo lo nuevo.
      await query(`ALTER TABLE retencion_qa_brain ADD COLUMN IF NOT EXISTS spider_state JSONB`)
      // Todo lo que se leyó en el último rastreo, entero, para los siguientes flujos.
      await query(`
        CREATE TABLE IF NOT EXISTS retencion_qa_docs (
          id           BIGSERIAL PRIMARY KEY,
          proyecto_id  UUID NOT NULL,
          version      INT NOT NULL,
          fuente       TEXT NOT NULL,
          ruta         TEXT NOT NULL,
          contenido    TEXT NOT NULL,
          created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )`)
      await query(`CREATE INDEX IF NOT EXISTS retencion_qa_docs_proyecto ON retencion_qa_docs (proyecto_id, version)`)
      await query(`ALTER TABLE retencion_qa_brain ADD COLUMN IF NOT EXISTS cancel_requested BOOLEAN NOT NULL DEFAULT FALSE`)
      // Número del rastreo (sube en cada uno): lo que escribe uno viejo ya no pisa al vigente.
      await query(`ALTER TABLE retencion_qa_brain ADD COLUMN IF NOT EXISTS run_seq INT NOT NULL DEFAULT 0`)
      await query(`ALTER TABLE retencion_qa_brain ADD COLUMN IF NOT EXISTS trigger TEXT`)
      // Rastreo automático diario (solo mira si hay cambios y lee lo nuevo).
      await query(`ALTER TABLE retencion_qa_brain ADD COLUMN IF NOT EXISTS auto_enabled BOOLEAN NOT NULL DEFAULT TRUE`)
      await query(`ALTER TABLE retencion_qa_brain ADD COLUMN IF NOT EXISTS auto_hour INT NOT NULL DEFAULT 4`)
      await query(`ALTER TABLE retencion_qa_brain ADD COLUMN IF NOT EXISTS auto_last_at TIMESTAMPTZ`)
      await query(`ALTER TABLE retencion_qa_brain ADD COLUMN IF NOT EXISTS auto_last_result TEXT`)
      // Registro de lo que hace el rastreo, nodo a nodo (se guardan los últimos rastreos).
      await query(`
        CREATE TABLE IF NOT EXISTS retencion_qa_spider_log (
          id           BIGSERIAL PRIMARY KEY,
          proyecto_id  UUID NOT NULL,
          run_seq      INT NOT NULL,
          at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          fase         TEXT NOT NULL,
          nivel        TEXT NOT NULL DEFAULT 'info',
          texto        TEXT NOT NULL
        )`)
      await query(`CREATE INDEX IF NOT EXISTS retencion_qa_spider_log_run ON retencion_qa_spider_log (proyecto_id, run_seq, id)`)
      // Historial de rastreos: cómo acabó cada nodo en cada ejecución (la fila del cerebro solo guarda la última).
      await query(`
        CREATE TABLE IF NOT EXISTS retencion_qa_spider_runs (
          proyecto_id  UUID NOT NULL,
          run_seq      INT NOT NULL,
          trigger      TEXT,
          status       TEXT NOT NULL,
          phases       JSONB NOT NULL DEFAULT '[]'::jsonb,
          usage        JSONB,
          error        TEXT,
          version      INT,
          started_at   TIMESTAMPTZ,
          finished_at  TIMESTAMPTZ,
          PRIMARY KEY (proyecto_id, run_seq)
        )`)
      // Preguntas con las que se examina el cerebro tras cada rastreo.
      await query(`
        CREATE TABLE IF NOT EXISTS retencion_qa_preguntas (
          id           BIGSERIAL PRIMARY KEY,
          proyecto_id  UUID NOT NULL,
          pregunta     TEXT NOT NULL,
          esperada     TEXT NOT NULL,
          origen       TEXT NOT NULL DEFAULT 'manual',
          cita         TEXT,
          created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )`)
      await query(`CREATE INDEX IF NOT EXISTS retencion_qa_preguntas_proyecto ON retencion_qa_preguntas (proyecto_id, id)`)
      // Flujos de informe (conversaciones reales y mejoras): configuración y ejecuciones.
      await query(`
        CREATE TABLE IF NOT EXISTS retencion_qa_report_config (
          proyecto_id    UUID NOT NULL,
          kind           TEXT NOT NULL,
          enabled        BOOLEAN NOT NULL DEFAULT FALSE,
          every_minutes  INT NOT NULL DEFAULT 0,
          whatsapp       JSONB NOT NULL DEFAULT '{}'::jsonb,
          last_run_at    TIMESTAMPTZ,
          next_run_at    TIMESTAMPTZ,
          PRIMARY KEY (proyecto_id, kind)
        )`)
      await query(`
        CREATE TABLE IF NOT EXISTS retencion_qa_report_runs (
          id           BIGSERIAL PRIMARY KEY,
          proyecto_id  UUID NOT NULL,
          kind         TEXT NOT NULL,
          trigger      TEXT NOT NULL,
          status       TEXT NOT NULL DEFAULT 'running',
          output       JSONB,
          error        TEXT,
          usage        JSONB,
          whatsapp     JSONB,
          started_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          finished_at  TIMESTAMPTZ
        )`)
      await query(`CREATE INDEX IF NOT EXISTS retencion_qa_report_runs_proyecto ON retencion_qa_report_runs (proyecto_id, kind, started_at DESC)`)
      await query(`ALTER TABLE retencion_qa_report_runs ADD COLUMN IF NOT EXISTS heartbeat_at TIMESTAMPTZ`)
    })().catch((e) => {
      ensured = null
      throw e
    })
  }
  return ensured
}

type BrainRow = {
  proyecto_id: string
  status: BrainStatus
  progress: number
  phases: BrainPhase[] | null
  brain: unknown
  facts: unknown
  spider_state: unknown
  usage: BrainUsage | null
  version: number
  error: string | null
  repo_source: string | null
  repo_branch: string | null
  retell_key_enc: string | null
  tour_step: string
  flow1: Partial<Flow1Config> | null
  flow1_configured: boolean
  last_ticket_scan_at: Date | null
  last_repo_sha: string | null
  last_repo_scan_at: Date | null
  started_at: Date | null
  finished_at: Date | null
  updated_at: Date
  run_seq: number
  trigger: string | null
  auto_enabled: boolean
  auto_hour: number
  auto_last_at: Date | null
  auto_last_result: string | null
}

/** Un rastreo que lleva este tiempo sin avanzar se da por interrumpido (reinicio del servidor). */
const STALE_MS = 10 * 60 * 1000

const iso = (d: Date | null) => (d ? new Date(d).toISOString() : null)

export async function getBrainRow(proyectoId: string): Promise<BrainRow> {
  await ensureQaTables()
  await query(`INSERT INTO retencion_qa_brain (proyecto_id) VALUES ($1) ON CONFLICT (proyecto_id) DO NOTHING`, [proyectoId])
  const { rows } = await query<BrainRow>(`SELECT * FROM retencion_qa_brain WHERE proyecto_id = $1`, [proyectoId])
  const row = rows[0]
  if (row.status === 'running' && Date.now() - new Date(row.updated_at).getTime() > STALE_MS) {
    await query(
      `UPDATE retencion_qa_brain SET status = 'error', error = $2, updated_at = NOW() WHERE proyecto_id = $1`,
      [proyectoId, 'El rastreo se interrumpió (probablemente se reinició el servidor). Vuelve a lanzarlo.']
    )
    row.status = 'error'
    row.error = 'El rastreo se interrumpió (probablemente se reinició el servidor). Vuelve a lanzarlo.'
  }
  return row
}

function tourOf(v: string): TourStep {
  return (TOUR_STEPS as string[]).includes(v) ? (v as TourStep) : 'bienvenida'
}

export function toBrainPublic(row: BrainRow, docsCount = 0): BrainPublic {
  return {
    status: row.status,
    progress: row.progress,
    // Los rastreos antiguos tenían una fase de Retell: se quita.
    // Los rastreos antiguos no traen las fases nuevas (huecos y prueba): se rellenan como pendientes.
    phases: mergePhases(row.phases),
    brain: upgradeBrain(row.brain),
    version: row.version,
    error: row.error,
    repo_source: row.repo_source,
    repo_branch: row.repo_branch,
    tour_step: tourOf(row.tour_step),
    started_at: iso(row.started_at),
    finished_at: iso(row.finished_at),
    usage: row.usage,
    docs_count: docsCount,
    run_seq: row.run_seq ?? 0,
    trigger: row.trigger === 'auto' ? 'auto' : row.trigger === 'manual' ? 'manual' : null,
    auto: autoOf(row),
  }
}

function autoOf(row: BrainRow): AutoConfig {
  return {
    enabled: row.auto_enabled !== false,
    hour: Number.isInteger(row.auto_hour) ? row.auto_hour : 4,
    last_at: iso(row.auto_last_at ?? null),
    last_result: row.auto_last_result ?? null,
  }
}

/** Las fases guardadas, en el orden actual y con las que falten como pendientes. */
export function mergePhases(saved: BrainPhase[] | null | undefined): BrainPhase[] {
  const base = initialPhases()
  if (!saved?.length) return base
  return base.map((p) => saved.find((x) => x.id === p.id) || p)
}

export async function getBrainPublic(proyectoId: string): Promise<BrainPublic> {
  const row = await getBrainRow(proyectoId)
  const { rows } = await query<{ n: string }>(
    `SELECT COUNT(*) AS n FROM retencion_qa_docs WHERE proyecto_id = $1 AND version = $2`,
    [proyectoId, row.version]
  )
  return toBrainPublic(row, Number(rows[0]?.n || 0))
}

export async function saveBrainSources(
  proyectoId: string,
  input: { repo_source?: string | null; repo_branch?: string | null }
): Promise<void> {
  await getBrainRow(proyectoId)
  if (input.repo_source !== undefined) {
    await query(`UPDATE retencion_qa_brain SET repo_source = $2, updated_at = NOW() WHERE proyecto_id = $1`, [
      proyectoId,
      input.repo_source?.trim() || null,
    ])
  }
  if (input.repo_branch !== undefined) {
    await query(`UPDATE retencion_qa_brain SET repo_branch = $2, updated_at = NOW() WHERE proyecto_id = $1`, [
      proyectoId,
      input.repo_branch?.trim() || null,
    ])
  }
}

export async function setTourStep(proyectoId: string, step: TourStep): Promise<void> {
  await getBrainRow(proyectoId)
  await query(`UPDATE retencion_qa_brain SET tour_step = $2 WHERE proyecto_id = $1`, [proyectoId, step])
}

/** Marca el inicio de un rastreo. Devuelve su número, o null si ya hay uno en marcha. */
export async function claimSpiderRun(proyectoId: string, trigger: 'manual' | 'auto' = 'manual'): Promise<number | null> {
  await getBrainRow(proyectoId)
  const { rows } = await query<{ run_seq: number }>(
    `UPDATE retencion_qa_brain
       SET status = 'running', progress = 0, phases = $2::jsonb, error = NULL, cancel_requested = FALSE,
           run_seq = run_seq + 1, trigger = $3, usage = NULL,
           started_at = NOW(), finished_at = NULL, updated_at = NOW()
     WHERE proyecto_id = $1 AND status <> 'running'
     RETURNING run_seq`,
    [proyectoId, JSON.stringify(initialPhases()), trigger]
  )
  const seq = rows[0]?.run_seq
  if (seq == null) return null
  // Del registro solo se guardan los últimos rastreos.
  await query(`DELETE FROM retencion_qa_spider_log WHERE proyecto_id = $1 AND run_seq < $2`, [proyectoId, seq - 9]).catch(() => undefined)
  await archiveSpiderRun(proyectoId, seq)
  return seq
}

/** Copia el estado de un rastreo a su historial (al empezar y al acabar, sea como sea). Nunca rompe el rastreo. */
export async function archiveSpiderRun(proyectoId: string, runSeq: number): Promise<void> {
  try {
    await ensureQaTables()
    await query(
      `INSERT INTO retencion_qa_spider_runs (proyecto_id, run_seq, trigger, status, phases, usage, error, version, started_at, finished_at)
       SELECT proyecto_id, run_seq, trigger, status, COALESCE(phases, '[]'::jsonb), usage, error, version, started_at, finished_at
         FROM retencion_qa_brain WHERE proyecto_id = $1 AND run_seq = $2
       ON CONFLICT (proyecto_id, run_seq) DO UPDATE
         SET status = EXCLUDED.status, phases = EXCLUDED.phases, usage = EXCLUDED.usage, error = EXCLUDED.error,
             version = EXCLUDED.version, finished_at = EXCLUDED.finished_at`,
      [proyectoId, runSeq]
    )
    await query(`DELETE FROM retencion_qa_spider_runs WHERE proyecto_id = $1 AND run_seq < $2`, [proyectoId, runSeq - 29])
  } catch (e) {
    console.warn('[cerebro] no se pudo guardar el historial del rastreo', e instanceof Error ? e.message : e)
  }
}

export type SpiderRunItem = {
  run_seq: number
  trigger: string | null
  status: 'running' | 'done' | 'error' | 'stopped'
  phases: BrainPhase[]
  usage: BrainUsage | null
  error: string | null
  version: number | null
  started_at: string | null
  finished_at: string | null
}

/** Los últimos rastreos, del más nuevo al más antiguo, con cómo acabó cada nodo. */
export async function listSpiderRuns(proyectoId: string, limit = 30): Promise<SpiderRunItem[]> {
  await ensureQaTables()
  const { rows } = await query<Omit<SpiderRunItem, 'started_at' | 'finished_at'> & { started_at: Date | null; finished_at: Date | null }>(
    // Un rastreo que figura «en marcha» pero ya no lo es en la fila del cerebro (se cerró por falta de señales) se cuenta como parado
    `SELECT r.run_seq, r.trigger, r.phases, r.usage, r.error, r.version, r.started_at, r.finished_at,
            CASE WHEN r.status = 'running' AND NOT EXISTS (
                   SELECT 1 FROM retencion_qa_brain b WHERE b.proyecto_id = r.proyecto_id AND b.run_seq = r.run_seq AND b.status = 'running')
                 THEN 'stopped' ELSE r.status END AS status
       FROM retencion_qa_spider_runs r WHERE r.proyecto_id = $1 ORDER BY r.run_seq DESC LIMIT $2`,
    [proyectoId, limit]
  )
  return rows.map((r) => ({
    ...r,
    phases: mergePhases(r.phases),
    started_at: r.started_at ? new Date(r.started_at).toISOString() : null,
    finished_at: r.finished_at ? new Date(r.finished_at).toISOString() : null,
  }))
}

/**
 * Pide parar el rastreo en marcha. La araña lo ve en su siguiente paso (en segundos).
 * Si lleva más de un minuto sin dar señales (ya no corre: el servidor se reinició), se cierra ya.
 */
export async function requestSpiderStop(proyectoId: string): Promise<boolean> {
  await getBrainRow(proyectoId)
  await query(
    `UPDATE retencion_qa_brain
        SET status = 'stopped', cancel_requested = FALSE, finished_at = NOW()
      WHERE proyecto_id = $1 AND status = 'running' AND updated_at < NOW() - INTERVAL '1 minute'`,
    [proyectoId]
  )
  const { rowCount } = await query(
    `UPDATE retencion_qa_brain SET cancel_requested = TRUE WHERE proyecto_id = $1 AND status = 'running'`,
    [proyectoId]
  )
  return rowCount > 0
}

/**
 * Guarda el progreso y devuelve si hay que parar: lo han pedido, o este rastreo ya no es el vigente
 * (lo cerraron por llevar mucho sin señales, o empezó otro). Así uno viejo nunca escribe encima.
 */
export async function saveSpiderProgress(proyectoId: string, runSeq: number, progress: number, phases: BrainPhase[], usage?: BrainUsage | null): Promise<boolean> {
  const { rows } = await query<{ cancel_requested: boolean }>(
    `UPDATE retencion_qa_brain SET progress = $3, phases = $4::jsonb, usage = COALESCE($5::jsonb, usage), updated_at = NOW()
      WHERE proyecto_id = $1 AND run_seq = $2 AND status = 'running' RETURNING cancel_requested`,
    [proyectoId, runSeq, progress, JSON.stringify(phases), usage ? JSON.stringify(usage) : null]
  )
  return rows[0] ? Boolean(rows[0].cancel_requested) : true
}

/** Latido: mientras la IA piensa, el rastreo sigue vivo. Devuelve si hay que parar. */
export async function heartbeatSpider(proyectoId: string, runSeq: number, usage?: BrainUsage | null): Promise<boolean> {
  const { rows } = await query<{ cancel_requested: boolean }>(
    `UPDATE retencion_qa_brain SET usage = COALESCE($3::jsonb, usage), updated_at = NOW() WHERE proyecto_id = $1 AND run_seq = $2 AND status = 'running' RETURNING cancel_requested`,
    [proyectoId, runSeq, usage ? JSON.stringify(usage) : null]
  )
  return rows[0] ? Boolean(rows[0].cancel_requested) : true
}

/** Rastreo parado a mano: el cerebro anterior se queda como estaba. */
export async function markSpiderStopped(proyectoId: string, runSeq: number, phases: BrainPhase[]): Promise<void> {
  await query(
    `UPDATE retencion_qa_brain
        SET status = 'stopped', phases = $3::jsonb, error = NULL, cancel_requested = FALSE, finished_at = NOW(), updated_at = NOW()
      WHERE proyecto_id = $1 AND run_seq = $2`,
    [proyectoId, runSeq, JSON.stringify(phases)]
  )
  await archiveSpiderRun(proyectoId, runSeq)
}

/** Cierra el rastreo. Devuelve false si ya no era el vigente (no escribe nada). */
export async function finishSpider(
  proyectoId: string,
  runSeq: number,
  result:
    | {
        ok: true
        brain: Brain
        facts: unknown
        phases: BrainPhase[]
        usage: BrainUsage
        docs: BrainDoc[]
        /** Estado para el siguiente rastreo (null = el siguiente lo lee todo). */
        state: unknown
        /** Rastreo incremental: se conservan los documentos anteriores menos estos (fuente|ruta). */
        keepDocsExcept?: string[]
      }
    | { ok: false; error: string; phases: BrainPhase[]; usage?: BrainUsage }
): Promise<boolean> {
  if (result.ok) {
    const { rows } = await query<{ version: number }>(
      `UPDATE retencion_qa_brain
         SET status = 'done', progress = 100, phases = $3::jsonb, brain = $4::jsonb, facts = $5::jsonb, usage = $6::jsonb, spider_state = $7::jsonb,
             version = version + 1, finished_at = NOW(), updated_at = NOW(),
             tour_step = CASE WHEN tour_step IN ('bienvenida','fuentes','rastreo') THEN 'cerebro' ELSE tour_step END
       WHERE proyecto_id = $1 AND run_seq = $2 AND status = 'running'
       RETURNING version`,
      [proyectoId, runSeq, JSON.stringify(result.phases), JSON.stringify(result.brain), JSON.stringify(result.facts), JSON.stringify(result.usage), result.state == null ? null : JSON.stringify(result.state)]
    )
    if (!rows[0]) return false
    await saveBrainDocs(proyectoId, rows[0].version, result.docs, result.keepDocsExcept)
    await archiveSpiderRun(proyectoId, runSeq)
    return true
  }
  const { rowCount } = await query(
    `UPDATE retencion_qa_brain SET status = 'error', phases = $3::jsonb, error = $4, usage = COALESCE($5::jsonb, usage), finished_at = NOW(), updated_at = NOW()
      WHERE proyecto_id = $1 AND run_seq = $2 AND status = 'running'`,
    [proyectoId, runSeq, JSON.stringify(result.phases), result.error.slice(0, 2000), result.usage ? JSON.stringify(result.usage) : null]
  )
  if (rowCount > 0) await archiveSpiderRun(proyectoId, runSeq)
  return rowCount > 0
}

/** Rastreo incremental sin nada nuevo: el cerebro se queda como estaba (misma versión). */
export async function finishSpiderUnchanged(proyectoId: string, runSeq: number, phases: BrainPhase[], usage: BrainUsage, state: unknown): Promise<boolean> {
  const { rowCount } = await query(
    `UPDATE retencion_qa_brain SET status = 'done', progress = 100, phases = $3::jsonb, usage = $4::jsonb, spider_state = $5::jsonb, finished_at = NOW(), updated_at = NOW()
      WHERE proyecto_id = $1 AND run_seq = $2 AND status = 'running'`,
    [proyectoId, runSeq, JSON.stringify(phases), JSON.stringify(usage), JSON.stringify(state)]
  )
  if (rowCount > 0) await archiveSpiderRun(proyectoId, runSeq)
  return rowCount > 0
}

/* ───────────── registro del rastreo ───────────── */

export async function addSpiderLog(proyectoId: string, runSeq: number, fase: BrainPhaseId | 'general', nivel: SpiderLogLevel, texto: string): Promise<void> {
  await ensureQaTables()
  await query(`INSERT INTO retencion_qa_spider_log (proyecto_id, run_seq, fase, nivel, texto) VALUES ($1, $2, $3, $4, $5)`, [proyectoId, runSeq, fase, nivel, texto.slice(0, 4000)])
}

/** Las líneas del registro de un rastreo, a partir de la última que ya se tiene. */
export async function listSpiderLog(proyectoId: string, runSeq: number, afterId = 0, limit = 6500): Promise<SpiderLogEntry[]> {
  await ensureQaTables()
  const { rows } = await query<{ id: string; at: Date; fase: string; nivel: string; texto: string }>(
    `SELECT id, at, fase, nivel, texto FROM retencion_qa_spider_log WHERE proyecto_id = $1 AND run_seq = $2 AND id > $3 ORDER BY id ASC LIMIT $4`,
    [proyectoId, runSeq, afterId, limit]
  )
  return rows.map((r) => ({ id: Number(r.id), at: new Date(r.at).toISOString(), fase: r.fase as SpiderLogEntry['fase'], nivel: r.nivel as SpiderLogLevel, texto: r.texto }))
}

/* ───────────── rastreo automático diario ───────────── */

export async function saveAutoConfig(proyectoId: string, input: { enabled?: boolean; hour?: number }): Promise<void> {
  await getBrainRow(proyectoId)
  if (typeof input.enabled === 'boolean') await query(`UPDATE retencion_qa_brain SET auto_enabled = $2 WHERE proyecto_id = $1`, [proyectoId, input.enabled])
  if (typeof input.hour === 'number' && Number.isInteger(input.hour) && input.hour >= 0 && input.hour <= 23)
    await query(`UPDATE retencion_qa_brain SET auto_hour = $2 WHERE proyecto_id = $1`, [proyectoId, input.hour])
}

/** Proyectos con cerebro y rastreo diario activado, que no están rastreando ahora. */
export async function listAutoCandidates(): Promise<{ proyecto_id: string; auto_hour: number; auto_last_at: Date | null }[]> {
  await ensureQaTables()
  const { rows } = await query<{ proyecto_id: string; auto_hour: number; auto_last_at: Date | null }>(
    `SELECT proyecto_id, auto_hour, auto_last_at FROM retencion_qa_brain
      WHERE auto_enabled AND brain IS NOT NULL AND (status <> 'running' OR updated_at < NOW() - INTERVAL '10 minutes')`
  )
  return rows
}

export async function noteAutoAttempt(proyectoId: string): Promise<void> {
  await query(`UPDATE retencion_qa_brain SET auto_last_at = NOW() WHERE proyecto_id = $1`, [proyectoId])
}

export async function setAutoResult(proyectoId: string, result: string): Promise<void> {
  await query(`UPDATE retencion_qa_brain SET auto_last_result = $2 WHERE proyecto_id = $1`, [proyectoId, result.slice(0, 300)])
}

/** Guarda el resultado de un examen en el cerebro actual (sin tocar nada más). */
export async function saveBrainPrueba(proyectoId: string, prueba: unknown): Promise<void> {
  await query(`UPDATE retencion_qa_brain SET brain = jsonb_set(brain, '{prueba}', $2::jsonb, true) WHERE proyecto_id = $1 AND brain IS NOT NULL`, [proyectoId, JSON.stringify(prueba)])
}

/* ───────────── preguntas de control ───────────── */

type PreguntaRow = { id: string; pregunta: string; esperada: string; origen: string; cita: string | null }
const toPregunta = (r: PreguntaRow): BrainPregunta => ({ id: String(r.id), pregunta: r.pregunta, esperada: r.esperada, origen: r.origen === 'auto' ? 'auto' : 'manual', cita: r.cita })

export async function listPreguntas(proyectoId: string): Promise<BrainPregunta[]> {
  await ensureQaTables()
  const { rows } = await query<PreguntaRow>(`SELECT id, pregunta, esperada, origen, cita FROM retencion_qa_preguntas WHERE proyecto_id = $1 ORDER BY id`, [proyectoId])
  return rows.map(toPregunta)
}

export async function addPregunta(proyectoId: string, p: { pregunta: string; esperada: string; origen: 'auto' | 'manual'; cita?: string | null }): Promise<BrainPregunta> {
  await ensureQaTables()
  const { rows } = await query<PreguntaRow>(
    `INSERT INTO retencion_qa_preguntas (proyecto_id, pregunta, esperada, origen, cita) VALUES ($1, $2, $3, $4, $5) RETURNING id, pregunta, esperada, origen, cita`,
    [proyectoId, p.pregunta.slice(0, 500), p.esperada.slice(0, 1500), p.origen, p.cita ? p.cita.slice(0, 400) : null]
  )
  return toPregunta(rows[0])
}

export async function deletePregunta(proyectoId: string, id: string): Promise<boolean> {
  await ensureQaTables()
  const { rowCount } = await query(`DELETE FROM retencion_qa_preguntas WHERE proyecto_id = $1 AND id = $2`, [proyectoId, id])
  return rowCount > 0
}

/** Cambia las preguntas automáticas por otras nuevas (las escritas a mano no se tocan). */
export async function replaceAutoPreguntas(proyectoId: string, list: { pregunta: string; esperada: string; cita: string | null }[]): Promise<void> {
  await ensureQaTables()
  await query(`DELETE FROM retencion_qa_preguntas WHERE proyecto_id = $1 AND origen = 'auto'`, [proyectoId])
  for (const p of list) await addPregunta(proyectoId, { ...p, origen: 'auto' })
}

/**
 * Tras leer el sistema desde cero: se quitan las propuestas de normas del cerebro anterior que nadie había
 * decidido y que el nuevo ya no dice. Las aprobadas, descartadas o pasadas al filtro no se tocan.
 */
export async function quitarPropuestasViejas(proyectoId: string, vigentes: string[]): Promise<number> {
  await ensureQaTables()
  const { rowCount } = await query(
    `DELETE FROM retencion_qa_inbox WHERE proyecto_id = $1 AND origen = 'cerebro' AND estado = 'pendiente' AND NOT (COALESCE(origen_ref, '') = ANY($2::text[]))`,
    [proyectoId, vigentes]
  )
  return rowCount ?? 0
}

export type BrainDoc = { fuente: string; ruta: string; contenido: string }

/**
 * Guarda lo leído en este rastreo y quita lo de versiones anteriores (solo vale la última). En un
 * rastreo incremental (`keepExcept`) lo anterior que no ha cambiado pasa a la versión nueva.
 */
async function saveBrainDocs(proyectoId: string, version: number, docs: BrainDoc[], keepExcept?: string[]): Promise<void> {
  if (keepExcept) {
    const fuera = Array.from(new Set([...keepExcept, ...docs.map((d) => `${d.fuente}|${d.ruta}`)]))
    await query(`DELETE FROM retencion_qa_docs WHERE proyecto_id = $1 AND version <> $2 AND (fuente || '|' || ruta) = ANY($3::text[])`, [proyectoId, version, fuera])
    await query(`UPDATE retencion_qa_docs SET version = $2 WHERE proyecto_id = $1 AND version <> $2`, [proyectoId, version])
  }
  for (let i = 0; i < docs.length; i += 50) {
    const batch = docs.slice(i, i + 50)
    const values: unknown[] = []
    const tuples = batch.map((d, j) => {
      values.push(proyectoId, version, d.fuente, d.ruta, d.contenido)
      const b = j * 5
      return `($${b + 1}, $${b + 2}, $${b + 3}, $${b + 4}, $${b + 5})`
    })
    await query(`INSERT INTO retencion_qa_docs (proyecto_id, version, fuente, ruta, contenido) VALUES ${tuples.join(', ')}`, values)
  }
  await query(`DELETE FROM retencion_qa_docs WHERE proyecto_id = $1 AND version <> $2`, [proyectoId, version])
}

/** Documentos leídos en el último rastreo (sin el contenido). */
export async function listBrainDocs(proyectoId: string): Promise<{ fuente: string; ruta: string; chars: number }[]> {
  await ensureQaTables()
  const { rows } = await query<{ fuente: string; ruta: string; chars: number }>(
    `SELECT d.fuente, d.ruta, LENGTH(d.contenido) AS chars
       FROM retencion_qa_docs d JOIN retencion_qa_brain b ON b.proyecto_id = d.proyecto_id AND b.version = d.version
      WHERE d.proyecto_id = $1
      ORDER BY d.fuente, d.ruta`,
    [proyectoId]
  )
  return rows.map((r) => ({ ...r, chars: Number(r.chars) }))
}

/** Lo leído en el último rastreo, con el texto (los más útiles primero), hasta un tope de caracteres. */
export async function listBrainDocsContent(proyectoId: string, maxChars: number): Promise<BrainDoc[]> {
  await ensureQaTables()
  const { rows } = await query<BrainDoc>(
    `SELECT d.fuente, d.ruta, d.contenido
       FROM retencion_qa_docs d JOIN retencion_qa_brain b ON b.proyecto_id = d.proyecto_id AND b.version = d.version
      WHERE d.proyecto_id = $1
      ORDER BY (d.ruta ILIKE '%.md') DESC, (d.ruta ILIKE '%prompt%') DESC, LENGTH(d.contenido) ASC
      LIMIT 120`,
    [proyectoId]
  )
  const out: BrainDoc[] = []
  let total = 0
  for (const r of rows) {
    if (total + Math.min(r.contenido.length, 9_000) > maxChars) break
    total += Math.min(r.contenido.length, 9_000)
    out.push(r)
  }
  return out
}

/* ───────────── Flujo 1 · configuración ───────────── */

/** Móviles limpios: solo dígitos, con prefijo de país, sin repetir. */
export function cleanPhones(list: unknown): string[] {
  if (!Array.isArray(list)) return []
  const out: string[] = []
  for (const x of list) {
    const d = String(x ?? '').replace(/\D/g, '')
    if (d.length >= 9 && d.length <= 15 && !out.includes(d)) out.push(d)
  }
  return out.slice(0, 20)
}

export function whatsappOf(v: unknown): WhatsappConfig {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
  return { enabled: o.enabled === true, to: cleanPhones(o.to) }
}

export function flow1Of(row: { flow1: Partial<Flow1Config> | null }): Flow1Config {
  const f = (row.flow1 || {}) as Partial<Flow1Config>
  const every = Number(f.repo_every_minutes)
  return {
    manual: f.manual !== false,
    tareas: f.tareas === true,
    repo: f.repo === true,
    repo_every_minutes: Number.isFinite(every) && every >= 15 ? Math.min(every, 10080) : DEFAULT_FLOW1.repo_every_minutes,
    whatsapp: whatsappOf(f.whatsapp),
  }
}

export async function saveFlow1Config(proyectoId: string, config: Flow1Config): Promise<void> {
  const row = await getBrainRow(proyectoId)
  const before = flow1Of(row)
  const clean: Flow1Config = { ...config, whatsapp: whatsappOf(config.whatsapp) }
  await query(
    `UPDATE retencion_qa_brain
       SET flow1 = $2::jsonb, flow1_configured = TRUE,
           last_ticket_scan_at = CASE WHEN $3 THEN NOW() ELSE last_ticket_scan_at END,
           tour_step = CASE WHEN tour_step = 'flujo1' THEN 'hecho' ELSE tour_step END
     WHERE proyecto_id = $1`,
    // Al activar las tareas se empieza desde ahora: lo hecho antes ya lo recoge el cerebro.
    [proyectoId, JSON.stringify(clean), clean.tareas && !before.tareas]
  )
}

/** Última tarea revisada (la columna se llama así por la primera versión, que miraba tickets). */
export async function markTaskScan(proyectoId: string, at: Date): Promise<void> {
  await query(`UPDATE retencion_qa_brain SET last_ticket_scan_at = $2 WHERE proyecto_id = $1`, [proyectoId, at])
}

export async function markRepoScan(proyectoId: string, sha: string | null): Promise<void> {
  await query(
    `UPDATE retencion_qa_brain SET last_repo_scan_at = NOW(), last_repo_sha = COALESCE($2, last_repo_sha) WHERE proyecto_id = $1`,
    [proyectoId, sha]
  )
}

export async function listFlow1Projects(): Promise<BrainRow[]> {
  await ensureQaTables()
  const { rows } = await query<BrainRow>(`SELECT * FROM retencion_qa_brain WHERE flow1_configured = TRUE`)
  return rows
}

/* ───────────── Normas y bandeja ───────────── */

type RuleRow = {
  id: string
  code: string
  regla: string
  area: string | null
  canal: string | null
  gravedad: string
  estado: string
  origen_tipo: string
  origen_ref: string | null
  contexto?: string | null
  como_comprobar?: string | null
  created_at: Date
}

function toNorma(r: RuleRow): Norma {
  return {
    id: String(r.id),
    code: r.code,
    regla: r.regla,
    area: r.area,
    canal: r.canal,
    gravedad: r.gravedad === 'alta' || r.gravedad === 'baja' ? r.gravedad : 'media',
    estado: r.estado === 'sustituida' ? 'sustituida' : r.estado === 'retirada' ? 'retirada' : 'activa',
    contexto: r.contexto || null,
    como_comprobar: r.como_comprobar || null,
    origen_tipo: r.origen_tipo as InboxOrigen,
    origen_ref: r.origen_ref,
    created_at: new Date(r.created_at).toISOString(),
  }
}

export async function listNormas(proyectoId: string): Promise<Norma[]> {
  await ensureQaTables()
  const { rows } = await query<RuleRow>(
    // Las vaciadas no se enseñan ni cuentan (se pueden recuperar deshaciendo el vaciado).
    `SELECT * FROM retencion_qa_rules WHERE proyecto_id = $1 AND estado <> 'vaciada' ORDER BY estado ASC, code ASC`,
    [proyectoId]
  )
  return rows.map(toNorma)
}

type InboxRow = {
  id: string
  origen: string
  origen_ref: string | null
  titulo: string
  texto: string
  propuesta: Propuesta
  estado: string
  created_at: Date
}

function toInbox(r: InboxRow): InboxItem {
  return {
    id: String(r.id),
    origen: r.origen as InboxOrigen,
    origen_ref: r.origen_ref,
    titulo: r.titulo,
    texto: r.texto,
    propuesta: r.propuesta,
    estado: r.estado === 'aprobada' || r.estado === 'descartada' || r.estado === 'enviada' ? r.estado : 'pendiente',
    created_at: new Date(r.created_at).toISOString(),
  }
}

export async function listInbox(proyectoId: string): Promise<InboxItem[]> {
  await ensureQaTables()
  const { rows } = await query<InboxRow>(
    `SELECT * FROM retencion_qa_inbox WHERE proyecto_id = $1 AND estado <> 'vaciada'
     ORDER BY (estado = 'pendiente') DESC, created_at DESC LIMIT 200`,
    [proyectoId]
  )
  return rows.map(toInbox)
}

/** Añade una entrada a la bandeja. Si ya existe (mismo origen y referencia) no la duplica. */
export async function addInbox(
  proyectoId: string,
  item: { origen: InboxOrigen; origen_ref: string | null; titulo: string; texto: string; propuesta: Propuesta }
): Promise<InboxItem | null> {
  await ensureQaTables()
  const { rows } = await query<InboxRow>(
    `INSERT INTO retencion_qa_inbox (proyecto_id, origen, origen_ref, titulo, texto, propuesta)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb)
     ON CONFLICT DO NOTHING
     RETURNING *`,
    [proyectoId, item.origen, item.origen_ref, item.titulo.slice(0, 300), item.texto.slice(0, 8000), JSON.stringify(item.propuesta)]
  )
  return rows[0] ? toInbox(rows[0]) : null
}

export async function inboxRefExists(proyectoId: string, origen: InboxOrigen, ref: string): Promise<boolean> {
  await ensureQaTables()
  const { rows } = await query(
    `SELECT 1 FROM retencion_qa_inbox WHERE proyecto_id = $1 AND origen = $2 AND origen_ref = $3 LIMIT 1`,
    [proyectoId, origen, ref]
  )
  return rows.length > 0
}

/** Prefijo de los códigos de norma: primera palabra del proyecto, en mayúsculas y sin acentos. */
export function codePrefix(name: string): string {
  const word = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)[0]
  return (word || 'NORMA').toUpperCase().slice(0, 10)
}

export function nextCode(prefix: string, existing: string[]): string {
  let max = 0
  for (const c of existing) {
    const m = c.match(/-(\d+)$/)
    if (m && c.startsWith(`${prefix}-`)) max = Math.max(max, Number(m[1]))
  }
  return `${prefix}-${String(max + 1).padStart(3, '0')}`
}

/**
 * Decide una entrada de la bandeja. Aprobar una propuesta «nueva» crea la norma;
 * «modificar» crea la versión nueva y deja la anterior como sustituida.
 */
export async function decideInbox(
  proyectoId: string,
  proyectoName: string,
  inboxId: string,
  decision: 'aprobar' | 'descartar',
  override?: { regla?: string }
): Promise<{ item: InboxItem; norma: Norma | null }> {
  await ensureQaTables()
  const { rows } = await query<InboxRow>(
    `SELECT * FROM retencion_qa_inbox WHERE id = $1 AND proyecto_id = $2`,
    [inboxId, proyectoId]
  )
  const row = rows[0]
  if (!row) throw new Error('Entrada no encontrada')
  if (row.estado !== 'pendiente') return { item: toInbox(row), norma: null }

  let norma: Norma | null = null
  const p = row.propuesta
  if (decision === 'aprobar' && (p.accion === 'nueva' || p.accion === 'modificar')) {
    const regla = (override?.regla || p.regla || '').trim()
    if (!regla) throw new Error('La propuesta no tiene texto de norma')
    const existing = await query<{ code: string }>(`SELECT code FROM retencion_qa_rules WHERE proyecto_id = $1`, [proyectoId])
    const code = nextCode(codePrefix(proyectoName), existing.rows.map((r) => r.code))
    if (p.accion === 'modificar' && p.norma) {
      await query(
        `UPDATE retencion_qa_rules SET estado = 'sustituida', updated_at = NOW() WHERE proyecto_id = $1 AND code = $2`,
        [proyectoId, p.norma]
      )
    }
    const ins = await query<RuleRow>(
      `INSERT INTO retencion_qa_rules (proyecto_id, code, regla, area, canal, gravedad, origen_tipo, origen_ref, contexto, como_comprobar)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *`,
      [proyectoId, code, regla, p.area || null, p.canal || null, p.gravedad || 'media', row.origen, row.origen_ref, p.contexto?.trim().slice(0, 600) || null, p.como_comprobar?.trim().slice(0, 600) || null]
    )
    norma = toNorma(ins.rows[0])
  }

  const upd = await query<InboxRow>(
    `UPDATE retencion_qa_inbox SET estado = $3, decided_at = NOW(), rule_id = $4 WHERE id = $1 AND proyecto_id = $2 RETURNING *`,
    [inboxId, proyectoId, decision === 'aprobar' ? 'aprobada' : 'descartada', norma ? norma.id : null]
  )
  return { item: toInbox(upd.rows[0]), norma }
}

/** Pone una norma activa en «retirada» (no se borra: se puede reactivar). Devuelve false si no estaba activa. */
export async function retireNorma(proyectoId: string, code: string): Promise<boolean> {
  await ensureQaTables()
  const r = await query(`UPDATE retencion_qa_rules SET estado = 'retirada', updated_at = NOW() WHERE proyecto_id = $1 AND code = $2 AND estado = 'activa'`, [proyectoId, code])
  return (r.rowCount ?? 0) > 0
}

/** Vuelve a activar una norma retirada o sustituida. */
export async function reactivateNorma(proyectoId: string, code: string): Promise<boolean> {
  await ensureQaTables()
  const r = await query(`UPDATE retencion_qa_rules SET estado = 'activa', updated_at = NOW() WHERE proyecto_id = $1 AND code = $2 AND estado <> 'activa'`, [proyectoId, code])
  return (r.rowCount ?? 0) > 0
}

/** Mejora una norma activa SIN cambiar lo que exige (mismo texto): contexto, cómo comprobarla, área, canal y gravedad. Conserva su código. */
export async function enrichNorma(
  proyectoId: string,
  code: string,
  d: { contexto?: string; como_comprobar?: string; area?: string; canal?: string; gravedad?: Gravedad }
): Promise<boolean> {
  await ensureQaTables()
  const r = await query(
    `UPDATE retencion_qa_rules SET
       contexto = COALESCE(NULLIF($3, ''), contexto),
       como_comprobar = COALESCE(NULLIF($4, ''), como_comprobar),
       area = COALESCE(NULLIF($5, ''), area),
       canal = COALESCE(NULLIF($6, ''), canal),
       gravedad = COALESCE($7, gravedad),
       updated_at = NOW()
     WHERE proyecto_id = $1 AND code = $2 AND estado = 'activa'`,
    [proyectoId, code, (d.contexto || '').slice(0, 600), (d.como_comprobar || '').slice(0, 600), d.area || '', d.canal || '', d.gravedad || null]
  )
  return (r.rowCount ?? 0) > 0
}

export async function getFlow1Public(proyectoId: string): Promise<Flow1Public> {
  const row = await getBrainRow(proyectoId)
  const [normas, inbox, pend] = await Promise.all([
    listNormas(proyectoId),
    listInbox(proyectoId),
    query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM retencion_qa_inbox WHERE proyecto_id = $1 AND estado = 'pendiente'`, [proyectoId]),
  ])
  return {
    config: flow1Of(row),
    configured: row.flow1_configured,
    last_task_scan_at: iso(row.last_ticket_scan_at),
    last_repo_scan_at: iso(row.last_repo_scan_at),
    last_repo_sha: row.last_repo_sha,
    normas,
    inbox,
    inbox_pendientes: pend.rows[0]?.n ?? 0,
  }
}

/* ───────────── Flujos de informe ───────────── */

/** Cada cuánto puede ir un informe (minutos). 0 = solo a mano. */
export const REPORT_EVERY = [0, 1440, 10080, 43200] as const

type ReportConfigRow = {
  kind: ReportKind
  enabled: boolean
  every_minutes: number
  whatsapp: unknown
  last_run_at: Date | null
  next_run_at: Date | null
}

const DEFAULT_EVERY: Record<ReportKind, number> = { real: 1440, mejoras: 10080 }

function toReportConfig(kind: ReportKind, r: ReportConfigRow | undefined): ReportConfig {
  return {
    kind,
    enabled: r?.enabled ?? false,
    every_minutes: r ? r.every_minutes : DEFAULT_EVERY[kind],
    whatsapp: whatsappOf(r?.whatsapp),
    last_run_at: iso(r?.last_run_at ?? null),
    next_run_at: iso(r?.next_run_at ?? null),
  }
}

export async function getReportConfig(proyectoId: string, kind: ReportKind): Promise<ReportConfig> {
  await ensureQaTables()
  const { rows } = await query<ReportConfigRow>(
    `SELECT * FROM retencion_qa_report_config WHERE proyecto_id = $1 AND kind = $2`,
    [proyectoId, kind]
  )
  return toReportConfig(kind, rows[0])
}

export async function saveReportConfig(
  proyectoId: string,
  kind: ReportKind,
  input: { enabled: boolean; every_minutes: number; whatsapp: WhatsappConfig }
): Promise<ReportConfig> {
  await ensureQaTables()
  const every = (REPORT_EVERY as readonly number[]).includes(input.every_minutes) ? input.every_minutes : DEFAULT_EVERY[kind]
  // La siguiente ejecución cuenta desde la última (o desde ahora si nunca se ha ejecutado).
  await query(
    `INSERT INTO retencion_qa_report_config (proyecto_id, kind, enabled, every_minutes, whatsapp, next_run_at)
     VALUES ($1, $2, $3, $4, $5::jsonb, CASE WHEN $3 AND $4 > 0 THEN NOW() + make_interval(mins => $4) END)
     ON CONFLICT (proyecto_id, kind) DO UPDATE
       SET enabled = EXCLUDED.enabled, every_minutes = EXCLUDED.every_minutes, whatsapp = EXCLUDED.whatsapp,
           next_run_at = CASE WHEN EXCLUDED.enabled AND EXCLUDED.every_minutes > 0
                              THEN COALESCE(retencion_qa_report_config.last_run_at, NOW()) + make_interval(mins => EXCLUDED.every_minutes)
                         END`,
    [proyectoId, kind, input.enabled, every, JSON.stringify(whatsappOf(input.whatsapp))]
  )
  return getReportConfig(proyectoId, kind)
}

/** Informes que tocan ahora. */
export async function listDueReports(): Promise<{ proyecto_id: string; kind: ReportKind }[]> {
  await ensureQaTables()
  const { rows } = await query<{ proyecto_id: string; kind: ReportKind }>(
    `SELECT proyecto_id, kind FROM retencion_qa_report_config
      WHERE enabled AND every_minutes > 0 AND next_run_at IS NOT NULL AND next_run_at <= NOW()`
  )
  return rows
}

type ReportRunRow = {
  id: string
  kind: ReportKind
  trigger: 'manual' | 'cron'
  status: 'running' | 'ok' | 'error' | 'stopped'
  output: ReportOutput | null
  error: string | null
  usage: BrainUsage | null
  whatsapp: { sent: number; errors: string[] } | null
  started_at: Date
  finished_at: Date | null
}

/**
 * Una ejecución que lleva 5 minutos sin dar señales (el servidor se reinició o se
 * cortó) se cierra como interrumpida: así nunca se queda «Generando informe…» para siempre.
 */
async function closeStaleReportRuns(proyectoId: string, kind: ReportKind): Promise<void> {
  await query(
    `UPDATE retencion_qa_report_runs
        SET status = 'error', error = 'Se interrumpió (el servidor se reinició o dejó de responder). Vuelve a ejecutarlo.', finished_at = NOW()
      WHERE proyecto_id = $1 AND kind = $2 AND status = 'running'
        AND COALESCE(heartbeat_at, started_at) < NOW() - INTERVAL '5 minutes'`,
    [proyectoId, kind]
  )
}

/** Señal de vida de una ejecución en marcha. */
export async function heartbeatReportRun(runId: string): Promise<void> {
  await query(`UPDATE retencion_qa_report_runs SET heartbeat_at = NOW() WHERE id = $1`, [runId])
}

/** Cierra como parada una ejecución que ya no corre en este proceso (por ejemplo, tras un reinicio). */
export async function markReportRunsStopped(proyectoId: string, kind: ReportKind): Promise<number> {
  const { rowCount } = await query(
    `UPDATE retencion_qa_report_runs SET status = 'stopped', error = 'Parado a mano', finished_at = NOW()
      WHERE proyecto_id = $1 AND kind = $2 AND status = 'running'`,
    [proyectoId, kind]
  )
  return rowCount
}

function toReportRun(r: ReportRunRow): ReportRun {
  return {
    id: String(r.id),
    kind: r.kind,
    trigger: r.trigger,
    status: r.status,
    output: r.output,
    error: r.error,
    usage: r.usage,
    whatsapp: r.whatsapp,
    started_at: new Date(r.started_at).toISOString(),
    finished_at: iso(r.finished_at),
  }
}

/** Empieza una ejecución. Devuelve null si ya hay una en marcha (de menos de 30 min). */
export async function startReportRun(proyectoId: string, kind: ReportKind, trigger: 'manual' | 'cron'): Promise<string | null> {
  await ensureQaTables()
  await closeStaleReportRuns(proyectoId, kind)
  const busy = await query(
    `SELECT 1 FROM retencion_qa_report_runs WHERE proyecto_id = $1 AND kind = $2 AND status = 'running' LIMIT 1`,
    [proyectoId, kind]
  )
  if (busy.rows.length) return null
  const { rows } = await query<{ id: string }>(
    `INSERT INTO retencion_qa_report_runs (proyecto_id, kind, trigger) VALUES ($1, $2, $3) RETURNING id`,
    [proyectoId, kind, trigger]
  )
  await query(
    `UPDATE retencion_qa_report_config
        SET last_run_at = NOW(),
            next_run_at = CASE WHEN enabled AND every_minutes > 0 THEN NOW() + make_interval(mins => every_minutes) END
      WHERE proyecto_id = $1 AND kind = $2`,
    [proyectoId, kind]
  )
  return String(rows[0].id)
}

export async function finishReportRun(
  runId: string,
  result: { status: 'ok' | 'error' | 'stopped'; output: ReportOutput | null; error: string | null; usage: BrainUsage | null; whatsapp: ReportRun['whatsapp'] }
): Promise<void> {
  await query(
    `UPDATE retencion_qa_report_runs
        SET status = $2, output = $3::jsonb, error = $4, usage = $5::jsonb, whatsapp = $6::jsonb, finished_at = NOW()
      WHERE id = $1`,
    [
      runId,
      result.status,
      result.output ? JSON.stringify(result.output) : null,
      result.error,
      result.usage ? JSON.stringify(result.usage) : null,
      result.whatsapp ? JSON.stringify(result.whatsapp) : null,
    ]
  )
}

export async function listReportRuns(proyectoId: string, kind: ReportKind, limit = 20): Promise<ReportRun[]> {
  await ensureQaTables()
  await closeStaleReportRuns(proyectoId, kind)
  const { rows } = await query<ReportRunRow>(
    `SELECT * FROM retencion_qa_report_runs WHERE proyecto_id = $1 AND kind = $2 ORDER BY started_at DESC LIMIT $3`,
    [proyectoId, kind, limit]
  )
  return rows.map(toReportRun)
}

/** Fecha desde la que mira un informe: la última ejecución buena o, si no hay, su periodo. */
export async function reportSince(proyectoId: string, kind: ReportKind, fallbackMinutes: number): Promise<Date> {
  const { rows } = await query<{ started_at: Date }>(
    `SELECT started_at FROM retencion_qa_report_runs WHERE proyecto_id = $1 AND kind = $2 AND status = 'ok' ORDER BY started_at DESC LIMIT 1`,
    [proyectoId, kind]
  )
  return rows[0] ? new Date(rows[0].started_at) : new Date(Date.now() - fallbackMinutes * 60_000)
}
