import { normalizaPrograma, type VigPrograma } from './programa'
import { query } from '@/lib/db'
import { nombresDeCliente } from '@/lib/retencion/empresa'
import type { BrainUsage } from '@/lib/retencion/qa/types'
import {
  cleanPhones,
  DEFAULT_VIG_CONFIG,
  type ConvReview,
  type Coverage,
  type DayMetrics,
  type TicketAbierto,
  type Estado,
  type VigConfig,
  type VigMapping,
  type VigNodos,
  type VigRun,
  type VigWeekly,
  type WeeklyOutput,
} from './types'

/** Tablas de la vigilancia. Se crean solas la primera vez, como el resto de retención. */
let ensured: Promise<void> | null = null

export function ensureVigTables(): Promise<void> {
  if (!ensured) {
    ensured = (async () => {
      await query(`
        CREATE TABLE IF NOT EXISTS retencion_vig_config (
          proyecto_id        UUID PRIMARY KEY,
          enabled            BOOLEAN NOT NULL DEFAULT FALSE,
          mapping            JSONB,
          max_conversaciones INT NOT NULL DEFAULT 200,
          updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )`)
      await query(`
        CREATE TABLE IF NOT EXISTS retencion_vig_runs (
          id            BIGSERIAL PRIMARY KEY,
          proyecto_id   UUID NOT NULL,
          day           DATE NOT NULL,
          trigger       TEXT NOT NULL,
          status        TEXT NOT NULL DEFAULT 'running',
          estado        TEXT,
          razones       JSONB NOT NULL DEFAULT '[]'::jsonb,
          coverage      JSONB,
          metrics       JSONB,
          progress      JSONB,
          usage         JSONB,
          error         TEXT,
          started_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          heartbeat_at  TIMESTAMPTZ,
          finished_at   TIMESTAMPTZ
        )`)
      await query(`CREATE INDEX IF NOT EXISTS retencion_vig_runs_proyecto ON retencion_vig_runs (proyecto_id, day DESC, started_at DESC)`)
      await query(`
        CREATE TABLE IF NOT EXISTS retencion_vig_convs (
          run_id     BIGINT NOT NULL,
          proyecto_id UUID NOT NULL,
          fuente     TEXT NOT NULL,
          conv_id    TEXT NOT NULL,
          at         TIMESTAMPTZ,
          veredicto  TEXT NOT NULL,
          normas     JSONB NOT NULL DEFAULT '[]'::jsonb,
          gravedad   TEXT,
          motivo     TEXT NOT NULL DEFAULT '',
          nota       INT,
          resultado  TEXT,
          mejora     TEXT,
          PRIMARY KEY (run_id, fuente, conv_id)
        )`)
      await query(`CREATE INDEX IF NOT EXISTS retencion_vig_convs_proyecto ON retencion_vig_convs (proyecto_id, at DESC)`)
      await query(`
        CREATE TABLE IF NOT EXISTS retencion_vig_weekly (
          id           BIGSERIAL PRIMARY KEY,
          proyecto_id  UUID NOT NULL,
          week_start   DATE NOT NULL,
          status       TEXT NOT NULL DEFAULT 'running',
          output       JSONB,
          usage        JSONB,
          error        TEXT,
          started_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          finished_at  TIMESTAMPTZ
        )`)
      await query(`CREATE INDEX IF NOT EXISTS retencion_vig_weekly_proyecto ON retencion_vig_weekly (proyecto_id, week_start DESC)`)
      await query(`CREATE TABLE IF NOT EXISTS retencion_vig_digest (day DATE PRIMARY KEY, sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`)
      // Cuándo se manda el parte: una sola programación para todos los clientes (una fila)
      await query(`CREATE TABLE IF NOT EXISTS retencion_vig_programa (id INT PRIMARY KEY DEFAULT 1, datos JSONB NOT NULL DEFAULT '{}'::jsonb, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`)
      // Regla nueva: como mucho las 200 más recientes desde la revisión anterior (antes, 300 por día)
      await query(`ALTER TABLE retencion_vig_config ALTER COLUMN max_conversaciones SET DEFAULT 200`)
      await query(`UPDATE retencion_vig_config SET max_conversaciones = 200 WHERE max_conversaciones = 300 AND updated_at < '2026-12-01'`)
      // Modelo elegible y segunda lectura de los incumplimientos; cita que prueba cada fallo
      await query(`ALTER TABLE retencion_vig_config ADD COLUMN IF NOT EXISTS model TEXT`)
      await query(`ALTER TABLE retencion_vig_config ADD COLUMN IF NOT EXISTS verificar BOOLEAN NOT NULL DEFAULT TRUE`)
      await query(`ALTER TABLE retencion_vig_convs ADD COLUMN IF NOT EXISTS evidencia TEXT`)
      await query(`ALTER TABLE retencion_vig_convs ADD COLUMN IF NOT EXISTS verificacion TEXT`)
      await query(`ALTER TABLE retencion_vig_convs ADD COLUMN IF NOT EXISTS experiencia JSONB`)
      // Detalle por norma, quién es la persona y cuánto hubo (para el informe y para preguntar por WhatsApp)
      await query(`ALTER TABLE retencion_vig_convs ADD COLUMN IF NOT EXISTS hallazgos JSONB`)
      await query(`ALTER TABLE retencion_vig_convs ADD COLUMN IF NOT EXISTS contacto JSONB`)
      await query(`ALTER TABLE retencion_vig_convs ADD COLUMN IF NOT EXISTS actividad JSONB`)
      // Lo que la dirección ha corregido («esto estaba bien»): se enseña en la conversación y el auditor aprende de ello
      await query(`ALTER TABLE retencion_vig_convs ADD COLUMN IF NOT EXISTS correccion JSONB`)
      await query(`
        CREATE TABLE IF NOT EXISTS retencion_vig_correcciones (
          id          BIGSERIAL PRIMARY KEY,
          proyecto_id UUID NOT NULL,
          run_id      BIGINT NOT NULL,
          fuente      TEXT NOT NULL,
          conv_id     TEXT NOT NULL,
          quitados    JSONB NOT NULL DEFAULT '[]'::jsonb,
          explicacion TEXT NOT NULL DEFAULT '',
          autor       TEXT NOT NULL DEFAULT '',
          original    JSONB NOT NULL,
          created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          anulada_at  TIMESTAMPTZ
        )`)
      await query(`CREATE INDEX IF NOT EXISTS retencion_vig_correcciones_proyecto ON retencion_vig_correcciones (proyecto_id, created_at DESC)`)
      // A quién va el parte de WhatsApp: los socios (por defecto) y/o otros números
      await query(`ALTER TABLE retencion_vig_config ADD COLUMN IF NOT EXISTS wa_socios BOOLEAN NOT NULL DEFAULT TRUE`)
      await query(`ALTER TABLE retencion_vig_config ADD COLUMN IF NOT EXISTS wa_numeros JSONB NOT NULL DEFAULT '[]'::jsonb`)
      await query(`ALTER TABLE retencion_vig_config ADD COLUMN IF NOT EXISTS wa_manual BOOLEAN NOT NULL DEFAULT TRUE`)
      // Lo que sacó cada nodo en cada ejecución (para el Historial)
      await query(`ALTER TABLE retencion_vig_runs ADD COLUMN IF NOT EXISTS nodos JSONB`)
      // Prompt, sistema, lado humano y promesas de cada conversación; y el examen del revisor
      await query(`ALTER TABLE retencion_vig_convs ADD COLUMN IF NOT EXISTS analisis JSONB`)
      // De qué tipo de consulta es cada conversación y si se siguió la instrucción de ese tipo
      await query(`ALTER TABLE retencion_vig_convs ADD COLUMN IF NOT EXISTS tipo JSONB`)
      await query(`CREATE TABLE IF NOT EXISTS retencion_vig_examen (proyecto_id UUID PRIMARY KEY, resultado JSONB NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`)
    })().catch((e) => {
      ensured = null
      throw e
    })
  }
  return ensured
}

const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null)
const day = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10))

/* ───────────── configuración ───────────── */

export async function getVigConfig(proyectoId: string): Promise<VigConfig> {
  await ensureVigTables()
  const { rows } = await query<{
    enabled: boolean
    mapping: VigMapping | null
    max_conversaciones: number
    model: string | null
    verificar: boolean
    wa_socios: boolean
    wa_numeros: unknown
    wa_manual: boolean
  }>(
    `SELECT enabled, mapping, max_conversaciones, model, verificar, wa_socios, wa_numeros, wa_manual FROM retencion_vig_config WHERE proyecto_id = $1`,
    [proyectoId]
  )
  return rows[0]
    ? {
        enabled: rows[0].enabled,
        mapping: rows[0].mapping,
        max_conversaciones: rows[0].max_conversaciones,
        model: rows[0].model || null,
        verificar: rows[0].verificar !== false,
        wa_socios: rows[0].wa_socios !== false,
        wa_numeros: cleanPhones(rows[0].wa_numeros),
        wa_manual: rows[0].wa_manual !== false,
      }
    : { ...DEFAULT_VIG_CONFIG }
}

export async function saveVigConfig(proyectoId: string, patch: Partial<VigConfig>): Promise<VigConfig> {
  const cur = await getVigConfig(proyectoId)
  const next = { ...cur, ...patch }
  await query(
    `INSERT INTO retencion_vig_config (proyecto_id, enabled, mapping, max_conversaciones, model, verificar, wa_socios, wa_numeros, wa_manual, updated_at)
     VALUES ($1, $2, $3::jsonb, $4, $5, $6, $7, $8::jsonb, $9, NOW())
     ON CONFLICT (proyecto_id) DO UPDATE
       SET enabled = EXCLUDED.enabled, mapping = EXCLUDED.mapping,
           max_conversaciones = EXCLUDED.max_conversaciones, model = EXCLUDED.model,
           verificar = EXCLUDED.verificar, wa_socios = EXCLUDED.wa_socios, wa_numeros = EXCLUDED.wa_numeros, wa_manual = EXCLUDED.wa_manual, updated_at = NOW()`,
    [
      proyectoId,
      next.enabled,
      next.mapping ? JSON.stringify(next.mapping) : null,
      next.max_conversaciones,
      next.model,
      next.verificar,
      next.wa_socios,
      JSON.stringify(cleanPhones(next.wa_numeros)),
      next.wa_manual !== false,
    ]
  )
  return next
}

/** Los clientes con la vigilancia activada. `name` es la empresa; `proyecto`, el título del proyecto. */
export async function listEnabledProjects(): Promise<{ proyecto_id: string; name: string; proyecto?: string }[]> {
  await ensureVigTables()
  const { rows } = await query<{ proyecto_id: string }>(`SELECT proyecto_id::text AS proyecto_id FROM retencion_vig_config WHERE enabled = TRUE`)
  const ids = rows.map((r) => r.proyecto_id)
  const nombres = await nombresDeCliente(ids)
  return ids
    .map((id) => ({ proyecto_id: id, name: nombres.get(id)?.name || 'Proyecto', proyecto: nombres.get(id)?.proyecto }))
    .sort((a, b) => a.name.localeCompare(b.name, 'es'))
}

/* ───────────── ejecuciones del día ───────────── */

type RunRow = Record<string, unknown>

function toRun(r: RunRow): VigRun {
  return {
    id: String(r.id),
    day: day(r.day),
    trigger: r.trigger === 'cron' ? 'cron' : r.trigger === 'prueba' ? 'prueba' : 'manual',
    status: (r.status as VigRun['status']) || 'running',
    estado: (r.estado as Estado | null) ?? null,
    razones: Array.isArray(r.razones) ? (r.razones as string[]) : [],
    coverage: (r.coverage as Coverage | null) ?? null,
    metrics: (r.metrics as DayMetrics | null) ?? null,
    progress: (r.progress as VigRun['progress']) ?? null,
    usage: (r.usage as BrainUsage | null) ?? null,
    error: (r.error as string | null) ?? null,
    started_at: iso(r.started_at) as string,
    finished_at: iso(r.finished_at),
    nodos: (r.nodos as VigNodos | null) ?? null,
  }
}

/** Lo que sacó un nodo en esta ejecución (se va sumando a lo que ya había). */
export async function setRunNodos(runId: string, patch: VigNodos): Promise<void> {
  await ensureVigTables()
  await query(`UPDATE retencion_vig_runs SET nodos = COALESCE(nodos, '{}'::jsonb) || $2::jsonb WHERE id = $1`, [runId, JSON.stringify(patch)])
}

/**
 * Hasta dónde llegó la última revisión buena antes de `antes` (de ahí arranca la siguiente).
 * Las revisiones antiguas no guardaban el periodo: se toma el final de su día. Estricto (<) para
 * que repetir un día vuelva a revisar el mismo periodo en vez de quedarse vacío.
 */
export async function lastCoveredUntil(proyectoId: string, antes: Date): Promise<Date | null> {
  await ensureVigTables()
  const { rows } = await query<{ t: Date | null }>(
    `SELECT MAX(h) AS t FROM (
       SELECT COALESCE((coverage->>'hasta')::timestamptz, ((day + 1)::timestamp AT TIME ZONE 'Europe/Madrid')) AS h
         FROM retencion_vig_runs
        WHERE proyecto_id = $1 AND status = 'ok' AND trigger <> 'prueba' AND coverage IS NOT NULL AND (coverage->>'verificable')::boolean IS TRUE
     ) x WHERE h < $2`,
    [proyectoId, antes]
  )
  return rows[0]?.t ? new Date(rows[0].t) : null
}

export const CORTADA = 'Se cortó a mitad porque el servidor se reinició (suele pasar al actualizar el CRM). Vuelve a lanzarla.'

/** Una revisión «en marcha» sin señal de vida desde hace 3 minutos ya no la está haciendo nadie. */
export async function closeOrphanVigRuns(proyectoId: string): Promise<void> {
  await ensureVigTables()
  await query(
    `UPDATE retencion_vig_runs SET status = 'error', error = $2, finished_at = NOW()
      WHERE proyecto_id = $1 AND status = 'running' AND COALESCE(heartbeat_at, started_at) < NOW() - INTERVAL '3 minutes'`,
    [proyectoId, CORTADA]
  )
}

/** Señal de vida mientras corre (también en los pasos largos que no avanzan el contador). */
export async function vigAlive(runId: string): Promise<void> {
  await query(`UPDATE retencion_vig_runs SET heartbeat_at = NOW() WHERE id = $1 AND status = 'running'`, [runId])
}

/** Abre una ejecución. Si ya hay una en marcha para ese proyecto (con latido reciente), no abre otra. */
export async function startVigRun(proyectoId: string, dayIso: string, trigger: 'manual' | 'cron' | 'prueba'): Promise<string | null> {
  await ensureVigTables()
  await closeOrphanVigRuns(proyectoId)
  const busy = await query(`SELECT 1 FROM retencion_vig_runs WHERE proyecto_id = $1 AND status = 'running' LIMIT 1`, [proyectoId])
  if (busy.rows.length) return null
  const { rows } = await query<{ id: string }>(
    `INSERT INTO retencion_vig_runs (proyecto_id, day, trigger, heartbeat_at) VALUES ($1, $2::date, $3, NOW()) RETURNING id::text`,
    [proyectoId, dayIso, trigger]
  )
  return rows[0]?.id ?? null
}

export async function vigHeartbeat(runId: string, progress: VigRun['progress']): Promise<void> {
  await query(`UPDATE retencion_vig_runs SET heartbeat_at = NOW(), progress = $2::jsonb WHERE id = $1`, [runId, progress ? JSON.stringify(progress) : null])
}

export async function finishVigRun(
  runId: string,
  r: { status: VigRun['status']; estado: Estado | null; razones: string[]; coverage: Coverage | null; metrics: DayMetrics | null; usage: BrainUsage | null; error: string | null }
): Promise<void> {
  await query(
    `UPDATE retencion_vig_runs
        SET status = $2, estado = $3, razones = $4::jsonb, coverage = $5::jsonb, metrics = $6::jsonb,
            usage = $7::jsonb, error = $8, finished_at = NOW(), heartbeat_at = NOW()
      WHERE id = $1`,
    [runId, r.status, r.estado, JSON.stringify(r.razones), r.coverage ? JSON.stringify(r.coverage) : null, r.metrics ? JSON.stringify(r.metrics) : null, r.usage ? JSON.stringify(r.usage) : null, r.error]
  )
}

export async function markVigRunsStopped(proyectoId: string, motivo = 'Parado a mano'): Promise<void> {
  await ensureVigTables()
  await query(
    `UPDATE retencion_vig_runs SET status = 'stopped', error = $2, finished_at = NOW() WHERE proyecto_id = $1 AND status = 'running'`,
    [proyectoId, motivo]
  )
}

export async function listVigRuns(proyectoId: string, limit = 40): Promise<VigRun[]> {
  await ensureVigTables()
  const { rows } = await query<RunRow>(
    `SELECT * FROM retencion_vig_runs WHERE proyecto_id = $1 ORDER BY started_at DESC LIMIT $2`,
    [proyectoId, limit]
  )
  return rows.map(toRun)
}

export async function getVigRun(runId: string): Promise<(VigRun & { proyecto_id: string }) | null> {
  await ensureVigTables()
  const { rows } = await query<RunRow>(`SELECT * FROM retencion_vig_runs WHERE id = $1`, [runId])
  return rows[0] ? { ...toRun(rows[0]), proyecto_id: String(rows[0].proyecto_id) } : null
}

/** La última ejecución terminada (o en marcha) de un día concreto. */
export async function latestRunForDay(proyectoId: string, dayIso: string): Promise<VigRun | null> {
  await ensureVigTables()
  const { rows } = await query<RunRow>(
    `SELECT * FROM retencion_vig_runs WHERE proyecto_id = $1 AND day = $2::date AND trigger <> 'prueba' ORDER BY started_at DESC LIMIT 1`,
    [proyectoId, dayIso]
  )
  return rows[0] ? toRun(rows[0]) : null
}

/* ───────────── conversaciones revisadas ───────────── */

export async function saveConvReview(runId: string, proyectoId: string, c: ConvReview): Promise<void> {
  await query(
    `INSERT INTO retencion_vig_convs (run_id, proyecto_id, fuente, conv_id, at, veredicto, normas, gravedad, motivo, nota, resultado, mejora, evidencia, verificacion, experiencia, hallazgos, contacto, actividad, analisis, tipo)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10, $11, $12, $13, $14, $15::jsonb, $16::jsonb, $17::jsonb, $18::jsonb, $19::jsonb, $20::jsonb)
     ON CONFLICT (run_id, fuente, conv_id) DO UPDATE
       SET veredicto = EXCLUDED.veredicto, normas = EXCLUDED.normas, gravedad = EXCLUDED.gravedad,
           motivo = EXCLUDED.motivo, nota = EXCLUDED.nota, resultado = EXCLUDED.resultado, mejora = EXCLUDED.mejora,
           evidencia = EXCLUDED.evidencia, verificacion = EXCLUDED.verificacion, experiencia = EXCLUDED.experiencia,
           at = EXCLUDED.at, hallazgos = EXCLUDED.hallazgos, contacto = EXCLUDED.contacto, actividad = EXCLUDED.actividad, analisis = EXCLUDED.analisis, tipo = EXCLUDED.tipo`,
    [
      runId,
      proyectoId,
      c.fuente,
      c.conv_id.slice(0, 200),
      c.at,
      c.veredicto,
      JSON.stringify(c.normas),
      c.gravedad,
      c.motivo.slice(0, 1000),
      c.nota,
      c.resultado,
      c.mejora,
      c.evidencia ? c.evidencia.slice(0, 600) : null,
      c.verificacion ? c.verificacion.slice(0, 600) : null,
      c.experiencia ? JSON.stringify(c.experiencia) : null,
      c.hallazgos?.length ? JSON.stringify(c.hallazgos) : null,
      c.contacto ? JSON.stringify(c.contacto) : null,
      c.actividad ? JSON.stringify(c.actividad) : null,
      c.analisis ? JSON.stringify(c.analisis) : null,
      c.tipo ? JSON.stringify(c.tipo) : null,
    ]
  )
}

export function toConv(r: RunRow): ConvReview {
  return {
    fuente: String(r.fuente),
    conv_id: String(r.conv_id),
    at: iso(r.at),
    veredicto: r.veredicto as ConvReview['veredicto'],
    normas: Array.isArray(r.normas) ? (r.normas as string[]) : [],
    gravedad: (r.gravedad as ConvReview['gravedad']) ?? null,
    motivo: String(r.motivo || ''),
    nota: r.nota == null ? null : Number(r.nota),
    resultado: (r.resultado as string | null) ?? null,
    mejora: (r.mejora as string | null) ?? null,
    evidencia: (r.evidencia as string | null) ?? null,
    verificacion: (r.verificacion as string | null) ?? null,
    experiencia: (r.experiencia as ConvReview['experiencia']) ?? null,
    hallazgos: (r.hallazgos as ConvReview['hallazgos']) ?? null,
    contacto: (r.contacto as ConvReview['contacto']) ?? null,
    actividad: (r.actividad as ConvReview['actividad']) ?? null,
    correccion: (r.correccion as ConvReview['correccion']) ?? null,
    analisis: (r.analisis as ConvReview['analisis']) ?? null,
    tipo: (r.tipo as ConvReview['tipo']) ?? null,
  }
}

/** Los tickets sin resolver del proyecto ahora mismo (el mismo criterio que la pestaña Tickets). */
export async function openTickets(proyectoId: string): Promise<TicketAbierto[]> {
  const { rows } = await query<{ id: string; title: string; status: string; priority: string; created_at: Date }>(
    `SELECT id::text, title, status, priority, created_at FROM tickets
      WHERE project_id = $1 AND status IN ('open','in_progress') ORDER BY created_at DESC LIMIT 100`,
    [proyectoId]
  ).catch(() => ({ rows: [] as { id: string; title: string; status: string; priority: string; created_at: Date }[] }))
  return rows.map((r) => ({ id: r.id, titulo: r.title, estado: r.status, prioridad: r.priority, creado: iso(r.created_at) || '' }))
}

export async function listConvReviews(runId: string): Promise<ConvReview[]> {
  await ensureVigTables()
  const { rows } = await query<RunRow>(
    `SELECT * FROM retencion_vig_convs WHERE run_id = $1
      ORDER BY CASE veredicto WHEN 'incumple' THEN 0 WHEN 'dudosa' THEN 1 WHEN 'error' THEN 2 ELSE 3 END, at`,
    [runId]
  )
  return rows.map(toConv)
}

/** Lo revisado en una semana: la última ejecución terminada de cada día. */
export async function weekData(proyectoId: string, desde: string, hasta: string): Promise<{ runs: VigRun[]; convs: ConvReview[] }> {
  await ensureVigTables()
  const { rows } = await query<RunRow>(
    `SELECT DISTINCT ON (day) * FROM retencion_vig_runs
      WHERE proyecto_id = $1 AND day >= $2::date AND day < $3::date AND status = 'ok' AND trigger <> 'prueba'
      ORDER BY day, started_at DESC`,
    [proyectoId, desde, hasta]
  )
  const runs = rows.map(toRun)
  if (!runs.length) return { runs, convs: [] }
  const c = await query<RunRow>(`SELECT * FROM retencion_vig_convs WHERE run_id = ANY($1::bigint[])`, [runs.map((r) => r.id)])
  return { runs, convs: c.rows.map(toConv) }
}

/* ───────────── informe semanal ───────────── */

function toWeekly(r: RunRow): VigWeekly {
  return {
    id: String(r.id),
    week_start: day(r.week_start),
    status: (r.status as VigWeekly['status']) || 'running',
    output: (r.output as WeeklyOutput | null) ?? null,
    usage: (r.usage as BrainUsage | null) ?? null,
    error: (r.error as string | null) ?? null,
    started_at: iso(r.started_at) as string,
    finished_at: iso(r.finished_at),
  }
}

export async function startWeekly(proyectoId: string, weekStart: string): Promise<string | null> {
  await ensureVigTables()
  await query(
    `UPDATE retencion_vig_weekly SET status = 'error', error = 'Se cortó', finished_at = NOW()
      WHERE proyecto_id = $1 AND status = 'running' AND started_at < NOW() - INTERVAL '30 minutes'`,
    [proyectoId]
  )
  const busy = await query(`SELECT 1 FROM retencion_vig_weekly WHERE proyecto_id = $1 AND status = 'running' LIMIT 1`, [proyectoId])
  if (busy.rows.length) return null
  const { rows } = await query<{ id: string }>(
    `INSERT INTO retencion_vig_weekly (proyecto_id, week_start) VALUES ($1, $2::date) RETURNING id::text`,
    [proyectoId, weekStart]
  )
  return rows[0]?.id ?? null
}

export async function finishWeekly(id: string, r: { status: VigWeekly['status']; output: WeeklyOutput | null; usage: BrainUsage | null; error: string | null }): Promise<void> {
  await query(
    `UPDATE retencion_vig_weekly SET status = $2, output = $3::jsonb, usage = $4::jsonb, error = $5, finished_at = NOW() WHERE id = $1`,
    [id, r.status, r.output ? JSON.stringify(r.output) : null, r.usage ? JSON.stringify(r.usage) : null, r.error]
  )
}

export async function listWeekly(proyectoId: string, limit = 8): Promise<VigWeekly[]> {
  await ensureVigTables()
  const { rows } = await query<RunRow>(`SELECT * FROM retencion_vig_weekly WHERE proyecto_id = $1 ORDER BY started_at DESC LIMIT $2`, [proyectoId, limit])
  return rows.map(toWeekly)
}

export async function getWeekly(id: string): Promise<(VigWeekly & { proyecto_id: string }) | null> {
  await ensureVigTables()
  const { rows } = await query<RunRow>(`SELECT * FROM retencion_vig_weekly WHERE id = $1`, [id])
  return rows[0] ? { ...toWeekly(rows[0]), proyecto_id: String(rows[0].proyecto_id) } : null
}

export async function hasWeeklyFor(proyectoId: string, weekStart: string): Promise<boolean> {
  await ensureVigTables()
  const { rows } = await query(`SELECT 1 FROM retencion_vig_weekly WHERE proyecto_id = $1 AND week_start = $2::date LIMIT 1`, [proyectoId, weekStart])
  return rows.length > 0
}

/** Cuándo se manda el parte (una programación para todos los clientes). */
export async function getPrograma(): Promise<VigPrograma> {
  await ensureVigTables()
  const { rows } = await query<{ datos: unknown }>(`SELECT datos FROM retencion_vig_programa WHERE id = 1`)
  return normalizaPrograma(rows[0]?.datos)
}

export async function savePrograma(patch: Partial<VigPrograma>): Promise<VigPrograma> {
  const next = normalizaPrograma({ ...(await getPrograma()), ...patch })
  await query(
    `INSERT INTO retencion_vig_programa (id, datos, updated_at) VALUES (1, $1::jsonb, NOW())
     ON CONFLICT (id) DO UPDATE SET datos = EXCLUDED.datos, updated_at = NOW()`,
    [JSON.stringify(next)]
  )
  return next
}

/** El último día (anterior a `antes`) del que se mandó el parte: de ahí cuenta lo que no se ha contado. */
export async function lastDigestDay(antes: string): Promise<string | null> {
  await ensureVigTables()
  const { rows } = await query<{ day: unknown }>(`SELECT day FROM retencion_vig_digest WHERE day < $1::date ORDER BY day DESC LIMIT 1`, [antes])
  return rows[0] ? day(rows[0].day) : null
}

/** Marca el parte del día como enviado. Devuelve false si ya estaba (otro proceso lo mandó). */
export async function claimDigest(dayIso: string): Promise<boolean> {
  await ensureVigTables()
  const { rows } = await query(`INSERT INTO retencion_vig_digest (day) VALUES ($1::date) ON CONFLICT DO NOTHING RETURNING day`, [dayIso])
  return rows.length > 0
}
