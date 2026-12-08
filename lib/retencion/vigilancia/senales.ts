import { callMcpTool, inspectMcp } from '@/lib/retencion/mcp/client'
import type { Conn } from './census'
import { dma, findItems, hasNextPage, parseDate, parseLoose, phoneOf } from './census-parse'

/**
 * Señales de fricción que el propio sistema del cliente apunta en su registro (en PREICO: mensajes
 * repetidos, respuestas de emergencia…). Se piden una vez por revisión, sin IA, y se reparten por teléfono.
 * Solo si su MCP tiene «buscar_eventos»; si no, o si falla, no hay señales y la revisión sigue igual.
 */

export type SenalesLog = Map<string, Record<string, number>>

const MAX_PAGINAS = 20
const TOOL = 'buscar_eventos'

export async function readSenalesLog(conns: Conn[], desde: Date, hasta: Date): Promise<SenalesLog> {
  const out: SenalesLog = new Map()
  // El registro admite como mucho 31 días de una vez
  const inicio = new Date(Math.max(desde.getTime(), hasta.getTime() - 30 * 86400000))
  for (const c of conns) {
    const tools = (await inspectMcp(c.conn).catch(() => null))?.tools || []
    const tool = tools.find((t) => t.name === TOOL)
    const props = (tool?.inputSchema as { properties?: Record<string, unknown> } | undefined)?.properties
    if (!props?.evento) continue
    for (let pagina = 1; pagina <= MAX_PAGINAS; pagina++) {
      const args = { evento: 'friction', desde: dma(inicio), hasta: dma(new Date(hasta.getTime() - 1)), por_pagina: 200, pagina }
      const r = await callMcpTool(c.conn, TOOL, args, { reuse: true }).catch(() => null)
      if (!r || !r.ok || r.esError) break
      for (const e of findItems(parseLoose(r.resultado), 'datos.eventos') || []) {
        if (!e || typeof e !== 'object') continue
        const ev = e as Record<string, unknown>
        const tel = phoneOf(String(ev.telefono ?? ''))
        const fecha = parseDate(ev.fecha)
        const motivo = typeof ev.motivo === 'string' ? ev.motivo.slice(0, 60) : ''
        if (!tel || !motivo || (fecha && (fecha < desde || fecha > hasta))) continue
        const m = out.get(tel) || {}
        m[motivo] = (m[motivo] || 0) + 1
        out.set(tel, m)
      }
      if (!hasNextPage(r.resultado)) break
    }
  }
  return out
}
