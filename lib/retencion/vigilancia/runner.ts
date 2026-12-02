import { query } from '@/lib/db'
import { localDay, zonedToUtc } from '@/lib/horas/formula'
import { brainDigest, extractJson, gravedadOf, upgradeBrain } from '@/lib/retencion/qa/brain-format'
import { qaChat, qaModel, type ChatUsage } from '@/lib/retencion/qa/llm'
import { getBrainRow, listNormas } from '@/lib/retencion/qa/store'
import type { BrainUsage, Gravedad, Norma } from '@/lib/retencion/qa/types'
import { RunStopped, checkStop, markFinished, markRunning, raceStop, requestStop } from '@/lib/retencion/run-control'
import { detectMapping, projectConnections, readConversation, runCensus, type Conn } from './census'
import { reviewFrom } from './census-parse'
import { applyVerification, parseReview, parseVerify, reviewInput, REVIEW_PROMPT, verifyInput, VERIFY_PROMPT } from './review'
import { semaforo } from './semaforo'
import {
  finishVigRun,
  getVigConfig,
  lastCoveredUntil,
  markVigRunsStopped,
  saveConvReview,
  saveVigConfig,
  startVigRun,
  vigHeartbeat,
} from './store'
import type { CensusItem, ConvReview, Coverage, DayMetrics, VigMapping } from './types'

const TZ = 'Europe/Madrid'
const PARALLEL = 3

export const vigKey = (proyectoId: string) => `vigilancia:${proyectoId}`

/** Para la revisión en marcha. Si ya no corre en este proceso, se cierra en la base. */
export async function stopVigilancia(proyectoId: string): Promise<void> {
  if (!requestStop(vigKey(proyectoId))) await markVigRunsStopped(proyectoId)
}

/** Inicio y fin (UTC) de un día de Madrid; para hoy, hasta ahora. */
export function dayBounds(dayIso: string, now = new Date()): { desde: Date; hasta: Date } {
  const [y, m, d] = dayIso.split('-').map(Number)
  const desde = zonedToUtc(y, m, d, 0, TZ)
  const next = new Date(Date.UTC(y, m - 1, d + 1))
  const fin = zonedToUtc(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), 0, TZ)
  return { desde, hasta: fin.getTime() > now.getTime() ? now : fin }
}

export function todayMadrid(now = new Date()): string {
  return localDay(now, TZ)
}

export function yesterdayMadrid(now = new Date()): string {
  return localDay(new Date(now.getTime() - 86400000), TZ)
}

function newUsage(model: string = qaModel()): { usage: BrainUsage; meter: (u: ChatUsage) => void } {
  const usage: BrainUsage = { model, tokens_in: 0, tokens_out: 0, cost_usd: 0, calls: 0 }
  return {
    usage,
    meter: (u) => {
      usage.tokens_in += u.tokens_in
      usage.tokens_out += u.tokens_out
      usage.calls++
      usage.cost_usd = usage.cost_usd == null || u.cost_usd == null ? null : usage.cost_usd + u.cost_usd
    },
  }
}

/** Vuelve a detectar cómo leer el MCP del proyecto y lo guarda. */
export async function remapProject(proyectoId: string): Promise<VigMapping> {
  const { meter } = newUsage()
  const mapping = await detectMapping(proyectoId, meter)
  await saveVigConfig(proyectoId, { mapping })
  return mapping
}

/* ───────────── revisión de una conversación ───────────── */

const RANK: Record<Gravedad, number> = { baja: 1, media: 2, alta: 3 }

/** La gravedad de una conversación: la de la norma más grave que incumple. */
export function gravedadDe(codes: string[], normas: Norma[]): Gravedad {
  let g: Gravedad | null = null
  for (const code of codes) {
    const n = normas.find((x) => x.code.toLowerCase() === code.toLowerCase())
    if (n && (!g || RANK[n.gravedad] > RANK[g])) g = n.gravedad
  }
  return g || 'media'
}

type ReviewCtx = { name: string; brain: string; normas: Norma[]; model: string; verificar: boolean }

async function reviewOne(
  key: string,
  conns: Conn[],
  mapping: VigMapping,
  item: CensusItem,
  ctx: ReviewCtx,
  meter: (u: ChatUsage) => void
): Promise<ConvReview> {
  const base = { fuente: item.fuente, conv_id: item.id, at: item.at }
  const read = await raceStop(key, readConversation(conns, mapping, item))
  if (!read.ok || !read.text.trim()) {
    return { ...base, veredicto: 'error', normas: [], gravedad: null, motivo: `No se pudo leer: ${read.text.slice(0, 200) || 'vacía'}`, nota: null, resultado: null, mejora: null }
  }
  const head = `${item.fuente.toUpperCase()} ${item.id}${item.at ? ` · ${new Date(item.at).toLocaleString('es-ES', { timeZone: TZ })}` : ''}`

  // 1. Cada norma por separado, con cita literal
  const r = await raceStop(
    key,
    qaChat(
      [
        { role: 'system', content: REVIEW_PROMPT },
        { role: 'user', content: reviewInput(ctx.name, ctx.brain, ctx.normas, head, read.text) },
      ],
      { json: true, maxTokens: 1500, model: ctx.model }
    )
  )
  meter(r.usage)
  const p = parseReview((extractJson(r.text) || {}) as Record<string, unknown>, read.text)
  let rv: ConvReview = {
    ...base,
    veredicto: p.veredicto,
    normas: p.normas,
    gravedad: p.veredicto === 'incumple' ? gravedadDe(p.normas, ctx.normas) : p.veredicto === 'dudosa' ? gravedadOf('baja') : null,
    motivo: p.aviso ? `${p.motivo} ${p.aviso}`.trim().slice(0, 600) : p.motivo,
    nota: p.nota,
    resultado: p.resultado,
    mejora: p.mejora,
    evidencia: p.evidencia,
    verificacion: null,
  }

  // 2. Segunda lectura de cada incumplimiento, con otro enfoque
  if (ctx.verificar && rv.veredicto === 'incumple') {
    const v = await raceStop(
      key,
      qaChat(
        [
          { role: 'system', content: VERIFY_PROMPT },
          { role: 'user', content: verifyInput(ctx.normas, rv.normas, rv.evidencia ?? null, rv.motivo, head, read.text) },
        ],
        { json: true, maxTokens: 400, model: ctx.model }
      )
    )
    meter(v.usage)
    rv = applyVerification(rv, parseVerify(extractJson(v.text) as Record<string, unknown> | null))
  }
  return rv
}

/* ───────────── incidencias y tickets del día ───────────── */

async function opsOfDay(proyectoId: string, desde: Date, hasta: Date) {
  const inc = await query<{ abiertas: number; nuevas: number }>(
    `SELECT COUNT(*) FILTER (WHERE status = 'open')::int AS abiertas,
            COUNT(*) FILTER (WHERE status = 'open' AND created_at >= $2 AND created_at < $3)::int AS nuevas
       FROM retencion_incidents WHERE proyecto_id = $1`,
    [proyectoId, desde, hasta]
  ).catch(() => ({ rows: [{ abiertas: 0, nuevas: 0 }] }))
  const tk = await query<{ abiertos: number; urgentes: number }>(
    `SELECT COUNT(*) FILTER (WHERE status IN ('open','in_progress'))::int AS abiertos,
            COUNT(*) FILTER (WHERE status IN ('open','in_progress') AND priority IN ('high','critical'))::int AS urgentes
       FROM tickets WHERE project_id = $1`,
    [proyectoId]
  ).catch(() => ({ rows: [{ abiertos: 0, urgentes: 0 }] }))
  return { ...inc.rows[0], ...tk.rows[0] }
}

/* ───────────── ejecución del día ───────────── */

/**
 * Revisa un día de un proyecto: recuento → lectura una a una → semáforo.
 * Devuelve el id de la ejecución (o null si ya había una en marcha).
 */
export type RunOpts = { model?: string; limit?: number }

export async function runVigilancia(proyectoId: string, dayIso: string, trigger: 'manual' | 'cron' | 'prueba', opts: RunOpts = {}): Promise<string | null> {
  const runId = await startVigRun(proyectoId, dayIso, trigger)
  if (!runId) return null
  const key = vigKey(proyectoId)
  markRunning(key)
  void execute(runId, proyectoId, dayIso, trigger, opts)
    .catch(async (e) => {
      await finishVigRun(runId, { status: 'error', estado: null, razones: [], coverage: null, metrics: null, usage: null, error: e instanceof Error ? e.message : String(e) }).catch(
        () => undefined
      )
    })
    .finally(() => markFinished(key))
  return runId
}

async function execute(runId: string, proyectoId: string, dayIso: string, trigger: 'manual' | 'cron' | 'prueba', opts: RunOpts): Promise<void> {
  const key = vigKey(proyectoId)
  const { usage, meter } = newUsage(opts.model || qaModel())
  try {
    const cfg = await getVigConfig(proyectoId)
    const model = opts.model || cfg.model || qaModel()
    usage.model = model
    const conns = await projectConnections(proyectoId)
    // Desde donde llegó la revisión anterior hasta el final del día (o ahora, si es hoy).
    // Una prueba no mira un día: coge las últimas N conversaciones de los últimos 90 días.
    const isTest = trigger === 'prueba'
    const { hasta } = isTest ? { hasta: new Date() } : dayBounds(dayIso)
    const desde = isTest ? new Date(hasta.getTime() - 90 * 86400000) : reviewFrom(await lastCoveredUntil(proyectoId, hasta), hasta)
    const maxConv = isTest ? Math.min(Math.max(opts.limit || 200, 1), 500) : cfg.max_conversaciones
    const [row, normasAll, proj, ops] = await Promise.all([
      getBrainRow(proyectoId),
      listNormas(proyectoId),
      query<{ name: string }>(`SELECT name FROM proyectos WHERE id = $1`, [proyectoId]),
      opsOfDay(proyectoId, desde, hasta),
    ])
    const normas = normasAll.filter((n) => n.estado === 'activa')
    const name = proj.rows[0]?.name || 'Proyecto'

    // 1. Cómo leer el MCP (se detecta la primera vez o si se perdió)
    let mapping = cfg.mapping
    if (conns.length && (!mapping || !mapping.sources.length)) {
      mapping = await raceStop(key, detectMapping(proyectoId, meter))
      await saveVigConfig(proyectoId, { mapping })
    }

    // 2. Recuento sin IA
    const census = conns.length
      ? await runCensus(conns, mapping || { sources: [], problema: null, checked_at: null }, desde, hasta, maxConv, () => checkStop(key))
      : { items: [], verificable: false, motivo: 'El proyecto no tiene ningún MCP conectado.', truncado: false, por_fuente: {}, encontradas: 0, recortado: false }

    // 3. Cada una, leída entera y revisada
    const reviews: ConvReview[] = []
    const ctx: ReviewCtx = { name, brain: brainDigest(upgradeBrain(row.brain)).slice(0, 12_000), normas, model, verificar: cfg.verificar }
    let next = 0
    await vigHeartbeat(runId, { done: 0, total: census.items.length })
    const worker = async () => {
      while (next < census.items.length) {
        checkStop(key)
        const item = census.items[next++]
        let rv: ConvReview
        try {
          rv = await reviewOne(key, conns, mapping!, item, ctx, meter)
        } catch (e) {
          if (e instanceof RunStopped) throw e
          rv = { fuente: item.fuente, conv_id: item.id, at: item.at, veredicto: 'error', normas: [], gravedad: null, motivo: `Error al revisar: ${e instanceof Error ? e.message.slice(0, 200) : String(e)}`, nota: null, resultado: null, mejora: null }
        }
        reviews.push(rv)
        await saveConvReview(runId, proyectoId, rv)
        await vigHeartbeat(runId, { done: reviews.length, total: census.items.length })
      }
    }
    await Promise.all(Array.from({ length: Math.min(PARALLEL, census.items.length) }, worker))

    // 4. Números y semáforo (reglas fijas)
    const leidas = reviews.filter((r) => r.veredicto !== 'error')
    const notas = leidas.map((r) => r.nota).filter((n): n is number => n != null)
    const porResultado: Record<string, number> = {}
    for (const r of leidas) if (r.resultado) porResultado[r.resultado] = (porResultado[r.resultado] || 0) + 1
    const coverage: Coverage = {
      verificable: census.verificable,
      motivo: census.motivo,
      total: census.items.length,
      revisadas: leidas.length,
      sin_leer: census.items.length - leidas.length,
      truncado: census.truncado,
      por_fuente: census.por_fuente,
      desde: desde.toISOString(),
      hasta: hasta.toISOString(),
      encontradas: census.encontradas,
      recortado: census.recortado,
    }
    const metrics: DayMetrics = {
      conversaciones: census.items.length,
      revisadas: leidas.length,
      bien: leidas.filter((r) => r.veredicto === 'bien').length,
      incumplen: leidas.filter((r) => r.veredicto === 'incumple').length,
      dudosas: leidas.filter((r) => r.veredicto === 'dudosa').length,
      sin_leer: census.items.length - leidas.length,
      nota_media: notas.length ? Math.round((notas.reduce((a, b) => a + b, 0) / notas.length) * 10) / 10 : null,
      normas_comprobadas: normas.length,
      incidencias_abiertas: ops.abiertas,
      incidencias_nuevas: ops.nuevas,
      tickets_abiertos: ops.abiertos,
      tickets_urgentes: ops.urgentes,
      por_resultado: porResultado,
    }
    const incumpleAlta = leidas.filter((r) => r.veredicto === 'incumple' && r.gravedad === 'alta').length
    const { estado, razones } = semaforo({ coverage, metrics, incumpleAlta })
    await finishVigRun(runId, { status: 'ok', estado, razones, coverage, metrics, usage, error: null })
  } catch (e) {
    if (e instanceof RunStopped) {
      await finishVigRun(runId, { status: 'stopped', estado: null, razones: [], coverage: null, metrics: null, usage, error: 'Parado a mano' })
      return
    }
    await finishVigRun(runId, { status: 'error', estado: null, razones: [], coverage: null, metrics: null, usage, error: e instanceof Error ? e.message : String(e) })
  }
}
