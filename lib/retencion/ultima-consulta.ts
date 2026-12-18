import { callMcpTool, inspectMcp } from './mcp/client'
import type { McpToolInfo } from './mcp/readonly'
import { listMcpServers } from './mcp/store'
import type { UltimaViva } from './resumen'
import { projectConnections, runCensus, type Conn } from './vigilancia/census'
import { dateOfElement, findItems, parseLoose } from './vigilancia/census-parse'
import { getVigConfig } from './vigilancia/store'
import type { SourceMap } from './vigilancia/types'

/**
 * Cuándo habló la última persona con el sistema de un cliente, preguntado ahora mismo a su MCP y sin IA.
 * Primero, con lo que Vigilancia ya aprendió a listar; si no sirve, con cualquier herramienta que liste
 * llamadas o conversaciones sin pedir argumentos. Solo sale la fecha, nunca de quién es.
 */

const DIA = 86_400_000
const GUARDADO_MS = 5 * 60_000
const ESPERA_MS = 25_000

type Fecha = { at: Date; solo_dia: boolean }

/** Muchos MCP guardan solo el día: las 00:00 en punto no son una hora de verdad. */
const conFecha = (d: Date): Fecha => ({ at: d, solo_dia: d.getTime() % DIA === 0 })
const masReciente = (l: (Fecha | null)[]): Fecha | null => l.reduce((a, b) => (!a || (b && b.at > a.at) ? b : a), null)

/** Con una fuente que ya conoce Vigilancia. Se mira primero el último día para no leer de más. */
async function deFuente(conns: Conn[], src: SourceMap): Promise<{ fecha: Fecha | null; vacio: boolean }> {
  const ahora = Date.now()
  for (const dias of src.por_dia ? [14] : [1, 7, 30]) {
    // Margen de dos horas: hay MCP que dan la hora de Madrid sin decirlo y parecería futura
    const hasta = new Date(src.por_dia ? ahora : ahora + 2 * 3_600_000)
    const r = await runCensus(conns, { sources: [src], problema: null, checked_at: null }, new Date(ahora - dias * DIA), hasta, 1, () => undefined)
    const it = r.items[0]
    if (it) {
      if (src.por_dia) return { fecha: it.at ? { at: new Date(`${it.at.slice(0, 10)}T00:00:00Z`), solo_dia: true } : null, vacio: false }
      const d = it.at ? new Date(it.at) : it.raw && typeof it.raw === 'object' ? dateOfElement(it.raw as Record<string, unknown>) : null
      return { fecha: d && conFecha(new Date(Math.min(d.getTime(), ahora))), vacio: false }
    }
    if (!r.verificable) return { fecha: null, vacio: false }
  }
  return { fecha: null, vacio: true }
}

const LISTA = /list|recient|ultim|last|latest/i
const CHARLA = /llamad|call|conversa|chat|mensaj|message/i

/** Herramientas que listan llamadas o conversaciones y se pueden usar sin argumentos. */
export function herramientasDeCharla(tools: McpToolInfo[]): string[] {
  return tools
    .filter((t) => LISTA.test(t.name) && CHARLA.test(t.name) && !(t.inputSchema as { required?: string[] } | undefined)?.required?.length)
    .map((t) => t.name)
    .slice(0, 4)
}

async function aTientas(c: Conn): Promise<Fecha | null> {
  const { tools } = await inspectMcp(c.conn)
  const ahora = Date.now()
  const fechas = await Promise.all(
    herramientasDeCharla(tools).map(async (tool) => {
      const r = await callMcpTool(c.conn, tool, {}, { reuse: true }).catch(() => null)
      if (!r || !r.ok || r.esError) return null
      const lista = findItems(parseLoose(r.resultado), null) || []
      return masReciente(
        lista.map((x) => {
          const d = x && typeof x === 'object' ? dateOfElement(x as Record<string, unknown>) : null
          // Algo con fecha de mañana es una cita, no una consulta
          return d && d.getTime() <= ahora + 2 * 3_600_000 ? conFecha(new Date(Math.min(d.getTime(), ahora))) : null
        })
      )
    })
  )
  return masReciente(fechas)
}

async function preguntar(proyectoId: string): Promise<UltimaViva> {
  const nada = (motivo: string): UltimaViva => ({ at: null, solo_dia: false, motivo })
  const servidores = await listMcpServers(proyectoId)
  if (!servidores.length) return nada('sin MCP')
  const conns = await projectConnections(proyectoId)
  if (!conns.length) return nada(servidores.some((s) => s.estado === 'pendiente') ? 'falta iniciar sesión en el MCP' : 'el MCP no responde')

  const mapa = (await getVigConfig(proyectoId).catch(() => null))?.mapping
  // Un listado aproximado da la fecha de alta, no la de la última charla
  const fuentes = (mapa?.sources || []).filter((s) => !s.aproximado)
  const sabidas = await Promise.all(fuentes.map((s) => deFuente(conns, s).catch(() => ({ fecha: null, vacio: false }))))
  let fecha = masReciente(sabidas.map((x) => x.fecha))
  let fallos = 0
  if (!fecha) {
    fecha = masReciente(
      await Promise.all(
        conns.map((c) =>
          aTientas(c).catch(() => {
            fallos++
            return null
          })
        )
      )
    )
  }
  if (fecha) return { at: fecha.at.toISOString(), solo_dia: fecha.solo_dia, motivo: null }
  if (fallos === conns.length) return nada('el MCP no responde')
  return nada(sabidas.length && sabidas.every((x) => x.vacio) ? 'ninguna en 30 días' : 'el MCP no da la fecha')
}

const guardado = new Map<string, { t: number; p: Promise<UltimaViva> }>()

/** Se guarda 5 minutos. Si el MCP tarda, se contesta `null` y la respuesta queda lista para la próxima vez. */
export async function ultimaConsulta(proyectoId: string): Promise<UltimaViva | null> {
  let g = guardado.get(proyectoId)
  if (!g || Date.now() - g.t > GUARDADO_MS) {
    const p = preguntar(proyectoId)
    g = { t: Date.now(), p }
    guardado.set(proyectoId, g)
    // Un fallo no se guarda
    p.catch(() => guardado.delete(proyectoId))
  }
  let reloj: NodeJS.Timeout | undefined
  const tarde = new Promise<null>((r) => {
    reloj = setTimeout(() => r(null), ESPERA_MS)
  })
  return Promise.race([g.p, tarde]).finally(() => clearTimeout(reloj))
}
