import { EXTRACT_SYSTEM_PROMPT, extractJson, mergeFacts, normalizeFacts } from './brain-format'
import { qaChat, type ChatUsage } from './llm'
import type { BrainFacts } from './types'

/**
 * Lectura de un trozo de las fuentes con la IA. Si la respuesta llega cortada o no es un JSON válido, el
 * trozo se parte en dos y cada mitad se lee por separado (hasta tres veces): así un trozo difícil no deja
 * un hueco, solo cuesta una llamada más. Lo que aun así no se pueda leer se devuelve en `perdidas`
 * (las fuentes que iban en ese trozo) para que el siguiente rastreo las vuelva a leer.
 */

export type ChatFn = typeof qaChat

export type TrozoResultado = {
  facts: BrainFacts | null
  /** Etiquetas de las fuentes que no se pudieron leer, aun partiendo el trozo. */
  perdidas: string[]
  /** Cuántas veces hubo que partir el trozo. */
  partidos: number
  motivo: string
}

class Cortado extends Error {}

/** Las fuentes que hay en un trozo (lo que sigue a «--- » en cada cabecera). */
export function etiquetasDe(texto: string): string[] {
  const out: string[] = []
  const re = /^--- (.+?)(?: \((?:parte|continuación)[^)]*\))? ---$/gm
  let m: RegExpExecArray | null
  while ((m = re.exec(texto))) if (!out.includes(m[1])) out.push(m[1])
  return out
}

/** Parte un trozo en dos mitades de tamaño parecido, por el límite entre fuentes (o por líneas si es una sola). */
export function partirTrozo(texto: string, minimo = 12_000): [string, string] | null {
  if (texto.length < minimo) return null
  const bloques = texto.split(/\n\n(?=--- )/)
  if (bloques.length >= 2) {
    let acumulado = 0
    let corte = 1
    for (let i = 0; i < bloques.length - 1; i++) {
      acumulado += bloques[i].length + 2
      corte = i + 1
      if (acumulado >= texto.length / 2) break
    }
    return [bloques.slice(0, corte).join('\n\n'), bloques.slice(corte).join('\n\n')]
  }
  const lineas = texto.split('\n')
  const cabecera = /^--- .+ ---$/.test(lineas[0] || '') ? lineas[0] : ''
  const cuerpo = cabecera ? lineas.slice(1) : lineas
  const medio = Math.floor(cuerpo.length / 2)
  if (medio < 1) return null
  const segunda = cuerpo.slice(medio).join('\n')
  return [[cabecera, ...cuerpo.slice(0, medio)].filter(Boolean).join('\n'), cabecera ? `${cabecera.replace(/ ---$/, ' (continuación) ---')}\n${segunda}` : segunda]
}

export async function extraerTrozo(args: {
  chunk: string
  projectName: string
  indice: number
  total: number
  signal?: AbortSignal
  chat?: ChatFn
  onUsage?: (u: ChatUsage) => void
  /** Cuenta lo que pasa con cada llamada (cuánto tardó, si llegó cortada…) para que el registro no se quede mudo. */
  onEvento?: (texto: string) => void
  /** Profundidad de partido (interno). */
  nivel?: number
}): Promise<TrozoResultado> {
  const chat = args.chat || qaChat
  const nivel = args.nivel ?? 0
  let motivo = ''
  for (let intento = 0; intento < 2; intento++) {
    try {
      const t0 = Date.now()
      const out = await chat(
        [
          { role: 'system', content: EXTRACT_SYSTEM_PROMPT },
          { role: 'user', content: `Proyecto: ${args.projectName}\nTrozo ${args.indice} de ${args.total}\n\n${args.chunk}` },
        ],
        // Con 16.000 un trozo denso (el prompt y las herramientas del MCP) se cortaba y había que releerlo a trozos
        { json: true, maxTokens: 32_000, effort: 'low', signal: args.signal, para: `leer el trozo ${args.indice} de ${args.total}` }
      )
      args.onUsage?.(out.usage)
      const seg = Math.round((Date.now() - t0) / 1000)
      args.onEvento?.(`Trozo ${args.indice}${nivel ? ` (parte, nivel ${nivel})` : ''}: la IA respondió en ${seg < 90 ? `${seg} s` : `${Math.floor(seg / 60)} min ${seg % 60} s`} (${out.usage.tokens_out} tokens de salida${out.finish === 'length' ? ', CORTADA por el tope' : ''})`)
      // La respuesta se cortó por el tope de tokens: repetirla igual daría lo mismo; hay que partir el trozo.
      if (out.finish === 'length') throw new Cortado('La respuesta de la IA se cortó')
      return { facts: normalizeFacts(extractJson(out.text)), perdidas: [], partidos: 0, motivo: '' }
    } catch (e) {
      if (args.signal?.aborted) throw e
      motivo = e instanceof Error ? e.message : String(e)
      args.onEvento?.(`Trozo ${args.indice}: ${e instanceof Cortado ? 'la respuesta llegó cortada' : `no se pudo leer (${motivo.slice(0, 100)})`}. ${nivel < 3 ? 'Se parte en dos y se lee cada mitad.' : 'Se deja para el próximo rastreo.'}`)
      if (e instanceof Cortado || /JSON/i.test(motivo)) break
    }
  }
  const mitades = nivel < 3 ? partirTrozo(args.chunk) : null
  if (!mitades) return { facts: null, perdidas: etiquetasDe(args.chunk), partidos: 0, motivo }
  const partes: TrozoResultado[] = []
  for (const m of mitades) partes.push(await extraerTrozo({ ...args, chunk: m, nivel: nivel + 1 }))
  const buenos = partes.map((p) => p.facts).filter((f): f is BrainFacts => Boolean(f))
  return {
    facts: buenos.length ? mergeFacts(buenos) : null,
    perdidas: Array.from(new Set(partes.flatMap((p) => p.perdidas))),
    partidos: 1 + partes.reduce((a, p) => a + p.partidos, 0),
    motivo: partes.find((p) => p.motivo)?.motivo || motivo,
  }
}
