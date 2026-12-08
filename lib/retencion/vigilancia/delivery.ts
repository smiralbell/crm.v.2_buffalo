import { query } from '@/lib/db'
import { listNormas } from '@/lib/retencion/qa/store'
import { crmPublicBaseUrl } from '@/lib/ops-alerts'
import { elegirRevision } from './consulta'
import { renderDailyPdf, renderWeeklyPdf, type PdfFile } from './pdf'
import { digestLine } from './semaforo'
import { parteExperiencia } from './experiencia'
import {
  claimDigest,
  getVigConfig,
  getVigRun,
  getWeekly,
  hasWeeklyFor,
  latestRunForDay,
  listConvReviews,
  listEnabledProjects,
  listVigRuns,
  listWeekly,
  openTickets,
} from './store'
import { closeOrphans, dayBounds, runVigilancia, yesterdayMadrid } from './runner'
import { experienciaSemana, lastWeekStart, runWeekly } from './weekly'
import type { VigRun, ExperienciaMetrics } from './types'

const TZ = 'Europe/Madrid'

/* ───────────── PDF ───────────── */

const generado = () => new Date().toLocaleDateString('es-ES', { timeZone: TZ, day: 'numeric', month: 'short', year: 'numeric' })

async function proyectoName(proyectoId: string): Promise<string> {
  const { rows } = await query<{ name: string }>(`SELECT name FROM proyectos WHERE id = $1`, [proyectoId]).catch(() => ({ rows: [] as { name: string }[] }))
  return rows[0]?.name || 'Cliente'
}

/** El informe del día, siempre (verde, naranja, rojo o gris), con la prueba de lo revisado. */
export async function dailyPdf(runId: string): Promise<PdfFile | null> {
  const run = await getVigRun(runId)
  if (!run || run.status === 'running') return null
  const [convs, proyecto, normas, tickets] = await Promise.all([
    listConvReviews(runId),
    proyectoName(run.proyecto_id),
    listNormas(run.proyecto_id).catch(() => []),
    openTickets(run.proyecto_id),
  ])
  const reglas = Object.fromEntries(normas.map((n) => [n.code.toLowerCase(), n.regla]))
  return renderDailyPdf({ run, convs, proyecto, reglas, tickets, generado: generado() })
}

export async function weeklyPdf(id: string): Promise<PdfFile | null> {
  const w = await getWeekly(id)
  if (!w || w.status === 'running') return null
  return renderWeeklyPdf({ weekly: w, proyecto: await proyectoName(w.proyecto_id), generado: generado() })
}

/* ───────────── para el agente de WhatsApp ───────────── */

/** Busca un proyecto con vigilancia por nombre (o parte del nombre). */
export async function findVigProject(nombre: string): Promise<{ proyecto_id: string; name: string }[]> {
  const all = await listEnabledProjects()
  const q = nombre
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim()
  if (!q) return all
  const norm = (s: string) =>
    s
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
  return all.filter((p) => norm(p.name).includes(q) || q.split(/\s+/).every((w) => norm(p.name).includes(w)))
}

/** El PDF que pide un socio: el del último día revisado o el de la última semana. */
export async function pdfForProject(proyectoId: string, tipo: 'dia' | 'semana'): Promise<{ buffer: Buffer; filename: string; caption: string } | { error: string }> {
  if (tipo === 'semana') {
    const w = (await listWeekly(proyectoId, 5)).find((x) => x.status === 'ok')
    if (!w) return { error: 'Todavía no hay informe semanal de este cliente.' }
    const f = await weeklyPdf(w.id)
    if (!f) return { error: 'No se pudo generar el PDF.' }
    return { buffer: f.buffer, filename: f.filename, caption: `${f.title} · ${f.proyecto}\n\n${w.output?.resumen || ''}`.slice(0, 1000) }
  }
  const run = elegirRevision(await listVigRuns(proyectoId, 30))
  if (!run) return { error: 'Todavía no hay ninguna revisión terminada de este cliente.' }
  const f = await dailyPdf(run.id)
  if (!f) return { error: 'No se pudo generar el PDF.' }
  const line = digestLine(f.proyecto, run.estado || 'gris', run.coverage, run.metrics, run.razones)
  return { buffer: f.buffer, filename: f.filename, caption: `${f.title} · ${f.proyecto}\n\n${line}`.slice(0, 1000) }
}

/** Estado del último día revisado de cada cliente (para preguntas tipo «¿cómo está todo?»). */
export async function statusLines(dayIso?: string): Promise<string[]> {
  const projects = await listEnabledProjects()
  const lines: string[] = []
  for (const p of projects) {
    const run = dayIso ? await latestRunForDay(p.proyecto_id, dayIso) : (await listVigRuns(p.proyecto_id, 30)).find((r) => r.trigger !== 'prueba')
    lines.push(lineFor(p.name, run || null))
  }
  return lines
}

function lineFor(name: string, run: VigRun | null): string {
  if (!run) return `⚪ ${name}: no se ha revisado`
  if (run.status === 'running') return `⏳ ${name}: revisando todavía (${run.progress?.done ?? 0}/${run.progress?.total ?? '?'})`
  if (run.status !== 'ok' || !run.estado) return `⚪ ${name}: la revisión falló (${(run.error || 'sin detalle').slice(0, 120)})`
  return digestLine(name, run.estado, run.coverage, run.metrics, run.razones)
}

const cabecera = (m: ExperienciaMetrics) =>
  m.sin_respuesta != null ? `Cómo lo vivieron (${m.analizadas} conversaciones: ${m.participan} contestaron y ${m.sin_respuesta} no):` : 'Cómo lo vivieron:'

/** El parte de un cliente: lo de las normas y, debajo, las cinco respuestas sobre la experiencia. */
async function parteDe(proyectoId: string, name: string, run: VigRun | null): Promise<string> {
  const normas = lineFor(name, run)
  if (!run || run.status !== 'ok' || !run.coverage?.total) return normas
  const semana = await experienciaSemana(proyectoId, run.day).catch(() => null)
  const cinco = parteExperiencia(run.metrics?.experiencia, semana?.preguntas)
  return [normas, ...(cinco.length ? [cabecera(run.metrics!.experiencia!), ...cinco] : ['Cómo lo vivieron: sin datos en esta revisión.'])].join('\n')
}

/* ───────────── programación ───────────── */

const REVIEW_FROM = 5 * 60 + 30 // 05:30: se revisa el día anterior
const WEEKLY_FROM = 6 * 60 + 30 // lunes 06:30: informe de la semana anterior
const DIGEST_AT = 8 * 60 + 30 // 08:30: parte a los socios
const DIGEST_LATEST = 10 * 60 // si algo sigue revisando, como tarde a las 10:00

function madridNow(now = new Date()): { minutes: number; dow: number } {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hourCycle: 'h23', hour: '2-digit', minute: '2-digit', weekday: 'short' }).formatToParts(now)
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? ''
  return { minutes: Number(get('hour')) * 60 + Number(get('minute')), dow: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(get('weekday')) + 1 }
}

/** Lo llama el planificador de retención cada minuto. Va de uno en uno para no saturar el MCP ni la IA. */
export async function runDueVigilancia(now = new Date()): Promise<void> {
  const { minutes, dow } = madridNow(now)
  if (minutes < REVIEW_FROM) return
  const projects = await listEnabledProjects()
  if (!projects.length) return
  const yesterday = yesterdayMadrid(now)

  for (const p of projects) await closeOrphans(p.proyecto_id).catch(() => undefined)
  const running = await query(`SELECT 1 FROM retencion_vig_runs WHERE status = 'running' LIMIT 1`).catch(() => ({ rows: [1] }))
  const runningWeekly = await query(`SELECT 1 FROM retencion_vig_weekly WHERE status = 'running' LIMIT 1`).catch(() => ({ rows: [1] }))

  // 1. Revisión del día anterior, un cliente cada vez
  let pendingDay = false
  for (const p of projects) {
    const run = await latestRunForDay(p.proyecto_id, yesterday)
    if (run?.status === 'running') {
      pendingDay = true
      continue
    }
    // Ya hecho con el día entero (o ya intentado por la noche: si falló, no se reintenta en bucle).
    // Una revisión lanzada a media jornada no vale: faltaría la tarde.
    const entero = run?.status === 'ok' && Date.parse(run.coverage?.hasta || '') >= dayBounds(yesterday, now).hasta.getTime()
    if (run && (run.trigger === 'cron' || entero)) continue
    pendingDay = true
    if (!running.rows.length) await runVigilancia(p.proyecto_id, yesterday, 'cron')
    break
  }

  // 2. Los lunes, el informe semanal (cuando ya está revisado el domingo)
  if (dow === 1 && minutes >= WEEKLY_FROM && !pendingDay && !runningWeekly.rows.length) {
    const week = lastWeekStart(now)
    for (const p of projects) {
      if (await hasWeeklyFor(p.proyecto_id, week)) continue
      await runWeekly(p.proyecto_id, week)
      break
    }
  }

  // 3. El parte de la mañana: a los socios (de los clientes que lo tienen activado) y a los números elegidos de cada cliente
  if (minutes >= DIGEST_AT && (!pendingDay || minutes >= DIGEST_LATEST)) {
    if (!(await claimDigest(yesterday))) return
    const fecha = new Date(`${yesterday}T12:00:00Z`).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'short' })
    const lines: string[] = []
    const paraSocios: string[] = []
    for (const p of projects) {
      const line = await parteDe(p.proyecto_id, p.name, await latestRunForDay(p.proyecto_id, yesterday))
      const cfg = await getVigConfig(p.proyecto_id)
      if (cfg.wa_socios) {
        lines.push(line)
        paraSocios.push(p.name)
      }
      if (cfg.wa_numeros.length) await sendToNumbers(cfg.wa_numeros, [`Vigilancia · ${p.name} · ${fecha}`, '', line].join('\n'))
    }
    if (!lines.length) return
    const example = paraSocios[0]?.split(/\s+/)[0] || 'cliente'
    const text = [
      `Vigilancia · ${fecha}`,
      '',
      lines.join('\n\n'),
      '',
      `Pregúntame lo que quieras: «dudosas ${example}», «qué ha incumplido ${example}» o «qué pasó con» un nombre.`,
      `Con «informe ${example}» te mando el PDF con todo lo revisado.`,
      ...(dow === 1 ? [`Ya está el informe de la semana: escribe «mejoras ${example}».`] : []),
      `${crmPublicBaseUrl()}/retencion`,
    ].join('\n')
    const { notify } = await import('@/lib/notifications/notify')
    await notify({ event: 'vigilancia_diaria', subject: '[CRM] Vigilancia de los clientes', text, url: '/retencion', dedupeKey: `vigilancia-${yesterday}` })
  }
}

/** Manda el parte de un cliente a sus números de WhatsApp (uno a uno: si uno falla, siguen los demás). */
async function sendToNumbers(numeros: string[], text: string): Promise<void> {
  const { sendWhatsAppText } = await import('@/lib/whatsapp-agent/evolution-api')
  for (const n of numeros) {
    await sendWhatsAppText(n, text).catch((e) => console.warn('[vigilancia] parte a …', n.slice(-4), e instanceof Error ? e.message : e))
  }
}

/** Manda ya el último parte de un cliente a sus números (botón «Probar» del nodo WhatsApp). */
export async function sendTestDigest(proyectoId: string): Promise<{ enviados: number }> {
  const cfg = await getVigConfig(proyectoId)
  if (!cfg.wa_numeros.length) throw new Error('Añade al menos un número.')
  const { rows } = await query<{ name: string }>(`SELECT COALESCE(name, 'Proyecto') AS name FROM proyectos WHERE id = $1`, [proyectoId])
  const name = rows[0]?.name || 'Proyecto'
  const run = (await listVigRuns(proyectoId, 30)).find((r) => r.trigger !== 'prueba' && r.status !== 'running')
  await sendToNumbers(cfg.wa_numeros, [`Vigilancia · ${name} (mensaje de prueba)`, '', await parteDe(proyectoId, name, run || null)].join('\n'))
  return { enviados: cfg.wa_numeros.length }
}

