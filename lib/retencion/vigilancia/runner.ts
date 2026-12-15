import { query } from '@/lib/db'
import { localDay, zonedToUtc } from '@/lib/horas/formula'
import { brainDigest, extractJson, gravedadOf, upgradeBrain } from '@/lib/retencion/qa/brain-format'
import { qaChat, qaModel, type ChatUsage } from '@/lib/retencion/qa/llm'
import { tareasDeConversaciones } from './alertas'
import { cerrarElDia, mirarAFondo, prepararFondo, type Fondo } from './fondo'
import { ragDeProyecto, type Rag } from '@/lib/retencion/qa/rag'
import { getBrainRow, listNormas } from '@/lib/retencion/qa/store'
import type { BrainUsage, Gravedad, Norma } from '@/lib/retencion/qa/types'
import { RunStopped, checkStop, isRunning, markFinished, markRunning, raceStop, requestStop } from '@/lib/retencion/run-control'
import { anotar, coste, tardo } from '../registro/contexto'
import { registrarTrabajo } from '../registro/store'
import { detectMapping, findFichas, projectConnections, readContact, readConversation, runCensus, type CensusResult, type Conn, type Ficha } from './census'
import { aplicarContraste, CONTRASTAR_PROMPT, contrasteInput, DATOS_INSTRUCCION, parseDatos } from './datos-rag'
import { completarExperiencia, faltaClasificar, parseExperiencia, summarizeExperiencia } from './experiencia'
import { referenciasText } from './normas-filtro'
import { consolidarTipos, sembrarTipos } from './tipos-run'
import { listTipos } from './tipos-store'
import { tiposTexto } from './tipos'
import { listRefs } from './normas-store'
import { phoneOf, reviewFrom } from './census-parse'
import { applyVerification, COMPLETAR_PROMPT, parseReview, parseVerify, REVIEW_PROMPT, reviewConversation, reviewPrefix, verifyInput, VERIFY_PROMPT } from './review'
import { aplicarCorrecciones, aprendidoTexto, listCorrecciones, type Correccion } from './correcciones'
import { semaforo } from './semaforo'
import { readSenalesLog, type SenalesLog } from './senales'
import {
  finishVigRun,
  getVigConfig,
  lastCoveredUntil,
  markVigRunsStopped,
  closeOrphanVigRuns,
  vigAlive,
  openTickets,
  saveConvReview,
  saveVigConfig,
  setRunNodos,
  startVigRun,
  vigHeartbeat,
} from './store'
import { CODIGO_PROMPT, CODIGO_SISTEMA, MAP_VERSION, type CensusItem, type ConvReview, type Experiencia, type Coverage, type DayMetrics, type VigMapping } from './types'

const TZ = 'Europe/Madrid'
const PARALLEL = 3

export const vigKey = (proyectoId: string) => `vigilancia:${proyectoId}`

/** Quién pidió parar cada revisión, para dejarlo escrito en ella. */
const motivosParada = new Map<string, string>()

/** Para la revisión en marcha. Si ya no corre en este proceso, se cierra en la base. */
export async function stopVigilancia(proyectoId: string, quien?: string | null): Promise<void> {
  const hora = new Date().toLocaleString('es-ES', { timeZone: TZ, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
  const motivo = `Parada con el botón «Parar» por ${quien || 'un administrador'} el ${hora}.`
  console.warn('[vigilancia]', proyectoId, motivo)
  const key = vigKey(proyectoId)
  if (requestStop(key)) motivosParada.set(key, motivo)
  else await markVigRunsStopped(proyectoId, motivo)
}

/** Si el servidor se reinició a mitad de una revisión, se cierra para que no quede «en curso» para siempre. */
export async function closeOrphans(proyectoId: string): Promise<void> {
  if (!isRunning(vigKey(proyectoId))) await closeOrphanVigRuns(proyectoId)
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
  const mapping = await detectMapping(proyectoId, meter, (await getVigConfig(proyectoId)).mapping)
  await saveVigConfig(proyectoId, { mapping })
  return mapping
}

/** Esperas antes de volver a intentar lo que falló (una ronda por cada una). */
export const REINTENTOS = { pausas: [5_000, 30_000] }

const pausa = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

/** Lo que salía en el listado pero no es una conversación del periodo */
type Descartado = { descartado: 'inexistente' | 'fuera'; error: ConvReview }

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

type ReviewCtx = {
  /** Lo corregido por la dirección: como texto para el auditor y caso a caso */
  aprendido?: string
  correcciones?: Correccion[]
  prefix: string
  normas: Norma[]
  model: string
  verificar: boolean
  fichas: Record<string, Ficha>
  senales: SenalesLog
  /** La base de conocimiento del cliente, para comprobar los datos que dio el agente */
  rag?: Rag | null
  /** Su prompt y sus herramientas, para la segunda mirada */
  fondo?: Fondo | null
}

/** Margen para la respuesta: los modelos nuevos «piensan» antes y eso también sale de aquí (solo se paga lo que usan). */
const REVIEW_TOKENS = 8000
const VERIFY_TOKENS = 3000

/** Pide JSON a la IA; si llega cortado o roto, lo repite una vez con el doble de margen. */
export async function askJson(
  key: string,
  messages: Parameters<typeof qaChat>[0],
  opts: { model: string; maxTokens: number; para?: string },
  meter: (u: ChatUsage) => void
): Promise<Record<string, unknown>> {
  for (let attempt = 0; ; attempt++) {
    const r = await raceStop(key, qaChat(messages, { json: true, effort: 'low', model: opts.model, maxTokens: opts.maxTokens * (attempt + 1), para: opts.para }))
    meter(r.usage)
    try {
      const j = extractJson(r.text)
      if (j && typeof j === 'object' && !Array.isArray(j)) return j as Record<string, unknown>
    } catch {
      /* se repite */
    }
    anotar(`La IA no ha devuelto algo legible${opts.para ? ` al ${opts.para}` : ''}${r.finish === 'length' ? ' (se cortó por larga)' : ''}`, 'aviso')
    if (attempt >= 1) throw new Error(r.finish === 'length' ? 'La respuesta de la IA se cortó dos veces por larga' : 'La IA no devolvió una respuesta legible ni al repetir')
  }
}

async function reviewOne(
  key: string,
  conns: Conn[],
  mapping: VigMapping,
  item: CensusItem,
  ctx: ReviewCtx,
  meter: (u: ChatUsage) => void
): Promise<ConvReview | Descartado> {
  const [read, ficha] = await raceStop(key, Promise.all([readConversation(conns, mapping, item), readContact(conns, ctx.fichas[item.fuente], item)]))
  // La hora que se enseña es la del último mensaje o llamada, no las 00:00 del día del listado
  const at = read.actividad?.ultima || item.at
  const base = { fuente: item.fuente, conv_id: item.id, at, actividad: read.actividad ?? null, contacto: ficha }
  const noLeida: ConvReview = { ...base, veredicto: 'error', normas: [], gravedad: null, motivo: `No se pudo leer: ${read.text.slice(0, 200) || 'vacía'}`, nota: null, resultado: null, mejora: null }
  const cual = nombreParaRegistro(item)
  if (read.descartado) {
    anotar(`${cual}: no se cuenta (${read.descartado === 'inexistente' ? 'el MCP dice que no existe' : 'es de otro periodo'})`)
    return { descartado: read.descartado, error: noLeida }
  }
  if (!read.ok || !read.text.trim()) {
    anotar(`${cual}: NO se ha podido leer (${read.text.slice(0, 200) || 'llega vacía'})`, 'aviso')
    return noLeida
  }
  anotar(`${cual}: leída entera · ${read.text.length} caracteres${read.actividad ? ` · ${read.actividad.mensajes || 0} mensajes, ${read.actividad.llamadas || 0} llamadas` : ''}`)
  const head = `${item.fuente.toUpperCase()} ${item.id}${at ? ` · ${new Date(at).toLocaleString('es-ES', { timeZone: TZ })}` : ''}`

  // 1. Cada norma, con cita literal
  let j: Record<string, unknown>
  try {
    j = await askJson(
      key,
      [
        { role: 'system', content: REVIEW_PROMPT },
        { role: 'user', content: [{ text: ctx.prefix, cache: true }, { text: reviewConversation(head, read.text) }] },
      ],
      { model: ctx.model, maxTokens: REVIEW_TOKENS, para: `revisar ${cual}` },
      meter
    )
  } catch (e) {
    if (e instanceof RunStopped) throw e
    anotar(`${cual}: error al revisarla (${e instanceof Error ? e.message.slice(0, 200) : String(e)})`, 'aviso')
    return { ...base, veredicto: 'error', normas: [], gravedad: null, motivo: `Error al revisar: ${e instanceof Error ? e.message.slice(0, 200) : String(e)}`, nota: null, resultado: null, mejora: null }
  }
  const p = parseReview(j, read.text)
  // La experiencia queda siempre clasificada: quién no contestó se sabe sin IA, y lo que falte se vuelve a pedir
  let experiencia: Experiencia = p.experiencia || parseExperiencia({})!
  const a = read.actividad
  if (a?.de_la_persona) experiencia.sin_respuesta = false
  else if (a?.con_emisor && !a.llamadas) experiencia.sin_respuesta = true
  if (faltaClasificar(experiencia)) {
    const extra = await askJson(
      key,
      [
        { role: 'system', content: COMPLETAR_PROMPT },
        { role: 'user', content: reviewConversation(head, read.text) },
      ],
      { model: ctx.model, maxTokens: VERIFY_TOKENS, para: `completar la experiencia de ${cual}` },
      meter
    ).catch((e) => {
      if (e instanceof RunStopped) throw e
      return null
    })
    experiencia = completarExperiencia(experiencia, parseExperiencia(extra))
  }
  let rv: ConvReview = {
    ...base,
    contacto: { ...ficha, nombre: ficha.nombre || p.persona.nombre, dni: ficha.dni || p.persona.dni, email: ficha.email || p.persona.email },
    hallazgos: p.hallazgos.map((h) => ({ ...h, regla: ctx.normas.find((n) => n.code.toLowerCase() === h.codigo.toLowerCase())?.regla ?? null })),
    veredicto: p.veredicto,
    normas: p.normas,
    gravedad: p.veredicto === 'incumple' ? gravedadDe(p.normas, ctx.normas) : p.veredicto === 'dudosa' ? gravedadOf('baja') : null,
    motivo: p.aviso ? `${p.motivo} ${p.aviso}`.trim().slice(0, 600) : p.motivo,
    nota: p.nota,
    resultado: p.resultado,
    mejora: p.mejora,
    evidencia: p.evidencia,
    verificacion: null,
    tipo: p.tipo,
    // Lo de la IA más lo que se sabe sin ella (el equipo escribió, transferencias y señales del registro)
    experiencia: {
      ...experiencia,
      sistema: {
        despacho: (read.actividad?.despacho || 0) > 0,
        transferida: (read.actividad?.transferidas || 0) > 0,
        log: ctx.senales.get(phoneOf(item.id) || '') || {},
      },
    },
  }

  // 2. Segunda lectura de cada incumplimiento, con otro enfoque
  if (ctx.verificar && rv.veredicto === 'incumple') {
    const v = await askJson(
      key,
      [
        { role: 'system', content: VERIFY_PROMPT },
        { role: 'user', content: verifyInput(ctx.normas, rv.normas, rv.evidencia ?? null, rv.motivo, head, read.text, ctx.aprendido) },
      ],
      { model: ctx.model, maxTokens: VERIFY_TOKENS, para: `comprobar otra vez el fallo de ${cual}` },
      meter
    ).catch((e) => {
      if (e instanceof RunStopped) throw e
      return null
    })
    const antes = rv.veredicto
    rv = applyVerification(rv, parseVerify(v))
    anotar(`${cual}: segunda lectura del fallo → ${rv.veredicto === antes ? 'se confirma' : `cambia de «${antes}» a «${rv.veredicto}»`}`)
  }

  // 3. Los datos que dio el agente, contra su base de conocimiento
  if (ctx.rag) {
    const rag = ctx.rag
    const datos = parseDatos(j, read.text)
    const respuestas = await raceStop(key, Promise.all(datos.map((d) => rag.preguntar(d.pregunta))))
    const conRespuesta = datos.filter((_, i) => respuestas[i])
    if (datos.length) anotar(`${cual}: el agente dio ${datos.length} datos comprobables; la base de conocimiento responde a ${conRespuesta.length}`)
    if (conRespuesta.length) {
      const c = await askJson(
        key,
        [
          { role: 'system', content: CONTRASTAR_PROMPT },
          {
            role: 'user',
            content: [
              contrasteInput(conRespuesta, respuestas.filter((r): r is string => Boolean(r))),
              // Un dato que está en su prompt es correcto aunque la base de conocimiento no lo tenga
              ...(ctx.fondo?.manual ? [`SUS INSTRUCCIONES (mandan sobre la base de conocimiento: si el dato aparece aquí, coincide):\n${ctx.fondo.manual.texto.slice(0, 20_000)}`] : []),
            ].join('\n\n'),
          },
        ],
        { model: ctx.model, maxTokens: VERIFY_TOKENS, para: `comparar los datos de ${cual} con la base de conocimiento` },
        meter
      ).catch((e) => {
        if (e instanceof RunStopped) throw e
        return null
      })
      const antes = rv.veredicto
      rv = aplicarContraste(rv, conRespuesta, c)
      if (rv.veredicto !== antes) anotar(`${cual}: al comprobar los datos cambia de «${antes}» a «${rv.veredicto}»`, 'aviso')
    }
  }
  // 4. La segunda mirada: ¿hizo lo que dice su prompt?, ¿pasó por detrás lo que tocaba?, ¿sonó a persona?
  if (ctx.fondo) {
    rv = await mirarAFondo(rv, {
      fondo: ctx.fondo,
      head,
      text: read.text,
      verificar: ctx.verificar,
      nombre: cual,
      model: ctx.model,
      meter,
      parar: (p) => raceStop(key, p),
      pedir: (system, user, para) =>
        askJson(
          key,
          [
            { role: 'system', content: system },
            { role: 'user', content: user },
          ],
          { model: ctx.model, maxTokens: REVIEW_TOKENS, para },
          meter
        ),
    })
  }
  // Lo que la dirección ya dio por bueno de esta misma conversación no se vuelve a contar
  const gravedades = new Map<string, Gravedad>([[CODIGO_SISTEMA.toLowerCase(), 'alta'], [CODIGO_PROMPT.toLowerCase(), 'media'], ...ctx.normas.map((n): [string, Gravedad] => [n.code.toLowerCase(), n.gravedad])])
  const final = aplicarCorrecciones(rv, ctx.correcciones || [], gravedades)
  if (final.veredicto !== rv.veredicto) anotar(`${cual}: la dirección ya lo había corregido; queda como «${final.veredicto}»`)
  anotar(
    `${cual}: RESULTADO ${final.veredicto.toUpperCase()}${final.normas.length ? ` · normas ${final.normas.join(', ')}` : ''}${final.gravedad ? ` · gravedad ${final.gravedad}` : ''}${final.nota != null ? ` · nota ${final.nota}` : ''}${final.resultado ? ` · acabó en: ${final.resultado}` : ''}`,
    final.veredicto === 'bien' ? 'ok' : 'aviso'
  )
  return final
}

/** Cómo se llama una conversación en el registro. Si su identificador es un teléfono, solo sus tres últimas cifras. */
function nombreParaRegistro(item: CensusItem): string {
  const id = String(item.id)
  return phoneOf(id) ? `${item.fuente} (teléfono acabado en ${phoneOf(id)!.slice(-3)})` : `${item.fuente} ${id}`
}

/* ───────────── incidencias y tickets del día ───────────── */

async function opsOfDay(proyectoId: string, desde: Date, hasta: Date) {
  const inc = await query<{ abiertas: number; nuevas: number }>(
    `SELECT COUNT(*) FILTER (WHERE status = 'open')::int AS abiertas,
            COUNT(*) FILTER (WHERE status = 'open' AND created_at >= $2 AND created_at < $3)::int AS nuevas
       FROM retencion_incidents WHERE proyecto_id = $1`,
    [proyectoId, desde, hasta]
  ).catch(() => ({ rows: [{ abiertas: 0, nuevas: 0 }] }))
  const lista = await openTickets(proyectoId)
  return { ...inc.rows[0], abiertos: lista.length, urgentes: lista.filter((t) => t.prioridad === 'high' || t.prioridad === 'critical').length, lista }
}

/* ───────────── ejecución del día ───────────── */

/**
 * Revisa un día de un proyecto: recuento → lectura una a una → semáforo.
 * Devuelve el id de la ejecución (o null si ya había una en marcha).
 */
/** `budget_usd`: la prueba se para sola al gastar esto (se guarda lo leído hasta entonces). */
export type RunOpts = { model?: string; limit?: number; budget_usd?: number }

/** Cobertura y números de lo revisado hasta ahora (para el cierre normal y para una parada a medias). */
function summarizeRun(census: CensusResult, descartados: Descartado['descartado'][], reviews: ConvReview[], normas: Norma[], ops: Awaited<ReturnType<typeof opsOfDay>>, desde: Date, hasta: Date) {
  const leidas = reviews.filter((r) => r.veredicto !== 'error')
  const notas = leidas.map((r) => r.nota).filter((n): n is number => n != null)
  const porResultado: Record<string, number> = {}
  for (const r of leidas) if (r.resultado) porResultado[r.resultado] = (porResultado[r.resultado] || 0) + 1
  const total = census.items.length - descartados.length
  const coverage: Coverage = {
    verificable: census.verificable,
    aproximado: census.aproximado || undefined,
    motivo: census.motivo,
    total,
    revisadas: leidas.length,
    sin_leer: total - leidas.length,
    sin_conversacion: descartados.filter((d) => d === 'inexistente').length || undefined,
    error_ejemplo: reviews.find((r) => r.veredicto === 'error')?.motivo.slice(0, 200),
    truncado: census.truncado,
    por_fuente: census.por_fuente,
    desde: desde.toISOString(),
    hasta: hasta.toISOString(),
    encontradas: census.encontradas,
    recortado: census.recortado,
  }
  const metrics: DayMetrics = {
    conversaciones: total,
    revisadas: leidas.length,
    bien: leidas.filter((r) => r.veredicto === 'bien').length,
    incumplen: leidas.filter((r) => r.veredicto === 'incumple').length,
    dudosas: leidas.filter((r) => r.veredicto === 'dudosa').length,
    sin_leer: total - leidas.length,
    nota_media: notas.length ? Math.round((notas.reduce((a, b) => a + b, 0) / notas.length) * 10) / 10 : null,
    normas_comprobadas: normas.length,
    incidencias_abiertas: ops.abiertas,
    incidencias_nuevas: ops.nuevas,
    tickets_abiertos: ops.abiertos,
    tickets_urgentes: ops.urgentes,
    tickets_lista: ops.lista.slice(0, 20),
    actividad: reviews.reduce(
      (a, r) => ({
        contactos: a.contactos + 1,
        conversaciones: a.conversaciones + (r.actividad?.conversaciones || 0),
        mensajes: a.mensajes + (r.actividad?.mensajes || 0),
        llamadas: a.llamadas + (r.actividad?.llamadas || 0),
      }),
      { contactos: 0, conversaciones: 0, mensajes: 0, llamadas: 0 }
    ),
    por_resultado: porResultado,
    experiencia: summarizeExperiencia(leidas),
    hacer: tareasDeConversaciones(leidas),
  }
  const incumpleAlta = leidas.filter((r) => r.veredicto === 'incumple' && r.gravedad === 'alta').length
  return { coverage, metrics, incumpleAlta }
}

export async function runVigilancia(proyectoId: string, dayIso: string, trigger: 'manual' | 'cron' | 'prueba', opts: RunOpts = {}): Promise<string | null> {
  const runId = await startVigRun(proyectoId, dayIso, trigger)
  if (!runId) return null
  const key = vigKey(proyectoId)
  markRunning(key)
  motivosParada.delete(key)
  const vivo = setInterval(() => void vigAlive(runId).catch(() => undefined), 30_000)
  const titulo = `Vigilancia · ${trigger === 'prueba' ? 'prueba con las últimas conversaciones' : `día ${dayIso}`} · ${trigger === 'cron' ? 'automática' : 'lanzada a mano'}`
  void registrarTrabajo({ proyectoId, ambito: 'vigilancia', ejecucion: runId, titulo, contenido: false }, () => execute(runId, proyectoId, dayIso, trigger, opts))
    .catch(async (e) => {
      await finishVigRun(runId, { status: 'error', estado: null, razones: [], coverage: null, metrics: null, usage: null, error: e instanceof Error ? e.message : String(e) }).catch(
        () => undefined
      )
    })
    .finally(() => {
      clearInterval(vivo)
      markFinished(key)
    })
  return runId
}

async function execute(runId: string, proyectoId: string, dayIso: string, trigger: 'manual' | 'cron' | 'prueba', opts: RunOpts): Promise<void> {
  const key = vigKey(proyectoId)
  const { usage, meter } = newUsage(opts.model || qaModel())
  // Lo leído hasta ahora, por si se para a medias
  let partial: (() => ReturnType<typeof summarizeRun>) | null = null
  const t0 = Date.now()
  try {
    const cfg = await getVigConfig(proyectoId)
    const model = opts.model || cfg.model || qaModel()
    usage.model = model
    const conns = await projectConnections(proyectoId)
    // El periodo acaba al final del día (o ahora, si es hoy).
    // Una prueba no mira un día: coge las últimas N conversaciones de los últimos 90 días.
    const isTest = trigger === 'prueba'
    const { hasta } = isTest ? { hasta: new Date() } : dayBounds(dayIso)
    // El día se revisa SIEMPRE entero, aunque ya se hubiera revisado a media jornada; y si quedó un hueco antes, también
    const inicioDia = isTest ? 0 : dayBounds(dayIso).desde.getTime()
    const desde = isTest ? new Date(hasta.getTime() - 90 * 86400000) : reviewFrom(await lastCoveredUntil(proyectoId, new Date(inicioDia + 1)), hasta)
    const maxConv = isTest ? Math.min(Math.max(opts.limit || 200, 1), 1000) : cfg.max_conversaciones
    const [row, normasAll, refs, proj, ops] = await Promise.all([
      getBrainRow(proyectoId),
      listNormas(proyectoId),
      listRefs(proyectoId).catch(() => []),
      query<{ name: string }>(`SELECT name FROM proyectos WHERE id = $1`, [proyectoId]),
      opsOfDay(proyectoId, desde, hasta),
    ])
    const normas = normasAll.filter((n) => n.estado === 'activa')
    const name = proj.rows[0]?.name || 'Proyecto'
    anotar(`Proyecto «${name}» · modelo ${model} · ${cfg.verificar ? 'con' : 'sin'} segunda lectura de los fallos · como mucho ${maxConv} conversaciones`)
    anotar(`Periodo: de ${desde.toLocaleString('es-ES', { timeZone: TZ })} a ${hasta.toLocaleString('es-ES', { timeZone: TZ })}`)
    anotar(`${normas.length} normas activas: ${normas.map((n) => n.code).join(', ') || 'ninguna'} · ${refs.length} referencias`, normas.length ? 'info' : 'aviso')
    anotar(row.brain ? `Con el cerebro del proyecto (versión ${row.version})` : 'OJO: este proyecto todavía no tiene cerebro', row.brain ? 'info' : 'aviso')
    anotar(conns.length ? `${conns.length} MCP conectados` : 'OJO: no hay ningún MCP conectado', conns.length ? 'info' : 'error')

    // 1. Cómo leer el MCP (se detecta la primera vez o si se perdió)
    let mapping = cfg.mapping
    await vigHeartbeat(runId, { done: 0, total: 0, cost_usd: 0, fase: 'mapa', detalle: 'Conectando con el MCP del cliente' })
    // También si el mapa es de una versión anterior de la detección (p. ej. aproximado sin mirar los logs)
    if (conns.length && (!mapping || !mapping.sources.length || (mapping.version ?? 1) < MAP_VERSION)) {
      await vigHeartbeat(runId, { done: 0, total: 0, cost_usd: 0, fase: 'mapa', detalle: 'Aprendiendo a listar las conversaciones del MCP' })
      mapping = await raceStop(key, detectMapping(proyectoId, meter, mapping))
      await saveVigConfig(proyectoId, { mapping })
    }
    await vigHeartbeat(runId, { done: 0, total: 0, cost_usd: usage.cost_usd, fase: 'recuento', encontradas: 0, detalle: 'Contando las conversaciones del periodo' })

    for (const f of mapping?.sources || []) anotar(`Las «${f.fuente}» se listan con ${f.list_tool}${f.detail_tool ? ` y se leen con ${f.detail_tool}` : ''}${f.aproximado ? ' (recuento aproximado)' : ''}`)
    if (mapping?.problema) anotar(`Problema al aprender a leer el MCP: ${mapping.problema}`, 'aviso')
    if (mapping?.sin_contar?.length) anotar(`No se cuentan: ${JSON.stringify(mapping.sin_contar)}`)

    // 2. Recuento sin IA
    const census = conns.length
      ? await runCensus(conns, mapping || { sources: [], problema: null, checked_at: null }, desde, hasta, maxConv, () => checkStop(key), (n, detalle) =>
          vigHeartbeat(runId, { done: 0, total: 0, cost_usd: usage.cost_usd, fase: 'recuento', encontradas: n, detalle: `${detalle} · ${n} encontradas` })
        )
      : { items: [], verificable: false, motivo: 'El proyecto no tiene ningún MCP conectado.', truncado: false, por_fuente: {}, encontradas: 0, recortado: false }

    anotar(
      `Recuento: ${census.encontradas} encontradas, ${census.items.length} para revisar · ${Object.entries(census.por_fuente).map(([k, v]) => `${v} de ${k}`).join(', ') || 'ninguna fuente'}${census.verificable ? ' · recuento verificado' : ` · NO verificado: ${census.motivo || 'sin motivo'}`}${census.truncado || census.recortado ? ' · recortado por el tope' : ''}`,
      census.verificable ? 'ok' : 'aviso'
    )

    // Su base de conocimiento, si el MCP la deja consultar (con un tope de preguntas por revisión)
    const rag = census.items.length ? await raceStop(key, ragDeProyecto(proyectoId).catch(() => null)) : null

    // La base para la segunda mirada: su prompt tal como está hoy y las herramientas con las que comprobar
    const brain = row.brain ? upgradeBrain(row.brain) : null
    const correcciones = await listCorrecciones(proyectoId).catch(() => [])
    const aprendido = aprendidoTexto(correcciones, normas)
    const fondo = conns.length ? await raceStop(key, prepararFondo(conns, name, brain, aprendido)) : null

    // Lo que sacó el recuento: cuántas de cada fuente (conversaciones, mensajes, llamadas…) y qué herramientas del MCP no se cuentan
    await setRunNodos(runId, {
      recuento: {
        fuentes: (mapping?.sources || []).map((src) => ({
          fuente: src.fuente,
          herramienta: src.list_tool,
          encontradas: census.por_fuente[src.fuente] || 0,
          modo: src.aproximado ? 'aproximado' : src.por_dia ? 'día a día' : src.date_filter ? 'filtra por día' : 'con fecha',
        })),
        ...(mapping?.sin_contar?.length ? { sin_contar: mapping.sin_contar } : {}),
      },
      revision: {
        normas: normas.map((n) => ({ code: n.code, regla: n.regla, gravedad: n.gravedad })),
        modelo: model,
        verificar: cfg.verificar,
        base_conocimiento: rag?.herramienta ?? null,
        manual: fondo?.manual?.fuentes ?? [],
      },
    }).catch(() => undefined)

    // 3. Cada una, leída entera y revisada
    const reviews: ConvReview[] = []
    const descartados: Descartado['descartado'][] = []
    partial = () => summarizeRun(census, descartados, reviews, normas, ops, desde, hasta)
    const fichas = census.items.length && mapping ? await raceStop(key, findFichas(conns, mapping).catch(() => ({}))) : {}
    // Los tipos de consulta de este cliente (si es la primera vez, se proponen los primeros a partir de su sistema y su prompt)
    const pedirTipos = (system: string, user: string, para: string) =>
      askJson(key, [{ role: 'system', content: system }, { role: 'user', content: user }], { model, maxTokens: VERIFY_TOKENS, para }, meter)
    let tipos = await listTipos(proyectoId).catch(() => [])
    if (!isTest && !tipos.length && census.items.length) {
      tipos = await sembrarTipos(proyectoId, { nombre: name, sistema: brainDigest(upgradeBrain(row.brain)), manual: fondo?.manual?.texto ?? null, pedir: pedirTipos }).catch((e) => {
        if (e instanceof RunStopped) throw e
        anotar(`No se han podido proponer los primeros tipos de consulta: ${e instanceof Error ? e.message.slice(0, 200) : String(e)}`, 'aviso')
        return tipos
      })
    }
    const prefix = [reviewPrefix(name, brainDigest(upgradeBrain(row.brain)).slice(0, 12_000), normas, referenciasText(refs), aprendido, tiposTexto(tipos)), ...(rag ? [DATOS_INSTRUCCION] : [])].join('\n\n')
    const senales = census.items.length ? await raceStop(key, readSenalesLog(conns, desde, hasta).catch(() => new Map())) : new Map()
    const ctx: ReviewCtx = { prefix, normas, model, verificar: cfg.verificar, fichas, senales, aprendido, correcciones, rag, fondo }
    anotar(`El auditor lleva ${prefix.length} caracteres de contexto · ${correcciones.length} correcciones anteriores de la dirección · fichas de contacto: ${Object.keys(fichas).length ? 'sí' : 'no'} · señales del registro: ${senales.size}`)
    let next = 0
    let budgetHit = false
    const beat = (detalle?: string) =>
      vigHeartbeat(runId, {
        done: reviews.length + descartados.length,
        total: census.items.length,
        cost_usd: usage.cost_usd,
        fase: 'revision',
        encontradas: census.encontradas,
        detalle: detalle || `${reviews.length + descartados.length} de ${census.items.length} leídas`,
      })
    await beat()
    /** Las que no se pudieron leer, para volver a intentarlo al final */
    const fallidas: { item: CensusItem; en: number }[] = []
    /** Las que el MCP dice que no existen, por si resulta que lo que falla es la forma de leer */
    const inexistentes: ConvReview[] = []
    const leer = async (item: CensusItem): Promise<ConvReview | Descartado> => {
      try {
        return await reviewOne(key, conns, mapping!, item, ctx, meter)
      } catch (e) {
        if (e instanceof RunStopped) throw e
        return { fuente: item.fuente, conv_id: item.id, at: item.at, veredicto: 'error', normas: [], gravedad: null, motivo: `Error al revisar: ${e instanceof Error ? e.message.slice(0, 200) : String(e)}`, nota: null, resultado: null, mejora: null }
      }
    }
    const worker = async () => {
      while (next < census.items.length) {
        checkStop(key)
        // Tope de coste: se deja de leer y se guarda lo leído hasta ahora
        if (opts.budget_usd && usage.cost_usd != null && usage.cost_usd >= opts.budget_usd) {
          budgetHit = true
          return
        }
        const item = census.items[next++]
        const rv = await leer(item)
        if ('descartado' in rv) {
          descartados.push(rv.descartado)
          if (rv.descartado === 'inexistente') inexistentes.push(rv.error)
        } else {
          if (rv.veredicto === 'error') fallidas.push({ item, en: reviews.length })
          reviews.push(rv)
          await saveConvReview(runId, proyectoId, rv)
        }
        await beat()
      }
    }
    await Promise.all(Array.from({ length: Math.min(PARALLEL, census.items.length) }, worker))

    // No se deja ninguna sin revisar sin insistir: lo que falló se vuelve a intentar, de una en una y con calma
    let pendientes = budgetHit ? [] : fallidas
    for (const ms of REINTENTOS.pausas) {
      if (!pendientes.length) break
      await beat(`Reintentando ${pendientes.length} que no se pudieron leer`)
      anotar(`Reintentando ${pendientes.length} que no se pudieron leer (tras esperar ${Math.round(ms / 1000)} s)`, 'aviso')
      await raceStop(key, pausa(ms))
      const siguen: typeof fallidas = []
      for (const f of pendientes) {
        checkStop(key)
        const rv = await leer(f.item)
        if ('descartado' in rv || rv.veredicto === 'error') {
          siguen.push(f)
          continue
        }
        reviews[f.en] = rv
        await saveConvReview(runId, proyectoId, rv)
      }
      pendientes = siguen
    }

    // Si «no existe» la mayoría, no son avisos vacíos: es que no se están leyendo bien
    if (inexistentes.length > 5 && inexistentes.length > census.items.length / 2) {
      for (const rv of inexistentes) {
        reviews.push(rv)
        await saveConvReview(runId, proyectoId, rv)
      }
      for (let i = descartados.length - 1; i >= 0; i--) if (descartados[i] === 'inexistente') descartados.splice(i, 1)
    }

    // Los nombres de tipo nuevos que puso la IA se juntan con los que ya existen (en las pruebas no se tocan los tipos del cliente)
    if (!isTest && reviews.length) {
      await beat('Ordenando los tipos de consulta')
      await consolidarTipos(proyectoId, reviews, pedirTipos).catch((e) => {
        if (e instanceof RunStopped) throw e
        anotar(`No se han podido ordenar los tipos de consulta (se pueden ordenar a mano desde «Tipos de consulta»): ${e instanceof Error ? e.message.slice(0, 200) : String(e)}`, 'aviso')
      })
    }

    if (budgetHit) {
      anotar(`Parada al llegar al tope de coste (${opts.budget_usd} $): leídas ${reviews.length} de ${census.items.length}`, 'aviso')
      const part = summarizeRun(census, descartados, reviews, normas, ops, desde, hasta)
      await finishVigRun(runId, {
        status: 'stopped',
        estado: null,
        razones: [],
        coverage: part.coverage,
        metrics: part.metrics,
        usage,
        error: `Parada sola al llegar al tope de coste (${opts.budget_usd} $): se han leído ${reviews.length} de ${census.items.length}`,
      })
      return
    }

    // 4. Números y semáforo (reglas fijas)
    await vigHeartbeat(runId, { done: reviews.length, total: census.items.length, cost_usd: usage.cost_usd, fase: 'cierre', encontradas: census.encontradas, detalle: 'Calculando el estado' })
    const { coverage, metrics, incumpleAlta } = summarizeRun(census, descartados, reviews, normas, ops, desde, hasta)
    const dia = await cerrarElDia({
      proyectoId,
      dayIso,
      esPrueba: isTest,
      diaTerminado: dayIso < todayMadrid(),
      verificable: coverage.verificable && !coverage.aproximado && !coverage.truncado,
      total: coverage.total,
      reviews,
      fondo,
      model,
      meter,
      parar: (p) => raceStop(key, p),
      pedir: (system, user, para) =>
        askJson(
          key,
          [
            { role: 'system', content: system },
            { role: 'user', content: user },
          ],
          { model, maxTokens: VERIFY_TOKENS, para },
          meter
        ),
    })
    metrics.hacer = dia.hacer
    metrics.repetidos = dia.repetidos
    const { estado, razones } = semaforo({ coverage, metrics, incumpleAlta })
    anotar(`Revisadas ${metrics.revisadas} de ${metrics.conversaciones} · ${metrics.bien} bien, ${metrics.incumplen} incumplen, ${metrics.dudosas} dudosas, ${metrics.sin_leer} sin leer · nota media ${metrics.nota_media ?? 'sin dato'}`, 'ok')
    anotar(`Semáforo: ${estado} · ${razones.map((r) => (typeof r === 'string' ? r : JSON.stringify(r))).join(' | ')}`)
    anotar(`${usage.calls} llamadas a la IA · ${usage.tokens_in} tokens de entrada, ${usage.tokens_out} de salida · ${coste(usage.cost_usd)} · ${tardo(t0)}`)
    await finishVigRun(runId, { status: 'ok', estado, razones, coverage, metrics, usage, error: null })
    // El último nodo también se ejecuta al terminar una revisión a mano o una prueba (la de cada mañana la manda el parte)
    if (trigger !== 'cron') {
      try {
        const { enviarResultadoDeEjecucion } = await import('./delivery')
        await enviarResultadoDeEjecucion(runId)
        anotar('Paso de WhatsApp terminado (el detalle del envío está en el último nodo de la revisión)')
      } catch (e) {
        anotar(`No se pudo mandar el resultado por WhatsApp: ${e instanceof Error ? e.message : String(e)}`, 'aviso')
        console.warn('[vigilancia] no se pudo mandar el resultado por WhatsApp', e instanceof Error ? e.message : e)
      }
    }
  } catch (e) {
    anotar(e instanceof RunStopped ? motivosParada.get(key) || 'Parado a mano' : `La revisión ha fallado: ${e instanceof Error ? e.message : String(e)}`, e instanceof RunStopped ? 'aviso' : 'error')
    if (e instanceof RunStopped) {
      // Se guarda lo leído hasta ahora para poder verlo (sin semáforo)
      const part = partial?.() ?? null
      await finishVigRun(runId, { status: 'stopped', estado: null, razones: [], coverage: part?.coverage ?? null, metrics: part?.metrics ?? null, usage, error: motivosParada.get(key) || 'Parado a mano' })
      return
    }
    await finishVigRun(runId, { status: 'error', estado: null, razones: [], coverage: null, metrics: null, usage, error: e instanceof Error ? e.message : String(e) })
  }
}
