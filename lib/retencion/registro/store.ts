import { query } from '@/lib/db'
import { conRegistro, ocultarPersonales, tardo, type NivelRegistro } from './contexto'

/**
 * Registro de los trabajos que no son el rastreo del cerebro (que tiene el suyo, nodo a nodo):
 * el filtro de normas, la búsqueda de cambios del repositorio y la vigilancia.
 */

export type AmbitoRegistro = 'normas' | 'cambios' | 'vigilancia' | 'examen'
export type LineaRegistro = { at: string; nivel: NivelRegistro; texto: string }

const MAX_LINEAS = 5000
const MAX_TEXTO = 4000
/** Cuántos días se guarda. */
const DIAS = 30

let lista: Promise<void> | null = null
function ensureTabla(): Promise<void> {
  lista ??= (async () => {
    await query(`
      CREATE TABLE IF NOT EXISTS retencion_registro (
        id           BIGSERIAL PRIMARY KEY,
        proyecto_id  UUID NOT NULL,
        ambito       TEXT NOT NULL,
        ejecucion    TEXT NOT NULL,
        at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        nivel        TEXT NOT NULL DEFAULT 'info',
        texto        TEXT NOT NULL
      )`)
    await query(`CREATE INDEX IF NOT EXISTS retencion_registro_ejecucion ON retencion_registro (proyecto_id, ambito, ejecucion, id)`)
  })().catch((e) => {
    lista = null
    throw e
  })
  return lista
}

/**
 * Ejecuta un trabajo apuntando todo lo que hace. Las líneas se guardan en segundo plano y en orden;
 * si la base de datos falla, el trabajo sigue igual.
 */
export async function registrarTrabajo<T>(
  args: { proyectoId: string; ambito: AmbitoRegistro; ejecucion: string; titulo: string; contenido: boolean },
  fn: () => Promise<T>
): Promise<T> {
  const { proyectoId, ambito, ejecucion } = args
  let cadena: Promise<unknown> = ensureTabla()
    .then(() => query(`DELETE FROM retencion_registro WHERE proyecto_id = $1 AND ambito = $2 AND at < NOW() - make_interval(days => $3)`, [proyectoId, ambito, DIAS]))
    .catch(() => undefined)
  let lineas = 0
  const escribir = (nivel: NivelRegistro, texto: string) => {
    if (lineas >= MAX_LINEAS && nivel !== 'error' && nivel !== 'aviso') return
    lineas++
    cadena = cadena
      .then(() => query(`INSERT INTO retencion_registro (proyecto_id, ambito, ejecucion, nivel, texto) VALUES ($1, $2, $3, $4, $5)`, [proyectoId, ambito, ejecucion, nivel, texto.slice(0, MAX_TEXTO)]))
      .catch(() => undefined)
  }
  const t0 = Date.now()
  escribir('info', ocultarPersonales(`EMPIEZA: ${args.titulo}`))
  try {
    const r = await conRegistro({ escribir, contenido: args.contenido }, fn)
    escribir('ok', `TERMINA · ha tardado ${tardo(t0)}`)
    return r
  } catch (e) {
    escribir('error', ocultarPersonales(`SE HA CORTADO tras ${tardo(t0)}: ${e instanceof Error ? e.message : String(e)}`))
    throw e
  } finally {
    await cadena
  }
}

/** La última ejecución de un ámbito (o la que se pida), entera y en orden. */
export async function leerRegistro(proyectoId: string, ambito: AmbitoRegistro, ejecucion?: string | null): Promise<{ ejecucion: string | null; lineas: LineaRegistro[] }> {
  await ensureTabla()
  let cual = ejecucion || null
  if (!cual) {
    const { rows } = await query<{ ejecucion: string }>(`SELECT ejecucion FROM retencion_registro WHERE proyecto_id = $1 AND ambito = $2 ORDER BY id DESC LIMIT 1`, [proyectoId, ambito])
    cual = rows[0]?.ejecucion ?? null
  }
  if (!cual) return { ejecucion: null, lineas: [] }
  const { rows } = await query<{ at: Date; nivel: string; texto: string }>(
    `SELECT at, nivel, texto FROM retencion_registro WHERE proyecto_id = $1 AND ambito = $2 AND ejecucion = $3 ORDER BY id ASC LIMIT ${MAX_LINEAS + 200}`,
    [proyectoId, ambito, cual]
  )
  return { ejecucion: cual, lineas: rows.map((r) => ({ at: new Date(r.at).toISOString(), nivel: r.nivel as NivelRegistro, texto: r.texto })) }
}
