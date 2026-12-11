import { query } from '@/lib/db'
import { enrichNorma, listNormas } from '@/lib/retencion/qa/store'
import { ordenarTareas, tareasDeConversaciones } from './alertas'
import type { Gravedad, Norma } from '@/lib/retencion/qa/types'
import { squash } from './review'
import { semaforo } from './semaforo'
import { ensureVigTables, getVigRun, listConvReviews } from './store'
import { CODIGO_PROMPT, CODIGO_SISTEMA, type ConvReview, type Hallazgo, type VigRun } from './types'

/**
 * «Esto estaba bien»: la dirección revisa un fallo que marcó la IA y lo da por correcto.
 *  1. La conversación pasa a correcta y se rehacen las cifras y el semáforo de ese día (se puede deshacer).
 *  2. El auditor aprende: las siguientes revisiones reciben el caso y el porqué, y el mismo fallo
 *     en la misma conversación ya no vuelve a contarse.
 *  3. Si quiere, el porqué se escribe en la norma para que no se confunda más.
 */

export type Correccion = {
  id: string
  fuente: string
  conv_id: string
  /** Los fallos que se quitaron (norma, frase y por qué lo marcó la IA) */
  quitados: Hallazgo[]
  /** Por qué estaba bien, en palabras de quien lo corrigió */
  explicacion: string
  autor: string
  created_at: string
}

const PESO: Record<Gravedad, number> = { baja: 1, media: 2, alta: 3 }

/* ───────────── lógica (sin base de datos) ───────────── */

/**
 * La conversación sin los fallos de esas normas (sin `codigos`, sin ninguno) y los que se han quitado.
 * Si no queda nada, pasa a correcta.
 */
export function quitarFallos(c: ConvReview, codigos: string[] | null, gravedades: Map<string, Gravedad> = new Map()): { conv: ConvReview; quitados: Hallazgo[] } {
  const pedidos = new Set((codigos || []).map((x) => x.toLowerCase()))
  const fuera = (codigo: string) => !pedidos.size || pedidos.has(codigo.toLowerCase())
  // Las revisiones antiguas no traen el detalle por norma: se monta con lo que hay
  const hallazgos: Hallazgo[] = c.hallazgos?.length
    ? c.hallazgos
    : c.normas.map((codigo) => ({ codigo, regla: null, resultado: c.veredicto === 'incumple' ? 'incumple' : 'duda', porque: c.motivo, cita: c.evidencia ?? null }))
  const quitados = hallazgos.filter((h) => fuera(h.codigo))
  const quedan = hallazgos.filter((h) => !fuera(h.codigo))
  const veredicto: ConvReview['veredicto'] = quedan.some((h) => h.resultado === 'incumple') ? 'incumple' : quedan.length ? 'dudosa' : 'bien'
  const graves = quedan.filter((h) => h.resultado === 'incumple').map((h) => gravedades.get(h.codigo.toLowerCase()) || c.gravedad || 'media')
  return {
    quitados,
    conv: {
      ...c,
      veredicto,
      normas: c.normas.filter((x) => !fuera(x)),
      hallazgos: quedan.length ? quedan : null,
      gravedad: veredicto === 'incumple' ? graves.sort((a, b) => PESO[b] - PESO[a])[0] : veredicto === 'dudosa' ? 'baja' : null,
      mejora: veredicto === 'bien' ? null : c.mejora,
      evidencia: veredicto === 'bien' ? null : c.evidencia,
    },
  }
}

/** ¿Es la misma frase? (la IA no siempre recorta la cita igual) */
function mismaCita(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = squash(a || '')
  const y = squash(b || '')
  return x.length >= 12 && y.length >= 12 && (x.includes(y) || y.includes(x))
}

/**
 * Red de seguridad al volver a revisar: si la IA marca otra vez la misma frase de la misma conversación
 * con la misma norma que ya se dio por buena, no se cuenta.
 */
export function aplicarCorrecciones(rv: ConvReview, correcciones: Correccion[], gravedades?: Map<string, Gravedad>): ConvReview {
  if (rv.veredicto !== 'incumple' && rv.veredicto !== 'dudosa') return rv
  const mias = correcciones.filter((c) => c.fuente === rv.fuente && c.conv_id === rv.conv_id)
  if (!mias.length) return rv
  const repetidos = (rv.hallazgos || [])
    .filter((h) => mias.some((c) => c.quitados.some((q) => q.codigo.toLowerCase() === h.codigo.toLowerCase() && mismaCita(q.cita, h.cita))))
    .map((h) => h.codigo)
  if (!repetidos.length) return rv
  return { ...quitarFallos(rv, repetidos, gravedades).conv, verificacion: `Ya lo habías dado por bueno (${repetidos.join(', ')}): no se vuelve a contar.` }
}

const corto = (t: string, max: number) => {
  const s = t.replace(/\s+/g, ' ').trim()
  return s.length > max ? `${s.slice(0, max - 1)}…` : s
}

const POR_NORMA = 4
const EN_TOTAL = 30

/** Lo que se le cuenta al auditor: los casos ya corregidos de las normas activas, los más recientes primero. */
export function aprendidoTexto(correcciones: Correccion[], normas: Pick<Norma, 'code'>[]): string {
  // Lo que no sale de una norma (el prompt y el sistema) también se aprende
  const activas = new Map([CODIGO_PROMPT, CODIGO_SISTEMA, ...normas.map((n) => n.code)].map((c) => [c.toLowerCase(), c]))
  const porNorma = new Map<string, string[]>()
  let total = 0
  for (const c of correcciones) {
    for (const h of c.quitados) {
      const code = activas.get(h.codigo.toLowerCase())
      if (!code || total >= EN_TOTAL) continue
      const lista = porNorma.get(code) || []
      const linea = [
        h.cita ? `Se marcó por la frase «${corto(h.cita, 160)}»` : h.porque ? `Se marcó porque ${corto(h.porque, 160)}` : 'Se marcó como fallo',
        c.explicacion ? `y está BIEN porque: ${corto(c.explicacion, 300)}` : 'y la dirección dice que está BIEN',
      ].join(' ')
      if (lista.length >= POR_NORMA || lista.includes(linea)) continue
      porNorma.set(code, [...lista, linea])
      total++
    }
  }
  return Array.from(porNorma.entries())
    .map(([code, lineas]) => `${code}:\n${lineas.map((l) => `  - ${l}`).join('\n')}`)
    .join('\n')
}

const COMPROBAR_MAX = 600

/** Añade la excepción a «cómo comprobarla» sin pasarse del tamaño (se recorta lo antiguo, nunca lo nuevo). */
export function aclararTexto(actual: string | null | undefined, aclaracion: string): string {
  const nueva = `No es fallo si: ${corto(aclaracion, 280).replace(/\.$/, '')}.`
  const previo = (actual || '').trim()
  if (!previo) return nueva
  if (squash(previo).includes(squash(aclaracion))) return previo
  const hueco = COMPROBAR_MAX - nueva.length - 1
  return `${previo.length > hueco ? corto(previo, hueco) : previo} ${nueva}`
}

/** Las cifras y el semáforo de una revisión con sus conversaciones como están ahora. */
export function recontar(run: VigRun, convs: ConvReview[]) {
  if (!run.metrics) return null
  const metrics = {
    ...run.metrics,
    bien: convs.filter((c) => c.veredicto === 'bien').length,
    incumplen: convs.filter((c) => c.veredicto === 'incumple').length,
    dudosas: convs.filter((c) => c.veredicto === 'dudosa').length,
    // Lo que no sale de una conversación (silencio, promesas de otros días) se mantiene
    ...(run.metrics.hacer ? { hacer: ordenarTareas([...run.metrics.hacer.filter((t) => t.tipo === 'silencio' || t.tipo === 'promesa'), ...tareasDeConversaciones(convs)]) } : {}),
  }
  if (run.status !== 'ok' || !run.coverage) return { metrics, estado: run.estado, razones: run.razones }
  const incumpleAlta = convs.filter((c) => c.veredicto === 'incumple' && c.gravedad === 'alta').length
  return { metrics, ...semaforo({ coverage: run.coverage, metrics, incumpleAlta }) }
}

/* ───────────── base de datos ───────────── */

type Fila = { id: string; fuente: string; conv_id: string; quitados: Hallazgo[]; explicacion: string; autor: string; created_at: Date }

const toCorreccion = (r: Fila): Correccion => ({
  id: String(r.id),
  fuente: r.fuente,
  conv_id: r.conv_id,
  quitados: Array.isArray(r.quitados) ? r.quitados : [],
  explicacion: r.explicacion || '',
  autor: r.autor || '',
  created_at: new Date(r.created_at).toISOString(),
})

/** Las correcciones vivas de un cliente, las más nuevas primero. */
export async function listCorrecciones(proyectoId: string, limit = 200): Promise<Correccion[]> {
  await ensureVigTables()
  const { rows } = await query<Fila>(
    `SELECT id, fuente, conv_id, quitados, explicacion, autor, created_at FROM retencion_vig_correcciones
      WHERE proyecto_id = $1 AND anulada_at IS NULL ORDER BY created_at DESC LIMIT $2`,
    [proyectoId, limit]
  )
  return rows.map(toCorreccion)
}

async function guardarConv(runId: string, c: ConvReview): Promise<void> {
  await query(
    `UPDATE retencion_vig_convs SET veredicto = $4, normas = $5::jsonb, gravedad = $6, hallazgos = $7::jsonb, mejora = $8, evidencia = $9, verificacion = $10, correccion = $11::jsonb
      WHERE run_id = $1 AND fuente = $2 AND conv_id = $3`,
    [
      runId,
      c.fuente,
      c.conv_id,
      c.veredicto,
      JSON.stringify(c.normas),
      c.gravedad,
      c.hallazgos?.length ? JSON.stringify(c.hallazgos) : null,
      c.mejora,
      c.evidencia ?? null,
      c.verificacion ?? null,
      c.correccion ? JSON.stringify(c.correccion) : null,
    ]
  )
}

async function rehacerCifras(run: VigRun): Promise<VigRun> {
  const nuevo = recontar(run, await listConvReviews(run.id))
  if (!nuevo) return run
  await query(`UPDATE retencion_vig_runs SET metrics = $2::jsonb, estado = $3, razones = $4::jsonb WHERE id = $1`, [
    run.id,
    JSON.stringify(nuevo.metrics),
    nuevo.estado,
    JSON.stringify(nuevo.razones),
  ])
  return { ...run, ...nuevo }
}

export type SugerenciaNorma = { codigo: string; regla: string; aclaracion: string }

export type Marcada = { correccion_id: string; conv: ConvReview; run: VigRun; sugerencias: SugerenciaNorma[] }

/** Da por buena una conversación (entera o solo en algunas normas). */
export async function marcarCorrecta(o: {
  proyectoId: string
  runId: string
  fuente: string
  convId: string
  codigos?: string[] | null
  explicacion?: string
  autor: string
}): Promise<Marcada> {
  const run = await getVigRun(o.runId)
  if (!run || run.proyecto_id !== o.proyectoId) throw new Error('Revisión no encontrada')
  if (run.status === 'running') throw new Error('Espera a que termine la revisión para corregirla.')
  const antes = (await listConvReviews(o.runId)).find((c) => c.fuente === o.fuente && c.conv_id === o.convId)
  if (!antes) throw new Error('No encuentro esa conversación en la revisión.')
  if (antes.veredicto !== 'incumple' && antes.veredicto !== 'dudosa') throw new Error('Esa conversación no está marcada como fallo ni como dudosa.')

  const normas = (await listNormas(o.proyectoId)).filter((n) => n.estado === 'activa')
  const gravedades = new Map(normas.map((n) => [n.code.toLowerCase(), n.gravedad]))
  const { conv, quitados } = quitarFallos(antes, o.codigos?.length ? o.codigos : null, gravedades)
  if (o.codigos?.length && !quitados.length) throw new Error(`Esa conversación no tiene fallos de ${o.codigos.join(', ')}.`)
  const explicacion = (o.explicacion || '').trim().slice(0, 600)

  const { rows } = await query<{ id: string }>(
    `INSERT INTO retencion_vig_correcciones (proyecto_id, run_id, fuente, conv_id, quitados, explicacion, autor, original)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8::jsonb) RETURNING id`,
    [o.proyectoId, o.runId, o.fuente, o.convId, JSON.stringify(quitados), explicacion, o.autor.slice(0, 120), JSON.stringify(antes)]
  )
  const id = String(rows[0].id)
  const corregida: ConvReview = {
    ...conv,
    correccion: { id, autor: o.autor, explicacion, cuando: new Date().toISOString(), codigos: quitados.map((h) => h.codigo) },
  }
  await guardarConv(o.runId, corregida)
  const despues = await rehacerCifras(run)

  const sugerencias = explicacion
    ? quitados.flatMap((h) => {
        const n = normas.find((x) => x.code.toLowerCase() === h.codigo.toLowerCase())
        return n ? [{ codigo: n.code, regla: n.regla, aclaracion: explicacion }] : []
      })
    : []
  return { correccion_id: id, conv: corregida, run: despues, sugerencias }
}

/** Deja la conversación como estaba antes de corregirla y olvida lo aprendido de ella. */
export async function deshacerCorreccion(proyectoId: string, id: string): Promise<{ run: VigRun | null; conv: ConvReview }> {
  await ensureVigTables()
  const { rows } = await query<{ run_id: string; original: ConvReview }>(
    `UPDATE retencion_vig_correcciones SET anulada_at = NOW() WHERE id = $1 AND proyecto_id = $2 AND anulada_at IS NULL RETURNING run_id, original`,
    [id, proyectoId]
  )
  const row = rows[0]
  if (!row) throw new Error('Esa corrección ya estaba deshecha.')
  await guardarConv(String(row.run_id), row.original)
  const run = await getVigRun(String(row.run_id))
  return { run: run ? await rehacerCifras(run) : null, conv: row.original }
}

/** Escribe en la norma cuándo NO es fallo (sin cambiar lo que exige ni su código). */
export async function aclararNorma(proyectoId: string, codigo: string, aclaracion: string): Promise<{ codigo: string; como_comprobar: string }> {
  const texto = aclaracion.trim()
  if (texto.length < 5) throw new Error('Explica en una frase cuándo no es fallo.')
  const norma = (await listNormas(proyectoId)).find((n) => n.estado === 'activa' && n.code.toLowerCase() === codigo.trim().toLowerCase())
  if (!norma) throw new Error(`No hay ninguna norma activa ${codigo}.`)
  const como_comprobar = aclararTexto(norma.como_comprobar, texto)
  await enrichNorma(proyectoId, norma.code, { como_comprobar })
  return { codigo: norma.code, como_comprobar }
}
