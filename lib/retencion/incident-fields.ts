/**
 * Campos de una incidencia y su afectación. Sin base de datos ni servidor:
 * lo usan el webhook, los avisos, la guía descargable y la pantalla.
 */

export type Afectacion = 'total' | 'parcial' | 'conversacion' | 'ninguna'

/** De menos a más grave. El orden es el que usa la base de datos para comparar. */
export const AFECTACIONES: Afectacion[] = ['ninguna', 'conversacion', 'parcial', 'total']

export const AFECTACION_INFO: Record<Afectacion, { nombre: string; gravedad: string; cuando: string }> = {
  total: {
    nombre: 'Todo el proyecto',
    gravedad: 'Muy grave',
    cuando: 'El sistema no funciona para nadie: no contesta, no arranca o ha perdido la base de datos o la IA.',
  },
  parcial: {
    nombre: 'Una parte del proyecto',
    gravedad: 'Grave',
    cuando: 'Falla una función o un canal para varias personas (citas, WhatsApp, correos…), pero el resto sigue.',
  },
  conversacion: {
    nombre: 'Una conversación',
    gravedad: 'Moderada',
    cuando: 'Solo le ha pasado a una persona, una llamada o un mensaje. Los demás no lo notan.',
  },
  ninguna: {
    nombre: 'Nadie lo nota',
    gravedad: 'Leve',
    cuando: 'El sistema se ha recuperado solo o es una tarea interna. Ningún cliente lo ha notado.',
  },
}

/** Otras formas de decir lo mismo que se aceptan además de los cuatro valores. */
const SINONIMOS = new Map<string, Afectacion>([
  ['todo', 'total'],
  ['proyecto', 'total'],
  ['todo_el_proyecto', 'total'],
  ['critica', 'total'],
  ['parte', 'parcial'],
  ['una_parte', 'parcial'],
  ['una_parte_del_proyecto', 'parcial'],
  ['una_conversacion', 'conversacion'],
  ['solo_una_conversacion', 'conversacion'],
  ['una_llamada', 'conversacion'],
  ['ninguno', 'ninguna'],
  ['nadie', 'ninguna'],
  ['nadie_lo_nota', 'ninguna'],
])

export function normalizeAfectacion(raw: unknown): Afectacion | null {
  if (typeof raw !== 'string') return null
  const k = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[\s-]+/g, '_')
  return (AFECTACIONES as string[]).includes(k) ? (k as Afectacion) : SINONIMOS.get(k) ?? null
}

/** 0 = no se sabe; 4 = todo el proyecto. */
export function afectacionRank(a: Afectacion | null | undefined): number {
  return a ? AFECTACIONES.indexOf(a) + 1 : 0
}

/** Se vuelve a avisar de una incidencia ya abierta solo si pasa a afectar a una parte o a todo. */
export function afectacionEmpeora(antes: Afectacion | null, ahora: Afectacion | null): boolean {
  return afectacionRank(ahora) > afectacionRank(antes) && afectacionRank(ahora) >= afectacionRank('parcial')
}

export type IncidentFields = {
  /** Lo que devolvió el sistema, tal cual (con sus saltos de línea) */
  error: string
  explicacion: string | null
  posibleSolucion: string | null
  afectacion: Afectacion | null
  afectacionDetalle: string | null
}

const MAX_TEXTO = 4000

function rec(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}
}

/** Texto de un campo: si mandan una lista, un punto por línea; si mandan un objeto, su JSON. */
function texto(v: unknown): string {
  if (v == null) return ''
  if (typeof v === 'string') return v.trim()
  if (Array.isArray(v)) return v.map(texto).filter(Boolean).join('\n')
  if (typeof v === 'object') return Object.keys(v).length ? JSON.stringify(v, null, 2) : ''
  return String(v)
}

const corto = (v: unknown): string | null => texto(v).slice(0, MAX_TEXTO) || null

export function parseIncidentPayload(body: unknown): IncidentFields & {
  clientId: string | null
  /** Qué falta o no se ha entendido. No impide guardar la incidencia. */
  avisos: string[]
} {
  const o = rec(body)
  const error = texto(o.error ?? o.mensaje ?? o.message ?? o.incidencia)
  const clientId = texto(o.client_id ?? o.proyecto_id ?? o.project_id ?? o.clientId) || null
  const explicacion = corto(o.explicacion ?? o.explicacion_error)
  const posibleSolucion = corto(o.posible_solucion ?? o.solucion)

  // La afectación puede venir como texto o como { nivel, detalle }
  const objeto = rec(o.afectacion)
  const nivelRaw = Object.keys(objeto).length ? objeto.nivel : o.afectacion
  const afectacion = normalizeAfectacion(nivelRaw)
  const nivelNoEntendido = !afectacion && texto(nivelRaw) ? texto(nivelRaw) : ''
  const afectacionDetalle = corto([nivelNoEntendido, texto(o.afectacion_detalle ?? objeto.detalle)])

  const avisos: string[] = []
  if (!explicacion) avisos.push('Falta explicacion: qué ha pasado, en palabras sencillas')
  if (!posibleSolucion) avisos.push('Falta posible_solucion: qué se puede hacer para arreglarlo')
  if (nivelNoEntendido) avisos.push(`afectacion no reconocida: usa ${[...AFECTACIONES].reverse().join(', ')}`)
  else if (!afectacion) avisos.push(`Falta afectacion: ${[...AFECTACIONES].reverse().join(', ')}`)

  return { error, clientId, explicacion, posibleSolucion, afectacion, afectacionDetalle, avisos }
}

/** «Muy grave · Todo el proyecto — nadie recibe respuesta». Null si no se sabe. */
export function afectacionTexto(a: Afectacion | null, detalle: string | null): string | null {
  const nivel = a ? `${AFECTACION_INFO[a].gravedad} · ${AFECTACION_INFO[a].nombre}` : ''
  return [nivel, detalle || ''].filter(Boolean).join(' — ') || null
}

const recorta = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s)

/** Cuerpo del aviso: primero a qué afecta y qué ha pasado; el error original, al final. */
export function incidentAlertText(i: IncidentFields): string {
  const afecta = afectacionTexto(i.afectacion, i.afectacionDetalle)
  const partes = [
    afecta && `Afectación: ${recorta(afecta, 300)}`,
    i.explicacion && `Qué ha pasado: ${recorta(i.explicacion, 500)}`,
    i.posibleSolucion && `Posible solución: ${recorta(i.posibleSolucion, 500)}`,
  ].filter(Boolean)
  if (!partes.length) return recorta(i.error, 500)
  return [...partes, `Error: ${recorta(i.error.replace(/\s+/g, ' '), 300)}`].join('\n\n')
}

/** Ejemplo de envío, el mismo en la guía, en la pantalla y en el GET del webhook. */
export function incidentExample(clientId: string) {
  return {
    client_id: clientId,
    error: 'TimeoutError: connect ETIMEDOUT 10.0.0.12:443\n    at guardarCita (/app/src/citas.ts:84:11)',
    explicacion: 'El asistente no pudo guardar la cita porque el calendario no respondió a tiempo.',
    posible_solucion: 'Comprobar que el calendario funciona y que su clave no ha caducado. Después, volver a guardar la cita.',
    afectacion: 'parcial' as Afectacion,
    afectacion_detalle: 'No se guarda ninguna cita desde las 10:15. El resto del asistente contesta con normalidad.',
  }
}
