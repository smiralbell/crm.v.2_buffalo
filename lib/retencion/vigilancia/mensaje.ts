import { FRICCION_LABEL } from './experiencia'
import type { ConvReview, Estado, Friccion, VigRun } from './types'

/**
 * El mensaje de WhatsApp de UN cliente, escrito para leerlo en el móvil sin pensar:
 * cómo fue, qué es lo que más falla, qué cambiar y cómo se fue la gente. Una empresa, un mensaje.
 * Todo sale de lo ya revisado (sin IA, sin gastar tokens). El detalle completo está en el PDF y en el CRM.
 * Usa *negrita* de WhatsApp.
 */

const CABECERA: Record<Estado, { emoji: string; frase: string }> = {
  rojo: { emoji: '🔴', frase: 'Hay cosas que hacer hoy' },
  naranja: { emoji: '🟠', frase: 'Nada urgente, pero se puede mejorar' },
  verde: { emoji: '🟢', frase: 'Todo bien' },
  gris: { emoji: '⚪', frase: 'No se ha podido comprobar' },
}

const n = (x: number, uno: string, varios: string) => `${x} ${x === 1 ? uno : varios}`

/** Recorta por una palabra entera. */
export function recortar(texto: string, max: number): string {
  const t = texto.replace(/\s+/g, ' ').trim()
  if (t.length <= max) return t
  const corte = t.slice(0, max)
  const espacio = corte.lastIndexOf(' ')
  return `${(espacio > max * 0.6 ? corte.slice(0, espacio) : corte).replace(/[,;:.\s]+$/, '')}…`
}

/** La primera frase de una propuesta de mejora (suelen venir largas). */
const primeraFrase = (t: string, max: number) => recortar(t.replace(/\s+/g, ' ').trim().split(/(?<=[a-záéíóúñ)»"]{2}\.)\s/i)[0].replace(/\.$/, ''), max)

export const diaLargo = (dayIso: string) => {
  const t = new Date(`${dayIso}T12:00:00Z`).toLocaleDateString('es-ES', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' }).replace(',', '')
  return t.charAt(0).toUpperCase() + t.slice(1)
}

type Norma = { codigo: string; regla: string; personas: number; mejora: string | null }

/** Las normas que más fallan (o que más dudas dejan), contando personas. */
export function normasQueMasFallan(convs: ConvReview[], resultado: 'incumple' | 'duda', max = 3): Norma[] {
  const veredicto = resultado === 'incumple' ? 'incumple' : 'dudosa'
  const por = new Map<string, Norma>()
  for (const c of convs) {
    if (resultado === 'incumple' ? c.veredicto !== 'incumple' : c.veredicto !== veredicto) continue
    const vistos = new Set<string>()
    for (const h of c.hallazgos || []) {
      if (h.resultado !== resultado || !h.codigo) continue
      // Cada instrucción del prompt cuenta por separado
      const clave = h.codigo === 'PROMPT' ? `PROMPT:${h.regla}` : h.codigo
      if (vistos.has(clave)) continue
      vistos.add(clave)
      const x = por.get(clave) || { codigo: h.codigo, regla: '', personas: 0, mejora: null }
      x.personas++
      x.regla ||= h.regla || ''
      x.mejora ||= c.mejora?.trim() || null
      por.set(clave, x)
    }
  }
  return Array.from(por.values())
    .sort((a, b) => b.personas - a.personas || a.codigo.localeCompare(b.codigo))
    .slice(0, max)
}

export type DatosMensaje = {
  empresa: string
  /** Día revisado (AAAA-MM-DD) */
  day: string
  run: VigRun | null
  convs: ConvReview[]
  /** «Prueba con 12 conversaciones», «Revisión a mano»… */
  marca?: string | null
  /** Cómo salieron los días desde el parte anterior */
  huecos?: string | null
}

export function mensajeParte(o: DatosMensaje): string {
  const { run } = o
  const titulo = (emoji: string) => [`${emoji} *${o.empresa}*`, [diaLargo(o.day), o.marca].filter(Boolean).join(' · ')]
  const bloques: string[][] = []
  const montar = () => bloques.filter((b) => b.length).map((b) => b.join('\n')).join('\n\n')

  if (!run) {
    bloques.push(titulo('⚪'), ['Ese día no se revisó. Entra en el CRM y pulsa «Revisar ayer».'])
    return montar()
  }
  if (run.status === 'running') {
    bloques.push(titulo('⏳'), [`Todavía lo estoy revisando (${run.progress?.done ?? 0} de ${run.progress?.total ?? '?'}).`])
    return montar()
  }
  if (run.status !== 'ok' || !run.estado) {
    bloques.push(titulo('⚪'), [`No pude revisarlo: ${recortar(run.error || 'no sé por qué', 160)}`, 'Entra en el CRM y pulsa «Revisar ayer».'])
    return montar()
  }

  const cab = CABECERA[run.estado]
  bloques.push(titulo(cab.emoji))
  if (o.huecos) bloques.push([o.huecos])

  const c = run.coverage
  const m = run.metrics
  if (run.estado === 'gris' || !c || !m) {
    bloques.push([`${cab.frase}: ${recortar(run.razones[0] || 'no se pudieron contar las conversaciones', 200)}`])
    return montar()
  }
  // Lo de hoy va lo primero. Solo cuántas y de qué: el detalle (con quién) está en el CRM.
  const urgente = (tipo: string) => (m.hacer || []).filter((t) => t.nivel === 'hoy' && t.tipo === tipo).length
  const paraHoy = [
    ...(urgente('silencio') ? ['• Han dejado de llegar conversaciones: comprobad que el chat y el teléfono funcionan'] : []),
    ...(urgente('sistema') ? [`• ${n(urgente('sistema'), 'cosa que el sistema no hizo', 'cosas que el sistema no hizo')} (una cita, un correo, un aviso…)`] : []),
    ...(urgente('persona') ? [`• ${n(urgente('persona'), 'persona espera', 'personas esperan')} que alguien del equipo haga algo`] : []),
    ...(urgente('promesa') ? [`• ${n(urgente('promesa'), 'promesa de la IA sin cumplir', 'promesas de la IA sin cumplir')}`] : []),
  ]
  if (!c.total) {
    bloques.push(['Ese día no habló nadie con la IA.'])
    if (paraHoy.length) bloques.push(['*Para hoy*', ...paraHoy])
    return montar()
  }

  // 1. Cómo fue, en cuatro cifras
  const graves = o.convs.filter((x) => x.veredicto === 'incumple' && x.gravedad === 'alta').length
  const bien = m.bien ?? Math.max(0, c.revisadas - m.incumplen - m.dudosas)
  bloques.push([
    `*${cab.frase}.* La IA atendió a ${n(c.total, 'persona', 'personas')}:`,
    `✅ ${bien} bien`,
    ...(m.incumplen ? [`❌ ${m.incumplen} con algún fallo${graves ? ` (${n(graves, 'grave', 'graves')})` : ''}`] : []),
    ...(m.dudosas ? [`🤔 ${m.dudosas} que no tengo claras`] : []),
    ...(c.total > c.revisadas ? [`⏭️ ${c.total - c.revisadas} que no pude leer`] : []),
  ])

  if (paraHoy.length) bloques.push(['*Para hoy*', ...paraHoy])

  // 2. Qué es lo que falla
  const fallos = normasQueMasFallan(o.convs, 'incumple')
  const dudas = fallos.length ? [] : normasQueMasFallan(o.convs, 'duda')
  const lista = fallos.length ? fallos : dudas
  if (lista.length) {
    bloques.push([
      fallos.length ? '*Lo que más falla*' : '*Donde más dudo*',
      ...lista.map((x, i) => `${i + 1}. ${x.regla ? recortar(x.regla.replace(/\.$/, ''), 110) : x.codigo} → ${n(x.personas, 'persona', 'personas')}`),
    ])
  }
  const cambios = Array.from(new Set(fallos.map((x) => x.mejora).filter((x): x is string => Boolean(x))))
    .slice(0, 2)
    .map((t) => `• ${primeraFrase(t, 160)}`)
  if (!cambios.length && m.dudosas) cambios.push('• Mira las dudosas: o es un fallo de verdad o hay que aclarar la norma.')
  if (cambios.length) bloques.push(['*Qué hacer*', ...cambios])

  // 3. Cómo se fue la gente
  const e = m.experiencia
  if (e?.analizadas) {
    const participan = e.participan ?? e.analizadas
    const alEquipo = e.al_equipo ?? e.derivadas
    const friccion = (Object.entries(e.friccion || {}) as [Friccion, number][]).sort((a, b) => b[1] - a[1])[0]?.[0]
    const lineas = [
      ...(e.pct_resueltas != null ? [`• Consiguió lo que buscaba el ${e.pct_resueltas} %`] : []),
      ...(e.con_friccion && participan ? [`• A ${e.con_friccion} de ${participan} les costó${friccion ? ` (sobre todo: ${FRICCION_LABEL[friccion]})` : ''}`] : []),
      ...(alEquipo ? [`• ${alEquipo} ${alEquipo === 1 ? 'acabó' : 'acabaron'} hablando con alguien del equipo`] : []),
    ]
    if (lineas.length) bloques.push(['*Cómo se fue la gente*', ...lineas])
  }

  // 4. Avisos que no son de las conversaciones
  bloques.push([
    ...(m.incidencias_nuevas ? [`⚠️ ${n(m.incidencias_nuevas, 'incidencia nueva', 'incidencias nuevas')} sin resolver.`] : []),
    ...(m.tickets_urgentes ? [`⚠️ ${n(m.tickets_urgentes, 'ticket urgente abierto', 'tickets urgentes abiertos')}.`] : []),
    ...(c.aproximado ? ['⚠️ Puede faltar alguna conversación: su sistema no deja listarlas todas por fecha.'] : []),
  ])
  return montar()
}

/**
 * Las normas que se contradicen y esperan que alguien decida (una explicación por punto). Es cosa nuestra,
 * no del cliente: solo va a los socios.
 */
export function avisoContradicciones(explicaciones: string[]): string {
  const total = explicaciones.length
  if (!total) return ''
  const distintas = Array.from(new Set(explicaciones.map((x) => x.trim()).filter(Boolean)))
  const resto = distintas.length - 3
  return [
    `🚨 *${n(total, 'contradicción', 'contradicciones')} en las normas por decidir*`,
    ...distintas.slice(0, 3).map((x) => `• ${recortar(x, 160)}`),
    ...(resto > 0 ? [`• …y ${resto} más`] : []),
    'Elige cuál vale en el CRM: Sistema → Configurar → Normas.',
  ].join('\n')
}

/** El final del mensaje: cómo seguir. Las órdenes al agente solo van a quien puede contestarle. */
export function pieParte(o: { empresa: string; run: VigRun | null; puedePreguntar: boolean; enlace?: string | null; semanal?: boolean }): string {
  const clave = o.empresa.split(/\s+/)[0]
  const hayProblemas = Boolean(o.run?.metrics && (o.run.metrics.incumplen || o.run.metrics.dudosas))
  const lineas: string[] = []
  if (o.puedePreguntar) {
    if (hayProblemas) lineas.push(`👉 «fallos ${clave}» te los enseño uno a uno. Si alguno está bien, dímelo y aprendo.`)
    lineas.push(`📄 «informe ${clave}» te mando el PDF.`)
    if (o.semanal) lineas.push(`🗓️ «mejoras ${clave}», el informe de la semana.`)
  }
  if (o.enlace) lineas.push(o.enlace)
  return lineas.join('\n')
}

/** El mismo texto para Telegram: la *negrita* de WhatsApp pasa a <b>. */
export function aTelegram(texto: string): string {
  return texto
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\*([^*\n]+)\*/g, '<b>$1</b>')
}
