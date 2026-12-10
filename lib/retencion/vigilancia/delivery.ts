import { query } from '@/lib/db'
import { isAllowedWhatsAppNumber, isWhatsAppAgentEnabled } from '@/lib/whatsapp-agent/config'
import { listNormas } from '@/lib/retencion/qa/store'
import { crmPublicBaseUrl } from '@/lib/ops-alerts'
import { nombreDeCliente } from '@/lib/retencion/empresa'
import { elegirRevision } from './consulta'
import { renderDailyPdf, renderWeeklyPdf, type PdfFile } from './pdf'
import { digestLine } from './semaforo'
import { aTelegram, avisoContradicciones, mensajeParte, pieParte } from './mensaje'
import { contradiccionesPendientes } from './normas-store'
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
import { lastWeekStart, runWeekly } from './weekly'
import type { VigRun } from './types'

const TZ = 'Europe/Madrid'
const ESTADO_EMOJI = { verde: '🟢', naranja: '🟠', rojo: '🔴', gris: '⚪' } as const

/* ───────────── PDF ───────────── */

const generado = () => new Date().toLocaleDateString('es-ES', { timeZone: TZ, day: 'numeric', month: 'short', year: 'numeric' })

/** El informe del día, siempre (verde, naranja, rojo o gris), con la prueba de lo revisado. */
export async function dailyPdf(runId: string): Promise<PdfFile | null> {
  const run = await getVigRun(runId)
  if (!run || run.status === 'running') return null
  const [convs, proyecto, normas, tickets] = await Promise.all([
    listConvReviews(runId),
    nombreDeCliente(run.proyecto_id),
    listNormas(run.proyecto_id).catch(() => []),
    openTickets(run.proyecto_id),
  ])
  const reglas = Object.fromEntries(normas.map((n) => [n.code.toLowerCase(), n.regla]))
  return renderDailyPdf({ run, convs, proyecto, reglas, tickets, generado: generado() })
}

export async function weeklyPdf(id: string): Promise<PdfFile | null> {
  const w = await getWeekly(id)
  if (!w || w.status === 'running') return null
  return renderWeeklyPdf({ weekly: w, proyecto: await nombreDeCliente(w.proyecto_id), generado: generado() })
}

/* ───────────── para el agente de WhatsApp ───────────── */

/** Busca un cliente con vigilancia por el nombre de la empresa o del proyecto (o parte). */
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
  const todo = (p: (typeof all)[number]) => norm(`${p.name} ${p.proyecto || ''}`)
  // Primero por la empresa, que es como se les llama; si nada, también por el título del proyecto
  const porEmpresa = all.filter((p) => norm(p.name).includes(q))
  return porEmpresa.length ? porEmpresa : all.filter((p) => todo(p).includes(q) || q.split(/\s+/).every((w) => todo(p).includes(w)))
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
  return { buffer: f.buffer, filename: f.filename, caption: (await parteDe(f.proyecto, run.day, run)).slice(0, 1000) }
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

/** El mensaje de un cliente (sin el pie): cómo fue, qué falla y cómo se fue la gente. */
async function parteDe(name: string, day: string, run: VigRun | null, extra: { marca?: string; huecos?: string | null } = {}): Promise<string> {
  const convs = run?.status === 'ok' ? await listConvReviews(run.id).catch(() => []) : []
  return mensajeParte({ empresa: name, day, run, convs, ...extra })
}

const enlaceDe = (proyectoId: string) => `${crmPublicBaseUrl()}/retencion/proyectos/${proyectoId}?tab=sistema`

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

/**
 * Arma el parte y lo manda: UN mensaje por empresa, a los socios (según sus reglas de avisos) y a los números
 * elegidos de cada cliente. A un socio que además está en esos números no le llega dos veces.
 * Si hay normas que se contradicen, los socios lo ven en ese mismo mensaje.
 */
async function enviarParte(o: { projects: { proyecto_id: string; name: string }[]; yesterday: string; previo: string | null; semanalHoy: boolean }): Promise<void> {
  const { projects, yesterday } = o
  const { notify } = await import('@/lib/notifications/notify')
  const paraSocios: string[] = []
  for (const p of projects) {
    const run = await latestRunForDay(p.proyecto_id, yesterday)
    const cfg = await getVigConfig(p.proyecto_id)
    if (!cfg.wa_socios && !cfg.wa_numeros.length) continue
    const huecos = await diasSinParte(p.proyecto_id, o.previo, yesterday).catch(() => null)
    const cuerpo = await parteDe(p.name, yesterday, run, { huecos })
    const enlace = enlaceDe(p.proyecto_id)
    const contradicciones = avisoContradicciones(await contradiccionesPendientes(p.proyecto_id).catch(() => []))
    const conPie = (socio: boolean) =>
      [cuerpo, socio ? contradicciones : '', pieParte({ empresa: p.name, run, puedePreguntar: socio, enlace: socio ? enlace : null, semanal: o.semanalHoy })].filter(Boolean).join('\n\n')
    if (run) {
      // Se apunta en la ejecución lo que salió por el nodo WhatsApp (para verlo desde el Historial)
      await setRunNodos(run.id, {
        whatsapp: {
          cuando: new Date().toISOString(),
          origen: 'parte',
          destinos: [...(cfg.wa_socios ? ['Socios'] : []), ...cfg.wa_numeros.map((x) => `+${x}`)],
          texto: conPie(cfg.wa_socios),
        },
      }).catch(() => undefined)
    }
    if (cfg.wa_socios) {
      const text = conPie(true)
      await notify({
        event: 'vigilancia_diaria',
        subject: p.name,
        text,
        telegramHtml: aTelegram(text),
        url: `/retencion/proyectos/${p.proyecto_id}?tab=sistema`,
        dedupeKey: `vigilancia-${yesterday}-${p.proyecto_id}`,
      })
      paraSocios.push(text)
    }
    // Los socios ya lo reciben por sus avisos: a ellos no se les manda otra vez por la lista de números
    const otros = cfg.wa_numeros.filter((x) => !(cfg.wa_socios && isWhatsAppAgentEnabled() && isAllowedWhatsAppNumber(x)))
    if (otros.length) {
      // La segunda parte (contradicciones y órdenes al agente) solo les llega a los números que son de socios
      await sendToNumbers(otros, cuerpo, [contradicciones, pieParte({ empresa: p.name, run, puedePreguntar: true, semanal: o.semanalHoy })].filter(Boolean).join('\n\n'))
      await recordarParte(otros.filter(isAllowedWhatsAppNumber), conPie(true), false)
    }
  }
  if (paraSocios.length) await recordarParte([], paraSocios.join('\n\n———\n\n'), true)
}

/**
 * El parte sale por fuera de la conversación del agente. Se apunta en su historial para que, cuando el socio conteste
 * («quiero el informe», «¿y esas cuáles son?»), el agente sepa de qué parte le hablan.
 */
async function recordarParte(telefonos: string[], text: string, aSocios: boolean): Promise<void> {
  try {
    const { saveMessage } = await import('@/lib/telegram-agent/store')
    const { allowedWhatsAppNumbers, waChatId } = await import('@/lib/whatsapp-agent/config')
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

  const name = await nombreDeCliente(run.proyecto_id)
  const marca = origen === 'prueba' ? `prueba con ${run.coverage?.total ?? '?'} conversaciones` : 'revisión a mano'
  const cuerpo = await parteDe(name, run.day, run, { marca })
  const pie = pieParte({ empresa: name, run, puedePreguntar: true })
  const texto = [cuerpo, pie].filter(Boolean).join('\n\n')

  const { allowedWhatsAppNumbers } = await import('@/lib/whatsapp-agent/config')
  const socios = cfg.wa_socios && isWhatsAppAgentEnabled() ? Array.from(allowedWhatsAppNumbers()) : []
  const telefonos = Array.from(new Set([...socios, ...cfg.wa_numeros]))
  const destinos = [...(cfg.wa_socios ? ['Socios'] : []), ...cfg.wa_numeros.map((x) => `+${x}`)]
  if (!telefonos.length) {
    await nota({ cuando, origen, destinos, texto, omitido: 'Sin destinatarios: activa «Enviar a los socios» o añade un número.' })
    return
  }

  const r = await sendToNumbers(telefonos, cuerpo, pie)
  await recordarParte(r.enviados.filter(isAllowedWhatsAppNumber), texto, false)
  await nota({ cuando, origen, destinos, texto, ...(r.fallos.length ? { fallos: r.fallos } : {}) })
}

/** Manda ya el último parte de un cliente a sus números (botón «Probar» del nodo WhatsApp). */
export async function sendTestDigest(proyectoId: string): Promise<{ enviados: number; fallos: { numero: string; error: string }[] }> {
  const cfg = await getVigConfig(proyectoId)
  if (!cfg.wa_numeros.length) throw new Error('Añade al menos un número.')
  const name = await nombreDeCliente(proyectoId)
  const run = (await listVigRuns(proyectoId, 30)).find((r) => r.trigger !== 'prueba' && r.status !== 'running') || null
  const cuerpo = await parteDe(name, run?.day || yesterdayMadrid(), run, { marca: 'mensaje de prueba' })
  const pie = pieParte({ empresa: name, run, puedePreguntar: true })
  const r = await sendToNumbers(cfg.wa_numeros, cuerpo, pie)
  await recordarParte(r.enviados.filter(isAllowedWhatsAppNumber), [cuerpo, pie].join('\n\n'), false)
  return { enviados: r.enviados.length, fallos: r.fallos }
}
