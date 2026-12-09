import type { ConvReview, VigRun } from './types'

/**
 * «Qué hacer» cuando algo va mal: opciones de mejora sacadas de lo que ya se sabe de la revisión (sin IA, sin gastar tokens).
 * Sirve para el parte de WhatsApp y para la hoja del estado del día.
 */

const n = (x: number, uno: string, varios: string) => `${x} ${x === 1 ? uno : varios}`

type Entrada = Pick<VigRun, 'status' | 'estado' | 'coverage' | 'metrics' | 'error'>

export function opcionesDeMejora(run: Entrada, convs: ConvReview[], max = 4): string[] {
  const out: string[] = []
  const c = run.coverage
  const m = run.metrics

  if (run.status === 'error') {
    out.push(`La revisión falló (${(run.error || 'sin detalle').slice(0, 140)}). Repítela con «Revisar ayer»; si vuelve a fallar, mira que el MCP del cliente esté conectado.`)
    return out.slice(0, max)
  }
  if (run.status !== 'ok' || !c || !m) return out

  if (!c.verificable) {
    out.push(`No se pudieron contar las conversaciones${c.motivo ? ` (${c.motivo.slice(0, 140)})` : ''}. Reconecta el MCP en Retención → MCP o pulsa «Volver a detectar» en el nodo Recuento.`)
  }
  const grave = convs.filter((x) => x.veredicto === 'incumple')
  if (grave.length) {
    // La norma que más se incumple: o el flujo del cliente falla ahí, o la norma está mal escrita
    const porNorma = new Map<string, number>()
    for (const cv of grave) for (const code of cv.normas) porNorma.set(code, (porNorma.get(code) || 0) + 1)
    const top = Array.from(porNorma.entries()).sort((a, b) => b[1] - a[1])[0]
    if (top) {
      const regla = grave.flatMap((x) => x.hallazgos || []).find((h) => h.codigo === top[0])?.regla
      out.push(
        `${top[0]} es la que más falla (${n(top[1], 'contacto', 'contactos')})${regla ? `: «${regla.slice(0, 110)}»` : ''}. O hay que corregir el flujo del cliente ahí, o la norma está mal escrita: mira su estadística en Normas.`
      )
    }
    const mejoras = Array.from(new Set(grave.map((x) => (x.mejora || '').trim()).filter(Boolean))).slice(0, 2)
    for (const mj of mejoras) out.push(`Mejora propuesta: ${mj.slice(0, 200)}`)
  }
  if (m.dudosas > 0) out.push(`${n(m.dudosas, 'dudosa', 'dudosas')}: míralas («dudosas» al agente) y decide si es un fallo real o si hay que afinar la norma.`)
  if (c.sin_leer > 0) out.push(`${n(c.sin_leer, 'contacto', 'contactos')} sin poder leer${c.error_ejemplo ? ` (${c.error_ejemplo.slice(0, 100)})` : ''}. «Revisar ayer» los vuelve a intentar.`)
  if (m.incidencias_nuevas > 0) out.push(`${n(m.incidencias_nuevas, 'incidencia nueva', 'incidencias nuevas')} sin resolver: ábrelas en Retención → Incidencias.`)
  if (m.tickets_urgentes > 0) out.push(`${n(m.tickets_urgentes, 'ticket urgente abierto', 'tickets urgentes abiertos')}: respóndelos en Retención → Tickets.`)
  if (c.aproximado) out.push('El recuento es aproximado: el MCP no lista por actividad y puede faltar alguna conversación. Pide añadir un listado por fecha al MCP.')
  if (c.truncado || c.recortado) out.push('Había más conversaciones de las que se leen cada día: sube el tope en el nodo Disparador si quieres leerlas todas.')
  return out.slice(0, max)
}
