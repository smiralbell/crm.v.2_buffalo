import { query } from '@/lib/db'
import { leerFicha, recolocar, type Ficha } from './ficha'
import { ensureAuditoriaTables } from './schema'
import type { Segmento } from './segmentos'

/** La ficha guardada de cada reunión. Lleva número de versión: dos cambios a la vez no se pisan. */

export type FichaGuardada = { ficha: Ficha; version: number; analizando: boolean; error: string | null }

export async function fichaDe(reunionId: string): Promise<FichaGuardada> {
  await ensureAuditoriaTables()
  const { rows } = await query<{ ficha: unknown; version: number; analizando: boolean; error: string | null }>(
    `SELECT ficha, ficha_version AS version, COALESCE(analisis_desde > NOW() - INTERVAL '3 minutes', FALSE) AS analizando, analisis_error AS error
       FROM auditoria_reuniones WHERE id = $1::uuid`,
    [reunionId]
  )
  const r = rows[0]
  return { ficha: leerFicha(r?.ficha), version: Number(r?.version ?? 0), analizando: Boolean(r?.analizando), error: r?.error ?? null }
}

/** Cambia la ficha sobre su última versión; si alguien la ha cambiado entre medias, repite sobre la nueva. */
export async function cambiarFicha(reunionId: string, fn: (f: Ficha) => Ficha): Promise<FichaGuardada> {
  for (let i = 0; i < 8; i++) {
    const a = await fichaDe(reunionId)
    const ficha = fn(a.ficha)
    const r = await query(`UPDATE auditoria_reuniones SET ficha = $2::jsonb, ficha_version = ficha_version + 1, updated_at = NOW() WHERE id = $1::uuid AND ficha_version = $3`, [
      reunionId,
      JSON.stringify(ficha),
      a.version,
    ])
    if (r.rowCount) return { ...a, ficha, version: a.version + 1 }
  }
  throw new Error('La ficha está cambiando a la vez en varios sitios')
}

/** Reserva el análisis: solo lo hace uno a la vez. Si se queda colgado, a los 3 minutos se suelta. */
export async function reservarAnalisis(reunionId: string): Promise<boolean> {
  const r = await query(
    `UPDATE auditoria_reuniones SET analisis_desde = NOW() WHERE id = $1::uuid AND (analisis_desde IS NULL OR analisis_desde < NOW() - INTERVAL '3 minutes')`,
    [reunionId]
  )
  return r.rowCount > 0
}

export async function soltarAnalisis(reunionId: string, p: { rev?: number; error: string | null }): Promise<void> {
  await query(
    `UPDATE auditoria_reuniones SET analisis_desde = NULL, analisis_at = NOW(), analisis_error = $3,
            ficha_rev = GREATEST(ficha_rev, COALESCE($2::bigint, ficha_rev)) WHERE id = $1::uuid`,
    [reunionId, p.rev ?? null, p.error]
  )
}

/** Cuánto se ha dicho desde el último análisis. */
export async function porAnalizar(reunionId: string): Promise<{ letras: number; segundos: number; terminada: boolean; con_error: boolean }> {
  const { rows } = await query<{ letras: string; segundos: string | null; terminada: boolean; con_error: boolean }>(
    `SELECT COALESCE((SELECT SUM(LENGTH(s.texto)) FROM auditoria_segmentos s
                       WHERE s.reunion_id = r.id AND NOT s.sustituido AND s.rev > r.ficha_rev AND s.updated_at < NOW() - INTERVAL '2 seconds'), 0) AS letras,
            EXTRACT(EPOCH FROM NOW() - r.analisis_at) AS segundos, r.estado = 'terminada' AS terminada, r.analisis_error IS NOT NULL AS con_error
       FROM auditoria_reuniones r WHERE r.id = $1::uuid`,
    [reunionId]
  )
  const x = rows[0]
  return { letras: Number(x?.letras ?? 0), segundos: x?.segundos == null ? 9999 : Number(x.segundos), terminada: Boolean(x?.terminada), con_error: Boolean(x?.con_error) }
}

type FilaSeg = { id: string; rev: string; hablante: string; texto: string; en: Date }
export type SegCorto = Pick<Segmento, 'id' | 'rev' | 'hablante' | 'texto' | 'en'>
const corto = (r: FilaSeg): SegCorto => ({ id: Number(r.id), rev: Number(r.rev), hablante: r.hablante, texto: r.texto, en: new Date(r.en).toISOString() })

/** Lo nuevo por analizar (hasta `maxLetras`) y un poco de lo anterior para que se entienda. */
export async function tramoPorAnalizar(reunionId: string, maxLetras: number): Promise<{ antes: SegCorto[]; nuevos: SegCorto[]; rev: number }> {
  const { rows } = await query<FilaSeg>(
    `SELECT s.id, s.rev, s.hablante, s.texto, s.en FROM auditoria_segmentos s JOIN auditoria_reuniones r ON r.id = s.reunion_id
      WHERE s.reunion_id = $1::uuid AND NOT s.sustituido AND s.rev > r.ficha_rev AND s.updated_at < NOW() - INTERVAL '2 seconds'
      ORDER BY s.rev LIMIT 400`,
    [reunionId]
  )
  const nuevos: SegCorto[] = []
  let letras = 0
  for (const r of rows.map(corto)) {
    if (nuevos.length && letras + r.texto.length > maxLetras) break
    nuevos.push(r)
    letras += r.texto.length
  }
  if (!nuevos.length) return { antes: [], nuevos, rev: 0 }
  const rev = Math.max(...nuevos.map((s) => s.rev))
  nuevos.sort((a, b) => a.en.localeCompare(b.en) || a.id - b.id)
  const antes = await query<FilaSeg>(
    `SELECT id, rev, hablante, texto, en FROM auditoria_segmentos
      WHERE reunion_id = $1::uuid AND NOT sustituido AND (en, id) < ($2::timestamptz, $3::bigint) AND NOT (id = ANY($4::bigint[]))
      ORDER BY en DESC, id DESC LIMIT 14`,
    [reunionId, nuevos[0].en, nuevos[0].id, nuevos.map((s) => s.id)]
  )
  return { antes: antes.rows.map(corto).reverse(), nuevos, rev }
}

export async function idsDeSegmentos(reunionId: string): Promise<Set<number>> {
  const { rows } = await query<{ id: string }>(`SELECT id FROM auditoria_segmentos WHERE reunion_id = $1::uuid AND NOT sustituido`, [reunionId])
  return new Set(rows.map((r) => Number(r.id)))
}

/** Tras cambiar la transcripción por la definitiva, los datos señalan al fragmento equivalente. */
export async function recolocarFicha(reunionId: string): Promise<void> {
  const { rows } = await query<{ viejo: string; nuevo: string | null }>(
    `SELECT v.id AS viejo, (SELECT n.id FROM auditoria_segmentos n WHERE n.reunion_id = v.reunion_id AND NOT n.sustituido
                             ORDER BY ABS(EXTRACT(EPOCH FROM n.en - v.en)) LIMIT 1) AS nuevo
       FROM auditoria_segmentos v WHERE v.reunion_id = $1::uuid AND v.sustituido`,
    [reunionId]
  )
  const mapa = new Map(rows.filter((r) => r.nuevo).map((r) => [Number(r.viejo), Number(r.nuevo)]))
  if (mapa.size) await cambiarFicha(reunionId, (f) => recolocar(f, mapa))
}

/** Reuniones en marcha o recién acabadas con algo dicho y sin analizar. */
export async function reunionesPorAnalizar(): Promise<string[]> {
  const { rows } = await query<{ id: string }>(
    `SELECT r.id::text FROM auditoria_reuniones r
      WHERE r.estado IN ('en_curso', 'terminada') AND r.ultimo_segmento_at > NOW() - INTERVAL '24 hours'
        AND EXISTS (SELECT 1 FROM auditoria_segmentos s WHERE s.reunion_id = r.id AND NOT s.sustituido AND s.rev > r.ficha_rev)
      ORDER BY r.estado, r.ultimo_segmento_at DESC LIMIT 5`
  )
  return rows.map((r) => r.id)
}
