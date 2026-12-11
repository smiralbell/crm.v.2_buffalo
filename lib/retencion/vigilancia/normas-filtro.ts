import type { Gravedad, Norma } from '@/lib/retencion/qa/types'

/**
 * De dónde salen las normas de la Vigilancia: tareas del proyecto, los cambios apuntados en su
 * repositorio o texto puesto a mano (notas del cliente…). Antes de la IA pasa un filtro sin IA (vacías,
 * repetidas, demasiado largas); después la IA separa lo que es NORMA (se puede comprobar leyendo
 * una conversación) de lo que es REFERENCIA (cierto, pero no se puede valorar leyendo: cambios
 * técnicos, a dónde llega un error…) y de lo que sobra, y une lo repetido.
 */

/** «propuestas»: lo que el cerebro, Vigilancia o los tickets proponen como norma y se pasa al filtro para decidirlo ahí. */
/** «repo»: un archivo de la carpeta de cambios del repositorio. */
export type FuenteTipo = 'tarea' | 'manual' | 'propuestas' | 'repo'

export type Fuente = {
  id: string
  tipo: FuenteTipo
  /** id de la tarea o ruta del archivo de cambios (null en las manuales) */
  ref: string | null
  titulo: string
  texto: string
  incluida: boolean
  /** Cuándo pasó por el filtro (los cambios del repositorio solo se leen una vez) */
  filtrada_at?: string | null
  created_at: string
}

export type UnifTipo = 'norma' | 'referencia' | 'descartar'
/** «retirar»: una norma activa que no debería serlo (repetida de otra o no se puede comprobar leyendo): solo sale al revisar todas. */
export type UnifAccion = 'nueva' | 'modificar' | 'ya_existe' | 'retirar'
export type UnifDecision = 'pendiente' | 'norma' | 'referencia' | 'descartada' | 'retirada'
/** «fuentes»: lo que se ha pegado o traído · «todas»: además revisa y mejora las normas activas · «cambios»: solo los cambios nuevos del repositorio (la revisión de cada día). */
export type UnifModo = 'fuentes' | 'todas' | 'cambios'

/** Dos cosas que el agente no puede cumplir a la vez (tratar de tú y de usted, dos precios distintos…). La decide una persona. */
export type Choque = {
  /** Norma activa con la que choca (o null si choca con otro punto de la misma tanda) */
  norma: string | null
  /** El otro punto, si todavía no es norma */
  punto: string | null
  /** Qué dice lo otro */
  texto: string
  /** En qué se contradicen, en una frase */
  explicacion: string
}

export type Eleccion = 'nueva' | 'anterior' | 'las_dos'

export type UnifItem = {
  id: string
  tipo: UnifTipo
  regla: string
  area: string
  canal: string
  gravedad: Gravedad
  /** Fecha del cambio si el texto la dice (para saber cuál es el más reciente) */
  fecha: string | null
  /** ids de las fuentes de donde sale */
  fuentes: string[]
  accion: UnifAccion
  /** Norma activa a la que se refiere (ya_existe o modificar) */
  norma: string | null
  motivo: string
  /** Por qué existe, con datos del proyecto (lo escribe la IA con el cerebro delante). */
  contexto: string
  /** Qué buscar en una conversación para saber si se cumple. */
  como_comprobar: string
  /** Cómo venía escrita antes de que la IA la mejorase (si cambió). */
  original: string | null
  decision: UnifDecision
  /** Contradicciones: mientras haya, no se puede aprobar sin decidir cuál vale */
  choques?: Choque[]
  /** Qué se eligió al resolver la contradicción */
  resuelto?: Eleccion
  /** Lo que dijeron los otros revisores (segunda opinión y, si no coincidían, desempate) */
  juez?: { voto: 'si' | 'no' | 'duda'; desempate?: 'si' | 'no' | 'duda'; porque: string }
  /** Por qué no se ha podido decidir solo y se pregunta */
  duda?: string
  /** Se decidió solo, sin que nadie pulsara nada */
  auto?: boolean
  /** Lo cambió una persona: en las siguientes pasadas se respeta */
  corregido?: boolean
  /** Para poder cambiar de opinión: la norma que se creó, la que sustituyó y la referencia que se guardó */
  creada?: string
  sustituida?: string
  ref_id?: string
}

export type UnifStats = {
  fuentes: number
  usadas: number
  repetidas: number
  vacias: number
  recortadas: number
  caracteres: number
  trozos: number
  extraidos: number
  /** Normas activas que se han vuelto a revisar (solo en «todas»). */
  revisadas?: number
  /** Puntos que la IA ha mejorado con el contexto del proyecto. */
  enriquecidos?: number
}

export type UnifRun = {
  id: string
  status: 'running' | 'ok' | 'error' | 'stopped'
  progress: { done: number; total: number; cost_usd: number | null; fase: string; pasos?: UnifPaso[] } | null
  items: UnifItem[]
  stats: UnifStats | null
  usage: { model: string; tokens_in: number; tokens_out: number; cost_usd: number | null; calls: number } | null
  error: string | null
  modo: UnifModo
  started_at: string
  finished_at: string | null
}

export type Referencia = { id: string; texto: string; fuentes: string[]; created_at: string }

/** Los pasos del filtro, para enseñar en pantalla cómo va y qué ha hecho cada uno. */
export type UnifPasoId = 'filtro' | 'extraer' | 'unir' | 'enriquecer' | 'confirmar' | 'choques'
export type UnifPaso = { id: UnifPasoId; estado: 'pendiente' | 'en_curso' | 'hecho' | 'aviso' | 'error'; detalle: string }

export const UNIF_PASOS: { id: UnifPasoId; titulo: string; que: string }[] = [
  { id: 'filtro', titulo: 'Filtro sin IA', que: 'Quita lo vacío y lo repetido, recorta lo enorme y parte el texto en trozos.' },
  { id: 'extraer', titulo: 'Leer dos veces', que: 'La IA lee cada trozo y saca los puntos. Después otro lector repasa el texto por si se ha saltado alguna norma.' },
  { id: 'unir', titulo: 'Unir lo repetido', que: 'Junta los puntos que dicen lo mismo (gana lo más reciente) y compara con las normas activas.' },
  { id: 'enriquecer', titulo: 'Entender y mejorar', que: 'Con el cerebro del proyecto delante, reescribe cada norma clara y le añade su contexto y cómo comprobarla.' },
  { id: 'confirmar', titulo: 'Confirmar qué es norma', que: 'Otro revisor juzga cada punto sin fiarse del primero. Si no coinciden, un tercero desempata.' },
  { id: 'choques', titulo: 'Buscar contradicciones', que: 'Compara cada norma nueva con las que ya tienes: si no se pueden cumplir a la vez (tú y usted, dos precios…), te pregunta cuál vale.' },
]

export function pasosIniciales(): UnifPaso[] {
  return UNIF_PASOS.map((p) => ({ id: p.id, estado: 'pendiente', detalle: '' }))
}

/**
 * Lee los puntos de la respuesta de la IA sin romperse nunca: JSON entero, JSON con texto o
 * ```json alrededor, o una respuesta cortada a medias (se rescatan los puntos completos).
 * `completo` dice si la respuesta se pudo leer entera.
 */
export function parseItemsLoose(text: string): { items: unknown[]; completo: boolean } {
  const t = (text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '')
  if (!t) return { items: [], completo: false }
  const tryParse = (s: string): unknown => {
    try {
      return JSON.parse(s)
    } catch {
      return undefined
    }
  }
  const pick = (j: unknown): unknown[] | null =>
    Array.isArray(j) ? j : j && typeof j === 'object' && Array.isArray((j as { items?: unknown }).items) ? ((j as { items: unknown[] }).items) : null
  const whole = pick(tryParse(t)) ?? (t.indexOf('{') >= 0 ? pick(tryParse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1))) : null)
  if (whole) return { items: whole, completo: true }

  // Rescate: cada objeto { … } completo dentro de la lista, respetando las comillas.
  const from = t.indexOf('[')
  const items: unknown[] = []
  if (from < 0) return { items, completo: false }
  let depth = 0
  let start = -1
  let inStr = false
  let esc = false
  for (let i = from + 1; i < t.length; i++) {
    const c = t[i]
    if (inStr) {
      if (esc) esc = false
      else if (c === '\\') esc = true
      else if (c === '"') inStr = false
      continue
    }
    if (c === '"') inStr = true
    else if (c === '{') {
      if (depth === 0) start = i
      depth++
    } else if (c === '}') {
      depth--
      if (depth === 0 && start >= 0) {
        const o = tryParse(t.slice(start, i + 1))
        if (o && typeof o === 'object') items.push(o)
        start = -1
      }
    } else if (c === ']' && depth === 0) break
  }
  return { items, completo: false }
}

/** Lo que la IA lee como mucho de cada fuente y en total. */
export const MAX_FUENTE_CHARS = 20_000
export const MAX_TOTAL_CHARS = 300_000
/** Tamaño de cada trozo que se manda a la IA para sacar los puntos (pequeño para que la respuesta no se corte). */
export const CHUNK_CHARS = 12_000

/** Minúsculas, sin tildes, sin signos y con los espacios colapsados. */
export function squashText(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9ñ]+/g, ' ')
    .trim()
}

/**
 * Qué fuentes lee cada pasada. Un cambio del repositorio ya filtrado no se vuelve a leer (sus puntos ya
 * están decididos o esperando); «cambios» lee solo los cambios nuevos.
 */
export function paraLeer(fuentes: Fuente[], modo: UnifModo = 'fuentes'): Fuente[] {
  return fuentes.filter((f) => (modo === 'cambios' ? f.tipo === 'repo' && !f.filtrada_at : f.tipo !== 'repo' || !f.filtrada_at))
}

/**
 * Lo que esperaba decisión en la pasada anterior y no se vuelve a leer en esta no se puede perder: se
 * arrastra (con un id propio para no chocar con los puntos nuevos).
 */
export function arrastrarPendientes(previos: UnifItem[], previaId: string, releidas: Set<string>, nuevos: UnifItem[]): UnifItem[] {
  const ya = new Set(nuevos.map((i) => squashText(i.regla)))
  const siguen = previos.filter(
    (i) => i.decision === 'pendiente' && i.accion !== 'ya_existe' && i.fuentes.length > 0 && !i.fuentes.some((f) => releidas.has(f)) && !ya.has(squashText(i.regla))
  )
  const nuevoId = (id: string) => (/^[ap]\d*-/.test(id) ? id : `p${previaId}-${id}`)
  const ids = new Set(siguen.map((i) => i.id))
  return siguen.map((i) => ({
    ...i,
    id: nuevoId(i.id),
    ...(i.choques ? { choques: i.choques.filter((c) => c.norma || (c.punto && ids.has(c.punto))).map((c) => (c.punto ? { ...c, punto: nuevoId(c.punto) } : c)) } : {}),
  }))
}

export type Prefiltro = {
  usadas: Fuente[]
  repetidas: { id: string; igual_a: string }[]
  vacias: string[]
  recortadas: string[]
  caracteres: number
  /** Se pasó del total y se dejaron fuera las más antiguas */
  fuera: string[]
}

/**
 * Filtro sin IA: quita las fuentes apagadas o vacías y las que repiten el mismo texto que otra
 * (aunque cambien tildes, mayúsculas o espacios); recorta las muy largas y, si el total se pasa,
 * deja fuera las más antiguas.
 */
export function prefilter(fuentes: Fuente[]): Prefiltro {
  const out: Prefiltro = { usadas: [], repetidas: [], vacias: [], recortadas: [], caracteres: 0, fuera: [] }
  const seen = new Map<string, string>()
  // Las más recientes primero: si hay que dejar fuera algo, que sea lo antiguo
  const ordered = [...fuentes].filter((f) => f.incluida).sort((a, b) => b.created_at.localeCompare(a.created_at))
  for (const f of ordered) {
    const body = `${f.titulo}\n${f.texto}`.trim()
    const key = squashText(body)
    if (key.length < 8) {
      out.vacias.push(f.id)
      continue
    }
    const dup = seen.get(key)
    if (dup) {
      out.repetidas.push({ id: f.id, igual_a: dup })
      continue
    }
    seen.set(key, f.id)
    let texto = f.texto
    if (texto.length > MAX_FUENTE_CHARS) {
      texto = texto.slice(0, MAX_FUENTE_CHARS)
      out.recortadas.push(f.id)
    }
    const size = f.titulo.length + texto.length
    if (out.caracteres + size > MAX_TOTAL_CHARS) {
      out.fuera.push(f.id)
      continue
    }
    out.caracteres += size
    out.usadas.push({ ...f, texto })
  }
  // De vuelta en orden de llegada (el más antiguo primero), como se lee una historia
  out.usadas.sort((a, b) => a.created_at.localeCompare(b.created_at))
  return out
}

const ORIGEN_PROPUESTA: Record<string, string> = {
  cerebro: 'del cerebro',
  manual: 'a mano',
  tarea: 'de una tarea',
  ticket: 'de un ticket',
  repo: 'del repositorio',
  mejora: 'de Vigilancia',
}

/**
 * Las propuestas pendientes como texto para el filtro: una línea por propuesta, en trozos de como
 * mucho `max` caracteres (una fuente demasiado larga se recortaría). Solo pasan las que son una
 * norma nueva o la mejora de una; el resto ya está dicho por una norma activa o no es una norma.
 */
export function propuestasATextos(
  items: { origen: string; propuesta: { accion: string; regla: string; area: string; canal: string; gravedad: string; motivo: string; norma: string | null } }[],
  max = 12_000
): { textos: string[]; pasan: number; sobran: number } {
  const lineas: string[] = []
  let sobran = 0
  for (const it of items) {
    const p = it.propuesta
    if ((p.accion !== 'nueva' && p.accion !== 'modificar') || !p.regla?.trim()) {
      sobran++
      continue
    }
    const datos = [ORIGEN_PROPUESTA[it.origen] || it.origen, p.area, p.canal, `gravedad ${p.gravedad}`, p.accion === 'modificar' && p.norma ? `cambia ${p.norma}` : ''].filter(Boolean).join(' · ')
    lineas.push(`- ${p.regla.trim()} [${datos}]${p.motivo?.trim() ? ` — ${p.motivo.trim().slice(0, 200)}` : ''}`)
  }
  const textos: string[] = []
  let actual = ''
  for (const l of lineas) {
    if (actual && actual.length + l.length + 1 > max) {
      textos.push(actual)
      actual = ''
    }
    actual += (actual ? '\n' : '') + l.slice(0, max)
  }
  if (actual) textos.push(actual)
  return { textos, pasan: lineas.length, sobran }
}

/** Cómo ve la IA una fuente: con su id corto para citarla. */
export function fuenteBlock(f: Fuente, label: string): string {
  const clase = f.tipo === 'tarea' ? 'TAREA' : f.tipo === 'propuestas' ? 'PROPUESTA' : f.tipo === 'repo' ? 'CAMBIO' : 'NOTA'
  return `[${label}] ${clase} · ${f.titulo} (${f.created_at.slice(0, 10)})\n${f.texto}`.trim()
}

/**
 * Parte las fuentes en trozos de como mucho `max` caracteres. Una fuente más larga que el trozo
 * se parte por párrafos (cada parte conserva su etiqueta).
 */
export function chunkFuentes(fuentes: Fuente[], labels: Map<string, string>, max = CHUNK_CHARS): string[] {
  const blocks: string[] = []
  for (const f of fuentes) {
    const label = labels.get(f.id) || f.id
    const full = fuenteBlock(f, label)
    if (full.length <= max) {
      blocks.push(full)
      continue
    }
    let part = ''
    let n = 1
    for (const para of f.texto.split(/\n{2,}|\n(?=[-*•\d])/)) {
      if (part && part.length + para.length + 2 > max - 200) {
        blocks.push(`[${label}] ${f.titulo} (parte ${n++})\n${part}`)
        part = ''
      }
      part += (part ? '\n' : '') + para.slice(0, max - 200)
    }
    if (part) blocks.push(`[${label}] ${f.titulo} (parte ${n})\n${part}`)
  }
  const chunks: string[] = []
  let cur = ''
  for (const b of blocks) {
    if (cur && cur.length + b.length + 2 > max) {
      chunks.push(cur)
      cur = ''
    }
    cur += (cur ? '\n\n' : '') + b
  }
  if (cur) chunks.push(cur)
  return chunks
}

const TIPOS: UnifTipo[] = ['norma', 'referencia', 'descartar']
const ACCIONES: UnifAccion[] = ['nueva', 'modificar', 'ya_existe', 'retirar']

function str(v: unknown, max: number): string {
  const t = typeof v === 'string' ? v.trim() : ''
  return t.toLowerCase() === 'null' ? '' : t.slice(0, max)
}

function grav(v: unknown): Gravedad {
  const g = str(v, 10).toLowerCase()
  return g === 'alta' || g === 'baja' ? g : 'media'
}

/**
 * Limpia la lista que devuelve la IA: tipos válidos, fuentes que existen (traduce F1, F2… a ids
 * reales), normas activas que existen, sin puntos vacíos ni repetidos.
 */
export function normalizeUnifItems(raw: unknown, labels: Map<string, string>, normas: Pick<Norma, 'code' | 'estado'>[]): UnifItem[] {
  const list = raw && typeof raw === 'object' && Array.isArray((raw as { items?: unknown }).items) ? ((raw as { items: unknown[] }).items as unknown[]) : []
  const byLabel = new Map<string, string>()
  labels.forEach((label, id) => byLabel.set(label.toUpperCase(), id))
  const activas = new Set(normas.filter((n) => n.estado === 'activa').map((n) => n.code.toUpperCase()))
  const seen = new Set<string>()
  const out: UnifItem[] = []
  for (const x of list) {
    if (!x || typeof x !== 'object') continue
    const o = x as Record<string, unknown>
    const regla = str(o.regla, 600)
    if (regla.length < 5) continue
    const key = squashText(regla)
    if (seen.has(key)) continue
    seen.add(key)
    const tipoRaw = str(o.tipo, 20).toLowerCase()
    const tipo: UnifTipo = (TIPOS as string[]).includes(tipoRaw) ? (tipoRaw as UnifTipo) : 'referencia'
    const fuentes = Array.from(
      new Set(
        (Array.isArray(o.fuentes) ? o.fuentes : [])
          .map((f) => byLabel.get(String(f).replace(/[[\]\s]/g, '').toUpperCase()))
          .filter((f): f is string => Boolean(f))
      )
    )
    const normaCode = str(o.norma, 40).toUpperCase()
    const norma = normaCode && activas.has(normaCode) ? normaCode : null
    const accRaw = str(o.accion, 20).toLowerCase()
    let accion: UnifAccion = (ACCIONES as string[]).includes(accRaw) ? (accRaw as UnifAccion) : 'nueva'
    if (accion !== 'nueva' && !norma) accion = 'nueva'
    const fecha = /^\d{4}-\d{2}-\d{2}$/.test(str(o.fecha, 10)) ? str(o.fecha, 10) : null
    const accionFinal: UnifAccion = tipo === 'norma' || accion === 'retirar' ? accion : 'nueva'
    out.push({
      id: `i${out.length + 1}`,
      tipo,
      regla,
      area: str(o.area, 60),
      canal: str(o.canal, 30) || 'todos',
      gravedad: grav(o.gravedad),
      fecha,
      fuentes,
      accion: accionFinal,
      norma: tipo === 'norma' || accionFinal === 'retirar' ? norma : null,
      motivo: str(o.motivo, 400),
      contexto: str(o.contexto, 500),
      como_comprobar: str(o.como_comprobar, 500),
      original: null,
      decision: 'pendiente',
    })
  }
  return out
}

/** Las referencias que se le pasan al auditor (no son normas: ayudan a entender las conversaciones). */
export function referenciasText(refs: Pick<Referencia, 'texto'>[], max = 8000): string {
  let out = ''
  for (const r of refs) {
    const line = `- ${r.texto}\n`
    if (out.length + line.length > max) break
    out += line
  }
  return out.trim()
}

/* ───────────── Paso «Entender y mejorar» ───────────── */

/** Cuántos puntos revisa la IA por llamada en el paso de enriquecer (la respuesta lleva contexto y cómo comprobar de cada uno). */
export const ENRICH_BATCH = 18

/** id del punto que representa una norma activa al volver a revisarlas todas. */
export const activaItemId = (code: string) => `a-${code}`

/**
 * Al revisar todas las normas: cada norma activa entra como un punto más para que la IA la vuelva
 * a leer con el cerebro delante. Las que ya tienen un punto propio (porque una fuente nueva las
 * modifica) no se duplican; las fuentes de los puntos «ya existe» se pasan a la norma.
 */
export function normasActivasComoPuntos(normas: Norma[], items: UnifItem[]): { items: UnifItem[]; activas: Set<string> } {
  const conPunto = new Set(items.filter((i) => i.norma && i.accion !== 'ya_existe').map((i) => i.norma as string))
  const fuentesYa = new Map<string, string[]>()
  for (const i of items) if (i.norma && i.accion === 'ya_existe') fuentesYa.set(i.norma, [...(fuentesYa.get(i.norma) || []), ...i.fuentes])
  const activas = new Set<string>()
  const out: UnifItem[] = items.filter((i) => !(i.accion === 'ya_existe' && i.norma))
  for (const n of normas) {
    if (n.estado !== 'activa' || conPunto.has(n.code)) continue
    const id = activaItemId(n.code)
    activas.add(id)
    out.push({
      id,
      tipo: 'norma',
      regla: n.regla,
      area: n.area || '',
      canal: n.canal || 'todos',
      gravedad: n.gravedad,
      fecha: null,
      fuentes: Array.from(new Set(fuentesYa.get(n.code) || [])),
      accion: 'ya_existe',
      norma: n.code,
      motivo: '',
      contexto: n.contexto || '',
      como_comprobar: n.como_comprobar || '',
      original: null,
      decision: 'pendiente',
    })
  }
  return { items: out, activas }
}

/** Los puntos que pasan por el paso de enriquecer: nada de lo que sobra, ni lo que ya existe y no se está revisando. */
export function puntosParaEnriquecer(items: UnifItem[], activas: Set<string>): UnifItem[] {
  return items.filter((i) => i.tipo !== 'descartar' && !(i.accion === 'ya_existe' && !activas.has(i.id)))
}

export function enrichBatches(items: UnifItem[], size = ENRICH_BATCH): UnifItem[][] {
  const out: UnifItem[][] = []
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size))
  return out
}

/** Lo que ve la IA de cada punto: su id, para devolverlo igual. */
export function puntoParaIA(i: UnifItem, extra?: { datos?: string | null; aviso?: string | null }): Record<string, unknown> {
  return {
    ...(extra?.datos ? { datos_reales: extra.datos } : {}),
    ...(extra?.aviso ? { aviso_cambio: extra.aviso } : {}),
    n: i.id,
    tipo: i.tipo,
    regla: i.regla,
    area: i.area,
    canal: i.canal,
    gravedad: i.gravedad,
    ...(i.norma ? { norma_activa: i.norma, accion: i.accion } : {}),
    ...(i.contexto ? { contexto: i.contexto } : {}),
    ...(i.como_comprobar ? { como_comprobar: i.como_comprobar } : {}),
    ...(i.motivo ? { motivo_previo: i.motivo } : {}),
  }
}

/**
 * Mezcla la respuesta de la IA del paso «Entender y mejorar» con los puntos de partida. Lo que la IA
 * no devuelve se queda como estaba (nunca se pierde un punto). Una norma activa que la IA no
 * considera norma sale como «retirar»; si solo mejora su contexto, como «modificar» (se aplica en el sitio).
 */
export function applyEnriched(
  base: UnifItem[],
  raw: unknown,
  normas: Pick<Norma, 'code' | 'estado'>[],
  activas: Set<string>
): { items: UnifItem[]; mejorados: number; sinRespuesta: number } {
  const list = raw && typeof raw === 'object' && Array.isArray((raw as { items?: unknown }).items) ? ((raw as { items: unknown[] }).items as unknown[]) : Array.isArray(raw) ? raw : []
  const byN = new Map<string, Record<string, unknown>>()
  for (const x of list) {
    if (x && typeof x === 'object') {
      const o = x as Record<string, unknown>
      const n = str(o.n, 40)
      if (n) byN.set(n, o)
    }
  }
  const vivas = new Set(normas.filter((n) => n.estado === 'activa').map((n) => n.code.toUpperCase()))
  let mejorados = 0
  let sinRespuesta = 0
  const out = base.map((b): UnifItem => {
    const o = byN.get(b.id)
    if (!o) {
      sinRespuesta++
      return b
    }
    const esActiva = activas.has(b.id)
    const tipoRaw = str(o.tipo, 20).toLowerCase()
    let tipo: UnifTipo = (TIPOS as string[]).includes(tipoRaw) ? (tipoRaw as UnifTipo) : b.tipo
    const reglaNueva = str(o.regla, 600)
    const regla = reglaNueva.length >= 5 ? reglaNueva : b.regla
    const code = str(o.norma, 40).toUpperCase()
    const norma = (code && vivas.has(code) ? code : null) ?? b.norma
    const accRaw = str(o.accion, 20).toLowerCase()
    let accion: UnifAccion = (ACCIONES as string[]).includes(accRaw) ? (accRaw as UnifAccion) : b.accion
    if (accion !== 'nueva' && !norma) accion = 'nueva'
    const cambiaTexto = squashText(regla) !== squashText(b.regla)
    const contexto = str(o.contexto, 500) || b.contexto
    const como = str(o.como_comprobar, 500) || b.como_comprobar
    const cambiaDetalle = contexto !== b.contexto || como !== b.como_comprobar

    if (esActiva) {
      // Una norma que ya está activa solo puede quedarse, mejorarse o retirarse
      if (tipo !== 'norma' || accion === 'retirar') {
        accion = 'retirar'
        if (tipo === 'norma') tipo = 'descartar'
      } else accion = cambiaTexto || cambiaDetalle ? 'modificar' : 'ya_existe'
    } else if (tipo === 'norma' && accion === 'retirar') {
      tipo = 'descartar'
    } else if (tipo !== 'norma' && accion !== 'retirar') {
      accion = 'nueva'
    }
    if (tipo === 'norma' && accion === 'ya_existe' && b.accion !== 'ya_existe') accion = 'nueva'

    const mejoro = tipo !== b.tipo || cambiaTexto || cambiaDetalle
    if (mejoro) mejorados++
    return {
      ...b,
      tipo,
      regla,
      area: str(o.area, 60) || b.area,
      canal: str(o.canal, 30) || b.canal,
      gravedad: o.gravedad == null ? b.gravedad : grav(o.gravedad),
      accion,
      norma: tipo === 'norma' || accion === 'retirar' ? norma : null,
      motivo: str(o.motivo, 400) || b.motivo,
      contexto,
      como_comprobar: como,
      original: cambiaTexto ? b.original ?? b.regla : b.original,
    }
  })
  // La IA a veces deja dos normas iguales tras reescribirlas: la segunda sobra
  const vistas = new Set<string>()
  for (const i of out) {
    if (i.tipo !== 'norma' || i.accion === 'ya_existe' || i.accion === 'retirar') continue
    const k = squashText(i.regla)
    if (vistas.has(k)) {
      i.tipo = 'descartar'
      i.motivo = i.motivo || 'Repetida: otra norma dice lo mismo.'
    } else vistas.add(k)
  }
  return { items: out, mejorados, sinRespuesta }
}
