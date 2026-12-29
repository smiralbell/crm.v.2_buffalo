import { z } from 'zod'
import { parecidos, type Ficha, type Viabilidad } from './ficha'

/** Investigaciones de APIs: tipos y reglas. Sin servidor: las usan también las pantallas. */

export const VIABILIDAD: Record<Viabilidad, { nombre: string; punto: string; emoji: string; que: string }> = {
  probado: { nombre: 'Probado', punto: 'bg-emerald-500', emoji: '🟢', que: 'Lo hemos hecho funcionar nosotros' },
  documentado: { nombre: 'Documentado', punto: 'bg-sky-500', emoji: '🔵', que: 'Lo dice la documentación oficial, sin probar' },
  incierto: { nombre: 'Incierto', punto: 'bg-orange-400', emoji: '🟠', que: 'No hay pruebas suficientes: hay que preguntarlo o probarlo' },
  bloqueado: { nombre: 'Bloqueado', punto: 'bg-red-500', emoji: '🔴', que: 'Hay evidencia de que no se puede por esta vía' },
}

export type Enlace = { titulo: string; url: string; /** ok: abre. sin_comprobar: la web no deja comprobarlo */ estado: 'ok' | 'sin_comprobar' }
export type Punto = { texto: string; url: string | null }

export const CAMPOS_API = [
  ['autenticacion', 'Autenticación'],
  ['permisos', 'Permisos necesarios'],
  ['restricciones', 'Límites y restricciones'],
  ['costes', 'Costes'],
  ['webhooks', 'Avisos automáticos (webhooks)'],
  ['pruebas', 'Entorno de pruebas'],
] as const
export type CampoApi = (typeof CAMPOS_API)[number][0]

export type OperacionApi = {
  operacion: string
  viabilidad: Viabilidad
  explicacion: string
  url: string | null
  /** Solo lo marca una persona */
  probada: { por: string; en: string; nota: string } | null
}

export type InvestigacionApi = {
  fabricante: string | null
  web: string | null
  version: string | null
  /** «no_localizada» nunca quiere decir que no exista */
  api: 'publica' | 'restringida' | 'no_localizada'
  resumen: string
  documentacion: Enlace[]
  campos: Partial<Record<CampoApi, Punto>>
  operaciones: OperacionApi[]
  conectores: Punto[]
  alternativas: Punto[]
  siguiente_paso: string
  fuentes: Enlace[]
  /** Qué ha cambiado respecto a la vez anterior */
  cambios: string | null
}

export type CorreoFabricante = { para: string; asunto: string; cuerpo: string; enviado_at: string | null; enviado_por: string | null }

export type ApiGuardada = {
  id: string
  programa: string
  url: string | null
  pedidas: string[]
  estado: 'en_marcha' | 'lista' | 'error'
  error: string | null
  datos: InvestigacionApi | null
  correo: CorreoFabricante | null
  investigada_at: string | null
  created_at: string
  /** Reuniones en las que ha salido */
  usos: { reunion_id: string; lead_id: number; nombre: string }[]
}

export const API_LABEL: Record<InvestigacionApi['api'], string> = {
  publica: 'API disponible',
  restringida: 'API con acceso restringido',
  no_localizada: 'API no localizada',
}

const DIAS_VIGENTE = 90
export const vigente = (a: Pick<ApiGuardada, 'investigada_at'>, ahora = new Date()): boolean =>
  Boolean(a.investigada_at) && ahora.getTime() - new Date(a.investigada_at!).getTime() < DIAS_VIGENTE * 86_400_000

/** «Sage 50 Cloud» y «sage-50 cloud» son el mismo programa; «Sage 50» y «Sage 200», no. */
export function clavePrograma(nombre: string): string {
  return nombre
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\b(s\.?l\.?|s\.?a\.?|inc|el|la|programa|software|app)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, '')
    .slice(0, 80)
}

// ——— Lo que contesta la IA ———

const txt = (n: number) => z.string().trim().transform((s) => s.slice(0, n))
const url = z.string().trim().nullish().transform((u) => (u && /^https?:\/\/[^\s]+\.[^\s]+/i.test(u) ? u : null))
const punto = z.object({ texto: txt(600), url }).refine((p) => p.texto.length > 0)
const enlace = z.object({ titulo: txt(160).catch(''), url }).refine((e) => e.url)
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

export const InvestigacionSchema = z.object({
  programa: txt(80).nullish().transform((v) => v || null),
  fabricante: txt(120).nullish().transform((v) => v || null),
  web: url,
  version: txt(200).nullish().transform((v) => v || null),
  api: z.enum(['publica', 'restringida', 'no_localizada']).catch('no_localizada'),
  resumen: txt(900).catch(''),
  documentacion: lista(enlace),
  campos: z.record(z.unknown()).catch({}).default({}),
  operaciones: lista(z.object({ operacion: txt(160).refine(Boolean), viabilidad: z.enum(['probado', 'documentado', 'incierto', 'bloqueado']).catch('incierto'), explicacion: txt(600).catch(''), url })),
  conectores: lista(punto),
  alternativas: lista(punto),
  siguiente_paso: txt(500).catch(''),
  cambios: txt(500).nullish().transform((v) => v || null),
})
export type RespuestaApi = z.output<typeof InvestigacionSchema>

export function enlacesDe(r: RespuestaApi): string[] {
  const campos = Object.values(r.campos).map((c) => punto.safeParse(c)).flatMap((p) => (p.success ? [p.data.url] : []))
  return Array.from(new Set([r.web, ...r.documentacion.map((d) => d.url), ...r.operaciones.map((o) => o.url), ...r.conectores.map((c) => c.url), ...r.alternativas.map((a) => a.url), ...campos].filter((u): u is string => Boolean(u))))
}

export type EstadoEnlace = 'ok' | 'sin_comprobar' | 'caido'

/**
 * Convierte lo que dice la IA en algo de lo que fiarse:
 * - un enlace que no abre se quita, y lo que solo se apoyaba en él pierde su certeza;
 * - «documentado» y «bloqueado» exigen un enlace que lo demuestre; si no, «incierto»;
 * - «probado» no lo puede decir la IA: solo una persona;
 * - lo que ya había probado alguien se conserva.
 */
export function limpiarInvestigacion(r: RespuestaApi, estados: Map<string, EstadoEnlace>, previa: InvestigacionApi | null = null, citas: { titulo: string; url: string }[] = []): InvestigacionApi {
  const vale = (u: string | null) => (u && estados.get(u) !== 'caido' ? u : null)
  const enlaces = (xs: { titulo: string; url: string | null }[]): Enlace[] => {
    const m = new Map<string, Enlace>()
    for (const x of xs) {
      const u = vale(x.url)
      if (u && !m.has(u)) m.set(u, { titulo: x.titulo || u.replace(/^https?:\/\/(www\.)?/, '').slice(0, 90), url: u, estado: estados.get(u) === 'ok' ? 'ok' : 'sin_comprobar' })
    }
    return Array.from(m.values())
  }
  const puntos = (xs: Punto[]) => xs.map((p) => ({ texto: p.texto, url: vale(p.url) }))

  const operaciones: OperacionApi[] = r.operaciones.map((o) => {
    const u = vale(o.url)
    const dicho: Viabilidad = o.viabilidad === 'probado' ? 'documentado' : o.viabilidad
    const viabilidad: Viabilidad = (dicho === 'documentado' || dicho === 'bloqueado') && !u ? 'incierto' : dicho
    const antes = previa?.operaciones.find((p) => p.probada && parecidos(p.operacion, o.operacion))
    return { operacion: o.operacion, viabilidad: antes ? 'probado' : viabilidad, explicacion: o.explicacion, url: u, probada: antes?.probada ?? null }
  })
  // Una operación probada no se pierde porque la IA se la deje
  for (const p of previa?.operaciones ?? []) if (p.probada && !operaciones.some((o) => parecidos(o.operacion, p.operacion))) operaciones.push(p)

  const campos: InvestigacionApi['campos'] = {}
  for (const [k] of CAMPOS_API) {
    const p = punto.safeParse(typeof r.campos[k] === 'string' ? { texto: r.campos[k], url: null } : r.campos[k])
    if (p.success) campos[k] = { texto: p.data.texto, url: vale(p.data.url) }
  }
  const documentacion = enlaces(r.documentacion)
  // Decir que hay API pide poder enseñar dónde
  const conPrueba = documentacion.length > 0 || operaciones.some((o) => o.url || o.probada)
  return {
    fabricante: r.fabricante,
    web: vale(r.web),
    version: r.version,
    api: conPrueba ? r.api : 'no_localizada',
    resumen: r.resumen,
    documentacion,
    campos,
    operaciones,
    conectores: puntos(r.conectores),
    alternativas: puntos(r.alternativas),
    siguiente_paso: r.siguiente_paso,
    fuentes: enlaces([...citas, ...enlacesDe(r).map((u) => ({ titulo: '', url: u }))]).filter((e) => !documentacion.some((d) => d.url === e.url)).slice(0, 15),
    cambios: r.cambios,
  }
}

const PEOR: Viabilidad[] = ['bloqueado', 'incierto', 'documentado', 'probado']

/** Pasa el resultado a las conexiones de la ficha que usan ese programa. */
export function aplicarInvestigacion(f: Ficha, a: Pick<ApiGuardada, 'id' | 'programa' | 'datos'>): Ficha {
  if (!a.datos) return f
  const clave = clavePrograma(a.programa)
  const d = a.datos
  return {
    ...f,
    integraciones: f.integraciones.map((i) => {
      if (i.investigacion_id !== a.id && clavePrograma(i.programa) !== clave) return i
      const suyas = d.operaciones.filter((o) => parecidos(o.operacion, i.operacion))
      // Sin una operación igual no se adivina: queda incierto hasta mirarla
      const viabilidad = suyas.length ? PEOR.find((v) => suyas.some((o) => o.viabilidad === v))! : 'incierto'
      return { ...i, investigacion_id: a.id, viabilidad }
    }),
  }
}

/** Resumen en texto para el historial del lead, los agentes y el cierre de la auditoría. */
export function apiEnTexto(a: Pick<ApiGuardada, 'programa' | 'datos' | 'investigada_at'>): string {
  const d = a.datos
  if (!d) return `${a.programa}: sin investigar`
  return [
    `${a.programa}: ${API_LABEL[d.api]}${d.api === 'no_localizada' ? ' (no quiere decir que no exista: hay que preguntar al fabricante)' : ''}. ${d.resumen}`,
    ...d.operaciones.map((o) => `- ${VIABILIDAD[o.viabilidad].emoji} ${o.operacion}: ${VIABILIDAD[o.viabilidad].nombre.toLowerCase()}. ${o.explicacion}${o.url ? ` (${o.url})` : ''}`),
    ...CAMPOS_API.filter(([k]) => d.campos[k]).map(([k, n]) => `- ${n}: ${d.campos[k]!.texto}`),
    ...d.alternativas.map((x) => `- Alternativa: ${x.texto}`),
    d.siguiente_paso ? `Siguiente paso: ${d.siguiente_paso}` : '',
    d.documentacion.length ? `Documentación: ${d.documentacion.map((x) => x.url).join(' · ')}` : '',
  ]
    .filter(Boolean)
    .join('\n')
}
