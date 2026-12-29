import { z } from 'zod'
import { parecidos, type Ficha, type Viabilidad } from './ficha'
import { clavePrograma } from './apis'

/** Evaluaciones de viabilidad: cómo resolver un problema concreto. Tipos y reglas, sin servidor. */

export type Nivel = 'baja' | 'media' | 'alta'
export type Dependencia = { programa: string; operacion: string; viabilidad: Viabilidad | null }

export type Alternativa = {
  nombre: string
  como_funciona: string
  tecnologia: string[]
  complejidad: Nivel
  fiabilidad: Nivel
  /** Por qué se estima esa fiabilidad */
  fiabilidad_motivo: string
  mantenimiento: Nivel
  ventajas: string[]
  limitaciones: string[]
  pedir_al_cliente: string[]
  pruebas: string[]
  /** Conexiones de las que depende. La viabilidad la ponen las investigaciones, no la IA */
  depende_de: Dependencia[]
}

export type Evaluacion = {
  problema: string
  alternativas: Alternativa[]
  recomendada: string
  por_que: string
  descartadas: { nombre: string; por_que: string }[]
  similares: { proyecto_id: string; proyecto: string; aprovecha: string }[]
  supuestos: string[]
  fuentes: { titulo: string; url: string }[]
}

export type EvaluacionGuardada = {
  id: string
  pregunta: string
  segs: number[]
  estado: 'en_marcha' | 'lista' | 'error'
  error: string | null
  datos: Evaluacion | null
  /** La alternativa que ha escogido una persona */
  elegida: string | null
  creada_por: string | null
  created_at: string
}

export const NIVEL: Record<Nivel, string> = { baja: 'Baja', media: 'Media', alta: 'Alta' }

const t = (n: number) => z.string().trim().transform((s) => s.slice(0, n))
const frases = (n: number) =>
  z
    .array(z.unknown())
    .catch([])
    .default([])
    .transform((xs) => xs.filter((x): x is string => typeof x === 'string' && Boolean(x.trim())).map((x) => x.trim().slice(0, 400)).slice(0, n))
const nivel = z.preprocess((v) => (typeof v === 'string' ? v.toLowerCase().replace(/^bajo$/, 'baja').replace(/^medio$/, 'media').replace(/^alto$/, 'alta') : v), z.enum(['baja', 'media', 'alta']))
const buenos = <T extends z.ZodTypeAny>(esquema: T) =>
  z
    .array(z.unknown())
    .catch([])
    .default([])
    .transform((xs) => xs.flatMap((x): z.output<T>[] => (esquema.safeParse(x).success ? [esquema.parse(x)] : [])))

export const EvaluacionSchema = z.object({
  problema: t(800).catch(''),
  alternativas: buenos(
    z.object({
      nombre: t(120).refine(Boolean),
      como_funciona: t(1500).refine(Boolean),
      tecnologia: frases(10),
      complejidad: nivel.catch('media'),
      fiabilidad: nivel.catch('media'),
      fiabilidad_motivo: t(400).catch(''),
      mantenimiento: nivel.catch('media'),
      ventajas: frases(6),
      limitaciones: frases(6),
      pedir_al_cliente: frases(8),
      pruebas: frases(6),
      depende_de: buenos(z.object({ programa: t(80).refine(Boolean), operacion: t(160).refine(Boolean) })),
    })
  ).refine((xs) => xs.length > 0, 'Hace falta al menos una alternativa'),
  recomendada: t(120).catch(''),
  por_que: t(1200).catch(''),
  descartadas: buenos(z.object({ nombre: t(120).refine(Boolean), por_que: t(500).catch('') })),
  similares: buenos(z.object({ proyecto_id: z.string(), aprovecha: t(400).catch('') })),
  supuestos: frases(8),
})
export type RespuestaEvaluacion = z.output<typeof EvaluacionSchema>

/** Qué se sabe de verdad de una conexión, según lo investigado. */
export function viabilidadDe(f: Ficha, programa: string, operacion: string): Viabilidad | null {
  const suyas = f.integraciones.filter((i) => !i.quitada && clavePrograma(i.programa) === clavePrograma(programa))
  return suyas.find((i) => parecidos(i.operacion, operacion))?.viabilidad ?? null
}

export function limpiarEvaluacion(r: RespuestaEvaluacion, ficha: Ficha, proyectos: { id: string; nombre: string }[], fuentes: { titulo: string; url: string }[] = []): Evaluacion {
  const alternativas = r.alternativas.slice(0, 4).map((a) => ({ ...a, depende_de: a.depende_de.map((d) => ({ ...d, viabilidad: viabilidadDe(ficha, d.programa, d.operacion) })) }))
  const recomendada = alternativas.find((a) => a.nombre === r.recomendada) ?? alternativas.find((a) => parecidos(a.nombre, r.recomendada)) ?? alternativas[0]
  return {
    problema: r.problema,
    alternativas,
    recomendada: recomendada.nombre,
    por_que: r.por_que,
    descartadas: r.descartadas,
    // Solo proyectos nuestros de verdad
    similares: r.similares.flatMap((s) => {
      const p = proyectos.find((x) => x.id === s.proyecto_id)
      return p ? [{ proyecto_id: p.id, proyecto: p.nombre, aprovecha: s.aprovecha }] : []
    }),
    supuestos: r.supuestos,
    fuentes: Array.from(new Map(fuentes.map((x) => [x.url, x])).values()).slice(0, 8),
  }
}

/** Las conexiones se siguen investigando después: su color es siempre el último que se sabe. */
export function conViabilidadActual(e: Evaluacion, ficha: Ficha): Evaluacion {
  return { ...e, alternativas: e.alternativas.map((a) => ({ ...a, depende_de: a.depende_de.map((d) => ({ ...d, viabilidad: viabilidadDe(ficha, d.programa, d.operacion) ?? d.viabilidad })) })) }
}

/** Aviso cuando una alternativa se apoya en algo que no está claro. */
export function riesgo(a: Alternativa): { grave: boolean; texto: string } | null {
  const nombres = (ds: Dependencia[]) => ds.map((d) => `${d.programa} (${d.operacion.toLowerCase()})`).join(', ')
  const rotas = a.depende_de.filter((d) => d.viabilidad === 'bloqueado')
  if (rotas.length) return { grave: true, texto: `Depende de algo que está bloqueado: ${nombres(rotas)}` }
  const dudas = a.depende_de.filter((d) => d.viabilidad !== 'probado' && d.viabilidad !== 'documentado')
  return dudas.length ? { grave: false, texto: `Falta confirmar: ${nombres(dudas)}` } : null
}

export function evaluacionEnTexto(e: Evaluacion, elegida: string | null = null): string {
  const lista = (n: string, xs: string[]) => (xs.length ? `  ${n}: ${xs.join('; ')}` : '')
  return [
    e.problema,
    ...e.alternativas.map((a) =>
      [
        `\n- ${a.nombre}${a.nombre === elegida ? ' (elegida)' : a.nombre === e.recomendada ? ' (recomendada)' : ''}: ${a.como_funciona}`,
        `  Complejidad ${a.complejidad}, fiabilidad estimada ${a.fiabilidad}, mantenimiento ${a.mantenimiento === 'baja' ? 'bajo' : a.mantenimiento === 'alta' ? 'alto' : 'medio'}.`,
        riesgo(a) ? `  ${riesgo(a)!.texto}.` : '',
        lista('Limitaciones', a.limitaciones),
        lista('Pedir al cliente', a.pedir_al_cliente),
        lista('Pruebas', a.pruebas),
      ]
        .filter(Boolean)
        .join('\n')
    ),
    `\nRecomendada: ${e.recomendada}. ${e.por_que}`,
    e.descartadas.length ? `Descartadas: ${e.descartadas.map((d) => `${d.nombre} (${d.por_que})`).join('; ')}` : '',
    e.supuestos.length ? `Se da por hecho, sin confirmar: ${e.supuestos.join('; ')}` : '',
  ]
    .filter(Boolean)
    .join('\n')
}
