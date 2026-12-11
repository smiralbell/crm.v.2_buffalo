import { AsyncLocalStorage } from 'async_hooks'

/**
 * El registro detallado de todo lo que hace Retención. Quien lanza un trabajo (rastreo, filtro de normas,
 * búsqueda de cambios o vigilancia) lo envuelve en `conRegistro`, y a partir de ahí cualquier cosa que pase
 * por debajo (cada llamada a la IA, al MCP o a la base de conocimiento) queda apuntada sin tener que ir
 * pasando el registro de función en función.
 *
 * El registro está pensado para copiarlo y enseñárselo a quien depure: nunca lleva teléfonos, correos ni DNI.
 */

export type NivelRegistro = 'info' | 'ok' | 'aviso' | 'error'

export type DestinoRegistro = {
  escribir: (nivel: NivelRegistro, texto: string) => void
  /** Si se puede copiar lo que contesta la IA. En la vigilancia no: habla de personas. */
  contenido: boolean
}

const actual = new AsyncLocalStorage<DestinoRegistro>()

/** Tacha teléfonos, correos y DNI. No toca fechas, importes ni identificadores con letras. */
export function ocultarPersonales(texto: string): string {
  return texto
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[correo]')
    .replace(/\b[XYZ]?\d{7,8}-?[A-Z]\b/g, '[DNI]')
    .replace(/\+\d[\d ().-]{7,16}\d/g, '[teléfono]')
    .replace(/(?<![\d.,-])[6-9]\d{2}[ .]?\d{3}[ .]?\d{3}(?![\d.,-]\d|\d)/g, '[teléfono]')
    // Con otros grupos («91.123.45.67», «915 71 17 87»): solo si en total son nueve cifras
    .replace(/(?<![\d.,-])[6-9]\d{1,2}(?:[ .-]\d{2,3}){2,3}(?![.,-]?\d)/g, (m) => (m.replace(/\D/g, '').length === 9 ? '[teléfono]' : m))
    .replace(/(?<![\d.,]|[0-9a-f]{4}-)\d{10,15}(?!\d|[.,]\d)/g, '[número]')
}

export function conRegistro<T>(destino: DestinoRegistro, fn: () => Promise<T>): Promise<T> {
  return actual.run(destino, fn)
}

/** Apunta una línea en el registro del trabajo en curso. Fuera de uno no hace nada, y nunca rompe nada. */
export function anotar(texto: string, nivel: NivelRegistro = 'info'): void {
  try {
    actual.getStore()?.escribir(nivel, ocultarPersonales(texto))
  } catch {
    // El registro es un extra: si falla, el trabajo sigue
  }
}

/** Como `anotar`, pero solo donde se puede copiar el contenido (respuestas de la IA, del MCP…). */
export function anotarContenido(titulo: string, contenido: string, max = 1500): void {
  if (!actual.getStore()?.contenido) return
  const t = contenido.replace(/\s+/g, ' ').trim()
  anotar(`${titulo}: ${t.slice(0, max)}${t.length > max ? ` … (${t.length - max} caracteres más)` : ''}`)
}

/**
 * Los argumentos de una llamada al MCP. Donde no se puede copiar contenido solo se ven los que parecen un
 * identificador (cortos y sin espacios), que es lo que hace falta para localizar la conversación o la llamada.
 */
export function resumirArgumentos(args: Record<string, unknown>): string {
  const contenido = Boolean(actual.getStore()?.contenido)
  return Object.entries(args)
    .map(([k, v]) => {
      const s = typeof v === 'string' ? v : (JSON.stringify(v) ?? '')
      if (contenido) return `${k}: ${s.length > 200 ? `${s.slice(0, 200)}…` : s}`
      return /\s/.test(s) || s.length > 60 ? `${k}: (texto de ${s.length} caracteres)` : `${k}: ${s}`
    })
    .join(', ')
}

/** «8,2 s» o «3 min 20 s». */
export function tardo(desde: number): string {
  const ms = Date.now() - desde
  if (ms < 1000) return `${ms} ms`
  if (ms < 90_000) return `${(ms / 1000).toFixed(1).replace('.', ',')} s`
  return `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s`
}

export const coste = (usd: number | null | undefined) => (usd == null ? 'coste sin dato' : `${usd.toFixed(4).replace('.', ',')} $`)
