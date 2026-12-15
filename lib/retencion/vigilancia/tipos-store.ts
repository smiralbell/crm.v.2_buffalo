import { query } from '@/lib/db'
import type { BrainUsage } from '@/lib/retencion/qa/types'
import { ensureVigTables } from './store'
import { clave, limpiarNombre, type Tipo, type TipoEstado } from './tipos'

/** Tablas de los tipos de consulta. Se crean solas, como el resto de la vigilancia (el SQL está también en prisma/CREATE_RETENCION_VIG_TIPOS.sql). */
let ensured: Promise<void> | null = null

export function ensureTiposTables(): Promise<void> {
  if (!ensured) {
    ensured = (async () => {
      await ensureVigTables()
      await query(`
        CREATE TABLE IF NOT EXISTS retencion_vig_tipos (
          id             BIGSERIAL PRIMARY KEY,
          proyecto_id    UUID NOT NULL,
          nombre         TEXT NOT NULL,
          descripcion    TEXT NOT NULL DEFAULT '',
          instruccion    TEXT NOT NULL DEFAULT '',
          instruccion_ok BOOLEAN NOT NULL DEFAULT FALSE,
          alias          JSONB NOT NULL DEFAULT '[]'::jsonb,
          estado         TEXT NOT NULL DEFAULT 'activo',
          fusionado_en   BIGINT,
          origen         TEXT NOT NULL DEFAULT 'ia',
          created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )`)
      await query(`CREATE INDEX IF NOT EXISTS retencion_vig_tipos_proyecto ON retencion_vig_tipos (proyecto_id)`)
      // Cuando una persona cambia a mano el tipo de una conversación, se respeta aunque se vuelva a revisar
      await query(`
        CREATE TABLE IF NOT EXISTS retencion_vig_tipo_manual (
          proyecto_id UUID NOT NULL,
          fuente      TEXT NOT NULL,
          conv_id     TEXT NOT NULL,
          tipo_id     BIGINT NOT NULL,
          autor       TEXT NOT NULL DEFAULT '',
          created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          PRIMARY KEY (proyecto_id, fuente, conv_id)
        )`)
      // La lectura de la IA del mes de cada cliente
      await query(`
        CREATE TABLE IF NOT EXISTS retencion_vig_mensual (
          proyecto_id UUID NOT NULL,
          mes         TEXT NOT NULL,
          status      TEXT NOT NULL DEFAULT 'running',
          output      JSONB,
          usage       JSONB,
          error       TEXT,
          started_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          finished_at TIMESTAMPTZ,
          PRIMARY KEY (proyecto_id, mes)
        )`)
    })().catch((e) => {
      ensured = null
      throw e
    })
  }
  return ensured
}

const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : '')

type Row = Record<string, unknown>

function toTipo(r: Row): Tipo {
  return {
    id: String(r.id),
    nombre: String(r.nombre),
    descripcion: String(r.descripcion || ''),
    instruccion: String(r.instruccion || ''),
    instruccion_ok: r.instruccion_ok === true,
    alias: Array.isArray(r.alias) ? (r.alias as unknown[]).map(String) : [],
    estado: (['activo', 'archivado', 'fusionado'].includes(String(r.estado)) ? r.estado : 'activo') as TipoEstado,
    fusionado_en: r.fusionado_en == null ? null : String(r.fusionado_en),
    origen: r.origen === 'manual' ? 'manual' : 'ia',
    creado: iso(r.created_at),
    actualizado: iso(r.updated_at),
  }
}

const COLS = `id::text AS id, nombre, descripcion, instruccion, instruccion_ok, alias, estado, fusionado_en::text AS fusionado_en, origen, created_at, updated_at`

/** Todos los tipos del cliente (también los archivados y fusionados: las conversaciones antiguas siguen enlazadas a ellos). */
export async function listTipos(proyectoId: string): Promise<Tipo[]> {
  await ensureTiposTables()
  const { rows } = await query<Row>(`SELECT ${COLS} FROM retencion_vig_tipos WHERE proyecto_id = $1 ORDER BY created_at, id`, [proyectoId])
  return rows.map(toTipo)
}

export async function getTipo(proyectoId: string, id: string): Promise<Tipo | null> {
  await ensureTiposTables()
  const { rows } = await query<Row>(`SELECT ${COLS} FROM retencion_vig_tipos WHERE proyecto_id = $1 AND id = $2`, [proyectoId, id])
  return rows[0] ? toTipo(rows[0]) : null
}

export type NuevoTipo = { nombre: string; descripcion?: string; instruccion?: string; instruccion_ok?: boolean; origen?: 'ia' | 'manual' }

/** Crea un tipo. Si ya hay uno con ese nombre (o que lo tenga de alias), devuelve ese: no se duplica. */
export async function createTipo(proyectoId: string, t: NuevoTipo): Promise<Tipo> {
  await ensureTiposTables()
  const nombre = limpiarNombre(t.nombre)
  if (!nombre) throw new Error('El tipo necesita un nombre.')
  const todos = await listTipos(proyectoId)
  const k = clave(nombre)
  const ya = todos.find((x) => clave(x.nombre) === k) || todos.find((x) => x.alias.some((a) => clave(a) === k))
  if (ya) return ya
  const { rows } = await query<Row>(
    `INSERT INTO retencion_vig_tipos (proyecto_id, nombre, descripcion, instruccion, instruccion_ok, origen)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING ${COLS}`,
    [proyectoId, nombre, (t.descripcion || '').trim().slice(0, 400), (t.instruccion || '').trim().slice(0, 1500), Boolean(t.instruccion_ok), t.origen === 'manual' ? 'manual' : 'ia']
  )
  return toTipo(rows[0])
}

export type CambioTipo = { nombre?: string; descripcion?: string; instruccion?: string; instruccion_ok?: boolean }

/** Edita un tipo. Si se cambia el nombre, el anterior queda como alias: las conversaciones antiguas siguen enlazadas. */
export async function updateTipo(proyectoId: string, id: string, c: CambioTipo): Promise<Tipo> {
  const cur = await getTipo(proyectoId, id)
  if (!cur) throw new Error('Ese tipo no existe.')
  let nombre = cur.nombre
  let alias = cur.alias
  if (c.nombre != null) {
    const nuevo = limpiarNombre(c.nombre)
    if (!nuevo) throw new Error('El tipo necesita un nombre.')
    if (clave(nuevo) !== clave(cur.nombre)) {
      const otro = (await listTipos(proyectoId)).find((x) => x.id !== id && x.estado !== 'fusionado' && clave(x.nombre) === clave(nuevo))
      if (otro) throw new Error(`Ya hay un tipo que se llama «${otro.nombre}». Si es lo mismo, fusiónalos.`)
      alias = Array.from(new Set([...alias, cur.nombre].filter((a) => clave(a) !== clave(nuevo))))
      nombre = nuevo
    } else nombre = nuevo
  }
  const instruccion = c.instruccion != null ? c.instruccion.trim().slice(0, 1500) : cur.instruccion
  // Quien escribe o cambia la instrucción a mano la da por buena; solo una propuesta de la IA queda sin confirmar
  const ok = c.instruccion_ok != null ? c.instruccion_ok : c.instruccion != null ? Boolean(instruccion) : cur.instruccion_ok
  const { rows } = await query<Row>(
    `UPDATE retencion_vig_tipos SET nombre = $3, descripcion = $4, instruccion = $5, instruccion_ok = $6, alias = $7::jsonb, updated_at = NOW()
      WHERE proyecto_id = $1 AND id = $2 RETURNING ${COLS}`,
    [proyectoId, id, nombre, c.descripcion != null ? c.descripcion.trim().slice(0, 400) : cur.descripcion, instruccion, ok && Boolean(instruccion), JSON.stringify(alias)]
  )
  return toTipo(rows[0])
}

export async function setEstadoTipo(proyectoId: string, id: string, estado: Exclude<TipoEstado, 'fusionado'>): Promise<void> {
  await ensureTiposTables()
  await query(`UPDATE retencion_vig_tipos SET estado = $3, fusionado_en = NULL, updated_at = NOW() WHERE proyecto_id = $1 AND id = $2`, [proyectoId, id, estado])
}

/** Fusiona un tipo en otro: sus conversaciones pasan al destino. Se deshace con «restaurar». */
export async function fusionarTipo(proyectoId: string, origenId: string, destinoId: string): Promise<void> {
  if (origenId === destinoId) throw new Error('Elige otro tipo para fusionar.')
  const todos = await listTipos(proyectoId)
  const origen = todos.find((t) => t.id === origenId)
  let destino = todos.find((t) => t.id === destinoId)
  if (!origen || !destino) throw new Error('Ese tipo no existe.')
  // Si el destino ya está fusionado en otro, se va al final de la cadena (y nunca se hace un círculo)
  const visto = new Set<string>()
  while (destino.estado === 'fusionado' && destino.fusionado_en && !visto.has(destino.id)) {
    visto.add(destino.id)
    destino = todos.find((t) => t.id === destino!.fusionado_en) || destino
  }
  if (destino.id === origen.id) throw new Error('Esos dos tipos ya son el mismo.')
  await query(`UPDATE retencion_vig_tipos SET estado = 'fusionado', fusionado_en = $3, updated_at = NOW() WHERE proyecto_id = $1 AND id = $2`, [proyectoId, origen.id, destino.id])
}

/** Añade nombres con los que la IA llamó a lo mismo (sin repetir). */
export async function addAlias(proyectoId: string, id: string, nombres: string[]): Promise<void> {
  const cur = await getTipo(proyectoId, id)
  if (!cur) return
  const ya = new Set([clave(cur.nombre), ...cur.alias.map(clave)])
  const nuevos = nombres.filter((n) => clave(n) && !ya.has(clave(n)))
  if (!nuevos.length) return
  await query(`UPDATE retencion_vig_tipos SET alias = $3::jsonb, updated_at = NOW() WHERE proyecto_id = $1 AND id = $2`, [
    proyectoId,
    id,
    JSON.stringify(Array.from(new Set([...cur.alias, ...nuevos])).slice(0, 200)),
  ])
}

/* ───────────── el tipo cambiado a mano ───────────── */

export async function listTipoManual(proyectoId: string): Promise<Map<string, string>> {
  await ensureTiposTables()
  const { rows } = await query<{ fuente: string; conv_id: string; tipo_id: string }>(
    `SELECT fuente, conv_id, tipo_id::text AS tipo_id FROM retencion_vig_tipo_manual WHERE proyecto_id = $1`,
    [proyectoId]
  )
  return new Map(rows.map((r) => [`${r.fuente}|${r.conv_id}`, r.tipo_id]))
}

/** Cambia a mano el tipo de una conversación (tipoId null = volver a lo que dijo la IA). */
export async function setTipoManual(proyectoId: string, fuente: string, convId: string, tipoId: string | null, autor: string): Promise<void> {
  await ensureTiposTables()
  if (!tipoId) {
    await query(`DELETE FROM retencion_vig_tipo_manual WHERE proyecto_id = $1 AND fuente = $2 AND conv_id = $3`, [proyectoId, fuente, convId])
    return
  }
  if (!(await getTipo(proyectoId, tipoId))) throw new Error('Ese tipo no existe.')
  await query(
    `INSERT INTO retencion_vig_tipo_manual (proyecto_id, fuente, conv_id, tipo_id, autor) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (proyecto_id, fuente, conv_id) DO UPDATE SET tipo_id = EXCLUDED.tipo_id, autor = EXCLUDED.autor, created_at = NOW()`,
    [proyectoId, fuente, convId.slice(0, 200), tipoId, autor.slice(0, 120)]
  )
}

/* ───────────── la lectura de la IA del mes ───────────── */

export type MensualRow = { mes: string; status: 'running' | 'ok' | 'error'; output: unknown; usage: BrainUsage | null; error: string | null; started_at: string; finished_at: string | null }

export async function getMensual(proyectoId: string, mes: string): Promise<MensualRow | null> {
  await ensureTiposTables()
  // Una lectura «en marcha» de hace más de 30 minutos ya no la hace nadie
  await query(
    `UPDATE retencion_vig_mensual SET status = 'error', error = 'Se cortó a mitad. Vuelve a lanzarla.', finished_at = NOW()
      WHERE proyecto_id = $1 AND mes = $2 AND status = 'running' AND started_at < NOW() - INTERVAL '30 minutes'`,
    [proyectoId, mes]
  )
  const { rows } = await query<Row>(`SELECT * FROM retencion_vig_mensual WHERE proyecto_id = $1 AND mes = $2`, [proyectoId, mes])
  const r = rows[0]
  return r
    ? {
        mes,
        status: (r.status as MensualRow['status']) || 'running',
        output: r.output ?? null,
        usage: (r.usage as BrainUsage | null) ?? null,
        error: (r.error as string | null) ?? null,
        started_at: iso(r.started_at),
        finished_at: r.finished_at ? iso(r.finished_at) : null,
      }
    : null
}

/** Abre la lectura del mes. Devuelve false si ya hay una en marcha. */
export async function startMensual(proyectoId: string, mes: string): Promise<boolean> {
  await ensureTiposTables()
  const cur = await getMensual(proyectoId, mes)
  if (cur?.status === 'running') return false
  await query(
    `INSERT INTO retencion_vig_mensual (proyecto_id, mes, status, started_at) VALUES ($1, $2, 'running', NOW())
     ON CONFLICT (proyecto_id, mes) DO UPDATE SET status = 'running', error = NULL, started_at = NOW(), finished_at = NULL`,
    [proyectoId, mes]
  )
  return true
}

export async function finishMensual(proyectoId: string, mes: string, r: { status: 'ok' | 'error'; output: unknown; usage: BrainUsage | null; error: string | null }): Promise<void> {
  await query(`UPDATE retencion_vig_mensual SET status = $3, output = $4::jsonb, usage = $5::jsonb, error = $6, finished_at = NOW() WHERE proyecto_id = $1 AND mes = $2`, [
    proyectoId,
    mes,
    r.status,
    r.output ? JSON.stringify(r.output) : null,
    r.usage ? JSON.stringify(r.usage) : null,
    r.error,
  ])
}
