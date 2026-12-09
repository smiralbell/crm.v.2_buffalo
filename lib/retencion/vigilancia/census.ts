import { connectionForRow } from '@/lib/retencion/mcp/api'
import { callMcpTool, inspectMcp, type McpConnection } from '@/lib/retencion/mcp/client'
import { listMcpServers } from '@/lib/retencion/mcp/store'
import { extractJson } from '@/lib/retencion/qa/brain-format'
import { qaChat, type ChatUsage } from '@/lib/retencion/qa/llm'
import type { Brain } from '@/lib/retencion/qa/types'
import {
  activityOf,
  equipoOf,
  contactFrom,
  dateOfElement,
  daysToList,
  fichaToolOf,
  fillArgs,
  findItems,
  getPath,
  hasNextPage,
  idRegex,
  inPeriod,
  itemsFromPage,
  keepNewest,
  paginationOf,
  parseLoose,
  phoneOf,
  pruneBefore,
  unverifiableReason,
} from './census-parse'
import { MAP_VERSION, type Actividad, type CensusItem, type Contacto, type SourceMap, type VigMapping } from './types'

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
- detail_args: argumentos fijos para el detalle (p. ej. {"por_pagina": 500} para que venga entera) y detail_page_arg: el argumento de página del detalle si la conversación viene en varias páginas (o null).
- detail_follow: si el detalle trae una lista que solo resume algo (p. ej. llamadas con resumen pero sin transcripción) y otra herramienta da cada una entera, indícala: {"tool":"ver_llamada","arg":"llamada","items_path":"datos.llamadas","id_field":"id"}. Si no hace falta, null.

BUSCA BIEN UN LISTADO POR ACTIVIDAD antes de rendirte. No hace falta que se llame «listar_conversaciones»: vale cualquier herramienta que, para un día o un rango, devuelva QUIÉN tuvo actividad. Por ejemplo:
- registros (logs) por contacto y día: archivos como «<teléfono>_DD-MM-AAAA.log». Eso es un listado exacto por actividad: el id es el teléfono, que se saca del nombre con id_pattern (p. ej. "^([0-9]{8,15})_", sin barras invertidas; lo que no encaja, como el log general o el de correos, se descarta solo) y se lee con la herramienta de detalle que acepta el teléfono.
- eventos o mensajes por fecha que traen el teléfono o el id de la conversación.
Si la herramienta recibe UN SOLO día (no un rango), pon "por_dia": true y usa {fecha} (AAAA-MM-DD) o {fecha_dma} (DD-MM-AAAA): el sistema la llamará una vez por cada día del periodo. Con por_dia, date_filter es true.
Una persona puede tener a la vez conversaciones, mensajes sueltos y llamadas: devuelve UNA fuente por cada cosa que el MCP pueda listar (no te quedes solo con la más fácil).
Esto NO es aproximado ("aproximado": false). Una misma fuente puede cubrir conversaciones y llamadas si el detalle trae las dos: llámala "conversaciones y llamadas".
Usa también lo que se sabe del sistema (el cerebro, abajo) para entender qué guarda cada herramienta.

Solo si de verdad no hay forma de listar por fecha de ACTIVIDAD, no te quedes sin nada: propón la mejor aproximación que exista. Por ejemplo, listar los contactos o leads por fecha de alta (o los más recientes) con su teléfono como id_field, y leer cada uno con la herramienta de detalle que acepte ese teléfono (detail_tool y detail_id_arg). En ese caso pon "aproximado": true y en "nota" qué se queda fuera (p. ej. conversaciones de leads antiguos con actividad ese día). Además, en "problema" di qué habría que añadir al MCP para hacerlo exacto.
Responde SOLO con JSON:
{"sources":[{"fuente":"conversaciones","servidor":"","list_tool":"","list_args":{},"items_path":null,"id_field":"id","id_pattern":null,"date_field":null,"date_filter":false,"por_dia":false,"page_mode":"none","page_size":50,"detail_tool":null,"detail_id_arg":null,"detail_args":{},"detail_page_arg":null,"detail_follow":null,"aproximado":false,"nota":null}],"problema":null}`

const plainObj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})

/** Lo que sabe el cerebro del sistema (resumen, herramientas e integraciones), para entender el MCP. */
async function brainContext(proyectoId: string): Promise<string> {
  try {
    const { getBrainRow } = await import('@/lib/retencion/qa/store')
    const b = (await getBrainRow(proyectoId)).brain as Brain | null
    if (!b) return ''
    const parts = [
      b.resumen ? `Resumen: ${b.resumen}` : '',
      ...(b.herramientas || []).map((h) => `- Herramienta ${h.nombre}: ${h.que_hace || ''} ${h.detalle || ''}`.trim()),
      ...(b.integraciones || []).map((i) => `- Integración ${i.nombre}: ${i.uso || ''} ${i.detalle || ''}`.trim()),
      ...(b.conocimiento || []).filter((k) => /log|registro|mcp|conversaci|llamada/i.test(`${k.nombre} ${k.detalle}`)).map((k) => `- ${k.nombre}: ${k.detalle}`),
    ].filter(Boolean)
    return parts.join('\n').slice(0, 12_000)
  } catch {
    return ''
  }
}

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
    por_dia: Boolean(o.por_dia),
    id_pattern: o.id_pattern && idRegex(String(o.id_pattern)) ? String(o.id_pattern).slice(0, 200) : null,
    detail_args: plainObj(o.detail_args),
    detail_page_arg: o.detail_page_arg ? String(o.detail_page_arg) : null,
    detail_follow: followOf(o.detail_follow),
  }
}

function followOf(v: unknown): SourceMap['detail_follow'] {
  const o = plainObj(v)
  const tool = String(o.tool || '').trim()
  const arg = String(o.arg || '').trim()
  if (!tool || !arg) return null
  return { tool, arg, items_path: o.items_path == null ? null : String(o.items_path), id_field: String(o.id_field || 'id') }
}

function toolCatalog(list: { servidor: string; tools: { name: string; description?: string; inputSchema?: unknown }[] }[]): string {
  return list
    .map(
      (s) =>
        `Servidor «${s.servidor}»:\n` +
        s.tools
          .map((t) => `- ${t.name}: ${(t.description || '').slice(0, 1500)} · argumentos: ${JSON.stringify((t.inputSchema as { properties?: unknown })?.properties ?? {})}`)
          .join('\n')
    )
    .join('\n\n')
}

/** Una página de prueba de ayer, para comprobar que el mapa funciona de verdad. */
async function sample(conns: Conn[], src: SourceMap): Promise<Sample> {
  const c = conns.find((x) => x.nombre === src.servidor) || conns[0]
  const hasta = new Date()
  const desde = new Date(hasta.getTime() - 7 * 86400000)
  // Día a día: se prueba con ayer
  const dia = src.por_dia ? new Date(Date.UTC(hasta.getUTCFullYear(), hasta.getUTCMonth(), hasta.getUTCDate() - 1)) : undefined
  const r = await callMcpTool(c.conn, src.list_tool, fillArgs(src.list_args, { desde, hasta, pagina: 1, offset: 0, limite: src.page_size, dia }), { reuse: true })
  if (!r.ok) return { ok: false, text: r.error, found: 0, parsed: false }
  if (r.esError) return { ok: false, text: r.resultado, found: 0, parsed: false }
  const { items, parsed } = itemsFromPage(r.resultado, src, dia)
  return { ok: true, text: r.resultado, found: items.length, parsed, first: items[0] }
}

type Sample = { ok: boolean; text: string; found: number; parsed: boolean; first?: CensusItem }
const failed = (e: unknown): Sample => ({ ok: false, text: e instanceof Error ? e.message : String(e), found: 0, parsed: false })

/**
 * Detecta cómo listar las conversaciones y llamadas del MCP del proyecto y lo comprueba
 * con una llamada real. Si la primera propuesta no lee bien la respuesta, se corrige una vez
 * enseñándole a la IA lo que devolvió.
 */
export async function detectMapping(proyectoId: string, meter: (u: ChatUsage) => void, previous?: VigMapping | null): Promise<VigMapping> {
  const conns = await projectConnections(proyectoId)
  if (!conns.length) return { sources: [], problema: 'El proyecto no tiene ningún MCP conectado.', checked_at: new Date().toISOString() }

  const catalog: { servidor: string; tools: { name: string; description?: string; inputSchema?: unknown }[] }[] = []
  for (const c of conns) {
    const info = await inspectMcp(c.conn).catch(() => null)
    if (info && 'tools' in info) catalog.push({ servidor: c.nombre, tools: info.tools })
  }
  const servers = conns.map((c) => c.nombre)
  const brain = await brainContext(proyectoId)
  const ask = async (extra: string) => {
    const r = await qaChat(
      [
        { role: 'system', content: MAP_PROMPT },
        { role: 'user', content: `${toolCatalog(catalog)}${brain ? `\n\nLo que sabe el cerebro del sistema:\n${brain}` : ''}${extra}` },
      ],
      // Margen amplio: lo que el modelo «piensa» sale de aquí y con 4.000 la propuesta podía llegar cortada
      { json: true, maxTokens: 12_000, effort: 'low' }
    )
    meter(r.usage)
    const j = extractJson(r.text) as { sources?: unknown[]; problema?: unknown } | null
    return {
      sources: (j?.sources || []).map((s) => normalizeSource(s, servers)).filter((s): s is SourceMap => Boolean(s)),
      problema: j?.problema ? String(j.problema) : null,
    }
  }

  let first = await ask('')
  if (!first.sources.length) {
    // La IA no propuso nada: se le pide mirar otra vez, con las herramientas que podrían servir
    const candidatas = catalog.flatMap((c) => c.tools.map((t) => t.name)).filter((n) => /log|list|evento|buscar|histor|conversa|llamad/i.test(n))
    const again = await ask(
      `\n\nNo has propuesto ninguna fuente. Vuelve a mirar con calma: ¿alguna herramienta devuelve, para un día o un rango, los contactos o conversaciones con actividad, aunque sea como nombres de archivo con el teléfono o como eventos con teléfono? Candidatas: ${candidatas.join(', ') || '(ninguna)'}. Si hay alguna, propón la fuente (por_dia, id_pattern, detalle). Solo si de verdad no hay ninguna, deja sources vacío.`
    )
    if (again.sources.length) first = again
    else if (!first.problema) first = { ...first, problema: again.problema }
  }
  const checked: SourceMap[] = []
  const problems: string[] = first.problema ? [first.problema] : []
  for (const src of first.sources) {
    let s = src
    let test = await sample(conns, s).catch(failed)
    if (test.ok && !test.parsed) {
      // Segunda vuelta: con lo que devolvió de verdad
      const fixed = await ask(
        `\n\nLa herramienta «${s.list_tool}» con ${JSON.stringify(s.list_args)} devolvió esto (recortado). Corrige SOLO la fuente «${s.fuente}» para leerlo bien:\n${test.text.slice(0, 4000)}`
      )
      const again = fixed.sources.find((x) => x.list_tool === s.list_tool) || fixed.sources[0]
      if (again) {
        s = again
        test = await sample(conns, s).catch(failed)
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
    // La lista funciona: ahora se abre de verdad la primera, para no descubrir en la revisión que no se puede leer ninguna
    if (test.first && s.detail_tool) {
      const one = (m: SourceMap, it: CensusItem) => readConversation(conns, { sources: [m], problema: null, checked_at: null }, it).catch((e) => ({ ok: false, text: String(e) }))
      let det = await one(s, test.first)
      if (!det.ok) {
        const fixed = await ask(
          `\n\nLa lista de «${s.list_tool}» funciona, pero al abrir el elemento con id «${test.first.id}» usando «${s.detail_tool}» y ${JSON.stringify({ ...(s.detail_args || {}), [s.detail_id_arg || 'id']: test.first.id })} dio esto: ${det.text.slice(0, 600)}\nUn elemento de la lista era: ${JSON.stringify(test.first.raw).slice(0, 800)}\nCorrige SOLO la fuente «${s.fuente}» (id_field, id_pattern, detail_tool, detail_id_arg, detail_args) para que cada elemento se pueda abrir.`
        )
        const again = fixed.sources.find((x) => x.list_tool === s.list_tool) || fixed.sources[0]
        if (again) {
          const t2 = await sample(conns, again).catch(failed)
          if (t2.ok && t2.parsed && t2.first) {
            const d2 = await one(again, t2.first)
            if (d2.ok) {
              s = again
              det = d2
            }
          }
        }
      }
      if (!det.ok) {
        problems.push(`La lista de «${s.list_tool}» funciona, pero no se puede abrir cada una con «${s.detail_tool}»: ${det.text.slice(0, 200)}`)
        continue
      }
    }
    checked.push(s)
  }
  first = { sources: checked, problema: null }
  for (const s of checked) {
    const why = unverifiableReason(s)
    if (why) problems.push(why)
  }
  if (!checked.length && !problems.length) problems.push('El MCP no tiene herramientas para listar conversaciones o llamadas.')
  // Una detección que no encuentra nada nunca pisa un mapa que ya funcionaba: se conserva y se vuelve a intentar en la siguiente
  if (!checked.length && previous?.sources.length) return { ...previous, problema: null }
  // Si hay un listado exacto por actividad, sobran las aproximaciones (y sus avisos)
  const sources = elegirFuentes(checked)
  const problema = sources.some((s) => s.aproximado) || !sources.length ? (problems.length ? problems.join(' ') : null) : null
  const sin_contar = herramientasSinContar(catalog, sources)
  return { sources, problema, checked_at: new Date().toISOString(), version: MAP_VERSION, ...(sin_contar.length ? { sin_contar } : {}) }
}

/** De qué tipo es una fuente: las llamadas se cuentan aparte de las conversaciones y los mensajes. */
export function tipoDeFuente(s: Pick<SourceMap, 'fuente'>): 'llamadas' | 'conversaciones' {
  return /llamad|call|voz|voice/i.test(s.fuente) && !/conversaci|mensaj|chat/i.test(s.fuente) ? 'llamadas' : 'conversaciones'
}

/**
 * Qué fuentes se cuentan. Un listado aproximado solo sobra si ya hay uno exacto DEL MISMO TIPO
 * (leads por alta frente a conversaciones por actividad); una persona puede tener conversaciones y
 * llamadas, y una aproximación de llamadas no debe tirarse porque las conversaciones sean exactas.
 */
export function elegirFuentes(checked: SourceMap[]): SourceMap[] {
  const exactos = new Set(checked.filter((s) => !s.aproximado).map(tipoDeFuente))
  return checked.filter((s) => !s.aproximado || !exactos.has(tipoDeFuente(s)))
}

/** Herramientas del MCP que parecen listar conversaciones, mensajes o llamadas y que no se están usando en el recuento. */
export function herramientasSinContar(catalog: { tools: { name: string }[] }[], sources: SourceMap[]): string[] {
  const usadas = new Set(sources.flatMap((s) => [s.list_tool, s.detail_tool, s.detail_follow?.tool].filter(Boolean) as string[]))
  const lista = /list|buscar|search|histor|log|reciente|eventos?/i
  const tema = /llamad|call|mensaj|message|conversa|chat|whatsapp|sms/i
  const out: string[] = []
  for (const c of catalog) for (const t of c.tools) if (!usadas.has(t.name) && lista.test(t.name) && tema.test(t.name) && !out.includes(t.name)) out.push(t.name)
  return out.slice(0, 8)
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
  let cortado = false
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
    // Día a día (del más reciente al más antiguo) o todo el periodo de una vez
    const dias: (Date | undefined)[] = src.por_dia ? daysToList(desde, hasta) : [undefined]
    let fail = false
    for (const dia of dias) {
    if (fail || out.truncado) break
    // Del más reciente al más antiguo: con las `max` que se van a leer ya reunidas, no hace falta seguir hacia atrás
    if (src.por_dia && out.items.length >= max) {
      cortado = true
      break
    }
    for (let page = 0; page < MAX_PAGES; page++) {
      check()
      const args = fillArgs(src.list_args, { desde, hasta, pagina: page + 1, offset: page * src.page_size, limite: src.page_size, dia })
      const r = await callMcpTool(c.conn, src.list_tool, args, { reuse: true }).catch((e) => ({ ok: false as const, error: e instanceof Error ? e.message : String(e) }))
      if (!r.ok || r.esError) {
        out.verificable = false
        fail = true
        motivos.push(`«${src.list_tool}» dio error al listar: ${(r.ok ? r.resultado : r.error).slice(0, 200)}`)
        break
      }
      const { items, parsed } = itemsFromPage(r.resultado, src, dia)
      const dayLabel = dia ? ` · ${dia.toISOString().slice(8, 10)}/${dia.toISOString().slice(5, 7)}` : ''
      await onPage?.(out.items.length + items.length, `${src.fuente}${dayLabel} · página ${page + 1}`)
      if (!parsed) {
        out.verificable = false
        fail = true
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
        if (seen.has(it.id)) {
          // El mismo contacto en un día anterior del periodo: se leerá desde ese día
          if (src.por_dia && it.at && inPeriod(it, desde, hasta, true)) {
            const prev = out.items.find((x) => x.fuente === it.fuente && x.id === it.id)
            if (prev?.at && it.at < (prev.desde || prev.at)) prev.desde = it.at
          }
          continue
        }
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
  }
  out.motivo = motivos.length ? motivos.join(' ') : null
  const kept = keepNewest(out.items, max)
  out.items = kept.items
  out.encontradas = kept.encontradas
  out.recortado = kept.recortado || cortado
  for (const it of out.items) out.por_fuente[it.fuente] = (out.por_fuente[it.fuente] || 0) + 1
  return out
}

export type Ficha = { servidor: string; tool: string; arg: string }

/** Por cada fuente, si su MCP tiene una herramienta con la ficha del contacto (nombre, DNI…). */
export async function findFichas(conns: Conn[], mapping: VigMapping): Promise<Record<string, Ficha>> {
  const out: Record<string, Ficha> = {}
  const tools = new Map<string, { name: string; inputSchema?: unknown }[]>()
  for (const src of mapping.sources) {
    if (!src.detail_id_arg) continue
    const c = conns.find((x) => x.nombre === src.servidor) || conns[0]
    if (!c) continue
    if (!tools.has(c.nombre)) tools.set(c.nombre, (await inspectMcp(c.conn).catch(() => null))?.tools || [])
    const tool = fichaToolOf(tools.get(c.nombre)!, src.detail_id_arg)
    if (tool) out[src.fuente] = { servidor: c.nombre, tool, arg: src.detail_id_arg }
  }
  return out
}

/** Quién es: el teléfono sale del id y el nombre, DNI y correo de la ficha del MCP, si la hay. Nunca falla. */
export async function readContact(conns: Conn[], ficha: Ficha | undefined, item: CensusItem): Promise<Contacto> {
  const base: Contacto = { nombre: null, telefono: phoneOf(item.id), dni: null, email: null }
  const c = ficha && conns.find((x) => x.nombre === ficha.servidor)
  if (!ficha || !c) return base
  const r = await callMcpTool(c.conn, ficha.tool, { [ficha.arg]: item.id }, { reuse: true }).catch(() => null)
  return r && r.ok && !r.esError ? { ...base, ...contactFrom(r.resultado) } : base
}

/** El MCP dice que ese teléfono no es nadie: no hay conversación que leer */
const NO_EXISTE = /no existe ning[uú]n|no se (ha )?encontr|no encontrad[oa]|lead not found|no such (lead|contact)|does not exist/i

/** El contenido entero de una conversación o llamada (o lo que traía la lista si no hay detalle). */
export async function readConversation(
  conns: Conn[],
  mapping: VigMapping,
  item: CensusItem
): Promise<{ ok: boolean; text: string; actividad?: Actividad; /** No es una conversación de este periodo */ descartado?: 'inexistente' | 'fuera' }> {
  const src = mapping.sources.find((s) => s.fuente === item.fuente)
  if (!src?.detail_tool || !src.detail_id_arg) return { ok: true, text: JSON.stringify(item.raw) }
  const c = conns.find((x) => x.nombre === src.servidor) || conns[0]
  // Los ids numéricos cortos van como número; los teléfonos y lo sacado con id_pattern, como texto
  const idNum = Number(item.id)
  const idArg = !src.id_pattern && item.id.length < 8 && Number.isFinite(idNum) && String(idNum) === item.id ? idNum : item.id
  // En un listado por actividad (día a día) el detalle trae TODO el historial del contacto: solo se lee lo del día
  const desdeDia = item.desde || item.at
  const since = src.por_dia && desdeDia ? new Date(desdeDia) : null

  const fetchPage = async (page: number): Promise<{ ok: true; text: string } | { ok: false; error: string }> => {
    const args = { ...(src.detail_args || {}), [src.detail_id_arg!]: idArg, ...(src.detail_page_arg && page > 1 ? { [src.detail_page_arg]: page } : {}) }
    const r = await callMcpTool(c.conn, src.detail_tool!, args, { reuse: true }).catch((e) => ({ ok: false as const, error: e instanceof Error ? e.message : String(e) }))
    if (!r.ok) return { ok: false, error: r.error }
    if (r.esError) return { ok: false, error: r.resultado.slice(0, 300) }
    return { ok: true, text: r.resultado }
  }

  const first = await fetchPage(1)
  if (!first.ok) return { ok: false, text: first.error, descartado: NO_EXISTE.test(first.error) ? 'inexistente' : undefined }
  const pages: { p: number; text: string }[] = [{ p: 1, text: first.text }]
  if (src.detail_page_arg) {
    const pag = paginationOf(first.text)
    const recent = since ? pruneBefore(first.text, since).max : null
    if (since && pag && pag.total > 1 && recent && recent.getTime() < since.getTime()) {
      // Del más antiguo al más nuevo: lo del día está en las últimas páginas, así que se lee desde el final hacia atrás
      for (let p = pag.total; p > 1 && pages.length < DETAIL_MAX_PAGES; p--) {
        const r = await fetchPage(p)
        if (!r.ok) break
        pages.push({ p, text: r.text })
        const oldest = pruneBefore(r.text, since).min
        if (oldest && oldest.getTime() < since.getTime()) break
      }
    } else {
      // Se sigue hacia delante mientras haya más páginas
      let last = first.text
      for (let p = 2; p <= DETAIL_MAX_PAGES && hasNextPage(last); p++) {
        const r = await fetchPage(p)
        if (!r.ok) break
        pages.push({ p, text: r.text })
        last = r.text
      }
    }
  }
  pages.sort((a, b) => a.p - b.p)
  const parts = pages.map((x) => (since ? pruneBefore(x.text, since).text : x.text))

  // Lo que el detalle solo resume (p. ej. llamadas sin transcripción) se abre entero con su herramienta
  const fw = src.detail_follow
  if (fw?.tool && fw.arg) {
    const list = findItems(parseLoose(first.text), fw.items_path ?? null) || []
    const desde = desdeDia ? new Date(desdeDia).getTime() : 0
    const ids = list
      .filter((x) => {
        if (!x || typeof x !== 'object') return false
        const d = dateOfElement(x as Record<string, unknown>)
        return !d || !desde || d.getTime() >= desde
      })
      .map((x) => getPath(x, fw.id_field || 'id'))
      .filter((v): v is string | number => typeof v === 'string' || typeof v === 'number')
      .slice(-FOLLOW_MAX)
    for (const id of ids) {
      const r = await callMcpTool(c.conn, fw.tool, { [fw.arg]: id }, { reuse: true }).catch(() => null)
      if (r && r.ok && !r.esError) parts.push(`[${fw.tool} ${id}]\n${r.resultado}`)
    }
  }
  const actividad = {
    ...activityOf(
      pages.map((x) => (since ? pruneBefore(x.text, since).text : x.text)),
      since
    ),
    ...equipoOf(parts),
  }
  // Salía en el registro del día, pero en el periodo no hubo ni un mensaje ni una llamada
  const fuera = Boolean(since) && /"(mensajes|messages)"\s*:/.test(first.text) && !actividad.mensajes && !actividad.llamadas
  return { ok: true, text: parts.join('\n'), actividad, descartado: fuera ? 'fuera' : undefined }
}

/** Como mucho se abren enteras estas llamadas (u otros elementos resumidos) por conversación. */
const FOLLOW_MAX = 5

/** Una conversación larga se lee como mucho en estas páginas. */
const DETAIL_MAX_PAGES = 5
