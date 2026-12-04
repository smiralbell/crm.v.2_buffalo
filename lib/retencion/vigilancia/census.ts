import { connectionForRow } from '@/lib/retencion/mcp/api'
import { callMcpTool, inspectMcp, type McpConnection } from '@/lib/retencion/mcp/client'
import { listMcpServers } from '@/lib/retencion/mcp/store'
import { extractJson } from '@/lib/retencion/qa/brain-format'
import { qaChat, type ChatUsage } from '@/lib/retencion/qa/llm'
import { fillArgs, inPeriod, itemsFromPage, keepNewest, unverifiableReason } from './census-parse'
import type { CensusItem, SourceMap, VigMapping } from './types'

/**
 * El recuento: saber CUÁNTAS conversaciones y llamadas tuvo el cliente en un día, sin
 * dejar que la IA elija. La IA solo ayuda una vez a entender las herramientas del MCP
 * (cuál lista, con qué argumentos, dónde va el id y la fecha); después lo hace el sistema,
 * página a página, siempre igual.
 */

export type Conn = { nombre: string; conn: McpConnection }

export async function projectConnections(proyectoId: string): Promise<Conn[]> {
  const servers = (await listMcpServers(proyectoId)).filter((s) => s.estado === 'conectado')
  return servers.map((s) => ({ nombre: s.nombre, conn: connectionForRow(s) }))
}

const MAX_PAGES = 60
/** Tope de seguridad de lo que se apunta del listado (luego se quedan las `max` más recientes) */
const HARD_CAP = 5000

const MAP_PROMPT = `Eres un ingeniero que conecta el sistema de vigilancia de Buffalo con el MCP de un cliente.
Tienes la lista de herramientas (solo lectura) de sus servidores MCP. Hay que poder listar TODAS las conversaciones (chat, WhatsApp, web…) y TODAS las llamadas de un día concreto, y leer cada una entera.

Para cada tipo (conversaciones y llamadas) que el MCP permita listar, indica:
- servidor y list_tool: la herramienta que lista.
- list_args: sus argumentos. Usa estos marcadores donde toquen: {desde} {hasta} (ISO con hora), {desde_fecha} {hasta_fecha} (AAAA-MM-DD), {desde_dma} {hasta_dma} (DD-MM-AAAA: úsalos si la herramienta pide las fechas así), {pagina} (1, 2, 3…), {offset} (0, 50…), {limite} (tamaño de página). No inventes argumentos que no existan.
- items_path: ruta al array en la respuesta (p. ej. "data.items"), "" si la respuesta es el array, o null si no lo sabes.
- id_field: campo con el identificador de cada elemento. date_field: campo con su fecha/hora (o null).
- date_filter: true si la herramienta filtra por fecha con los argumentos que has puesto.
- page_mode: "page", "offset" o "none". page_size: cuántos devuelve por página (el límite que pones o el que tiene por defecto).
- detail_tool y detail_id_arg: la herramienta que devuelve UNA conversación/llamada entera y el nombre del argumento del id (o null si la lista ya trae todo).

Si no hay forma de listar por fecha de ACTIVIDAD, no te quedes sin nada: propón la mejor aproximación que exista. Por ejemplo, listar los contactos o leads por fecha de alta (o los más recientes) con su teléfono como id_field, y leer cada uno con la herramienta de detalle que acepte ese teléfono (detail_tool y detail_id_arg). En ese caso pon "aproximado": true y en "nota" qué se queda fuera (p. ej. conversaciones de leads antiguos con actividad ese día). Además, en "problema" di qué habría que añadir al MCP para hacerlo exacto.
Responde SOLO con JSON:
{"sources":[{"fuente":"conversaciones","servidor":"","list_tool":"","list_args":{},"items_path":null,"id_field":"id","date_field":null,"date_filter":false,"page_mode":"none","page_size":50,"detail_tool":null,"detail_id_arg":null,"aproximado":false,"nota":null}],"problema":null}`

function normalizeSource(v: unknown, servers: string[]): SourceMap | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  const list_tool = String(o.list_tool || '').trim()
  if (!list_tool) return null
  const servidor = servers.includes(String(o.servidor)) ? String(o.servidor) : servers[0]
  const pm = String(o.page_mode || 'none')
  const ps = Number(o.page_size)
  return {
    fuente: String(o.fuente || 'conversaciones').trim().toLowerCase() || 'conversaciones',
    servidor,
    list_tool,
    list_args: o.list_args && typeof o.list_args === 'object' && !Array.isArray(o.list_args) ? (o.list_args as Record<string, unknown>) : {},
    items_path: o.items_path === null || o.items_path === undefined ? null : String(o.items_path),
    id_field: String(o.id_field || 'id'),
    date_field: o.date_field ? String(o.date_field) : null,
    date_filter: Boolean(o.date_filter),
    page_mode: pm === 'page' || pm === 'offset' ? pm : 'none',
    page_size: Number.isFinite(ps) && ps > 0 ? Math.min(ps, 500) : 50,
    detail_tool: o.detail_tool ? String(o.detail_tool) : null,
    detail_id_arg: o.detail_id_arg ? String(o.detail_id_arg) : null,
    aproximado: Boolean(o.aproximado),
    nota: o.nota ? String(o.nota).slice(0, 500) : null,
  }
}

function toolCatalog(list: { servidor: string; tools: { name: string; description?: string; inputSchema?: unknown }[] }[]): string {
  return list
    .map(
      (s) =>
        `Servidor «${s.servidor}»:\n` +
        s.tools
          .map((t) => `- ${t.name}: ${(t.description || '').slice(0, 300)} · argumentos: ${JSON.stringify((t.inputSchema as { properties?: unknown })?.properties ?? {})}`)
          .join('\n')
    )
    .join('\n\n')
}

/** Una página de prueba de ayer, para comprobar que el mapa funciona de verdad. */
async function sample(conns: Conn[], src: SourceMap): Promise<{ ok: boolean; text: string; found: number; parsed: boolean }> {
  const c = conns.find((x) => x.nombre === src.servidor) || conns[0]
  const hasta = new Date()
  const desde = new Date(hasta.getTime() - 7 * 86400000)
  const r = await callMcpTool(c.conn, src.list_tool, fillArgs(src.list_args, { desde, hasta, pagina: 1, offset: 0, limite: src.page_size }))
  if (!r.ok) return { ok: false, text: r.error, found: 0, parsed: false }
  const { items, parsed } = itemsFromPage(r.resultado, src)
  return { ok: true, text: r.resultado, found: items.length, parsed }
}

/**
 * Detecta cómo listar las conversaciones y llamadas del MCP del proyecto y lo comprueba
 * con una llamada real. Si la primera propuesta no lee bien la respuesta, se corrige una vez
 * enseñándole a la IA lo que devolvió.
 */
export async function detectMapping(proyectoId: string, meter: (u: ChatUsage) => void): Promise<VigMapping> {
  const conns = await projectConnections(proyectoId)
  if (!conns.length) return { sources: [], problema: 'El proyecto no tiene ningún MCP conectado.', checked_at: new Date().toISOString() }

  const catalog: { servidor: string; tools: { name: string; description?: string; inputSchema?: unknown }[] }[] = []
  for (const c of conns) {
    const info = await inspectMcp(c.conn).catch(() => null)
    if (info && 'tools' in info) catalog.push({ servidor: c.nombre, tools: info.tools })
  }
  const servers = conns.map((c) => c.nombre)
  const ask = async (extra: string) => {
    const r = await qaChat(
      [
        { role: 'system', content: MAP_PROMPT },
        { role: 'user', content: `${toolCatalog(catalog)}${extra}` },
      ],
      { json: true, maxTokens: 4000 }
    )
    meter(r.usage)
    const j = extractJson(r.text) as { sources?: unknown[]; problema?: unknown } | null
    return {
      sources: (j?.sources || []).map((s) => normalizeSource(s, servers)).filter((s): s is SourceMap => Boolean(s)),
      problema: j?.problema ? String(j.problema) : null,
    }
  }

  let first = await ask('')
  const checked: SourceMap[] = []
  const problems: string[] = first.problema ? [first.problema] : []
  for (const src of first.sources) {
    let s = src
    let test = await sample(conns, s).catch((e) => ({ ok: false, text: e instanceof Error ? e.message : String(e), found: 0, parsed: false }))
    if (test.ok && !test.parsed) {
      // Segunda vuelta: con lo que devolvió de verdad
      const fixed = await ask(
        `\n\nLa herramienta «${s.list_tool}» con ${JSON.stringify(s.list_args)} devolvió esto (recortado). Corrige SOLO la fuente «${s.fuente}» para leerlo bien:\n${test.text.slice(0, 4000)}`
      )
      const again = fixed.sources.find((x) => x.list_tool === s.list_tool) || fixed.sources[0]
      if (again) {
        s = again
        test = await sample(conns, s).catch((e) => ({ ok: false, text: e instanceof Error ? e.message : String(e), found: 0, parsed: false }))
      }
    }
    if (!test.ok) {
      problems.push(`«${s.list_tool}» da error: ${test.text.slice(0, 200)}`)
      continue
    }
    if (!test.parsed) {
      problems.push(`No se entiende la respuesta de «${s.list_tool}» (no trae una lista con id).`)
      continue
    }
    checked.push(s)
  }
  first = { sources: checked, problema: null }
  for (const s of checked) {
    const why = unverifiableReason(s)
    if (why) problems.push(why)
  }
  if (!checked.length && !problems.length) problems.push('El MCP no tiene herramientas para listar conversaciones o llamadas.')
  return { sources: checked, problema: problems.length ? problems.join(' ') : null, checked_at: new Date().toISOString() }
}

export type CensusResult = {
  items: CensusItem[]
  verificable: boolean
  /** Alguna fuente es una aproximación (no lista por actividad): puede faltar alguna conversación */
  aproximado?: boolean
  motivo: string | null
  truncado: boolean
  por_fuente: Record<string, number>
  /** Cuántas había en el periodo antes de quedarse con las `max` más recientes */
  encontradas: number
  recortado: boolean
}

/**
 * Cuenta todas las conversaciones y llamadas del periodo, página a página, sin IA, y se
 * queda con las `max` más recientes (si hay más, lo apunta en `recortado`).
 */
export async function runCensus(
  conns: Conn[],
  mapping: VigMapping,
  desde: Date,
  hasta: Date,
  max: number,
  check: () => void,
  /** Avance página a página: cuántas lleva encontradas y qué está leyendo */
  onPage?: (encontradas: number, detalle: string) => Promise<void>
): Promise<CensusResult> {
  const out: CensusResult = { items: [], verificable: true, motivo: null, truncado: false, por_fuente: {}, encontradas: 0, recortado: false }
  const motivos: string[] = []
  if (!mapping.sources.length) {
    return { ...out, verificable: false, motivo: mapping.problema || 'No se sabe cómo listar las conversaciones de este MCP.' }
  }
  for (const src of mapping.sources) {
    if (src.aproximado) {
      out.aproximado = true
      motivos.push(`${src.fuente}: recuento aproximado con «${src.list_tool}»${src.nota ? ` (${src.nota})` : ''}.`)
    }
    const why = unverifiableReason(src)
    if (why) {
      out.verificable = false
      motivos.push(why)
      continue
    }
    const c = conns.find((x) => x.nombre === src.servidor) || conns[0]
    if (!c) {
      out.verificable = false
      motivos.push(`El servidor «${src.servidor}» ya no está conectado.`)
      continue
    }
    const seen = new Set<string>()
    for (let page = 0; page < MAX_PAGES; page++) {
      check()
      const args = fillArgs(src.list_args, { desde, hasta, pagina: page + 1, offset: page * src.page_size, limite: src.page_size })
      const r = await callMcpTool(c.conn, src.list_tool, args).catch((e) => ({ ok: false as const, error: e instanceof Error ? e.message : String(e) }))
      if (!r.ok || r.esError) {
        out.verificable = false
        motivos.push(`«${src.list_tool}» dio error al listar: ${(r.ok ? r.resultado : r.error).slice(0, 200)}`)
        break
      }
      const { items, parsed } = itemsFromPage(r.resultado, src)
      await onPage?.(out.items.length + items.length, `${src.fuente} · página ${page + 1}`)
      if (!parsed) {
        out.verificable = false
        motivos.push(
          r.resultado.length >= 59_000
            ? `Cada página de «${src.list_tool}» ocupa más de lo que se puede leer de una vez: hay que pedir páginas más pequeñas (vuelve a detectar el MCP).`
            : `La respuesta de «${src.list_tool}» ha cambiado y ya no se entiende: hay que volver a detectar el MCP.`
        )
        break
      }
      let fresh = 0
      let older = 0
      for (const it of items) {
        if (seen.has(it.id)) continue
        seen.add(it.id)
        fresh++
        if (it.at && new Date(it.at).getTime() < desde.getTime()) older++
        if (!inPeriod(it, desde, hasta, src.date_filter)) continue
        if (out.items.length >= HARD_CAP) {
          out.truncado = true
          break
        }
        out.items.push(it)
      }
      if (out.truncado) break
      // Fin: sin paginación, página vacía, sin nada nuevo, o (sin filtro de fecha) ya todo es anterior al día
      if (src.page_mode === 'none' || !items.length || !fresh) {
        if (src.page_mode === 'none' && items.length >= src.page_size && !src.date_filter) {
          // La lista puede venir cortada y no hay forma de pedir más
          out.truncado = true
          motivos.push(`«${src.list_tool}» devuelve como mucho ${src.page_size} y no tiene páginas: puede haber más.`)
        }
        break
      }
      if (!src.date_filter && older === items.length) break
      if (items.length < src.page_size) break
      if (page === MAX_PAGES - 1) {
        out.truncado = true
        motivos.push(`«${src.list_tool}» tiene más de ${MAX_PAGES} páginas.`)
      }
    }
  }
  out.motivo = motivos.length ? motivos.join(' ') : null
  const kept = keepNewest(out.items, max)
  out.items = kept.items
  out.encontradas = kept.encontradas
  out.recortado = kept.recortado
  for (const it of out.items) out.por_fuente[it.fuente] = (out.por_fuente[it.fuente] || 0) + 1
  return out
}

/** El contenido entero de una conversación o llamada (o lo que traía la lista si no hay detalle). */
export async function readConversation(conns: Conn[], mapping: VigMapping, item: CensusItem): Promise<{ ok: boolean; text: string }> {
  const src = mapping.sources.find((s) => s.fuente === item.fuente)
  if (!src?.detail_tool || !src.detail_id_arg) return { ok: true, text: JSON.stringify(item.raw) }
  const c = conns.find((x) => x.nombre === src.servidor) || conns[0]
  const idNum = Number(item.id)
  const r = await callMcpTool(c.conn, src.detail_tool, { [src.detail_id_arg]: Number.isFinite(idNum) && String(idNum) === item.id ? idNum : item.id }).catch(
    (e) => ({ ok: false as const, error: e instanceof Error ? e.message : String(e) })
  )
  if (!r.ok) return { ok: false, text: r.error }
  return r.esError ? { ok: false, text: r.resultado.slice(0, 300) } : { ok: true, text: r.resultado }
}
