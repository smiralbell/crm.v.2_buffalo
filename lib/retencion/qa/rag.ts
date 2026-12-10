import { connectionForRow } from '@/lib/retencion/mcp/api'
import { callMcpTool, inspectMcp, type McpConnection } from '@/lib/retencion/mcp/client'
import { listMcpServers } from '@/lib/retencion/mcp/store'

/**
 * La base de conocimiento (RAG) del cliente: miles de datos del negocio que no caben en un prompt y que su
 * agente consulta cuando le preguntan. Si su MCP deja preguntarle, el examen del cerebro y la Vigilancia la
 * usan igual que el agente. Solo lectura.
 */

export type UsoRag = { herramienta: string; consultas: number; contestadas: number }

export type Rag = {
  herramienta: string
  /** Pregunta a la base de conocimiento; null si no contesta o se ha llegado al tope */
  preguntar(pregunta: string): Promise<string | null>
  uso(): UsoRag
}

type Herramienta = { name: string; description?: string; inputSchema?: unknown }

const TEMA = /(^|_)(rag|knowledge|conocimiento|kb)(_|$)/
const VERBO = /(consultar|consulta|buscar|busqueda|search|query|preguntar|pregunta|ask|retrieve)/
const ARGUMENTOS = ['pregunta', 'query', 'question', 'consulta', 'q', 'texto', 'busqueda', 'search']
/** Lo que se lee de cada respuesta. */
const MAX_RESPUESTA = 4_000

/**
 * La herramienta que contesta preguntas sobre la base de conocimiento («consultar_rag», «search_knowledge_base»…):
 * habla del RAG en el nombre, pide una pregunta y nada más obligatorio. Las que solo listan documentos no valen.
 */
export function herramientaRag(tools: Herramienta[]): { tool: string; arg: string } | null {
  const candidatas: { tool: string; arg: string; puntos: number }[] = []
  for (const t of tools) {
    const nombre = t.name
      .replace(/([a-z])([A-Z])/g, '$1_$2')
      .toLowerCase()
      .replace(/-/g, '_')
    if (!TEMA.test(nombre)) continue
    const esquema = (t.inputSchema || {}) as { properties?: Record<string, { type?: unknown }>; required?: unknown }
    const arg = ARGUMENTOS.find((a) => esquema.properties?.[a] && (esquema.properties[a].type ?? 'string') === 'string')
    if (!arg) continue
    const obligatorios = Array.isArray(esquema.required) ? (esquema.required as string[]) : []
    if (obligatorios.some((r) => r !== arg)) continue
    candidatas.push({ tool: t.name, arg, puntos: VERBO.test(nombre) ? 2 : 1 })
  }
  const mejor = candidatas.sort((a, b) => b.puntos - a.puntos)[0]
  return mejor ? { tool: mejor.tool, arg: mejor.arg } : null
}

export function crearRag(conn: McpConnection, h: { tool: string; arg: string }, max = 200): Rag {
  const vistas = new Map<string, Promise<string | null>>()
  let consultas = 0
  let contestadas = 0
  return {
    herramienta: h.tool,
    preguntar(pregunta) {
      const clave = pregunta.trim().toLowerCase()
      if (!clave) return Promise.resolve(null)
      const ya = vistas.get(clave)
      if (ya) return ya
      if (consultas >= max) return Promise.resolve(null)
      consultas++
      const p = callMcpTool(conn, h.tool, { [h.arg]: pregunta.trim().slice(0, 500) }, { reuse: true })
        .then((r) => {
          if (!r.ok || r.esError || !r.resultado.trim()) return null
          contestadas++
          return r.resultado.trim().slice(0, MAX_RESPUESTA)
        })
        .catch(() => null)
      vistas.set(clave, p)
      return p
    },
    uso: () => ({ herramienta: h.tool, consultas, contestadas }),
  }
}

/** La base de conocimiento del proyecto, si alguno de sus MCP la deja consultar. */
export async function ragDeProyecto(proyectoId: string): Promise<Rag | null> {
  const servers = (await listMcpServers(proyectoId)).filter((s) => s.estado === 'conectado')
  for (const s of servers) {
    try {
      const conn = connectionForRow(s)
      const info = await inspectMcp(conn)
      if (!info.check.ok) continue
      const h = herramientaRag(info.tools)
      if (h) return crearRag(conn, h)
    } catch {
      // Un MCP caído no impide mirar los demás
    }
  }
  return null
}
