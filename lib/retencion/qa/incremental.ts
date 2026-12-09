import { createHash } from 'crypto'
import type { BrainFacts } from './types'

/**
 * Rastreo incremental del cerebro: en vez de volver a leerlo todo, se lee solo lo que ha cambiado
 * desde la última versión (commits nuevos del repositorio, bloques del CRM o del MCP con otro
 * contenido) y se junta con lo que ya se sabía. Lo que venía de un archivo cambiado o borrado se
 * quita antes de juntar, para que no quede información vieja.
 */

/**
 * Huella de un texto, para saber si cambió sin guardarlo. Las fechas y horas no cuentan: un «resumen» que
 * solo cambia de hora no es una novedad (si no, el rastreo diario leería lo mismo cada día).
 */
export function hashText(text: string): string {
  const estable = text
    .replace(/\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?/g, 'FECHA')
    .replace(/\b1[5-9]\d{11}\b/g, 'FECHA')
  return createHash('sha1').update(estable).digest('hex').slice(0, 20)
}

/** Estado guardado tras cada rastreo, para el siguiente. */
export type SpiderState = {
  /** Repositorio y rama que se leyeron (si cambian, el repositorio se lee entero). */
  repo_ref: string | null
  /** Último commit leído. */
  repo_sha: string | null
  /** Huella de cada bloque del CRM y del MCP, por su etiqueta. */
  blocks: Record<string, string>
  /**
   * Lo que se intentó leer y no se pudo (un archivo que GitHub no dio, un trozo que la IA no entendió).
   * El siguiente rastreo, aunque sea «solo lo nuevo», lo vuelve a leer: etiquetas de bloque o `repo/ruta`.
   */
  reintentar: string[]
}

export const emptyState = (): SpiderState => ({ repo_ref: null, repo_sha: null, blocks: {}, reintentar: [] })

export function parseState(v: unknown): SpiderState {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
  const blocks = o.blocks && typeof o.blocks === 'object' ? (o.blocks as Record<string, unknown>) : {}
  return {
    repo_ref: typeof o.repo_ref === 'string' ? o.repo_ref : null,
    repo_sha: typeof o.repo_sha === 'string' ? o.repo_sha : null,
    blocks: Object.fromEntries(Object.entries(blocks).filter((e): e is [string, string] => typeof e[1] === 'string')),
    reintentar: Array.isArray(o.reintentar) ? (o.reintentar as unknown[]).filter((x): x is string => typeof x === 'string').slice(0, 500) : [],
  }
}

export const repoRef = (source: string, branch: string | null) => `${source.trim()}#${(branch || '').trim()}`

/**
 * Separa los bloques que cambiaron de los que siguen igual, comparando su huella con la del
 * rastreo anterior. `quitados` son las etiquetas que había antes y ya no están.
 */
export function changedBlocks<T extends { label: string; text: string }>(
  blocks: T[],
  prev: Record<string, string>,
  prefix: string
): { cambiados: T[]; iguales: number; quitados: string[]; hashes: Record<string, string> } {
  const hashes: Record<string, string> = {}
  const cambiados: T[] = []
  let iguales = 0
  for (const b of blocks) {
    const h = hashText(b.text)
    hashes[b.label] = h
    if (prev[b.label] === h) iguales++
    else cambiados.push(b)
  }
  const quitados = Object.keys(prev).filter((k) => k.startsWith(prefix) && !(k in hashes))
  return { cambiados, iguales, quitados, hashes }
}

/** Una fuente citada, sin «(parte 2)» ni «:42» al final, en minúsculas y con barras normales. */
export const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/\\/g, '/')
    .replace(/\s*\(parte \d+\)\s*$/, '')
    .replace(/:\d+(?:[-–]\d+)?\s*$/, '')
    .trim()

/** Las etiquetas del CRM y del MCP no son rutas: «MCP PREICO · resumen()». */
const esEtiqueta = (c: string) => /^(crm|mcp)\b/.test(c) || c.includes(' · ')

/**
 * ¿Esta fuente de un hecho apunta a alguna de las claves que cambiaron? Una ruta solo coincide si es el
 * mismo archivo (entera o terminando en «/ruta»): cambiar `package.json` no toca lo que se sabe de
 * `apps/web/package.json`, y «src» suelto no basta para dar por afectado nada.
 */
export function fuenteAfectada(fuente: string, claves: string[]): boolean {
  const f = norm(fuente)
  if (f.length < 3) return false
  return claves.some((k) => {
    const c = norm(k)
    if (c.length < 3) return false
    if (esEtiqueta(c)) return f === c || f.includes(c) || (f.length >= 8 && c.includes(f))
    if (f === c || f.endsWith(`/${c}`)) return true
    // La IA citó el archivo con menos ruta («agents/voz.ts» en vez de «src/agents/voz.ts»).
    return f.length >= 5 && c.endsWith(`/${f}`)
  })
}

/**
 * Quita del conocimiento anterior lo que salía SOLO de fuentes que han cambiado o se han borrado
 * (lo nuevo se vuelve a leer). Si algo tiene además otras fuentes que siguen igual, se queda con
 * esas. Lo que no dice de dónde sale se conserva.
 */
export function pruneFacts(facts: BrainFacts, claves: string[]): { facts: BrainFacts; quitados: number } {
  if (!claves.length) return { facts, quitados: 0 }
  let quitados = 0
  const prune = <T extends { fuentes: string[] }>(list: T[]): T[] =>
    list.flatMap((it) => {
      if (!it.fuentes?.length) return [it]
      const quedan = it.fuentes.filter((f) => !fuenteAfectada(f, claves))
      if (quedan.length) return [{ ...it, fuentes: quedan }]
      quitados++
      return []
    })
  return {
    facts: {
      ...facts,
      entradas: prune(facts.entradas),
      agentes: prune(facts.agentes),
      herramientas: prune(facts.herramientas),
      flujos: prune(facts.flujos),
      modelos: prune(facts.modelos),
      integraciones: prune(facts.integraciones),
      modos: prune(facts.modos),
      conocimiento: prune(facts.conocimiento),
      normas_propuestas: facts.normas_propuestas.filter((n) => {
        const fuera = n.origen && fuenteAfectada(n.origen, claves)
        if (fuera) quitados++
        return !fuera
      }),
    },
    quitados,
  }
}

/** Hechos guardados de una versión anterior, sin romperse si faltan listas. */
export function factsOrNull(v: unknown): BrainFacts | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  const list = (k: string) => (Array.isArray(o[k]) ? (o[k] as never[]) : [])
  return {
    identidad: list('identidad'),
    objetivos: list('objetivos'),
    entradas: list('entradas'),
    agentes: list('agentes'),
    herramientas: list('herramientas'),
    flujos: list('flujos'),
    modelos: list('modelos'),
    integraciones: list('integraciones'),
    modos: list('modos'),
    conocimiento: list('conocimiento'),
    normas_propuestas: list('normas_propuestas'),
  }
}
