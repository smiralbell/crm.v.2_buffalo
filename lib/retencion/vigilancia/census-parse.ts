import type { Actividad, CensusItem, Contacto, SourceMap } from './types'

/**
 * Piezas puras del recuento (sin IA ni red): leer lo que devuelve una herramienta del MCP,
 * encontrar la lista, sacar id y fecha de cada elemento y rellenar los argumentos.
 */

/** El MCP devuelve texto: casi siempre JSON, a veces con texto alrededor. */
export function parseLoose(text: string): unknown {
  const t = text.trim()
  if (!t) return null
  try {
    return JSON.parse(t)
  } catch {
    /* sigue */
  }
  const start = t.search(/[[{]/)
  if (start < 0) return null
  const open = t[start]
  const close = open === '[' ? ']' : '}'
  const end = t.lastIndexOf(close)
  if (end <= start) return null
  try {
    return JSON.parse(t.slice(start, end + 1))
  } catch {
    return null
  }
}

export function getPath(obj: unknown, path: string | null | undefined): unknown {
  if (!path) return obj
  let cur: unknown = obj
  for (const part of path.split('.')) {
    if (cur == null || typeof cur !== 'object') return undefined
    cur = (cur as Record<string, unknown>)[part]
  }
  return cur
}

/** La lista de elementos: en la ruta indicada o, si no, el primer array de objetos que haya. */
export function findItems(data: unknown, path: string | null): unknown[] | null {
  if (path !== null && path !== undefined) {
    const v = getPath(data, path)
    return Array.isArray(v) ? v : null
  }
  if (Array.isArray(data)) return data
  if (data && typeof data === 'object') {
    for (const v of Object.values(data as Record<string, unknown>)) {
      if (Array.isArray(v) && (v.length === 0 || typeof v[0] === 'object')) return v
    }
    for (const v of Object.values(data as Record<string, unknown>)) {
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        const inner = findItems(v, null)
        if (inner) return inner
      }
    }
  }
  return null
}

export function parseDate(v: unknown): Date | null {
  if (v == null || v === '') return null
  if (typeof v === 'number') {
    const ms = v < 1e12 ? v * 1000 : v
    const d = new Date(ms)
    return Number.isNaN(d.getTime()) ? null : d
  }
  const s = String(v).trim()
  // dd/mm/yyyy [hh:mm]
  const es = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ ,T]+(\d{1,2}):(\d{2}))?/)
  if (es) {
    const d = new Date(Number(es[3]), Number(es[2]) - 1, Number(es[1]), Number(es[4] || 0), Number(es[5] || 0))
    return Number.isNaN(d.getTime()) ? null : d
  }
  const d = new Date(s)
  return Number.isNaN(d.getTime()) ? null : d
}

export type FillVars = { desde: Date; hasta: Date; pagina: number; offset: number; limite: number; /** El día que se lista (herramientas día a día) */ dia?: Date }

/** DD-MM-AAAA (UTC, como las demás fechas de los argumentos). */
export function dma(d: Date): string {
  const iso = d.toISOString().slice(0, 10)
  return `${iso.slice(8, 10)}-${iso.slice(5, 7)}-${iso.slice(0, 4)}`
}

/** Sustituye los marcadores {desde}… en los argumentos de la lista. */
export function fillArgs(template: Record<string, unknown>, v: FillVars): Record<string, unknown> {
  const map: Record<string, string | number> = {
    '{desde}': v.desde.toISOString(),
    '{hasta}': v.hasta.toISOString(),
    '{desde_fecha}': v.desde.toISOString().slice(0, 10),
    '{hasta_fecha}': v.hasta.toISOString().slice(0, 10),
    // Fechas a la española (DD-MM-AAAA), para los MCP que las piden así
    '{desde_dma}': dma(v.desde),
    '{hasta_dma}': dma(v.hasta),
    // Un solo día (herramientas que listan día a día)
    '{fecha}': (v.dia ?? v.desde).toISOString().slice(0, 10),
    '{fecha_dma}': dma(v.dia ?? v.desde),
    '{pagina}': v.pagina,
    '{offset}': v.offset,
    '{limite}': v.limite,
  }
  const out: Record<string, unknown> = {}
  for (const [k, raw] of Object.entries(template || {})) {
    if (typeof raw === 'string') {
      const exact = map[raw.trim()]
      if (exact !== undefined) {
        out[k] = exact
        continue
      }
      let s = raw
      for (const [mk, mv] of Object.entries(map)) s = s.split(mk).join(String(mv))
      out[k] = s
    } else {
      out[k] = raw
    }
  }
  return out
}

/** ¿La respuesta dice que hay otra página? (paginacion.hay_siguiente, has_more…) */
export function hasNextPage(text: string): boolean {
  const seek = (v: unknown, depth: number): boolean => {
    if (!v || typeof v !== 'object' || depth > 3) return false
    const o = v as Record<string, unknown>
    for (const k of ['hay_siguiente', 'has_more', 'hasMore', 'has_next']) if (o[k] === true) return true
    return Object.values(o).some((x) => seek(x, depth + 1))
  }
  return seek(parseLoose(text), 0)
}

const DATE_KEYS = ['inicio', 'fecha', 'created_at', 'createdAt', 'timestamp', 'ts', 'start', 'started_at', 'hora', 'date']

/** La fecha de un elemento (mensaje, llamada, conversación…) si trae alguna de las claves habituales. */
export function dateOfElement(o: Record<string, unknown>): Date | null {
  for (const k of DATE_KEYS) if (o[k] != null && o[k] !== '') return parseDate(o[k])
  return null
}

/** Página actual y total de páginas, si la respuesta lo dice (paginacion.total_paginas…). */
export function paginationOf(text: string): { pagina: number; total: number } | null {
  const seek = (v: unknown, depth: number): { pagina: number; total: number } | null => {
    if (!v || typeof v !== 'object' || depth > 3) return null
    const o = v as Record<string, unknown>
    const total = Number(o.total_paginas ?? o.total_pages ?? o.totalPages)
    if (Number.isFinite(total) && total > 0) return { pagina: Number(o.pagina ?? o.page ?? 1) || 1, total }
    for (const x of Object.values(o)) {
      const r = seek(x, depth + 1)
      if (r) return r
    }
    return null
  }
  return seek(parseLoose(text), 0)
}

/**
 * Quita de la respuesta lo anterior a `since` (mensajes, llamadas y conversaciones de otros días) para que
 * la IA lea solo la actividad del día. Devuelve también la fecha más antigua y la más reciente que traía.
 * Si no es JSON o no tiene fechas, se devuelve tal cual.
 */
export function pruneBefore(text: string, since: Date): { text: string; min: Date | null; max: Date | null } {
  const data = parseLoose(text)
  if (data === null || typeof data !== 'object') return { text, min: null, max: null }
  let min: Date | null = null
  let max: Date | null = null
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) {
      const withDate = v.map((x) => (x && typeof x === 'object' && !Array.isArray(x) ? dateOfElement(x as Record<string, unknown>) : null))
      for (const d of withDate) {
        if (!d) continue
        if (!min || d < min) min = d
        if (!max || d > max) max = d
      }
      const kept = v.filter((_, i) => !withDate[i] || withDate[i]!.getTime() >= since.getTime())
      return kept.map(walk)
    }
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, walk(x)]))
    return v
  }
  const pruned = walk(data)
  return { text: JSON.stringify(pruned), min, max }
}

/** La expresión de id_pattern, o null si no hay o no es válida. */
export function idRegex(pattern: string | null | undefined): RegExp | null {
  if (!pattern) return null
  try {
    return new RegExp(pattern)
  } catch {
    return null
  }
}

/**
 * Elementos de una página de la lista, con su id y su fecha.
 * Con id_pattern, el id es lo que captura la expresión (lo que no encaja se descarta).
 * Si la lista es de un día (`dia`) y no trae fecha, se toma ese día.
 */
export function itemsFromPage(text: string, src: SourceMap, dia?: Date): { items: CensusItem[]; parsed: boolean } {
  const data = parseLoose(text)
  const list = findItems(data, src.items_path)
  if (!list) return { items: [], parsed: false }
  const re = idRegex(src.id_pattern)
  const items: CensusItem[] = []
  for (const raw of list) {
    if (raw == null) continue
    const rawId = typeof raw === 'object' ? getPath(raw, src.id_field) : raw
    if (rawId == null || rawId === '' || typeof rawId === 'object') continue
    let id = String(rawId)
    if (re) {
      const m = id.match(re)
      if (!m) continue
      id = m[1] ?? m[0]
      if (!id) continue
    }
    const at = (src.date_field && typeof raw === 'object' ? parseDate(getPath(raw, src.date_field)) : null) ?? dia ?? null
    items.push({ fuente: src.fuente, id, at: at ? at.toISOString() : null, raw })
  }
  return { items, parsed: true }
}

/**
 * Los días (en UTC, como los MCP) que toca listar entre desde y hasta, del más reciente al más
 * antiguo. Cada uno con la hora desde la que cuenta: el primer día, desde `desde`; los demás, desde las 00:00.
 */
export function daysToList(desde: Date, hasta: Date, max = 31): Date[] {
  const out: Date[] = []
  const start = Date.UTC(desde.getUTCFullYear(), desde.getUTCMonth(), desde.getUTCDate())
  const last = new Date(hasta.getTime() - 1)
  // Desde el día más reciente hacia atrás: si el rango es muy largo, se quedan los `max` días más recientes
  for (let t = Date.UTC(last.getUTCFullYear(), last.getUTCMonth(), last.getUTCDate()); t >= start && out.length < max; t -= 86_400_000) {
    out.push(new Date(Math.max(t, desde.getTime())))
  }
  return out
}

/** ¿Este elemento es del periodo? Sin fecha, solo vale si la herramienta ya filtra por fecha. */
export function inPeriod(item: CensusItem, desde: Date, hasta: Date, toolFilters: boolean): boolean {
  if (!item.at) return toolFilters
  const t = new Date(item.at).getTime()
  return t >= desde.getTime() && t < hasta.getTime()
}

/** Por qué no se puede contar una fuente de forma fiable (o null si se puede). */
export function unverifiableReason(src: SourceMap): string | null {
  if (!src.date_filter && !src.date_field && !src.por_dia) {
    return `«${src.list_tool}» no filtra por fecha ni devuelve la fecha de cada ${src.fuente}: no se puede saber cuáles son del día. Hay que añadir al MCP un filtro desde/hasta o la fecha en la lista.`
  }
  return null
}

/** Como mucho se mira esto hacia atrás (la primera vez, o si hace mucho de la última revisión). */
export const LOOKBACK_DAYS = 7

/**
 * Desde cuándo se revisa: desde donde llegó la última revisión buena, sin ir más atrás de
 * LOOKBACK_DAYS. Sin revisión anterior, los últimos LOOKBACK_DAYS días.
 */
export function reviewFrom(lastCovered: Date | null, hasta: Date): Date {
  const floor = new Date(hasta.getTime() - LOOKBACK_DAYS * 86_400_000)
  if (!lastCovered || lastCovered.getTime() < floor.getTime()) return floor
  return lastCovered.getTime() > hasta.getTime() ? hasta : lastCovered
}

/** Se quedan las `max` más recientes (las que no traen fecha, al final). */
export function keepNewest(items: CensusItem[], max: number): { items: CensusItem[]; encontradas: number; recortado: boolean } {
  const t = (it: CensusItem) => (it.at ? new Date(it.at).getTime() : Number.NEGATIVE_INFINITY)
  const sorted = [...items].sort((a, b) => t(b) - t(a))
  return { items: sorted.slice(0, Math.max(0, max)), encontradas: items.length, recortado: items.length > max }
}

const MENSAJES = /^(mensajes|messages|turnos|turns)$/i
const LLAMADAS = /^(llamadas|calls)$/i
const CONVERSACIONES = /^(conversaciones|conversations|chats|hilos|threads)$/i

/**
 * Cuenta lo que trae el detalle de un contacto (ya recortado al periodo): mensajes, llamadas y en cuántas
 * conversaciones hubo mensajes. Lo repetido entre páginas se cuenta una sola vez.
 */
export function activityOf(texts: string[], since?: Date | null): Actividad {
  const mensajes = new Set<string>()
  const llamadas = new Set<string>()
  const convs = new Set<string>()
  const listadas = new Set<string>()
  let primera: Date | null = null
  let ultima: Date | null = null
  const see = (o: Record<string, unknown>) => {
    const d = dateOfElement(o)
    if (!d || (since && d.getTime() < since.getTime())) return
    if (!primera || d < primera) primera = d
    if (!ultima || d > ultima) ultima = d
  }
  const keyOf = (o: Record<string, unknown>) => (o.id != null ? String(o.id) : JSON.stringify(o))
  const walk = (v: unknown, depth: number) => {
    if (!v || typeof v !== 'object' || depth > 5) return
    if (Array.isArray(v)) return v.forEach((x) => walk(x, depth + 1))
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      const items = Array.isArray(x) ? x.filter((e): e is Record<string, unknown> => Boolean(e) && typeof e === 'object') : []
      if (items.length && MENSAJES.test(k)) {
        for (const m of items) {
          mensajes.add(keyOf(m))
          see(m)
          const c = m.conversacion ?? m.conversation_id ?? m.conversacion_id ?? m.chat_id ?? m.thread_id
          if (c != null && typeof c !== 'object') convs.add(String(c))
        }
      } else if (items.length && LLAMADAS.test(k)) {
        for (const l of items) {
          llamadas.add(keyOf(l))
          see(l)
        }
      } else if (items.length && CONVERSACIONES.test(k)) {
        for (const c of items) listadas.add(keyOf(c))
      } else walk(x, depth + 1)
    }
  }
  for (const t of texts) walk(parseLoose(t), 0)
  const iso = (d: Date | null) => (d ? (d as Date).toISOString() : null)
  return {
    // Si los mensajes no dicen de qué conversación son, se cuentan las que se listan
    conversaciones: convs.size || listadas.size || (mensajes.size ? 1 : 0),
    mensajes: mensajes.size,
    llamadas: llamadas.size,
    primera: iso(primera),
    ultima: iso(ultima),
  }
}

const DEL_EQUIPO = /^(despacho|humano|human|staff|operador|equipo)$/i
const DE_LA_PERSONA = /^(cliente|client|customer|user|usuario|lead|contacto|persona)$/i
const TRANSFERIDA = /"(disconnection_reason|disconnectionReason|motivo_fin|motivo_desconexion|end_reason)"\s*:\s*"[^"]*transfer/gi

/**
 * Sin IA: cuántos mensajes escribió una persona del equipo (con eso la IA se apaga) y cuántas llamadas
 * se transfirieron. `texts` ya viene recortado al periodo.
 */
export function equipoOf(texts: string[]): { despacho: number; transferidas: number; de_la_persona: number; con_emisor: number } {
  const escritos = new Set<string>()
  const persona = new Set<string>()
  const todos = new Set<string>()
  let transferidas = 0
  const walk = (v: unknown, depth: number) => {
    if (!v || typeof v !== 'object' || depth > 6) return
    if (Array.isArray(v)) return v.forEach((x) => walk(x, depth + 1))
    const o = v as Record<string, unknown>
    const quien = o.emisor ?? o.sender ?? o.autor
    if (typeof quien === 'string') {
      const id = o.id != null ? String(o.id) : JSON.stringify(o)
      todos.add(id)
      if (DEL_EQUIPO.test(quien)) escritos.add(id)
      if (DE_LA_PERSONA.test(quien)) persona.add(id)
    }
    for (const x of Object.values(o)) walk(x, depth + 1)
  }
  for (const t of texts) {
    // El detalle de una llamada llega con una cabecera «[herramienta id]» delante
    const body = t.replace(/^\[[^\]\n]*\]\n/, '')
    walk(parseLoose(body), 0)
    transferidas += (body.match(TRANSFERIDA) || []).length
  }
  return { despacho: escritos.size, transferidas, de_la_persona: persona.size, con_emisor: todos.size }
}

/** Bloques de la ficha que hablan de otro (quien atiende, un departamento, la otra parte): no se miran. */
const OTRA_PERSONA = /departamento|agente|abogad|asesor|comercial|empresa|despacho|asignad|responsable|contrari|tercero|formulario|herramienta/i

/**
 * Nombre, DNI y correo de la ficha de un contacto (lo que diga el MCP, sin IA). Se queda con la
 * coincidencia menos anidada, para no coger el nombre de un tercero o de un departamento.
 */
export function contactFrom(text: string): Pick<Contacto, 'nombre' | 'dni' | 'email'> {
  const out: Pick<Contacto, 'nombre' | 'dni' | 'email'> = { nombre: null, dni: null, email: null }
  const campos: [keyof typeof out, RegExp][] = [
    ['nombre', /^(nombre|name|nombre_completo|full_?name)$/i],
    ['dni', /^(dni|nif|nie|dni_nie|documento_identidad)$/i],
    ['email', /^(email|e_?mail|correo|correo_electronico)$/i],
  ]
  let level: unknown[] = [parseLoose(text)]
  for (let depth = 0; depth < 5 && level.length; depth++) {
    const next: unknown[] = []
    for (const v of level) {
      if (!v || typeof v !== 'object' || Array.isArray(v)) continue
      for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
        if (typeof x === 'string' && x.trim()) {
          for (const [campo, re] of campos) if (!out[campo] && re.test(k)) out[campo] = x.trim().slice(0, 120)
        } else if (x && typeof x === 'object' && !OTRA_PERSONA.test(k)) next.push(x)
      }
    }
    level = next
  }
  return out
}

/** La herramienta del MCP que da la ficha de un contacto a partir del mismo id que el detalle (p. ej. ver_lead). */
export function fichaToolOf(tools: { name: string; inputSchema?: unknown }[], idArg: string): string | null {
  const re = /^(ver|get|obtener|consultar|detalle|leer)_?(lead|contacto|cliente|contact|customer|persona)$/i
  for (const t of tools) {
    if (!re.test(t.name)) continue
    const schema = (t.inputSchema || {}) as { properties?: Record<string, unknown>; required?: string[] }
    if (!schema.properties?.[idArg]) continue
    if ((schema.required || []).some((r) => r !== idArg)) continue
    return t.name
  }
  return null
}

/** El id es un teléfono (8 a 15 cifras). */
export function phoneOf(id: string): string | null {
  const d = id.replace(/[\s+]/g, '')
  return /^[0-9]{8,15}$/.test(d) ? d : null
}
