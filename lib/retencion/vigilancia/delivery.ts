import { query } from '@/lib/db'
import { renderFlowPdf } from '@/lib/retencion/flujos/whatsapp'
import { crmPublicBaseUrl } from '@/lib/ops-alerts'
import { esNotable, experienciaLine, experienciaResumen } from './experiencia'
import { digestLine } from './semaforo'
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
} from './store'
import { runVigilancia, yesterdayMadrid } from './runner'
import { lastWeekStart, runWeekly } from './weekly'
import { ESTADO_LABEL, type ConvReview, type VigRun, type VigWeekly } from './types'

const TZ = 'Europe/Madrid'

/* ───────────── PDF ───────────── */

const hora = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('es-ES', { timeZone: TZ, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '--:--'
const fechaLarga = (dayIso: string) =>
  new Date(`${dayIso}T12:00:00Z`).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
const VEREDICTO: Record<ConvReview['veredicto'], string> = { bien: 'Bien', incumple: 'Incumple', dudosa: 'Dudosa', error: 'Sin poder leer' }

/** El periodo revisado («del 29/11 14:05 al 30/11 00:00») o el día, en las revisiones antiguas. */
function periodo(run: VigRun): string {
  const c = run.coverage
  return c?.desde && c.hasta ? `del ${hora(c.desde)} al ${hora(c.hasta)}` : `del ${fechaLarga(run.day)}`
}

function convLine(c: ConvReview): string {
  const cita = c.evidencia && (c.veredicto === 'incumple' || c.veredicto === 'dudosa') ? ` · Cita: «${c.evidencia}»` : ''
  const exp = esNotable(c.experiencia) ? ` · Experiencia: ${experienciaLine(c.experiencia)}` : ''
  return `${c.fuente} ${c.conv_id} · ${hora(c.at)} · ${VEREDICTO[c.veredicto]}${c.normas.length ? ` (${c.normas.join(', ')})` : ''}${c.nota ? ` · nota ${c.nota}/5` : ''} · ${c.motivo}${cita}${c.verificacion ? ` · ${c.verificacion}` : ''}${exp}`
}

/** El informe del día, siempre (verde, naranja, rojo o gris), con la prueba de lo revisado. */
export function dailyPdfOutput(run: VigRun, convs: ConvReview[]): Record<string, unknown> {
  const c = run.coverage
  const m = run.metrics
  const estado = run.estado ? `${ESTADO_LABEL[run.estado]} (${run.estado})` : 'Sin terminar'
  const out: Record<string, unknown> = {
    resumen: `Estado ${periodo(run)}: ${estado}. ${run.razones.join('. ')}.${
      c ? ` Se revisaron las conversaciones y llamadas nuevas desde la revisión anterior: ${c.total}${c.recortado ? ` (las más recientes de ${c.encontradas})` : ''}, y se leyeron enteras ${c.revisadas}.` : ''
    }`,
    como_se_ha_revisado: {
      Recuento: c?.verificable
        ? `El sistema listó por el MCP todas las conversaciones y llamadas nuevas ${periodo(run)}, página a página y sin IA.`
        : `No se pudo contar con seguridad: ${c?.motivo || 'sin datos'}`,
      Lectura: `Cada una se abrió y se leyó entera, una por una, y se comprobó norma por norma (${m?.normas_comprobadas ?? 0} normas del cliente)${run.usage ? ` con el modelo ${run.usage.model}` : ''}. Cada incumplimiento lleva la cita literal que lo prueba y lo vuelve a leer un segundo auditor antes de darlo por bueno. Además se mide la experiencia de la persona: cómo entra y sale, si se resolvió lo que pedía, la fricción, si suena natural y cuántas pasan a una persona del equipo.`,
      ...(c?.recortado ? { 'Nuevas en el periodo': c.encontradas ?? c.total, Tope: `Se revisan como mucho las ${c.total} más recientes` } : {}),
      'Conversaciones revisadas': c?.total ?? 0,
      'Leídas enteras': c?.revisadas ?? 0,
      'Sin poder leer': c?.sin_leer ?? 0,
      ...(c && Object.keys(c.por_fuente).length ? Object.fromEntries(Object.entries(c.por_fuente).map(([k, v]) => [`Por fuente: ${k}`, v])) : {}),
      ...(c?.truncado ? { Aviso: 'La lista llegó al tope: puede haber más conversaciones sin contar.' } : {}),
      ...(c?.motivo && c.verificable ? { Notas: c.motivo } : {}),
    },
  }
  if (m) {
    out.metricas = {
      conversaciones: m.conversaciones,
      leidas_enteras: m.revisadas,
      bien: m.bien,
      incumplen: m.incumplen,
      dudosas: m.dudosas,
      nota_media: m.nota_media ?? '—',
      incidencias_abiertas: m.incidencias_abiertas,
      tickets_abiertos: m.tickets_abiertos,
    }
    if (Object.keys(m.por_resultado).length) out.como_acabaron = m.por_resultado
    const ex = experienciaResumen(m.experiencia)
    if (ex) out.experiencia_del_cliente = ex
  }
  const aPersona = convs.filter((x) => x.experiencia?.derivada)
  if (aPersona.length) out.pasan_a_una_persona = aPersona.map((x) => `${x.fuente} ${x.conv_id} · ${hora(x.at)} · ${experienciaLine(x.experiencia)}`)
  const inc = convs.filter((x) => x.veredicto === 'incumple')
  // Cada fallo viene con la mejora que lo evitaría
  out.incumplimientos = inc.length ? inc.map((x) => `${convLine(x)}${x.mejora ? ` → Mejora: ${x.mejora}` : ''}`) : ['Ninguno.']
  const dud = convs.filter((x) => x.veredicto === 'dudosa')
  if (dud.length) out.casos_dudosos = dud.map(convLine)
  const err = convs.filter((x) => x.veredicto === 'error')
  if (err.length) out.sin_poder_leer = err.map(convLine)
  const ideas = convs.filter((x) => x.mejora).map((x) => `${x.conv_id}: ${x.mejora}`)
  if (ideas.length) out.posibles_mejoras = ideas.slice(0, 30)
  out.anexo_todas_las_conversaciones_revisadas = convs.length
    ? [...convs].sort((a, b) => String(a.at).localeCompare(String(b.at))).map(convLine)
    : ['No hubo conversaciones nuevas en el periodo.']
  return out
}

export function weeklyPdfOutput(w: VigWeekly): Record<string, unknown> {
  const o = w.output
  if (!o) return { resumen: w.error || 'El informe no terminó.' }
  const out: Record<string, unknown> = {
    resumen: `Estado de la semana: ${ESTADO_LABEL[o.estado]} (${o.estado}). ${o.resumen}`,
    numeros_de_la_semana: o.numeros,
  }
  if (o.fallos.length) out.que_ha_fallado = o.fallos
  if (o.calidad.length) out.calidad = o.calidad
  if (o.bien.length) out.lo_que_funciona = o.bien
  out.posibles_mejoras = o.mejoras.length
    ? o.mejoras.map(
        (m, i) =>
          `${i + 1}. ${m.titulo} — impacto ${m.impacto}, esfuerzo ${m.esfuerzo}. ${m.detalle}${m.conversaciones.length ? ` (conversaciones: ${m.conversaciones.join(', ')})` : ''}${
            m.norma_propuesta ? ` Norma propuesta: ${m.norma_propuesta}` : ''
          }`
      )
    : ['Ninguna esta semana.']
  if (o.proximos_pasos.length) out.proximos_pasos = o.proximos_pasos
  return out
}

export async function dailyPdf(runId: string): Promise<{ buffer: Buffer; filename: string; title: string; proyecto: string } | null> {
  const run = await getVigRun(runId)
  if (!run || run.status === 'running') return null
  const convs = await listConvReviews(runId)
  const title = `Vigilancia del ${new Date(`${run.day}T12:00:00Z`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })}`
  return renderFlowPdf({ name: 'Vigilancia del cliente', proyecto_id: run.proyecto_id, whatsapp_title: title }, dailyPdfOutput(run, convs))
}

export async function weeklyPdf(id: string): Promise<{ buffer: Buffer; filename: string; title: string; proyecto: string } | null> {
  const w = await getWeekly(id)
  if (!w || w.status === 'running') return null
  const title = `Informe semanal · ${new Date(`${w.week_start}T12:00:00Z`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })}`
  return renderFlowPdf({ name: 'Vigilancia · mejoras de la semana', proyecto_id: w.proyecto_id, whatsapp_title: title }, weeklyPdfOutput(w))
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
  const run = (await listVigRuns(proyectoId, 30)).find((r) => r.status === 'ok' && r.trigger !== 'prueba')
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
    // Ya hecho (o ya intentado por la noche: si falló, no se reintenta en bucle)
    if (run && (run.trigger === 'cron' || run.status === 'ok')) continue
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
      const line = lineFor(p.name, await latestRunForDay(p.proyecto_id, yesterday))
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
      ...lines,
      '',
      `Escribe «informe ${example}» y te mando el PDF con todo lo revisado.`,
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
  await sendToNumbers(cfg.wa_numeros, [`Vigilancia · ${name} (mensaje de prueba)`, '', lineFor(name, run || null)].join('\n'))
  return { enviados: cfg.wa_numeros.length }
}

