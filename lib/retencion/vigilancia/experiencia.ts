import type { ConvReview, Experiencia, ExperienciaMetrics, Friccion, MotivoDerivacion, Resuelta, Tono } from './types'

/**
 * La experiencia de la persona que habló con el agente: cómo entra y cómo sale, si se resolvió lo
 * que pedía, la fricción, si suena a persona y cuántas acaban con una persona del equipo (y por qué).
 * Sale de la MISMA lectura que las normas (la conversación ya está abierta), pero se guarda y se
 * cuenta aparte: no entra en el semáforo.
 */

export const TONO_LABEL: Record<Tono, string> = { positivo: 'positivo', neutro: 'neutro', negativo: 'negativo' }
export const RESUELTA_LABEL: Record<Resuelta, string> = { si: 'sí', parcial: 'a medias', no: 'no', sin_peticion: 'sin petición' }
export const FRICCION_LABEL: Record<Friccion, string> = {
  repite_lo_mismo: 'repite lo mismo',
  no_le_entienden: 'dice que no le entienden',
  pide_persona: 'pide una persona',
  cuelga_a_mitad: 'cuelga o se va a mitad',
  frustracion: 'frustración',
}
export const MOTIVO_LABEL: Record<MotivoDerivacion, string> = {
  lo_pidio_la_persona: 'lo pidió la persona',
  el_agente_no_supo: 'el agente no supo',
  tema_fuera_del_alcance: 'tema fuera de su alcance',
  queja_o_enfado: 'queja o enfado',
  cierre_comercial: 'cierre comercial',
  otro: 'otro motivo',
}

const TONOS = ['positivo', 'neutro', 'negativo'] as const
const RESUELTAS = ['si', 'parcial', 'no', 'sin_peticion'] as const
const FRICCIONES = Object.keys(FRICCION_LABEL) as Friccion[]
const MOTIVOS = Object.keys(MOTIVO_LABEL) as MotivoDerivacion[]

const norm = (v: unknown) =>
  String(v ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, '_')

function pick<T extends string>(v: unknown, allowed: readonly T[]): T | null {
  const n = norm(v)
  return (allowed as readonly string[]).includes(n) ? (n as T) : null
}

/** Convierte lo que devuelve la IA en una experiencia limpia (valores desconocidos → null). */
export function parseExperiencia(raw: unknown): Experiencia | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const o = raw as Record<string, unknown>
  const nat = Number(o.naturalidad)
  const friccion = Array.from(new Set((Array.isArray(o.friccion) ? o.friccion : []).map((f) => pick(f, FRICCIONES)).filter((f): f is Friccion => Boolean(f))))
  const derivada = o.derivada === true || norm(o.derivada) === 'true' || norm(o.derivada) === 'si'
  const detalle = typeof o.detalle_derivacion === 'string' && norm(o.detalle_derivacion) !== 'null' ? o.detalle_derivacion.trim().slice(0, 200) : ''
  return {
    inicio: pick(o.inicio, TONOS),
    final: pick(o.final, TONOS),
    resuelta: pick(o.resuelta, RESUELTAS),
    friccion,
    naturalidad: Number.isFinite(nat) && nat >= 1 && nat <= 5 ? Math.round(nat) : null,
    derivada,
    motivo_derivacion: derivada ? pick(o.motivo_derivacion, MOTIVOS) || 'otro' : null,
    detalle_derivacion: derivada && detalle ? detalle : null,
  }
}

const RANK: Record<Tono, number> = { negativo: 0, neutro: 1, positivo: 2 }

/** Suma la experiencia de varias conversaciones (null si ninguna la trae). */
export function summarizeExperiencia(convs: ConvReview[]): ExperienciaMetrics | null {
  const list = convs.map((c) => c.experiencia).filter((e): e is Experiencia => Boolean(e))
  if (!list.length) return null
  const m: ExperienciaMetrics = {
    analizadas: list.length,
    inicio: { positivo: 0, neutro: 0, negativo: 0 },
    final: { positivo: 0, neutro: 0, negativo: 0 },
    mejoran: 0,
    empeoran: 0,
    resueltas: { si: 0, parcial: 0, no: 0, sin_peticion: 0 },
    pct_resueltas: null,
    friccion: {},
    con_friccion: 0,
    naturalidad_media: null,
    roboticas: 0,
    derivadas: 0,
    pct_derivadas: null,
    motivos: {},
  }
  const nats: number[] = []
  for (const e of list) {
    if (e.inicio) m.inicio[e.inicio]++
    if (e.final) m.final[e.final]++
    if (e.inicio && e.final) {
      if (RANK[e.final] > RANK[e.inicio]) m.mejoran++
      else if (RANK[e.final] < RANK[e.inicio]) m.empeoran++
    }
    if (e.resuelta) m.resueltas[e.resuelta]++
    if (e.friccion.length) m.con_friccion++
    for (const f of e.friccion) m.friccion[f] = (m.friccion[f] || 0) + 1
    if (e.naturalidad != null) {
      nats.push(e.naturalidad)
      if (e.naturalidad <= 2) m.roboticas++
    }
    if (e.derivada) {
      m.derivadas++
      const k = e.motivo_derivacion || 'otro'
      m.motivos[k] = (m.motivos[k] || 0) + 1
    }
  }
  const conPeticion = m.resueltas.si + m.resueltas.parcial + m.resueltas.no
  m.pct_resueltas = conPeticion ? Math.round((m.resueltas.si / conPeticion) * 100) : null
  m.naturalidad_media = nats.length ? Math.round((nats.reduce((a, b) => a + b, 0) / nats.length) * 10) / 10 : null
  m.pct_derivadas = Math.round((m.derivadas / list.length) * 100)
  return m
}

/** Una línea con lo más importante de una conversación (para listas y el anexo del PDF). */
export function experienciaLine(e: Experiencia | null | undefined): string {
  if (!e) return ''
  const parts: string[] = []
  if (e.inicio || e.final) parts.push(`entra ${e.inicio ? TONO_LABEL[e.inicio] : '?'} → sale ${e.final ? TONO_LABEL[e.final] : '?'}`)
  if (e.resuelta) parts.push(`resuelta: ${RESUELTA_LABEL[e.resuelta]}`)
  if (e.naturalidad != null) parts.push(`naturalidad ${e.naturalidad}/5`)
  if (e.friccion.length) parts.push(`fricción: ${e.friccion.map((f) => FRICCION_LABEL[f]).join(', ')}`)
  if (e.derivada) parts.push(`pasa a una persona (${e.motivo_derivacion ? MOTIVO_LABEL[e.motivo_derivacion] : 'otro motivo'}${e.detalle_derivacion ? `: ${e.detalle_derivacion}` : ''})`)
  return parts.join(' · ')
}

/** ¿Merece destacarse en el anexo? (fricción, paso a persona o petición sin resolver) */
export function esNotable(e: Experiencia | null | undefined): boolean {
  return Boolean(e && (e.friccion.length || e.derivada || e.resuelta === 'no' || (e.naturalidad != null && e.naturalidad <= 2)))
}

/** Los números de la experiencia con nombres legibles, para el PDF y el informe semanal. */
export function experienciaResumen(m: ExperienciaMetrics | null | undefined): Record<string, string | number> | null {
  if (!m) return null
  const tonos = (t: Record<Tono, number>) => `${t.positivo} positivo, ${t.neutro} neutro, ${t.negativo} negativo`
  const out: Record<string, string | number> = {
    'Conversaciones analizadas': m.analizadas,
    'Al entrar': tonos(m.inicio),
    'Al salir': tonos(m.final),
    'Salen mejor de lo que entraron': m.mejoran,
    'Salen peor de lo que entraron': m.empeoran,
    'Petición resuelta': `${m.resueltas.si} sí, ${m.resueltas.parcial} a medias, ${m.resueltas.no} no${m.pct_resueltas != null ? ` (${m.pct_resueltas}% resueltas del todo)` : ''}`,
    'Con fricción': m.con_friccion,
    'Naturalidad media (1-5)': m.naturalidad_media ?? '—',
    'Suenan a robot (1-2)': m.roboticas,
    'Pasan a una persona': `${m.derivadas} (${m.pct_derivadas ?? 0}%)`,
  }
  const fr = Object.entries(m.friccion)
  if (fr.length) out['Señales de fricción'] = fr.map(([k, v]) => `${FRICCION_LABEL[k as Friccion]}: ${v}`).join(' · ')
  const mo = Object.entries(m.motivos)
  if (mo.length) out['Por qué pasan a una persona'] = mo.map(([k, v]) => `${MOTIVO_LABEL[k as MotivoDerivacion]}: ${v}`).join(' · ')
  return out
}
