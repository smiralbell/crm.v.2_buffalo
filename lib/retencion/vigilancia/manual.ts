import { callMcpTool, inspectMcp } from '@/lib/retencion/mcp/client'
import type { McpToolInfo } from '@/lib/retencion/mcp/readonly'
import type { Brain } from '@/lib/retencion/qa/types'
import { anotar } from '../registro/contexto'
import type { Conn } from './census'
import { parseLoose } from './census-parse'

/**
 * El manual del asistente: lo que le han mandado hacer (su prompt) y lo que puede hacer (sus herramientas),
 * leído de su MCP en el momento de cada revisión. Sin resumir: así no se pierde nada y, si el cliente
 * cambia el prompt, el revisor se entera solo.
 */

export type Manual = { texto: string; fuentes: string[] }

const MAX_MANUAL = 45_000
const MAX_PARTE = 30_000
/** Si el cliente tiene muchos agentes, cuántos se leen como mucho */
const MAX_AGENTES = 4

const PROMPT = /^(ver|get|obtener|leer|show)_?(system_?)?(prompt|prompts|instrucciones)$/i
const HERRAMIENTAS = /^(ver|get|obtener|listar|list)_?(herramientas|tools)$/i
/** Los ayudantes que trabajan por detrás y no hablan con nadie: se leen los últimos */
const AYUDANTES = /post|analy|extract|rewrite|image|context|conflict|classif/i
/** Los agentes que hablan con la gente, por este orden */
const AGENTES = [/principal|main/i, /orquestador|orchestrator/i, /chat|web/i, /voz|voice|llamada|call/i, /primer|welcome|first/i, /seguimiento|follow/i, /contencion|recepcion/i]

export type Llamada = { tool: string; args: Record<string, unknown>; titulo: string }

type Esquema = { properties?: Record<string, { enum?: unknown }>; required?: unknown }

/** Con qué argumentos se llama a una herramienta para leerlo todo; [] si pide algo que no se sabe. */
function argumentosDe(t: McpToolInfo): { args: Record<string, unknown>; de: string }[] {
  const esquema = (t.inputSchema || {}) as Esquema
  const obligatorios = Array.isArray(esquema.required) ? (esquema.required as string[]) : []
  if (!obligatorios.length) return [{ args: {}, de: '' }]
  if (obligatorios.length > 1) return []
  const [nombre] = obligatorios
  const opciones = esquema.properties?.[nombre]?.enum
  if (!Array.isArray(opciones)) return []
  const textos = opciones.filter((o): o is string => typeof o === 'string')
  const orden = (o: string) => {
    if (AYUDANTES.test(o)) return AGENTES.length + 1
    const i = AGENTES.findIndex((re) => re.test(o))
    return i < 0 ? AGENTES.length : i
  }
  return textos
    .slice()
    .sort((a, b) => orden(a) - orden(b))
    .slice(0, MAX_AGENTES)
    .map((o) => ({ args: { [nombre]: o }, de: o }))
}

/** Qué hay que pedirle a un MCP para tener el manual: primero los prompts, luego las herramientas. */
export function llamadasDeManual(tools: McpToolInfo[]): Llamada[] {
  const de = (re: RegExp, titulo: string) =>
    tools
      .filter((t) => re.test(t.name))
      .flatMap((t) => argumentosDe(t).map((a) => ({ tool: t.name, args: a.args, titulo: a.de ? `${titulo} del agente «${a.de}»` : titulo })))
  return [...de(PROMPT, 'Instrucciones'), ...de(HERRAMIENTAS, 'Herramientas')]
}

/** Claves de la respuesta que no son parte del manual */
const SOBRAN = /^(aviso|comando|generado|generado_utc|\$schema|metadata|descripciones_largas|categorias_rag|caracteres|tokens|modelo|model)$/i

/** La respuesta de la herramienta como texto corrido, para poder copiar frases literales de él. */
export function aTexto(v: unknown): string {
  if (typeof v === 'string') return v.trim()
  if (Array.isArray(v)) return v.map(aTexto).filter(Boolean).join('\n\n')
  if (!v || typeof v !== 'object') return ''
  return Object.entries(v as Record<string, unknown>)
    .filter(([k]) => !SOBRAN.test(k) && k !== 'parameters' && k !== 'inputSchema')
    .map(([k, x]) => {
      const t = aTexto(x)
      if (!t) return ''
      return /^(datos|data|prompt|description|descripcion|texto|herramientas|tools)$/i.test(k) ? t : `${k}: ${t}`
    })
    .filter(Boolean)
    .join('\n')
}

export async function manualDeProyecto(conns: Conn[]): Promise<Manual | null> {
  const partes: string[] = []
  const fuentes: string[] = []
  let total = 0
  for (const c of conns) {
    const tools = (await inspectMcp(c.conn).catch(() => null))?.tools || []
    for (const l of llamadasDeManual(tools)) {
      if (total >= MAX_MANUAL) break
      const r = await callMcpTool(c.conn, l.tool, l.args, { reuse: true }).catch(() => null)
      if (!r || !r.ok || r.esError) {
        anotar(`Manual del asistente: ${c.nombre} no ha respondido a ${l.tool}`, 'aviso')
        continue
      }
      const crudo = parseLoose(r.resultado)
      const texto = (typeof crudo === 'string' ? crudo : aTexto(crudo)).slice(0, Math.min(MAX_PARTE, MAX_MANUAL - total))
      if (texto.length < 80) continue
      total += texto.length
      partes.push(`### ${l.titulo} (${c.nombre})\n${texto}`)
      fuentes.push(`${l.tool}${Object.values(l.args).length ? ` (${Object.values(l.args).join(', ')})` : ''}`)
    }
  }
  if (!partes.length) {
    anotar('Manual del asistente: su MCP no deja leer el prompt. Se revisa solo con las normas y el cerebro', 'aviso')
    return null
  }
  anotar(`Manual del asistente leído: ${fuentes.join(', ')} · ${total} caracteres`, 'ok')
  return { texto: partes.join('\n\n'), fuentes }
}

/** Lo que el cerebro sabe que tiene que pasar por detrás: con esto se sabe qué comprobar en cada caso. */
export function queDebePasar(brain: Brain | null, max = 10_000): string {
  if (!brain) return ''
  const sec = (titulo: string, lineas: string[]) => (lineas.length ? `${titulo}:\n${lineas.join('\n')}` : '')
  return [
    sec('Flujos', (brain.flujos || []).map((f) => `- ${f.nombre}: ${f.pasos.join(' → ')}. ${(f.detalle || '').slice(0, 300)}`)),
    sec(
      'Herramientas que hacen algo de verdad',
      (brain.herramientas || []).filter((h) => h.efecto_real).map((h) => `- ${h.nombre}: ${h.que_hace}${h.destino ? ` → ${h.destino}` : ''}. ${(h.detalle || '').slice(0, 300)}`)
    ),
    sec('Modos', (brain.modos || []).map((m) => `- ${m.nombre}: ${m.efecto}`)),
  ]
    .filter(Boolean)
    .join('\n\n')
    .slice(0, max)
}
