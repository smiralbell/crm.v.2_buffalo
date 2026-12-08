import type { Causa, ConvReview, Experiencia, ExperienciaMetrics, Friccion, MotivoDerivacion, NaturalidadMotivo, Peticion, PreguntaId, Pregunta, Resuelta, Tono } from './types'

/**
 * La experiencia de la persona que habló con el agente, resuelta en cinco preguntas:
 * ¿sale más contenta de lo que entró?, ¿consiguió lo que vino a buscar?, ¿le costó?,
 * ¿suena a persona? y ¿cuántas acaban en el equipo y por qué?
 * Sale de la MISMA lectura que las normas (la conversación ya está abierta) más lo que se sabe sin IA
 * (mensajes escritos por el equipo, llamadas transferidas y señales del registro del cliente).
 * Se guarda y se cuenta aparte: no entra en el semáforo.
 */

export const TONO_LABEL: Record<Tono, string> = { positivo: 'positivo', neutro: 'neutro', negativo: 'negativo' }
export const RESUELTA_LABEL: Record<Resuelta, string> = { si: 'sí', parcial: 'a medias', no: 'no', sin_peticion: 'sin petición' }
export const PETICION_LABEL: Record<Peticion, string> = {
  cita: 'cita',
  precio: 'precio',
  informacion_de_su_caso: 'información de su caso',
  consulta_nueva: 'consulta nueva',
  hablar_con_persona: 'hablar con una persona',
  pago_o_documentos: 'pago o documentos',
  queja: 'queja',
  otro: 'otra cosa',
}
export const FRICCION_LABEL: Record<Friccion, string> = {
  repite_lo_mismo: 'repite lo mismo',
  no_le_entienden: 'dice que no le entienden',
  pide_persona: 'pide una persona por frustración',
  cuelga_a_mitad: 'cuelga o se va a mitad',
  frustracion: 'frustración',
}
/** Señales del registro del propio sistema del cliente (sin IA). */
export const SENAL_LABEL: Record<string, string> = {
  repeated_input: 'repitió un mensaje o un dato',
  fallback_reply: 'respuesta de emergencia',
  orchestrator_fallback: 'fallo interno al decidir',
}
export const senalLabel = (k: string) => SENAL_LABEL[k] || k.replace(/_/g, ' ')
export const NATURALIDAD_LABEL: Record<NaturalidadMotivo, string> = {
  frases_de_robot: 'frases de robot',
  respuestas_largas: 'respuestas largas',
  repeticiones: 'repeticiones',
  tono_frio: 'tono frío',
}
export const MOTIVO_LABEL: Record<MotivoDerivacion, string> = {
  lo_pidio_la_persona: 'lo pidió la persona',
  el_agente_no_supo: 'el agente no supo',
  tema_fuera_del_alcance: 'tema fuera de su alcance',
  queja_o_enfado: 'queja o enfado',
  cierre_comercial: 'cierre comercial',
  otro: 'otro motivo',
}
export const CAUSA_LABEL: Record<Causa | 'despacho', string> = {
  proceso: 'lo pedía el proceso',
  ia_no_supo: 'la IA no supo',
  despacho: 'el equipo entró por su cuenta',
}

/** Los avisos, con los límites que pidió la dirección. */
export const LIMITES = {
  /** Más de este % de conversaciones salen peor de lo que entraron */
  pctPeor: 15,
  /** Cuánto tiene que bajar la media (de -1 a 1) frente a la semana anterior para contarlo */
  caidaSatisfaccion: 0.05,
  /** Menos de este % resuelto del todo */
  pctResuelto: 70,
  /** La fricción sube más de este % frente a la semana anterior */
  subidaFriccion: 30,
  /** Naturalidad media por debajo de */
  naturalidad: 3.5,
}
/** Diferencia mínima (de -1 a 1) para decir que alguien sale mejor o peor */
const CAMBIO = 0.2

const TONOS = ['positivo', 'neutro', 'negativo'] as const
const RESUELTAS = ['si', 'parcial', 'no', 'sin_peticion'] as const
const PETICIONES = Object.keys(PETICION_LABEL) as Peticion[]
const FRICCIONES = Object.keys(FRICCION_LABEL) as Friccion[]
const NATURALIDADES = Object.keys(NATURALIDAD_LABEL) as NaturalidadMotivo[]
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

function picks<T extends string>(v: unknown, allowed: readonly T[]): T[] {
  return Array.from(new Set((Array.isArray(v) ? v : []).map((x) => pick(x, allowed)).filter((x): x is T => Boolean(x))))
}

const frase = (v: unknown) => (typeof v === 'string' && norm(v) !== 'null' && v.trim() ? v.trim().slice(0, 200) : null)

/** Una satisfacción de -1 a 1, o null. */
function sat(v: unknown): number | null {
  if (v === null || v === undefined || v === '' || typeof v === 'boolean') return null
  const n = Number(String(v).replace(',', '.'))
  return Number.isFinite(n) && n >= -1 && n <= 1 ? Math.round(n * 100) / 100 : null
}

const tonoDe = (n: number): Tono => (n >= 0.25 ? 'positivo' : n <= -0.25 ? 'negativo' : 'neutro')

/** Convierte lo que devuelve la IA en una experiencia limpia (valores desconocidos → null). */
export function parseExperiencia(raw: unknown): Experiencia | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const o = raw as Record<string, unknown>
  const nat = Number(o.naturalidad)
  const derivada = o.derivada === true || norm(o.derivada) === 'true' || norm(o.derivada) === 'si'
  const si = sat(o.satisfaccion_inicio)
  const sf = sat(o.satisfaccion_final)
  const motivo = derivada ? pick(o.motivo_derivacion, MOTIVOS) || 'otro' : null
  const callado = o.sin_respuesta === true || norm(o.sin_respuesta) === 'true'
  const causa = motivo === 'el_agente_no_supo' ? 'ia_no_supo' : pick(o.causa_derivacion, ['proceso', 'ia_no_supo'] as const)
  return {
    sin_respuesta: callado,
    inicio: si != null ? tonoDe(si) : pick(o.inicio, TONOS),
    final: sf != null ? tonoDe(sf) : pick(o.final, TONOS),
    satisfaccion_inicio: si,
    satisfaccion_final: sf,
    resuelta: pick(o.resuelta, RESUELTAS),
    peticion: pick(o.peticion, PETICIONES),
    detalle_resolucion: frase(o.detalle_resolucion),
    friccion: picks(o.friccion, FRICCIONES),
    naturalidad: Number.isFinite(nat) && nat >= 1 && nat <= 5 ? Math.round(nat) : null,
    naturalidad_motivos: picks(o.naturalidad_motivos, NATURALIDADES),
    naturalidad_detalle: frase(o.naturalidad_detalle),
    derivada,
    motivo_derivacion: motivo,
    detalle_derivacion: derivada ? frase(o.detalle_derivacion) : null,
    causa_derivacion: causa,
  }
}

/** La persona escribió o habló, pero la IA dejó algo sin clasificar. */
export function faltaClasificar(e: Experiencia): boolean {
  return !e.sin_respuesta && (cambio(e) == null || e.resuelta == null || e.naturalidad == null)
}

/** Rellena solo lo que faltaba con la segunda respuesta. */
export function completarExperiencia(e: Experiencia, extra: Experiencia | null): Experiencia {
  if (!extra) return e
  const si = e.satisfaccion_inicio ?? extra.satisfaccion_inicio ?? null
  const sf = e.satisfaccion_final ?? extra.satisfaccion_final ?? null
  return {
    ...e,
    satisfaccion_inicio: si,
    satisfaccion_final: sf,
    inicio: si != null ? tonoDe(si) : e.inicio,
    final: sf != null ? tonoDe(sf) : e.final,
    resuelta: e.resuelta ?? extra.resuelta,
    naturalidad: e.naturalidad ?? extra.naturalidad,
  }
}

/* ───────────── lo que se mira de una conversación ───────────── */

const RANK: Record<Tono, number> = { negativo: 0, neutro: 1, positivo: 2 }

/** 1 si sale mejor de lo que entró, -1 si peor, 0 si igual; null si no se sabe. */
export function cambio(e: Experiencia): -1 | 0 | 1 | null {
  if (e.satisfaccion_inicio != null && e.satisfaccion_final != null) {
    const d = Math.round((e.satisfaccion_final - e.satisfaccion_inicio) * 100) / 100
    return d >= CAMBIO ? 1 : d <= -CAMBIO ? -1 : 0
  }
  if (!e.inicio || !e.final) return null
  return RANK[e.final] > RANK[e.inicio] ? 1 : RANK[e.final] < RANK[e.inicio] ? -1 : 0
}

export function conFriccion(e: Experiencia): boolean {
  return e.friccion.length > 0 || Object.keys(e.sistema?.log || {}).length > 0
}

/** ¿Acaba en manos del equipo? (se deriva, el equipo escribe y apaga la IA o se transfiere la llamada) */
export function vaAlEquipo(e: Experiencia): boolean {
  return Boolean(e.derivada || e.sistema?.despacho || e.sistema?.transferida)
}

export function causaDe(e: Experiencia): Causa | 'despacho' | null {
  if (!vaAlEquipo(e)) return null
  if (e.causa_derivacion === 'ia_no_supo' || e.motivo_derivacion === 'el_agente_no_supo') return 'ia_no_supo'
  return e.derivada || e.sistema?.transferida ? 'proceso' : 'despacho'
}

/* ───────────── sumas ───────────── */

const media = (v: number[], dec: number) => (v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10 ** dec) / 10 ** dec : null)

/** Suma la experiencia de varias conversaciones (null si ninguna la trae). */
export function summarizeExperiencia(convs: ConvReview[]): ExperienciaMetrics | null {
  const list = convs.map((c) => c.experiencia).filter((e): e is Experiencia => Boolean(e))
  if (!list.length) return null
  const m = {
    analizadas: list.length,
    participan: 0,
    sin_respuesta: 0,
    naturales: 0,
    correctas: 0,
    inicio: { positivo: 0, neutro: 0, negativo: 0 },
    final: { positivo: 0, neutro: 0, negativo: 0 },
    mejoran: 0,
    empeoran: 0,
    comparables: 0,
    satisfaccion: { medidas: 0, inicio: null as number | null, final: null as number | null, diferencia: null as number | null },
    resueltas: { si: 0, parcial: 0, no: 0, sin_peticion: 0 },
    pct_resueltas: null as number | null,
    peticiones: {} as Partial<Record<Peticion, { total: number; resueltas: number }>>,
    friccion: {} as Partial<Record<Friccion, number>>,
    senales_log: {} as Record<string, number>,
    con_friccion: 0,
    naturalidad_media: null as number | null,
    naturalidad_motivos: {} as Partial<Record<NaturalidadMotivo, number>>,
    roboticas: 0,
    derivadas: 0,
    pct_derivadas: null as number | null,
    motivos: {} as Partial<Record<MotivoDerivacion, number>>,
    al_equipo: 0,
    despacho: 0,
    transferidas: 0,
    causas: { proceso: 0, ia_no_supo: 0, despacho: 0 },
  }
  const nats: number[] = []
  const satI: number[] = []
  const satF: number[] = []
  for (const e of list) {
    if (e.derivada) {
      m.derivadas++
      const k = e.motivo_derivacion || 'otro'
      m.motivos[k] = (m.motivos[k] || 0) + 1
    }
    if (e.sistema?.despacho) m.despacho++
    if (e.sistema?.transferida) m.transferidas++
    const causa = causaDe(e)
    if (causa) {
      m.al_equipo++
      m.causas[causa]++
    }
    // Lo demás habla de la persona: quien no contestó va en su propio grupo
    if (e.sin_respuesta) {
      m.sin_respuesta++
      continue
    }
    m.participan++
    if (e.inicio) m.inicio[e.inicio]++
    if (e.final) m.final[e.final]++
    const c = cambio(e)
    if (c != null) m.comparables++
    if (c === 1) m.mejoran++
    if (c === -1) m.empeoran++
    if (e.satisfaccion_inicio != null && e.satisfaccion_final != null) {
      satI.push(e.satisfaccion_inicio)
      satF.push(e.satisfaccion_final)
    }
    if (e.resuelta) m.resueltas[e.resuelta]++
    if (e.peticion && e.resuelta && e.resuelta !== 'sin_peticion') {
      const p = (m.peticiones[e.peticion] ||= { total: 0, resueltas: 0 })
      p.total++
      if (e.resuelta === 'si') p.resueltas++
    }
    if (conFriccion(e)) m.con_friccion++
    for (const f of e.friccion) m.friccion[f] = (m.friccion[f] || 0) + 1
    for (const k of Object.keys(e.sistema?.log || {})) m.senales_log[k] = (m.senales_log[k] || 0) + 1
    if (e.naturalidad != null) {
      nats.push(e.naturalidad)
      if (e.naturalidad <= 2) m.roboticas++
      else if (e.naturalidad === 3) m.correctas++
      else m.naturales++
    }
    for (const n of e.naturalidad_motivos || []) m.naturalidad_motivos[n] = (m.naturalidad_motivos[n] || 0) + 1
  }
  const conPeticion = m.resueltas.si + m.resueltas.parcial + m.resueltas.no
  m.pct_resueltas = conPeticion ? Math.round((m.resueltas.si / conPeticion) * 100) : null
  m.naturalidad_media = media(nats, 1)
  m.pct_derivadas = Math.round((m.derivadas / list.length) * 100)
  const i = media(satI, 2)
  const f = media(satF, 2)
  m.satisfaccion = { medidas: satI.length, inicio: i, final: f, diferencia: i != null && f != null ? media(satF.map((x, n) => x - satI[n]), 2) : null }
  return m
}

/* ───────────── las cinco preguntas ───────────── */

/** 3.5 → «3,5»; con signo, 0.3 → «+0,30». */
export function num(n: number, signo = false): string {
  const t = signo ? Math.abs(n).toFixed(2) : String(n)
  const s = signo && n !== 0 ? (n > 0 ? '+' : '−') : ''
  return `${s}${t.replace('.', ',')}`
}

const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0)
const juntar = (parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' · ')
const contar = <K extends string>(o: Partial<Record<K, number>> | undefined, label: (k: K) => string) =>
  (Object.entries(o || {}) as [K, number][])
    .sort((a, b) => b[1] - a[1])
    .map(([k, v]) => `${label(k)} ${v}`)
    .join(' · ')

export const PREGUNTAS: Record<PreguntaId, { titulo: string; pregunta: string; regla: string; verCuales: string }> = {
  satisfaccion: {
    titulo: 'Satisfacción',
    pregunta: '¿Sale más contento de lo que entró?',
    regla: `La media de la semana baja o más del ${LIMITES.pctPeor} % sale peor de lo que entró`,
    verCuales: 'Quién salió peor',
  },
  resolucion: { titulo: 'Resolución', pregunta: '¿Consiguió lo que vino a buscar?', regla: `Menos del ${LIMITES.pctResuelto} % resuelto en una semana`, verCuales: 'Quién no lo consiguió' },
  friccion: { titulo: 'Fricción', pregunta: '¿Le costó?', regla: `Sube más de un ${LIMITES.subidaFriccion} % frente a la semana anterior`, verCuales: 'A quién le costó' },
  naturalidad: { titulo: 'Naturalidad', pregunta: '¿Suena a persona?', regla: `Media por debajo de ${num(LIMITES.naturalidad)}`, verCuales: 'Cuáles suenan peor' },
  persona: { titulo: 'Paso a una persona', pregunta: '¿Cuántas acaban en el equipo y por qué?', regla: 'Sube el «la IA no supo»', verCuales: 'Quién acabó en el equipo' },
}

type M = ExperienciaMetrics

/** Sobre cuántas se cuenta lo que habla de la persona (las que contestaron). */
const participan = (m: M) => m.participan ?? m.analizadas

/**
 * El reparto completo de las analizadas: cada una cae en un grupo y la suma da el total.
 * Lo que no encaja en ninguno sale como «sin clasificar», nunca se esconde.
 */
function reparto(m: M, grupos: [number, string][]): string {
  const callados = m.sin_respuesta ?? 0
  const resto = m.analizadas - callados - grupos.reduce((a, [n]) => a + n, 0)
  const todos: [number, string][] = [...grupos, [callados, callados === 1 ? 'no contestó' : 'no contestaron'], [resto, 'sin clasificar']]
  return juntar(todos.filter(([n]) => n > 0).map(([n, t]) => `${n} ${t}`))
}

function satisfaccion(m: M, prev: M | null) {
  const comparables = m.comparables ?? m.mejoran + m.empeoran
  const dif = m.satisfaccion?.diferencia ?? null
  const peor = pct(m.empeoran, comparables)
  const antes = prev?.satisfaccion?.diferencia ?? null
  const avisos: string[] = []
  if (comparables && peor > LIMITES.pctPeor) avisos.push(`El ${peor} % sale peor de lo que entró`)
  if (dif != null && antes != null && antes - dif >= LIMITES.caidaSatisfaccion - 1e-9) avisos.push(`La media baja de ${num(antes, true)} a ${num(dif, true)}`)
  return {
    valor: dif != null ? num(dif, true) : comparables ? `${m.mejoran} mejor, ${m.empeoran} peor` : null,
    detalle: [
      reparto(m, [
        [m.mejoran, 'mejor'],
        [comparables - m.mejoran - m.empeoran, 'igual'],
        [m.empeoran, 'peor'],
      ]),
      dif != null ? `Entran en ${num(m.satisfaccion!.inicio!, true)} y salen en ${num(m.satisfaccion!.final!, true)} (de −1 a 1)` : '',
    ],
    antes: antes != null ? num(antes, true) : null,
    alerta: avisos.join('. ') || null,
  }
}

function resolucion(m: M, prev: M | null) {
  const porPeticion = (Object.entries(m.peticiones || {}) as [Peticion, { total: number; resueltas: number }][])
    .sort((a, b) => b[1].total - a[1].total)
    .map(([k, v]) => `${PETICION_LABEL[k]} ${v.resueltas} de ${v.total}`)
    .join(' · ')
  return {
    valor: m.pct_resueltas != null ? `${m.pct_resueltas} %` : null,
    detalle: [
      reparto(m, [
        [m.resueltas.si, 'sí'],
        [m.resueltas.parcial, 'a medias'],
        [m.resueltas.no, 'no'],
        [m.resueltas.sin_peticion, 'sin petición'],
      ]),
      porPeticion ? `Resuelto por motivo: ${porPeticion}` : '',
    ],
    antes: prev?.pct_resueltas != null ? `${prev.pct_resueltas} %` : null,
    alerta: m.pct_resueltas != null && m.pct_resueltas < LIMITES.pctResuelto ? `Solo el ${m.pct_resueltas} % resuelto` : null,
  }
}

function friccion(m: M, prev: M | null) {
  const n = participan(m)
  const nPrev = prev ? participan(prev) : 0
  const ahora = pct(m.con_friccion, n)
  const antes = nPrev ? pct(prev!.con_friccion, nPrev) : null
  const sube =
    antes != null && m.con_friccion > 0 && (antes > 0 ? m.con_friccion / n > (prev!.con_friccion / nPrev) * (1 + LIMITES.subidaFriccion / 100) : m.con_friccion >= 3)
  const senales = contar(m.senales_log, senalLabel)
  return {
    valor: `${ahora} %`,
    detalle: [
      reparto(m, [
        [m.con_friccion, 'con problemas'],
        [n - m.con_friccion, 'sin problemas'],
      ]),
      contar(m.friccion, (k: Friccion) => FRICCION_LABEL[k]), senales ? `Registro del sistema: ${senales}` : ''],
    antes: antes != null ? `${antes} %` : null,
    alerta: sube ? `Sube del ${antes} % al ${ahora} %` : null,
  }
}

function naturalidad(m: M, prev: M | null) {
  const n = m.naturalidad_media
  return {
    valor: n != null ? `${num(n)} de 5` : null,
    detalle: [
      m.naturales != null
        ? reparto(m, [
            [m.naturales, 'suenan a persona'],
            [m.correctas ?? 0, 'correctas'],
            [m.roboticas, 'a robot'],
          ])
        : '',
      contar(m.naturalidad_motivos, (k: NaturalidadMotivo) => NATURALIDAD_LABEL[k]),
    ],
    antes: prev?.naturalidad_media != null ? `${num(prev.naturalidad_media)} de 5` : null,
    alerta: n != null && n < LIMITES.naturalidad ? `Media de ${num(n)}, por debajo de ${num(LIMITES.naturalidad)}` : null,
  }
}

function persona(m: M, prev: M | null) {
  const total = m.al_equipo ?? m.derivadas
  const noSupo = m.causas?.ia_no_supo ?? m.motivos.el_agente_no_supo ?? 0
  const noSupoAntes = prev ? (prev.causas?.ia_no_supo ?? prev.motivos.el_agente_no_supo ?? 0) : null
  const sube = noSupoAntes != null && noSupo > 0 && noSupo / m.analizadas > noSupoAntes / prev!.analizadas
  return {
    valor: `${total} de ${m.analizadas}`,
    detalle: [
      m.causas ? juntar([...(['proceso', 'ia_no_supo', 'despacho'] as const).map((k) => `${CAUSA_LABEL[k]} ${m.causas![k]}`), `siguen con la IA ${m.analizadas - total}`]) : '',
      total ? juntar([`Derivaciones ${m.derivadas}`, `IA apagada por el equipo ${m.despacho ?? 0}`, `Transferencias ${m.transferidas ?? 0}`]) : '',
      contar(m.motivos, (k: MotivoDerivacion) => MOTIVO_LABEL[k]),
    ],
    antes: noSupoAntes != null ? `la IA no supo en ${noSupoAntes} de ${prev!.analizadas}` : null,
    alerta: sube ? `«La IA no supo» sube: ${noSupo} de ${m.analizadas} (antes ${noSupoAntes} de ${prev!.analizadas})` : null,
  }
}

const CALCULO: Record<PreguntaId, (m: M, prev: M | null) => { valor: string | null; detalle: string[]; antes: string | null; alerta: string | null }> = {
  satisfaccion,
  resolucion,
  friccion,
  naturalidad,
  persona,
}

/**
 * Las cinco preguntas con su respuesta y su aviso. Con `prev` (la semana anterior) se aplican también
 * los avisos que comparan; sin ella, solo los de límite fijo.
 */
export function preguntas(m: ExperienciaMetrics | null | undefined, prev?: ExperienciaMetrics | null): Pregunta[] | null {
  if (!m || !m.analizadas) return null
  return (Object.keys(PREGUNTAS) as PreguntaId[]).map((id) => {
    const r = CALCULO[id](m, prev?.analizadas ? prev : null)
    return {
      id,
      titulo: PREGUNTAS[id].titulo,
      pregunta: PREGUNTAS[id].pregunta,
      regla: PREGUNTAS[id].regla,
      valor: r.valor ?? 'Sin datos',
      detalle: r.detalle.filter(Boolean).map((d) => d.charAt(0).toUpperCase() + d.slice(1)),
      antes: r.antes,
      alerta: r.alerta,
    }
  })
}

/** Las cinco respuestas en texto corto (para la IA y para WhatsApp). */
export function preguntasTexto(list: Pregunta[] | null): string[] {
  return (list || []).map((p) => `${p.alerta ? '⚠ ' : ''}${p.pregunta} ${p.valor}${p.antes ? ` (antes: ${p.antes})` : ''}${p.detalle.length ? `. ${p.detalle.join('. ')}` : ''}${p.alerta ? `. AVISO: ${p.alerta}` : ''}`)
}

/**
 * Las cinco respuestas del día para el parte de WhatsApp, una por línea. El aviso sale de los
 * últimos 7 días (`semana`); sin ella, del propio día.
 */
export function parteExperiencia(m: ExperienciaMetrics | null | undefined, semana?: Pregunta[] | null): string[] {
  const dia = preguntas(m)
  if (!m || !dia) return []
  const mayor = <K extends string>(o: Partial<Record<K, number>> | undefined, label: (k: K) => string) =>
    ((Object.entries(o || {}) as [K, number][]).sort((a, b) => b[1] - a[1])[0] || []).slice(0, 1).map((k) => label(k as K))[0]
  const par = (t: string | false | null | undefined) => (t ? ` (${t})` : '')
  const valor = Object.fromEntries(dia.map((p) => [p.id, p.valor])) as Record<PreguntaId, string>
  const friccion = mayor(m.friccion, (k: Friccion) => FRICCION_LABEL[k]) || mayor(m.senales_log, senalLabel)
  const robot = mayor(m.naturalidad_motivos, (k: NaturalidadMotivo) => NATURALIDAD_LABEL[k])
  const texto: Record<PreguntaId, string> = {
    satisfaccion: `Salen más contentos: ${valor.satisfaccion}`,
    resolucion: `Consiguen lo que buscan: ${valor.resolucion}`,
    friccion: `Les costó: ${valor.friccion}${par(friccion && `sobre todo: ${friccion}`)}`,
    naturalidad: `Suena a persona: ${valor.naturalidad}${par(robot && `lo que más falla: ${robot}`)}`,
    persona: `Acaban en el equipo: ${valor.persona}`,
  }
  return dia.flatMap((p) => {
    const w = semana?.find((x) => x.id === p.id)
    const aviso = w ? w.alerta : p.alerta
    // La primera línea del detalle es siempre el reparto completo
    return [`${aviso ? '⚠️' : '▫️'} ${texto[p.id]}`, `      ${p.detalle[0]}`, ...(aviso ? [`      ${w ? '7 días: ' : ''}${aviso}`] : [])]
  })
}

/** Las conversaciones que están detrás de cada respuesta. */
export function casosDe(id: PreguntaId, convs: ConvReview[]): ConvReview[] {
  return convs.filter((c) => {
    const e = c.experiencia
    if (!e || (e.sin_respuesta && id !== 'persona')) return false
    if (id === 'satisfaccion') return cambio(e) === -1
    if (id === 'resolucion') return e.resuelta === 'no' || e.resuelta === 'parcial'
    if (id === 'friccion') return conFriccion(e)
    if (id === 'naturalidad') return e.naturalidad != null && e.naturalidad <= 3
    return vaAlEquipo(e)
  })
}

/** Por qué una conversación está en la lista de esa pregunta. */
export function porQue(id: PreguntaId, e: Experiencia): string {
  if (id === 'satisfaccion') {
    const antes = e.satisfaccion_inicio != null ? num(e.satisfaccion_inicio, true) : e.inicio ? TONO_LABEL[e.inicio] : '?'
    const despues = e.satisfaccion_final != null ? num(e.satisfaccion_final, true) : e.final ? TONO_LABEL[e.final] : '?'
    return `Entra en ${antes} y sale en ${despues}${e.detalle_resolucion ? `. ${e.detalle_resolucion}` : ''}`
  }
  if (id === 'resolucion') return juntar([e.resuelta === 'parcial' ? 'A medias' : 'No', e.peticion ? PETICION_LABEL[e.peticion] : '', e.detalle_resolucion])
  if (id === 'friccion') return juntar([...e.friccion.map((f) => FRICCION_LABEL[f]), ...Object.entries(e.sistema?.log || {}).map(([k, v]) => `${senalLabel(k)} (${v})`)])
  if (id === 'naturalidad') return juntar([`${e.naturalidad} de 5`, ...(e.naturalidad_motivos || []).map((n) => NATURALIDAD_LABEL[n]), e.naturalidad_detalle])
  const causa = causaDe(e)
  return juntar([
    causa ? CAUSA_LABEL[causa] : '',
    e.motivo_derivacion ? MOTIVO_LABEL[e.motivo_derivacion] : '',
    e.detalle_derivacion,
    e.sistema?.despacho ? 'el equipo escribió y la IA se apagó' : '',
    e.sistema?.transferida ? 'llamada transferida' : '',
  ])
}

/** Una línea con lo más importante de una conversación (para listas y el anexo del PDF). */
export function experienciaLine(e: Experiencia | null | undefined): string {
  if (!e) return ''
  const parts: string[] = e.sin_respuesta ? ['no contestó'] : []
  if (e.satisfaccion_inicio != null && e.satisfaccion_final != null) parts.push(`entra ${num(e.satisfaccion_inicio, true)} → sale ${num(e.satisfaccion_final, true)}`)
  else if (e.inicio || e.final) parts.push(`entra ${e.inicio ? TONO_LABEL[e.inicio] : '?'} → sale ${e.final ? TONO_LABEL[e.final] : '?'}`)
  if (e.resuelta) parts.push(`resuelta: ${RESUELTA_LABEL[e.resuelta]}${e.peticion ? ` (${PETICION_LABEL[e.peticion]})` : ''}`)
  if (e.naturalidad != null) parts.push(`naturalidad ${e.naturalidad}/5${e.naturalidad_motivos?.length ? ` (${e.naturalidad_motivos.map((n) => NATURALIDAD_LABEL[n]).join(', ')})` : ''}`)
  const fr = [...e.friccion.map((f) => FRICCION_LABEL[f]), ...Object.keys(e.sistema?.log || {}).map(senalLabel)]
  if (fr.length) parts.push(`fricción: ${fr.join(', ')}`)
  if (e.derivada) parts.push(`pasa a una persona (${e.motivo_derivacion ? MOTIVO_LABEL[e.motivo_derivacion] : 'otro motivo'}${e.detalle_derivacion ? `: ${e.detalle_derivacion}` : ''})`)
  if (e.sistema?.despacho) parts.push('el equipo apaga la IA')
  if (e.sistema?.transferida) parts.push('llamada transferida')
  const causa = causaDe(e)
  if (causa) parts.push(CAUSA_LABEL[causa])
  return parts.join(' · ')
}

/** ¿Merece destacarse en el anexo? (fricción, paso al equipo, petición sin resolver, sale peor o suena a robot) */
export function esNotable(e: Experiencia | null | undefined): boolean {
  if (e?.sin_respuesta) return vaAlEquipo(e)
  return Boolean(e && (conFriccion(e) || vaAlEquipo(e) || e.resuelta === 'no' || cambio(e) === -1 || (e.naturalidad != null && e.naturalidad <= 2)))
}
