import { z } from 'zod'
import { CLAVES_AREA, CLAVES_TIPO, requisitosPara, type Requisito, type TipoProyecto } from './requisitos'

/**
 * La ficha viva de una reunión. Todo lo de aquí es puro: la IA propone un cambio y estas reglas
 * deciden qué se acepta. Lo que toca una persona no lo vuelve a cambiar la IA.
 */

export const TIPOS_DATO = [
  { clave: 'explicacion', nombre: 'Lo que explica' },
  { clave: 'proceso', nombre: 'Procesos' },
  { clave: 'problema', nombre: 'Problemas' },
  { clave: 'herramienta', nombre: 'Herramientas' },
  { clave: 'funcionalidad', nombre: 'Funcionalidades que pide' },
  { clave: 'volumen', nombre: 'Volúmenes' },
  { clave: 'regla', nombre: 'Reglas de negocio' },
  { clave: 'excepcion', nombre: 'Excepciones' },
  { clave: 'decision', nombre: 'Decisiones' },
  { clave: 'contradiccion', nombre: 'Contradicciones' },
  { clave: 'falta', nombre: 'Información que falta' },
] as const
export type TipoDato = (typeof TIPOS_DATO)[number]['clave']
const CLAVES_DATO = TIPOS_DATO.map((t) => t.clave) as [TipoDato, ...TipoDato[]]

export type Dato = {
  id: string
  tipo: TipoDato
  texto: string
  /** Etiqueta de quien lo dice */
  quien: string | null
  segs: number[]
  manual: boolean
  quitado: boolean
}

export type ClasePregunta = 'bloqueo' | 'contradiccion' | 'contexto'
export type Pregunta = {
  id: string
  texto: string
  motivo: string
  clase: ClasePregunta
  requisito: string | null
  segs: number[]
  estado: 'abierta' | 'respondida' | 'descartada' | 'sustituida'
  /** Pospuesta: no se enseña hasta esta hora */
  hasta: string | null
  respuesta: string | null
  manual: boolean
}

export type Viabilidad = 'probado' | 'documentado' | 'incierto' | 'bloqueado'
export type Integracion = {
  id: string
  programa: string
  operacion: string
  segs: number[]
  /** null: todavía sin investigar */
  viabilidad: Viabilidad | null
  /** Ficha de la biblioteca de APIs de donde sale la viabilidad */
  investigacion_id?: string
  manual: boolean
  quitada: boolean
}

export type Persona = { hablante: string; nombre: string; papel: 'cliente' | 'buffalo' | null; cargo: string | null; manual: boolean }

export type Ficha = {
  n: number
  tipos: TipoProyecto[]
  tipos_manual: boolean
  personas: Persona[]
  datos: Dato[]
  preguntas: Pregunta[]
  requisitos: Requisito[]
  integraciones: Integracion[]
}

export const fichaVacia = (): Ficha => ({ n: 0, tipos: [], tipos_manual: false, personas: [], datos: [], preguntas: [], requisitos: requisitosPara([], []), integraciones: [] })

/** Una ficha guardada con una versión anterior del CRM se completa con lo que falte. */
export function leerFicha(x: unknown): Ficha {
  if (!x || typeof x !== 'object') return fichaVacia()
  const f = { ...fichaVacia(), ...(x as Partial<Ficha>) }
  return { ...f, requisitos: requisitosPara(f.tipos, f.requisitos) }
}

// ——— Lo que propone la IA ———

// Un elemento mal formado se descarta; el resto de la respuesta vale
const lista = <T extends z.ZodTypeAny>(t: T) =>
  z
    .array(z.unknown())
    .catch([])
    .default([])
    .transform((xs) =>
      xs.flatMap((x): z.output<T>[] => {
        const p = t.safeParse(x)
        return p.success ? [p.data] : []
      })
    )
const texto = (n: number) => z.string().trim().min(1).transform((s) => s.slice(0, n))
const segs = z.array(z.coerce.number().int()).catch([]).default([])

export const ParcheSchema = z.object({
  personas: lista(z.object({ hablante: texto(80), nombre: z.string().trim().max(80).nullable().catch(null), papel: z.enum(['cliente', 'buffalo']).nullable().catch(null), cargo: z.string().trim().max(80).nullable().catch(null) })),
  tipos: z.array(z.string()).catch([]).default([]).transform((xs) => xs.filter((x): x is TipoProyecto => (CLAVES_TIPO as string[]).includes(x))),
  datos_nuevos: lista(z.object({ tipo: z.enum(CLAVES_DATO), texto: texto(400), quien: z.string().nullable().catch(null), segs })),
  datos_cambiados: lista(z.object({ id: z.string(), texto: texto(400), segs })),
  datos_quitados: lista(z.string()),
  requisitos: lista(z.object({ id: z.string(), estado: z.enum(['falta', 'parcial', 'confirmado', 'no_aplica']), segs })),
  requisitos_nuevos: lista(z.object({ area: z.enum(CLAVES_AREA), texto: texto(160), estado: z.enum(['falta', 'parcial', 'confirmado']).catch('falta'), segs })),
  integraciones: lista(z.object({ programa: texto(80), operacion: texto(160), segs })),
  preguntas_respondidas: lista(z.object({ id: z.string(), respuesta: z.string().trim().max(400).nullable().catch(null), segs })),
  preguntas_quitadas: lista(z.string()),
  preguntas_nuevas: lista(z.object({ texto: texto(240), motivo: z.string().trim().max(240).catch(''), clase: z.enum(['bloqueo', 'contradiccion', 'contexto']).catch('contexto'), requisito: z.string().nullable().catch(null), segs })),
})
export type Parche = z.output<typeof ParcheSchema>

// ——— Reglas ———

const VACIAS = new Set('que qué como cómo para con los las del una uno unos unas por este esta esto ese esa cada son hay más mas muy sin sus nos les the cuando cuándo donde dónde cual cuál se si sí en de la el lo un al es ya y o a'.split(' '))
export const palabras = (s: string) =>
  new Set(
    s
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .split(/[^a-z0-9]+/)
      .filter((w) => w && !VACIAS.has(w) && (w.length > 2 || /\d/.test(w)))
      .map((w) => w.replace(/(es|s)$/, ''))
  )

/** ¿Dicen lo mismo? Con cifras distintas, nunca. */
export function parecidos(a: string, b: string): boolean {
  const x = palabras(a)
  const y = palabras(b)
  if (!x.size || !y.size) return a.trim().toLowerCase() === b.trim().toLowerCase()
  const cifras = (s: Set<string>) => Array.from(s).filter((w) => /\d/.test(w)).sort().join()
  if (cifras(x) !== cifras(y)) return false
  const comunes = Array.from(x).filter((w) => y.has(w)).length
  return comunes / Math.min(x.size, y.size) >= 0.75 && comunes / Math.max(x.size, y.size) >= 0.55
}

const unir = (a: number[], b: number[]) => Array.from(new Set([...a, ...b])).slice(-12)
const MAX_ABIERTAS = 12
const RANGO: Record<ClasePregunta, number> = { bloqueo: 0, contradiccion: 1, contexto: 2 }

export const prioridad = (p: Pick<Pregunta, 'clase'>): 'alta' | 'media' => (p.clase === 'contexto' ? 'media' : 'alta')

/** Abiertas y no pospuestas: primero lo que bloquea el proyecto, luego lo que no cuadra, luego el resto. */
export function preguntasEnCola(f: Ficha, ahora = new Date()): Pregunta[] {
  return f.preguntas
    .map((p, i) => ({ p, i }))
    .filter(({ p }) => p.estado === 'abierta' && !(p.hasta && new Date(p.hasta) > ahora))
    .sort((a, b) => RANGO[a.p.clase] - RANGO[b.p.clase] || a.i - b.i)
    .map(({ p }) => p)
}
export const preguntasVisibles = (f: Ficha, ahora = new Date()) => preguntasEnCola(f, ahora).slice(0, 3)

/** Aplica lo que propone la IA. `validos`: fragmentos que existen; un dato sin fragmento real no entra. */
export function aplicarParche(f: Ficha, p: Parche, validos: Set<number>): Ficha {
  let n = f.n
  const id = (letra: string) => `${letra}${++n}`
  const buenos = (xs: number[]) => xs.filter((s) => validos.has(s))

  // Personas: el nombre puesto a mano manda; uno propuesto no se borra con un vacío
  const personas = [...f.personas]
  for (const x of p.personas) {
    const i = personas.findIndex((y) => y.hablante === x.hablante)
    const previa = personas[i]
    if (previa?.manual) continue
    const nueva: Persona = { hablante: x.hablante, nombre: x.nombre || previa?.nombre || x.hablante, papel: x.papel ?? previa?.papel ?? null, cargo: x.cargo || previa?.cargo || null, manual: false }
    if (previa) personas[i] = nueva
    else personas.push(nueva)
  }

  const tipos = f.tipos_manual ? f.tipos : Array.from(new Set([...f.tipos, ...p.tipos])).slice(0, 4)

  const quitar = new Set(p.datos_quitados)
  const cambios = new Map(p.datos_cambiados.map((c) => [c.id, c]))
  const datos = f.datos.map((d) => {
    if (d.manual || d.quitado) return d
    if (quitar.has(d.id)) return { ...d, quitado: true }
    const c = cambios.get(d.id)
    return c ? { ...d, texto: c.texto, segs: unir(d.segs, buenos(c.segs)) } : d
  })
  for (const x of p.datos_nuevos) {
    const s = buenos(x.segs)
    if (!s.length && x.tipo !== 'falta') continue
    // Lo que ya está se refuerza; lo que alguien quitó no vuelve
    const i = datos.findIndex((d) => d.tipo === x.tipo && parecidos(d.texto, x.texto))
    if (i >= 0) {
      if (!datos[i].quitado) datos[i] = { ...datos[i], segs: unir(datos[i].segs, s) }
      continue
    }
    datos.push({ id: id('d'), tipo: x.tipo, texto: x.texto, quien: x.quien, segs: s, manual: false, quitado: false })
  }

  const reqs = new Map(p.requisitos.map((r) => [r.id, r]))
  const requisitos = requisitosPara(tipos, f.requisitos).map((r) => {
    const x = reqs.get(r.id)
    if (!x || r.manual) return r
    const s = buenos(x.segs)
    // Dar algo por confirmado exige señalar dónde se ha dicho
    if (x.estado === 'confirmado' && !s.length && !r.segs.length) return r
    return { ...r, estado: x.estado, segs: unir(r.segs, s) }
  })
  for (const x of p.requisitos_nuevos) {
    if (requisitos.filter((r) => r.propio).length >= 12 || requisitos.some((r) => parecidos(r.texto, x.texto))) continue
    const s = buenos(x.segs)
    requisitos.push({ id: id('r'), area: x.area, texto: x.texto, estado: x.estado === 'confirmado' && !s.length ? 'falta' : x.estado, segs: s, manual: false, propio: true })
  }

  const integraciones = [...f.integraciones]
  for (const x of p.integraciones) {
    const mismo = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()
    const i = integraciones.findIndex((y) => mismo(y.programa, x.programa) && parecidos(y.operacion, x.operacion))
    const s = buenos(x.segs)
    if (i >= 0) integraciones[i] = { ...integraciones[i], segs: unir(integraciones[i].segs, s) }
    else if (s.length) integraciones.push({ id: id('i'), programa: x.programa, operacion: x.operacion, segs: s, viabilidad: null, manual: false, quitada: false })
  }

  const resp = new Map(p.preguntas_respondidas.map((r) => [r.id, r]))
  const fuera = new Set(p.preguntas_quitadas)
  const sabido = new Set(requisitos.filter((r) => r.estado === 'confirmado' || r.estado === 'no_aplica').map((r) => r.id))
  const preguntas = f.preguntas.map((q): Pregunta => {
    if (q.estado !== 'abierta') return q
    const r = resp.get(q.id)
    if (r) return { ...q, estado: 'respondida', respuesta: r.respuesta || q.respuesta, segs: unir(q.segs, buenos(r.segs)) }
    if (q.manual) return q
    if (fuera.has(q.id)) return { ...q, estado: 'sustituida' }
    // Se ha confirmado justo lo que preguntaba
    if (q.requisito && sabido.has(q.requisito) && q.clase !== 'contradiccion') return { ...q, estado: 'respondida' }
    return q
  })
  for (const x of p.preguntas_nuevas) {
    if (preguntas.some((q) => q.estado !== 'sustituida' && parecidos(q.texto, x.texto))) continue
    if (x.requisito && x.clase === 'contexto' && (sabido.has(x.requisito) || preguntas.some((q) => q.requisito === x.requisito && q.estado !== 'sustituida' && q.estado !== 'respondida'))) continue
    preguntas.push({ id: id('p'), texto: x.texto, motivo: x.motivo, clase: x.clase, requisito: x.requisito, segs: buenos(x.segs), estado: 'abierta', hasta: null, respuesta: null, manual: false })
  }
  // Que no se acumulen: sobran las de contexto más antiguas
  let sobran = preguntas.filter((q) => q.estado === 'abierta').length - MAX_ABIERTAS
  for (let i = 0; i < preguntas.length && sobran > 0; i++) {
    const q = preguntas[i]
    if (q.estado !== 'abierta' || q.manual || q.clase !== 'contexto') continue
    preguntas[i] = { ...q, estado: 'sustituida' }
    sobran--
  }

  return { ...f, n, tipos, personas, datos, requisitos, integraciones, preguntas }
}

// ——— Lo que hace una persona ———

const t = z.string().trim().min(1)
export const AccionSchema = z.discriminatedUnion('que', [
  z.object({ que: z.literal('dato_editar'), id: t, texto: t.max(400) }),
  z.object({ que: z.literal('dato_quitar'), id: t }),
  z.object({ que: z.literal('dato_recuperar'), id: t }),
  z.object({ que: z.literal('dato_crear'), tipo: z.enum(CLAVES_DATO), texto: t.max(400), segs: z.array(z.number().int()).max(12).default([]) }),
  z.object({ que: z.literal('pregunta_respondida'), id: t, respuesta: z.string().trim().max(400).optional() }),
  z.object({ que: z.literal('pregunta_posponer'), id: t }),
  z.object({ que: z.literal('pregunta_descartar'), id: t }),
  z.object({ que: z.literal('pregunta_abrir'), id: t }),
  z.object({ que: z.literal('pregunta_editar'), id: t, texto: t.max(240) }),
  z.object({ que: z.literal('pregunta_crear'), texto: t.max(240) }),
  z.object({ que: z.literal('requisito'), id: t, estado: z.enum(['falta', 'parcial', 'confirmado', 'no_aplica']) }),
  z.object({ que: z.literal('requisito_crear'), area: z.enum(CLAVES_AREA), texto: t.max(160) }),
  z.object({ que: z.literal('persona'), hablante: t.max(80), nombre: t.max(80), papel: z.enum(['cliente', 'buffalo']).nullable() }),
  z.object({ que: z.literal('tipos'), tipos: z.array(z.enum(CLAVES_TIPO)).max(8) }),
  z.object({ que: z.literal('integracion_crear'), programa: t.max(80), operacion: t.max(160), segs: z.array(z.number().int()).max(12).default([]) }),
  z.object({ que: z.literal('integracion_quitar'), id: t }),
  z.object({ que: z.literal('integracion_recuperar'), id: t }),
])
export type Accion = z.input<typeof AccionSchema>

const POSPONER_MS = 10 * 60_000

export function aplicarAccion(f: Ficha, a: z.output<typeof AccionSchema>, ahora = new Date()): Ficha {
  const dato = (id: string, c: Partial<Dato>): Ficha => ({ ...f, datos: f.datos.map((d) => (d.id === id ? { ...d, ...c } : d)) })
  const pregunta = (id: string, c: Partial<Pregunta>): Ficha => ({ ...f, preguntas: f.preguntas.map((p) => (p.id === id ? { ...p, ...c } : p)) })
  switch (a.que) {
    case 'dato_editar':
      return dato(a.id, { texto: a.texto, manual: true })
    case 'dato_quitar':
      return dato(a.id, { quitado: true })
    case 'dato_recuperar':
      return dato(a.id, { quitado: false, manual: true })
    case 'dato_crear':
      return { ...f, n: f.n + 1, datos: [...f.datos, { id: `d${f.n + 1}`, tipo: a.tipo, texto: a.texto, quien: null, segs: a.segs, manual: true, quitado: false }] }
    case 'pregunta_respondida':
      return pregunta(a.id, { estado: 'respondida', respuesta: a.respuesta || null, manual: true })
    case 'pregunta_posponer':
      return pregunta(a.id, { hasta: new Date(ahora.getTime() + POSPONER_MS).toISOString() })
    case 'pregunta_descartar':
      return pregunta(a.id, { estado: 'descartada', manual: true })
    case 'pregunta_abrir':
      return pregunta(a.id, { estado: 'abierta', hasta: null })
    case 'pregunta_editar':
      return pregunta(a.id, { texto: a.texto, manual: true })
    case 'pregunta_crear':
      return {
        ...f,
        n: f.n + 1,
        preguntas: [...f.preguntas, { id: `p${f.n + 1}`, texto: a.texto, motivo: '', clase: 'contexto', requisito: null, segs: [], estado: 'abierta', hasta: null, respuesta: null, manual: true }],
      }
    case 'requisito':
      return { ...f, requisitos: f.requisitos.map((r) => (r.id === a.id ? { ...r, estado: a.estado, manual: true } : r)) }
    case 'requisito_crear':
      return { ...f, n: f.n + 1, requisitos: [...f.requisitos, { id: `r${f.n + 1}`, area: a.area, texto: a.texto, estado: 'falta', segs: [], manual: false, propio: true }] }
    case 'persona': {
      const previa = f.personas.find((p) => p.hablante === a.hablante)
      const nueva: Persona = { hablante: a.hablante, nombre: a.nombre, papel: a.papel, cargo: previa?.cargo ?? null, manual: true }
      return { ...f, personas: [...f.personas.filter((p) => p.hablante !== a.hablante), nueva] }
    }
    case 'tipos':
      return { ...f, tipos: a.tipos, tipos_manual: true, requisitos: requisitosPara(a.tipos, f.requisitos) }
    case 'integracion_crear': {
      const ya = f.integraciones.some((i) => !i.quitada && i.programa.toLowerCase() === a.programa.toLowerCase() && parecidos(i.operacion, a.operacion))
      if (ya) return f
      return { ...f, n: f.n + 1, integraciones: [...f.integraciones, { id: `i${f.n + 1}`, programa: a.programa, operacion: a.operacion, segs: a.segs, viabilidad: null, manual: true, quitada: false }] }
    }
    case 'integracion_quitar':
      return { ...f, integraciones: f.integraciones.map((i) => (i.id === a.id ? { ...i, quitada: true, manual: true } : i)) }
    case 'integracion_recuperar':
      return { ...f, integraciones: f.integraciones.map((i) => (i.id === a.id ? { ...i, quitada: false } : i)) }
  }
}

/** Cambia los fragmentos citados cuando la transcripción definitiva sustituye a la del directo. */
export function recolocar(f: Ficha, mapa: Map<number, number>): Ficha {
  const c = <T extends { segs: number[] }>(xs: T[]) => xs.map((x) => (x.segs.some((s) => mapa.has(s)) ? { ...x, segs: Array.from(new Set(x.segs.map((s) => mapa.get(s) ?? s))) } : x))
  return { ...f, datos: c(f.datos), preguntas: c(f.preguntas), requisitos: c(f.requisitos), integraciones: c(f.integraciones) }
}

export const nombresDe = (f: Ficha): Record<string, string> => Object.fromEntries(f.personas.map((p) => [p.hablante, p.nombre]))

export type ResumenViabilidad = { total: number; resueltas: number; porcentaje: number | null; peor: Viabilidad | null; sin_investigar: number }

/** Viabilidad técnica: integraciones probadas o documentadas entre todas. Va aparte de la cobertura. */
export function viabilidad(f: Ficha): ResumenViabilidad {
  const xs = f.integraciones.filter((i) => !i.quitada)
  const orden: Viabilidad[] = ['bloqueado', 'incierto', 'documentado', 'probado']
  const resueltas = xs.filter((i) => i.viabilidad === 'probado' || i.viabilidad === 'documentado').length
  return {
    total: xs.length,
    resueltas,
    porcentaje: xs.length ? Math.round((resueltas / xs.length) * 100) : null,
    peor: orden.find((v) => xs.some((i) => i.viabilidad === v)) ?? null,
    sin_investigar: xs.filter((i) => !i.viabilidad).length,
  }
}
