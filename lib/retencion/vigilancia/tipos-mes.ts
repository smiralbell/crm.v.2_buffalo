import { query } from '@/lib/db'
import { localDay, zonedToUtc } from '@/lib/horas/formula'
import { causaDe, FRICCION_LABEL, LIMITES, summarizeExperiencia } from './experiencia'
import { quitarDatos } from './privacidad'
import { ensureVigTables, getVigRun, toConv, weekData } from './store'
import { clave, indice, instruccionVigente, MIN_MUESTRA, OTRAS, resolver, SIN_CONSULTA, type Tipo, type TipoEstado } from './tipos'
import { nombresSinAgrupar } from './tipos-run'
import { getMensual, listTipoManual, listTipos, type MensualRow } from './tipos-store'
import type { ConvReview, ExperienciaMetrics, VigRun } from './types'

/**
 * El análisis del mes por tipo de consulta. Todo lo que sale aquí son cuentas (sin IA) sobre las conversaciones
 * ya revisadas: cuántas hay de cada tipo, cuántas se resuelven, si la gente sale más contenta de lo que entró,
 * si suena a persona, cuántas acaban en el equipo y si se siguió la instrucción de ese tipo.
 */

const TZ = 'Europe/Madrid'
/** Con menos del % de instrucción seguida de este límite sale un aviso */
export const LIMITE_CUMPLE = 80
/** Una bajada de resueltas de tantos puntos frente al mes anterior es un aviso */
export const BAJADA_RESUELTAS = 10

export const ES_MES = /^\d{4}-(0[1-9]|1[0-2])$/

/* ───────────── el mes ───────────── */

export const mesActual = (ahora = new Date()): string => localDay(ahora, TZ).slice(0, 7)

export function mesAnterior(mes: string): string {
  const [y, m] = mes.split('-').map(Number)
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`
}

export function mesSiguiente(mes: string): string {
  const [y, m] = mes.split('-').map(Number)
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`
}

/** Primer día del mes y primer día del siguiente (AAAA-MM-DD). */
export const limitesDelMes = (mes: string) => ({ desde: `${mes}-01`, hasta: `${mesSiguiente(mes)}-01` })

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
export const nombreMes = (mes: string): string => `${MESES[Number(mes.slice(5, 7)) - 1]} de ${mes.slice(0, 4)}`

function diasEntre(desde: string, hasta: string): string[] {
  const out: string[] = []
  const [y, m, d] = desde.split('-').map(Number)
  let t = Date.UTC(y, m - 1, d)
  const fin = Date.UTC(Number(hasta.slice(0, 4)), Number(hasta.slice(5, 7)) - 1, Number(hasta.slice(8, 10)))
  while (t < fin && out.length < 40) {
    out.push(new Date(t).toISOString().slice(0, 10))
    t += 86_400_000
  }
  return out
}

const inicioDia = (dia: string) => zonedToUtc(Number(dia.slice(0, 4)), Number(dia.slice(5, 7)), Number(dia.slice(8, 10)), 0, TZ).getTime()

/* ───────────── lo que se muestra ───────────── */

export type Ejemplo = {
  run_id: string
  fuente: string
  conv_id: string
  fecha: string | null
  /** Qué quería y cómo acabó, sin datos personales */
  resumen: string
  /** Por qué se destaca */
  por_que: string
  clase: 'mal' | 'bien'
}

export type FilaTipo = {
  /** null: no es un tipo del cliente (conversaciones sin agrupar o de antes de los tipos) */
  id: string | null
  nombre: string
  descripcion: string
  estado: TipoEstado | 'sin_agrupar' | 'antiguas'
  /** La instrucción confirmada (la que se comprueba) y, aparte, la propuesta sin confirmar */
  instruccion: string
  propuesta: string
  total: number
  pct: number
  canales: Record<string, number>
  /** Las que escribieron o hablaron (el resto no contestó) */
  contestaron: number
  con_peticion: number
  pct_resueltas: number | null
  satisfaccion: { inicio: number | null; final: number | null; diferencia: number | null } | null
  comparables: number
  pct_mejoran: number | null
  pct_empeoran: number | null
  naturalidad: number | null
  pct_robot: number | null
  pct_friccion: number | null
  friccion: string[]
  al_equipo: number
  pct_al_equipo: number | null
  ia_no_supo: number
  instruccion_eval: { si: number; parcial: number; no: number }
  pct_cumple: number | null
  normas_incumplen: number
  dudosas: number
  nota: number | null
  poca_muestra: boolean
  avisos: string[]
  /** Frases de lo que no se resolvió (sin datos personales) */
  sin_resolver: string[]
  ejemplos: Ejemplo[]
  /** El mes anterior, para comparar */
  antes: { total: number; pct_resueltas: number | null; satisfaccion: number | null; naturalidad: number | null; pct_cumple: number | null } | null
  creado: string | null
}

const pct = (a: number, b: number): number | null => (b ? Math.round((a / b) * 100) : null)

export const ES_ESPECIAL = (f: Pick<FilaTipo, 'id' | 'nombre'>) => !f.id || clave(f.nombre) === clave(SIN_CONSULTA) || clave(f.nombre) === clave(OTRAS)

/* ───────────── cada conversación, a su tipo ───────────── */

export type Cubo = { id: string | null; nombre: string; estado: FilaTipo['estado']; tipo: Tipo | null; convs: { c: ConvReview; run_id: string }[] }

const ANTIGUAS = 'Antes de los tipos de consulta'
const SIN_AGRUPAR = 'Sin agrupar'

/** Reparte las conversaciones en los tipos del cliente (lo cambiado a mano manda sobre lo que dijo la IA). */
export function repartir(convs: { c: ConvReview; run_id: string }[], tipos: Tipo[], manual: Map<string, string>): Cubo[] {
  const idx = indice(tipos)
  const porId = new Map(tipos.map((t) => [t.id, t]))
  const cubos = new Map<string, Cubo>()
  const dar = (k: string, mk: () => Cubo) => {
    if (!cubos.has(k)) cubos.set(k, mk())
    return cubos.get(k)!
  }
  for (const x of convs) {
    const mId = manual.get(`${x.c.fuente}|${x.c.conv_id}`)
    let t: Tipo | null = null
    if (mId && porId.get(mId)) t = resolver(porId.get(mId)!.nombre, idx) ?? porId.get(mId)!
    else if (x.c.tipo?.nombre) t = resolver(x.c.tipo.nombre, idx)
    if (t) dar(`t${t.id}`, () => ({ id: t!.id, nombre: t!.nombre, estado: t!.estado, tipo: t!, convs: [] })).convs.push(x)
    else if (x.c.tipo?.nombre) dar('sin', () => ({ id: null, nombre: SIN_AGRUPAR, estado: 'sin_agrupar', tipo: null, convs: [] })).convs.push(x)
    else dar('antiguas', () => ({ id: null, nombre: ANTIGUAS, estado: 'antiguas', tipo: null, convs: [] })).convs.push(x)
  }
  return Array.from(cubos.values())
}

/* ───────────── una fila ───────────── */

const limpia = (s: string | null | undefined, max = 220): string => quitarDatos((s || '').trim()).slice(0, max)

/** Lo malo que tuvo una conversación, con su peso (para elegir los ejemplos que se enseñan). */
function problemas(c: ConvReview): { peso: number; motivos: string[] } {
  const e = c.experiencia
  const motivos: string[] = []
  let peso = 0
  if (e && !e.sin_respuesta) {
    if (e.resuelta === 'no') (peso += 3), motivos.push('No se resolvió')
    else if (e.resuelta === 'parcial') (peso += 1), motivos.push('Se resolvió a medias')
    const d = e.satisfaccion_inicio != null && e.satisfaccion_final != null ? e.satisfaccion_final - e.satisfaccion_inicio : null
    if (d != null && d <= -0.2) (peso += 2), motivos.push('Salió peor de lo que entró')
    if (e.friccion.length) (peso += 1), motivos.push(`Le costó (${e.friccion.map((f) => FRICCION_LABEL[f]).join(', ')})`)
    if (e.naturalidad != null && e.naturalidad <= 2) (peso += 1), motivos.push('Sonó a robot')
  }
  if (e && causaDe(e) === 'ia_no_supo') (peso += 2), motivos.push('La IA no supo y acabó en el equipo')
  const ins = c.tipo?.instruccion?.cumple
  if (ins === 'no') (peso += 3), motivos.push('No siguió la instrucción')
  else if (ins === 'parcial') (peso += 1), motivos.push('Siguió la instrucción solo en parte')
  if (c.veredicto === 'incumple') (peso += 2), motivos.push('Incumple una norma')
  return { peso, motivos }
}

const esBuena = (c: ConvReview): boolean => {
  const e = c.experiencia
  return Boolean(e && !e.sin_respuesta && e.resuelta === 'si' && (e.naturalidad ?? 0) >= 4 && c.veredicto === 'bien' && c.tipo?.instruccion?.cumple !== 'no' && problemas(c).peso === 0)
}

export function filaDe(cubo: Cubo, totalMes: number, antes: FilaTipo['antes'] = null): FilaTipo {
  const convs = cubo.convs.map((x) => x.c)
  const m: ExperienciaMetrics | null = summarizeExperiencia(convs)
  const participan = m ? m.participan ?? m.analizadas : 0
  const conPeticion = m ? m.resueltas.si + m.resueltas.parcial + m.resueltas.no : 0
  const comparables = m?.comparables ?? 0
  const canales: Record<string, number> = {}
  for (const c of convs) canales[c.fuente] = (canales[c.fuente] || 0) + 1
  const ev = { si: 0, parcial: 0, no: 0 }
  for (const c of convs) {
    const k = c.tipo?.instruccion?.cumple
    if (k) ev[k]++
  }
  const evaluadas = ev.si + ev.parcial + ev.no
  const notas = convs.map((c) => c.nota).filter((n): n is number => n != null)
  const t = cubo.tipo
  const row: FilaTipo = {
    id: cubo.id,
    nombre: cubo.nombre,
    descripcion: t?.descripcion || (cubo.estado === 'sin_agrupar' ? 'La IA les puso un nombre que todavía no está unido a ningún tipo. Se ordenan con «Ordenar tipos».' : cubo.estado === 'antiguas' ? 'Revisiones hechas antes de que existieran los tipos de consulta.' : ''),
    estado: cubo.estado,
    instruccion: t ? instruccionVigente(t) : '',
    propuesta: t && !t.instruccion_ok ? t.instruccion.trim() : '',
    total: convs.length,
    pct: Math.round((convs.length / Math.max(1, totalMes)) * 100),
    canales,
    contestaron: participan,
    con_peticion: conPeticion,
    pct_resueltas: m?.pct_resueltas ?? null,
    satisfaccion: m?.satisfaccion?.medidas ? { inicio: m.satisfaccion.inicio, final: m.satisfaccion.final, diferencia: m.satisfaccion.diferencia } : null,
    comparables,
    pct_mejoran: m ? pct(m.mejoran, comparables) : null,
    pct_empeoran: m ? pct(m.empeoran, comparables) : null,
    naturalidad: m?.naturalidad_media ?? null,
    pct_robot: m ? pct(m.roboticas, (m.naturales ?? 0) + (m.correctas ?? 0) + m.roboticas) : null,
    pct_friccion: m ? pct(m.con_friccion, participan) : null,
    friccion: m ? (Object.entries(m.friccion) as [keyof typeof FRICCION_LABEL, number][]).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${FRICCION_LABEL[k]} ${v}`) : [],
    al_equipo: m?.al_equipo ?? 0,
    pct_al_equipo: m ? pct(m.al_equipo ?? 0, m.analizadas) : null,
    ia_no_supo: m?.causas?.ia_no_supo ?? 0,
    instruccion_eval: ev,
    pct_cumple: evaluadas ? Math.round((ev.si / evaluadas) * 100) : null,
    normas_incumplen: convs.filter((c) => c.veredicto === 'incumple').length,
    dudosas: convs.filter((c) => c.veredicto === 'dudosa').length,
    nota: notas.length ? Math.round((notas.reduce((a, b) => a + b, 0) / notas.length) * 10) / 10 : null,
    poca_muestra: convs.length < MIN_MUESTRA,
    avisos: [],
    sin_resolver: [],
    ejemplos: [],
    antes,
    creado: t?.creado ?? null,
  }

  // Lo que no se resolvió, en frases (sin repetir)
  const vistos = new Set<string>()
  for (const c of convs) {
    const e = c.experiencia
    if (!e || (e.resuelta !== 'no' && e.resuelta !== 'parcial') || !e.detalle_resolucion) continue
    const f = limpia(e.detalle_resolucion, 200)
    if (f && !vistos.has(clave(f))) {
      vistos.add(clave(f))
      row.sin_resolver.push(f)
    }
    if (row.sin_resolver.length >= 5) break
  }

  // Ejemplos: los tres peores y uno bueno
  const resumenDe = (c: ConvReview) => limpia(c.tipo?.resumen || c.experiencia?.detalle_resolucion || c.motivo) || 'Sin resumen'
  const malos = cubo.convs
    .map((x) => ({ x, p: problemas(x.c) }))
    .filter((y) => y.p.peso > 0)
    .sort((a, b) => b.p.peso - a.p.peso)
    .slice(0, 3)
  const bueno = cubo.convs.find((x) => esBuena(x.c))
  const ej = (x: { c: ConvReview; run_id: string }, por_que: string, clase: 'mal' | 'bien'): Ejemplo => ({
    run_id: x.run_id,
    fuente: x.c.fuente,
    conv_id: x.c.conv_id,
    fecha: x.c.at,
    resumen: resumenDe(x.c),
    por_que,
    clase,
  })
  row.ejemplos = [...malos.map((y) => ej(y.x, y.p.motivos.join(' · '), 'mal')), ...(bueno ? [ej(bueno, 'Bien resuelta y natural', 'bien')] : [])]

  row.avisos = avisosDe(row)
  return row
}

/** Los avisos de un tipo. Con pocos casos no se dan: una conversación mala no es una tendencia. */
export function avisosDe(f: FilaTipo): string[] {
  if (ES_ESPECIAL(f) || f.poca_muestra) return []
  const a: string[] = []
  if (f.pct_resueltas != null && f.con_peticion >= MIN_MUESTRA && f.pct_resueltas < LIMITES.pctResuelto) a.push(`Solo el ${f.pct_resueltas} % se resuelve del todo`)
  if (f.pct_empeoran != null && f.comparables >= MIN_MUESTRA && f.pct_empeoran > LIMITES.pctPeor) a.push(`El ${f.pct_empeoran} % sale peor de lo que entró`)
  if (f.naturalidad != null && f.naturalidad < LIMITES.naturalidad) a.push(`Suena a robot: ${String(f.naturalidad).replace('.', ',')} de 5`)
  const evaluadas = f.instruccion_eval.si + f.instruccion_eval.parcial + f.instruccion_eval.no
  if (f.pct_cumple != null && evaluadas >= MIN_MUESTRA && f.pct_cumple < LIMITE_CUMPLE) a.push(`Solo el ${f.pct_cumple} % sigue la instrucción`)
  if (f.ia_no_supo >= 3 && f.ia_no_supo / f.total >= 0.25) a.push(`La IA no supo en ${f.ia_no_supo} de ${f.total} y acabó en el equipo`)
  const b = f.antes
  if (b && b.total >= MIN_MUESTRA && b.pct_resueltas != null && f.pct_resueltas != null && b.pct_resueltas - f.pct_resueltas >= BAJADA_RESUELTAS) a.push(`Las resueltas bajan del ${b.pct_resueltas} % al ${f.pct_resueltas} %`)
  return a
}

/* ───────────── el mes entero ───────────── */

export type Cobertura = {
  /** Contactos que encontró el recuento y que se leyeron enteros, sumando los días del mes */
  encontradas: number
  revisadas: number
  sin_leer: number
  dias_revisados: number
  /** Días que ya deberían estar revisados y no lo están (los más recientes se enseñan primero) */
  dias_sin_revisar: string[]
  dias_recortados: number
  aproximado: boolean
  sin_verificar: number
}

/** Qué parte del mes se ha mirado de verdad: sin esto, los números del mes parecerían más completos de lo que son. */
export function coberturaDe(runs: VigRun[], mes: string, hoy: string): Cobertura {
  const { desde, hasta } = limitesDelMes(mes)
  const dias = diasEntre(desde, hasta).filter((d) => d < hoy)
  const tramos = runs
    .map((r) => {
      const ini = r.coverage?.desde ? Date.parse(r.coverage.desde) : inicioDia(r.day)
      const fin = r.coverage?.hasta ? Date.parse(r.coverage.hasta) : inicioDia(r.day) + 86_400_000
      return [ini, fin] as [number, number]
    })
    .sort((a, b) => a[0] - b[0])
  const juntos: [number, number][] = []
  for (const t of tramos) {
    const ult = juntos[juntos.length - 1]
    if (ult && t[0] <= ult[1] + 60_000) ult[1] = Math.max(ult[1], t[1])
    else juntos.push([t[0], t[1]])
  }
  const margen = 2 * 3_600_000
  const cubierto = (d: string) => {
    const ini = inicioDia(d)
    return juntos.some(([a, b]) => a <= ini + margen && b >= ini + 86_400_000 - margen)
  }
  const sin = dias.filter((d) => !cubierto(d))
  return {
    encontradas: runs.reduce((s, r) => s + (r.coverage?.total || 0), 0),
    revisadas: runs.reduce((s, r) => s + (r.coverage?.revisadas || 0), 0),
    sin_leer: runs.reduce((s, r) => s + (r.coverage?.sin_leer || 0), 0),
    dias_revisados: runs.length,
    dias_sin_revisar: sin.reverse().slice(0, 15),
    dias_recortados: runs.filter((r) => r.coverage?.recortado || r.coverage?.truncado).length,
    aproximado: runs.some((r) => r.coverage?.aproximado),
    sin_verificar: runs.filter((r) => r.coverage && !r.coverage.verificable).length,
  }
}

export type DatosMes = {
  mes: string
  nombre: string
  en_curso: boolean
  /** Conversaciones del mes que se pudieron leer */
  total: number
  filas: FilaTipo[]
  /** Todas juntas (y el mes anterior, para comparar) */
  global: FilaTipo
  global_antes: FilaTipo | null
  cobertura: Cobertura
  /** Nombres que la IA puso y que aún no llevan a ningún tipo */
  sin_agrupar: { conversaciones: number; nombres: { nombre: string; veces: number }[] }
  tipos: Tipo[]
  /** Tipos que nacieron este mes */
  nuevos: string[]
  informe: MensualRow | null
}

type ConRun = { c: ConvReview; run_id: string }

/** Las conversaciones leídas de una lista de ejecuciones (cada una con el id de su ejecución, para poder abrirla). */
async function convsDeRuns(runs: VigRun[]): Promise<ConRun[]> {
  if (!runs.length) return []
  const ids = runs.map((r) => r.id)
  const { rows } = await query<Record<string, unknown>>(`SELECT * FROM retencion_vig_convs WHERE run_id = ANY($1::bigint[]) AND veredicto <> 'error'`, [ids])
  return rows.map((r) => ({ c: toConv(r), run_id: String(r.run_id) }))
}

/** Las conversaciones leídas de un mes (para ordenar los nombres de tipo que aún no están unidos). */
export async function convsDeMes(proyectoId: string, mes: string): Promise<ConvReview[]> {
  await ensureVigTables()
  const { desde, hasta } = limitesDelMes(mes)
  const { runs } = await weekData(proyectoId, desde, hasta)
  return (await convsDeRuns(runs)).map((x) => x.c)
}

/** Lo que dice una fila del mes anterior, en pequeño. */
const resumenAntes = (f: FilaTipo): NonNullable<FilaTipo['antes']> => ({ total: f.total, pct_resueltas: f.pct_resueltas, satisfaccion: f.satisfaccion?.diferencia ?? null, naturalidad: f.naturalidad, pct_cumple: f.pct_cumple })

export async function datosDelMes(proyectoId: string, mes: string, ahora = new Date()): Promise<DatosMes> {
  await ensureVigTables()
  const hoy = localDay(ahora, TZ)
  const { desde, hasta } = limitesDelMes(mes)
  const prev = limitesDelMes(mesAnterior(mes))
  const [cur, pre, tipos, manual, informe] = await Promise.all([
    weekData(proyectoId, desde, hasta),
    weekData(proyectoId, prev.desde, prev.hasta),
    listTipos(proyectoId),
    listTipoManual(proyectoId),
    getMensual(proyectoId, mes),
  ])
  const [convs, convsPre] = await Promise.all([convsDeRuns(cur.runs), convsDeRuns(pre.runs)])
  const cubos = repartir(convs, tipos, manual)
  const cubosPre = repartir(convsPre, tipos, manual)
  const antesDe = new Map(cubosPre.map((c) => [c.id ?? c.nombre, filaDe(c, convsPre.length)]))
  const filas = cubos
    .map((c) => {
      const a = antesDe.get(c.id ?? c.nombre)
      return filaDe(c, convs.length, a ? resumenAntes(a) : null)
    })
    .sort((a, b) => b.total - a.total)
  const todas = (x: ConRun[]): Cubo => ({ id: 'todas', nombre: 'Todas las consultas', estado: 'activo', tipo: null, convs: x })
  const global = filaDe(todas(convs), convs.length)
  global.avisos = []
  const globalAntes = convsPre.length ? filaDe(todas(convsPre), convsPre.length) : null
  const sin = nombresSinAgrupar(convs.map((x) => x.c), tipos)
  const desdeMes = Date.parse(`${desde}T00:00:00Z`) - 86_400_000
  const hastaMes = Date.parse(`${hasta}T00:00:00Z`) + 86_400_000
  return {
    mes,
    nombre: nombreMes(mes),
    en_curso: mes === mesActual(ahora),
    total: convs.length,
    filas,
    global,
    global_antes: globalAntes,
    cobertura: coberturaDe(cur.runs, mes, hoy),
    sin_agrupar: { conversaciones: sin.reduce((s, n) => s + n.veces, 0), nombres: sin.slice(0, 30).map((n) => ({ nombre: n.nombre, veces: n.veces })) },
    tipos,
    nuevos: tipos.filter((t) => t.estado === 'activo' && t.origen === 'ia' && Date.parse(t.creado) > desdeMes && Date.parse(t.creado) < hastaMes).map((t) => t.nombre),
    informe,
  }
}

/** Frases de casos de un tipo (para proponer su instrucción): las últimas conversaciones de ese tipo, ya sin datos personales. */
export async function casosDelTipo(proyectoId: string, tipoId: string, max = 12): Promise<string[]> {
  await ensureVigTables()
  const [tipos, manual] = await Promise.all([listTipos(proyectoId), listTipoManual(proyectoId)])
  const { rows } = await query<Record<string, unknown>>(
    `SELECT * FROM retencion_vig_convs WHERE proyecto_id = $1 AND tipo IS NOT NULL AND veredicto <> 'error' ORDER BY at DESC NULLS LAST LIMIT 600`,
    [proyectoId]
  )
  const cubos = repartir(rows.map((r) => ({ c: toConv(r), run_id: String(r.run_id) })), tipos, manual)
  const cubo = cubos.find((c) => c.id === tipoId)
  return (cubo?.convs || [])
    .map((x) => limpia(x.c.tipo?.resumen || x.c.experiencia?.detalle_resolucion))
    .filter(Boolean)
    .slice(0, max)
}

/** El día de una ejecución (para decir «revisión del 3 de diciembre»). */
export async function diaDeEjecucion(runId: string): Promise<string | null> {
  return (await getVigRun(runId))?.day ?? null
}
