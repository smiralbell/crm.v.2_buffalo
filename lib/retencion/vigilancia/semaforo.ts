import type { Coverage, DayMetrics, Estado } from './types'

/**
 * El semáforo del día, con reglas fijas (la IA no decide el color):
 *  🔴 «Hacer hoy»: el sistema no hizo algo, alguien espera, una promesa sin cumplir, ha dejado de llegar
 *     gente, un incumplimiento grave, una incidencia nueva o un ticket urgente.
 *  ⚪ no se pueden contar las conversaciones del día (el verde no se puede dar).
 *  🟠 «Mejorar cuando podáis»: incumplimientos medios o leves, dudas, frases poco humanas, fallos que se
 *     repiten, o no se ha leído el 100 %.
 *  🟢 se han leído TODAS y no hay nada.
 */
export function semaforo(input: {
  coverage: Coverage
  metrics: DayMetrics
  incumpleAlta: number
}): { estado: Estado; razones: string[] } {
  const { coverage: c, metrics: m } = input
  const rojo: string[] = []
  const hoy = (tipo: string) => (m.hacer || []).filter((t) => t.nivel === 'hoy' && t.tipo === tipo).length
  const sistema = hoy('sistema')
  const persona = hoy('persona')
  const promesa = hoy('promesa')
  if (hoy('silencio')) rojo.push('han dejado de llegar conversaciones')
  if (sistema) rojo.push(`${sistema} ${sistema === 1 ? 'cosa que el sistema no hizo' : 'cosas que el sistema no hizo'}`)
  if (persona) rojo.push(`${persona} ${persona === 1 ? 'persona esperando' : 'personas esperando'} a alguien del equipo`)
  if (promesa) rojo.push(`${promesa} ${promesa === 1 ? 'promesa sin cumplir' : 'promesas sin cumplir'}`)
  if (input.incumpleAlta > 0) rojo.push(`${input.incumpleAlta} incumplimiento${input.incumpleAlta === 1 ? '' : 's'} grave${input.incumpleAlta === 1 ? '' : 's'}`)
  if (m.incidencias_nuevas > 0) rojo.push(`${m.incidencias_nuevas} incidencia${m.incidencias_nuevas === 1 ? '' : 's'} nueva${m.incidencias_nuevas === 1 ? '' : 's'} sin resolver`)
  if (m.tickets_urgentes > 0) rojo.push(`${m.tickets_urgentes} ticket${m.tickets_urgentes === 1 ? '' : 's'} urgente${m.tickets_urgentes === 1 ? '' : 's'} abierto${m.tickets_urgentes === 1 ? '' : 's'}`)
  if (rojo.length) return { estado: 'rojo', razones: rojo }

  if (!c.verificable) return { estado: 'gris', razones: [c.motivo || 'No se pueden contar las conversaciones del día'] }

  const naranja: string[] = []
  const leves = m.incumplen - input.incumpleAlta
  if (leves > 0) naranja.push(`${leves} incumplimiento${leves === 1 ? '' : 's'}`)
  if (m.dudosas > 0) naranja.push(`${m.dudosas} dudosa${m.dudosas === 1 ? '' : 's'}`)
  const raras = (m.hacer || []).filter((t) => t.tipo === 'humano').length
  if (raras) naranja.push(`${raras} ${raras === 1 ? 'frase poco humana' : 'frases poco humanas'}`)
  const repes = m.repetidos?.length || 0
  if (repes) naranja.push(`${repes} ${repes === 1 ? 'fallo que se repite' : 'fallos que se repiten'}`)
  if (c.revisadas < c.total) naranja.push(`${c.total - c.revisadas} sin poder leer`)
  if (c.truncado) naranja.push('la lista llegó al tope: puede haber más')
  // Sin un listado por actividad no se puede asegurar que se han leído todas
  if (c.aproximado) naranja.push('recuento aproximado: el MCP no lista por actividad')
  if (naranja.length) return { estado: 'naranja', razones: naranja }

  return { estado: 'verde', razones: [c.total === 0 ? 'Sin conversaciones en el día' : 'Leídas todas, sin incumplimientos'] }
}

/** La línea de un cliente en el parte de WhatsApp. */
export function digestLine(name: string, estado: Estado, c: Coverage | null, m: DayMetrics | null, razones: string[]): string {
  const emoji = { verde: '🟢', naranja: '🟠', rojo: '🔴', gris: '⚪' }[estado]
  if (estado === 'gris' || !c || !m) return `${emoji} ${name}: ${razones[0] || 'sin verificar'}`
  const parts = [
    `${c.revisadas} de ${c.total} contactos revisados`,
    `${m.incumplen} incumple${m.incumplen === 1 ? '' : 'n'}`,
    `${m.dudosas} dudosa${m.dudosas === 1 ? '' : 's'}`,
    `${m.normas_comprobadas} norma${m.normas_comprobadas === 1 ? '' : 's'}`,
  ]
  if (m.incidencias_abiertas) parts.push(`${m.incidencias_abiertas} incidencia${m.incidencias_abiertas === 1 ? '' : 's'} abierta${m.incidencias_abiertas === 1 ? '' : 's'}`)
  if (c.sin_conversacion) parts.push(`${c.sin_conversacion} teléfono${c.sin_conversacion === 1 ? '' : 's'} sin conversación (aviso vacío)`)
  if (c.sin_leer && c.error_ejemplo) parts.push(`sin revisar porque: ${c.error_ejemplo.slice(0, 120)}`)
  // Las cifras ya van delante: detrás solo lo que no dicen
  const extra = razones.filter((r) => !/^\d+ (incumplimientos?|dudosas?)$/.test(r))
  const why = estado === 'verde' || !extra.length ? '' : ` → ${extra.join(', ')}`
  return `${emoji} ${name}: ${parts.join(' · ')}${why}`
}
