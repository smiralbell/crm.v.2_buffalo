import { query } from '@/lib/db'
import { isAllowedWhatsAppNumber } from '@/lib/whatsapp-agent/config'
import { listNormas } from '@/lib/retencion/qa/store'
import { crmPublicBaseUrl } from '@/lib/ops-alerts'
import { elegirRevision } from './consulta'
import { renderDailyPdf, renderWeeklyPdf, type PdfFile } from './pdf'
import { digestLine } from './semaforo'
import { opcionesDeMejora } from './acciones'
import { parteExperiencia } from './experiencia'
import {
  claimDigest,
  getPrograma,
  getVigConfig,
  getVigRun,
  getWeekly,
  hasWeeklyFor,
  lastDigestDay,
  latestRunForDay,
  listConvReviews,
  listEnabledProjects,
  listVigRuns,
  listWeekly,
  openTickets,
  setRunNodos,
} from './store'
import { closeOrphans, dayBounds, runVigilancia, todayMadrid, yesterdayMadrid } from './runner'
import { describePrograma, diasEntre, horaAMinutos, parteToca } from './programa'
import { experienciaSemana, lastWeekStart, runWeekly } from './weekly'
import type { VigRun, ExperienciaMetrics } from './types'

const TZ = 'Europe/Madrid'
const ESTADO_EMOJI = { verde: '🟢', naranja: '🟠', rojo: '🔴', gris: '⚪' } as const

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
export async function pdfForProject(
  proyectoId: string,
  tipo: 'dia' | 'semana',
  dia?: string | null
): Promise<{ buffer: Buffer; filename: string; caption: string } | { error: string }> {
  if (tipo === 'semana') {
    const w = (await listWeekly(proyectoId, 5)).find((x) => x.status === 'ok')
    if (!w) return { error: 'Todavía no hay informe semanal de este cliente.' }
    const f = await weeklyPdf(w.id)
    if (!f) return { error: 'No se pudo generar el PDF.' }
    return { buffer: f.buffer, filename: f.filename, caption: `${f.title} · ${f.proyecto}\n\n${w.output?.resumen || ''}`.slice(0, 1000) }
  }
  const runs = await listVigRuns(proyectoId, 40)
  const run = elegirRevision(runs, dia)
  if (dia && !run) return { error: `No hay una revisión terminada del ${dia} de este cliente.` }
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
  // Si algo va mal, opciones de mejora (sacadas de lo ya revisado, sin gastar IA)
  const que =
    run && (run.status === 'error' || (run.status === 'ok' && run.estado !== 'verde'))
      ? opcionesDeMejora(run, run.status === 'ok' ? await listConvReviews(run.id).catch(() => []) : [], 3)
      : []
  const final = (l: string[]) => [...l, ...(que.length ? ['Qué hacer:', ...que.map((x) => `• ${x}`)] : [])].join('\n')
  if (!run || run.status !== 'ok' || !run.coverage?.total) return final([normas])
  const semana = await experienciaSemana(proyectoId, run.day).catch(() => null)
  const cinco = parteExperiencia(run.metrics?.experiencia, semana?.preguntas)
  return final([normas, ...(cinco.length ? [cabecera(run.metrics!.experiencia!), ...cinco] : ['Cómo lo vivieron: sin datos en esta revisión.'])])
}

/* ───────────── programación ───────────── */

const REVIEW_FROM = 5 * 60 + 30 // 05:30: se revisa el día anterior
const WEEKLY_FROM = 6 * 60 + 30 // 06:30 del día elegido (lunes por defecto): informe de la semana anterior
/** El parte sale a la hora elegida; si algo sigue revisando, espera hasta 90 minutos más y sale con lo que haya. */
const DIGEST_ESPERA = 90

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

  const prog = await getPrograma()
  const hoy = todayMadrid(now)

  // 2. El día elegido (los lunes por defecto), el informe semanal (cuando ya está revisado el domingo)
  if (dow === prog.semanal_dia && minutes >= WEEKLY_FROM && !pendingDay && !runningWeekly.rows.length) {
    const week = lastWeekStart(now)
    for (const p of projects) {
      if (await hasWeeklyFor(p.proyecto_id, week)) continue
      await runWeekly(p.proyecto_id, week)
      break
    }
  }

  // 3. El parte: a la hora y los días elegidos (cada día a las 8:30 por defecto), a los socios
  // (de los clientes que lo tienen activado) y a los números elegidos de cada cliente
  const horaParte = horaAMinutos(prog.parte_hora)
  if (parteToca(prog, hoy) && minutes >= horaParte && (!pendingDay || minutes >= horaParte + DIGEST_ESPERA)) {
    if (!(await claimDigest(yesterday))) return
    const previo = await lastDigestDay(yesterday).catch(() => null)
    await enviarParte({ projects, yesterday, previo, semanalHoy: dow === prog.semanal_dia })
  }
}

const diaCorto = (dayIso: string) => new Date(`${dayIso}T12:00:00Z`).toLocaleDateString('es-ES', { timeZone: 'UTC', weekday: 'short', day: 'numeric' }).replace('.', '')

/** Si entre un parte y el siguiente pasan varios días: cómo salió cada uno (el detalle va en el parte del último). */
async function diasSinParte(proyectoId: string, previo: string | null, yesterday: string): Promise<string | null> {
  if (!previo) return null
  const hueco = diasEntre(previo, yesterday)
  if (hueco < 2) return null
  const dias: string[] = []
  for (let i = hueco - 1; i >= 1 && dias.length < 13; i--) {
    const d = new Date(Date.parse(`${yesterday}T12:00:00Z`) - i * 86_400_000).toISOString().slice(0, 10)
    const run = await latestRunForDay(proyectoId, d)
    dias.push(`${diaCorto(d)} ${run?.status === 'ok' && run.estado ? ESTADO_EMOJI[run.estado] : '⚪'}`)
  }
  return dias.length ? `Días desde el último parte: ${dias.join(' · ')}` : null
}

/** Arma el parte y lo manda: a los números de cada cliente y a los socios (por sus reglas de avisos). */
async function enviarParte(o: { projects: { proyecto_id: string; name: string }[]; yesterday: string; previo: string | null; semanalHoy: boolean }): Promise<void> {
  const { projects, yesterday } = o
  const fecha = new Date(`${yesterday}T12:00:00Z`).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'short' })
  const lines: string[] = []
  const paraSocios: string[] = []
  for (const p of projects) {
    const hueco = await diasSinParte(p.proyecto_id, o.previo, yesterday).catch(() => null)
    const line = [hueco, await parteDe(p.proyecto_id, p.name, await latestRunForDay(p.proyecto_id, yesterday))].filter(Boolean).join('\n')
    const cfg = await getVigConfig(p.proyecto_id)
    const delDia = await latestRunForDay(p.proyecto_id, yesterday)
    if (delDia && (cfg.wa_socios || cfg.wa_numeros.length)) {
      // Se apunta en la ejecución lo que salió por el nodo WhatsApp (para verlo desde el Historial)
      await setRunNodos(delDia.id, {
        whatsapp: {
          cuando: new Date().toISOString(),
          origen: 'parte',
          destinos: [...(cfg.wa_socios ? ['Socios'] : []), ...cfg.wa_numeros.map((x) => `+${x}`)],
          texto: [`Vigilancia · ${p.name} · ${fecha}`, '', line].join('\n'),
        },
      }).catch(() => undefined)
    }
    if (cfg.wa_socios) {
      lines.push(line)
      paraSocios.push(p.name)
    }
    if (cfg.wa_numeros.length) {
      const cuerpo = [`Vigilancia · ${p.name} · ${fecha}`, '', line].join('\n')
      await sendToNumbers(cfg.wa_numeros, cuerpo, `Con «informe ${p.name.split(/\s+/)[0]}» te mando el PDF.`)
      await recordarParte(cfg.wa_numeros.filter(isAllowedWhatsAppNumber), cuerpo, false)
    }
  }
  if (!lines.length) return
  const example = paraSocios[0]?.split(/\s+/)[0] || 'cliente'
  const text = [
    `Vigilancia · ${fecha}`,
    '',
    lines.join('\n\n'),
    '',
    `Pregúntame lo que quieras: «dudosas ${example}», «qué ha incumplido ${example}» o «qué pasó con» un nombre.`,
    `Con «informe» te mando el PDF de todos los clientes, o «informe ${example}» el de uno.`,
    ...(o.semanalHoy ? [`Ya está el informe de la semana: escribe «mejoras ${example}».`] : []),
    `${crmPublicBaseUrl()}/retencion`,
  ].join('\n')
  const { notify } = await import('@/lib/notifications/notify')
  await notify({ event: 'vigilancia_diaria', subject: '[CRM] Vigilancia de los clientes', text, url: '/retencion', dedupeKey: `vigilancia-${yesterday}` })
  await recordarParte([], text, true)
}

/**
 * El parte sale por fuera de la conversación del agente. Se apunta en su historial para que, cuando el socio conteste
 * («quiero el informe», «¿y esas cuáles son?»), el agente sepa de qué parte le hablan.
 */
async function recordarParte(telefonos: string[], text: string, aSocios: boolean): Promise<void> {
  try {
    const { saveMessage } = await import('@/lib/telegram-agent/store')
    const { allowedWhatsAppNumbers, isWhatsAppAgentEnabled, waChatId } = await import('@/lib/whatsapp-agent/config')
    const { telegramChatIds } = await import('@/lib/ops-alerts')
    const nota = `${text}\n[parte de la vigilancia enviado automáticamente]`
    const chats = new Set<number>()
    for (const t of telefonos) chats.add(waChatId(t))
    if (aSocios) {
      if (isWhatsAppAgentEnabled()) Array.from(allowedWhatsAppNumbers()).forEach((t) => chats.add(waChatId(t)))
      for (const c of telegramChatIds()) if (Number.isFinite(Number(c))) chats.add(Number(c))
    }
    for (const c of Array.from(chats)) await saveMessage(c, null, 'assistant', nota)
  } catch (e) {
    console.warn('[vigilancia] no se pudo apuntar el parte en el historial del agente', e instanceof Error ? e.message : e)
  }
}

/**
 * Manda el parte de un cliente a sus números de WhatsApp (uno a uno: si uno falla, siguen los demás).
 * `pista` solo va a los números que pueden contestar al agente (los socios).
 */
async function sendToNumbers(numeros: string[], text: string, pista?: string): Promise<{ enviados: string[]; fallos: { numero: string; error: string }[] }> {
  const { sendWhatsAppText } = await import('@/lib/whatsapp-agent/evolution-api')
  const enviados: string[] = []
  const fallos: { numero: string; error: string }[] = []
  for (const n of numeros) {
    const cuerpo = pista && isAllowedWhatsAppNumber(n) ? [text, '', pista].join('\n') : text
    try {
      await sendWhatsAppText(n, cuerpo)
      enviados.push(n)
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e)
      console.warn('[vigilancia] parte a …', n.slice(-4), error)
      fallos.push({ numero: n, error })
    }
  }
  return { enviados, fallos }
}

/**
 * El último nodo del flujo también se ejecuta al terminar una revisión a mano o una prueba: manda su resultado
 * (marcado como tal) a los socios y a los números del nodo WhatsApp, y apunta en la ejecución qué salió.
 * Si el nodo WhatsApp tiene desactivado «Mandar también al terminar una revisión a mano o una prueba», solo lo apunta.
 */
export async function enviarResultadoDeEjecucion(runId: string): Promise<void> {
  const run = await getVigRun(runId)
  if (!run || run.trigger === 'cron' || run.status !== 'ok') return
  const origen = run.trigger === 'prueba' ? 'prueba' : 'manual'
  const cuando = new Date().toISOString()
  const cfg = await getVigConfig(run.proyecto_id)
  const nota = (w: NonNullable<NonNullable<VigRun['nodos']>['whatsapp']>) => setRunNodos(runId, { whatsapp: w }).catch(() => undefined)
  if (!cfg.wa_manual) {
    await nota({ cuando, origen, destinos: [], texto: '', omitido: 'Desactivado en el nodo WhatsApp («Mandar también al terminar una revisión a mano o una prueba»).' })
    return
  }

  const name = await proyectoName(run.proyecto_id)
  const fecha = new Date(`${run.day}T12:00:00Z`).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'short' })
  const marca = origen === 'prueba' ? `prueba con ${run.coverage?.total ?? '?'} conversaciones` : 'revisión a mano'
  const texto = [`Vigilancia · ${name} · ${fecha} (${marca})`, '', await parteDe(run.proyecto_id, name, run)].join('\n')

  const { allowedWhatsAppNumbers, isWhatsAppAgentEnabled } = await import('@/lib/whatsapp-agent/config')
  const socios = cfg.wa_socios && isWhatsAppAgentEnabled() ? Array.from(allowedWhatsAppNumbers()) : []
  const telefonos = Array.from(new Set([...socios, ...cfg.wa_numeros]))
  const destinos = [...(cfg.wa_socios ? ['Socios'] : []), ...cfg.wa_numeros.map((x) => `+${x}`)]
  if (!telefonos.length) {
    await nota({ cuando, origen, destinos, texto, omitido: 'Sin destinatarios: activa «Enviar a los socios» o añade un número.' })
    return
  }

  const r = await sendToNumbers(telefonos, texto)
  await recordarParte(r.enviados.filter(isAllowedWhatsAppNumber), texto, false)
  await nota({ cuando, origen, destinos, texto, ...(r.fallos.length ? { fallos: r.fallos } : {}) })
}

/** Manda ya el último parte de un cliente a sus números (botón «Probar» del nodo WhatsApp). */
export async function sendTestDigest(proyectoId: string): Promise<{ enviados: number; fallos: { numero: string; error: string }[] }> {
  const cfg = await getVigConfig(proyectoId)
  if (!cfg.wa_numeros.length) throw new Error('Añade al menos un número.')
  const { rows } = await query<{ name: string }>(`SELECT COALESCE(name, 'Proyecto') AS name FROM proyectos WHERE id = $1`, [proyectoId])
  const name = rows[0]?.name || 'Proyecto'
  const run = (await listVigRuns(proyectoId, 30)).find((r) => r.trigger !== 'prueba' && r.status !== 'running')
  const cuerpo = [`Vigilancia · ${name} (mensaje de prueba)`, '', await parteDe(proyectoId, name, run || null)].join('\n')
  const r = await sendToNumbers(cfg.wa_numeros, cuerpo, `Con «informe ${name.split(/\s+/)[0]}» te mando el PDF.`)
  await recordarParte(r.enviados.filter(isAllowedWhatsAppNumber), cuerpo, false)
  return { enviados: r.enviados.length, fallos: r.fallos }
}
