import { query } from '@/lib/db'
import { ensureAuditoriaTables } from './schema'
import type { Segmento, SegmentoNuevo } from './segmentos'

/** La transcripción de cada reunión, trozo a trozo. */

type Fila = Omit<Segmento, 'en' | 'id' | 'rev'> & { id: string; rev: string; en: Date; sustituido: boolean }

const aDto = (f: Fila): Segmento => ({
  id: Number(f.id),
  rev: Number(f.rev),
  fuente: f.fuente,
  hablante: f.hablante,
  texto: f.texto,
  idioma: f.idioma,
  en: new Date(f.en).toISOString(),
})

export async function guardarSegmentos(
  reunionId: string,
  fuente: Segmento['fuente'],
  segs: SegmentoNuevo[],
  grabacionId: string | null = null
): Promise<void> {
  if (!segs.length) return
  await ensureAuditoriaTables()
  // Lo corregido a mano no lo pisa la transcripción
  await query(
    `INSERT INTO auditoria_segmentos (reunion_id, grabacion_id, clave, fuente, hablante, texto, idioma, en)
     SELECT $1::uuid, $2::uuid, x.clave, $3, x.hablante, x.texto, x.idioma, x.en
       FROM jsonb_to_recordset($4::jsonb) AS x(clave TEXT, hablante TEXT, texto TEXT, idioma TEXT, en TIMESTAMPTZ)
     ON CONFLICT (reunion_id, clave) DO UPDATE
       SET texto = EXCLUDED.texto, hablante = EXCLUDED.hablante, rev = nextval('auditoria_rev_seq'), updated_at = NOW()
     WHERE NOT auditoria_segmentos.corregido AND (auditoria_segmentos.texto, auditoria_segmentos.hablante) IS DISTINCT FROM (EXCLUDED.texto, EXCLUDED.hablante)`,
    [reunionId, grabacionId, fuente, JSON.stringify(segs)]
  )
  await query(`UPDATE auditoria_reuniones SET ultimo_segmento_at = NOW() WHERE id = $1::uuid`, [reunionId])
}

/**
 * Lo que ha cambiado desde una versión. Se pide con margen porque dos escrituras a la vez pueden
 * confirmarse en desorden; la pantalla descarta lo repetido.
 */
export async function segmentosDesde(reunionId: string, rev: number): Promise<{ segmentos: Segmento[]; quitados: number[]; rev: number }> {
  await ensureAuditoriaTables()
  const { rows } = await query<Fila>(
    `SELECT id, rev, fuente, hablante, texto, idioma, en, sustituido FROM auditoria_segmentos
      WHERE reunion_id = $1::uuid AND rev > $2 ORDER BY rev LIMIT 3000`,
    [reunionId, Math.max(0, rev - 40)]
  )
  return {
    segmentos: rows.filter((r) => !r.sustituido).map(aDto),
    quitados: rows.filter((r) => r.sustituido).map((r) => Number(r.id)),
    rev: rows.length ? Math.max(rev, Number(rows[rows.length - 1].rev)) : rev,
  }
}

export async function todosLosSegmentos(reunionId: string): Promise<Segmento[]> {
  await ensureAuditoriaTables()
  const { rows } = await query<Fila>(
    `SELECT id, rev, fuente, hablante, texto, idioma, en, sustituido FROM auditoria_segmentos
      WHERE reunion_id = $1::uuid AND NOT sustituido ORDER BY en, id`,
    [reunionId]
  )
  return rows.map(aDto)
}

export async function segmentosPorId(reunionId: string, ids: number[]): Promise<Segmento[]> {
  await ensureAuditoriaTables()
  const { rows } = await query<Fila>(
    `SELECT id, rev, fuente, hablante, texto, idioma, en, sustituido FROM auditoria_segmentos WHERE reunion_id = $1::uuid AND id = ANY($2::bigint[]) ORDER BY en, id`,
    [reunionId, ids]
  )
  return rows.map(aDto)
}

/** Lo que se dijo en una grabación, tal y como salió en directo. */
export async function segmentosDeGrabacion(grabacionId: string): Promise<{ hablante: string; en: string }[]> {
  const { rows } = await query<{ hablante: string; en: Date }>(
    `SELECT hablante, en FROM auditoria_segmentos WHERE grabacion_id = $1::uuid AND NOT sustituido ORDER BY en, id`,
    [grabacionId]
  )
  return rows.map((r) => ({ hablante: r.hablante, en: new Date(r.en).toISOString() }))
}

export async function hablantesDeOtras(reunionId: string, grabacionId: string): Promise<string[]> {
  const { rows } = await query<{ hablante: string }>(
    `SELECT DISTINCT hablante FROM auditoria_segmentos WHERE reunion_id = $1::uuid AND grabacion_id IS DISTINCT FROM $2::uuid`,
    [reunionId, grabacionId]
  )
  return rows.map((r) => r.hablante)
}

export async function corregirSegmento(reunionId: string, id: number, texto: string): Promise<boolean> {
  const r = await query(
    `UPDATE auditoria_segmentos SET texto = $3, corregido = TRUE, rev = nextval('auditoria_rev_seq'), updated_at = NOW()
      WHERE reunion_id = $1::uuid AND id = $2`,
    [reunionId, id, texto]
  )
  return r.rowCount > 0
}

/**
 * Cambia la transcripción en directo por otra mejor (la definitiva). Los trozos viejos no se
 * borran: siguen ahí para los datos que ya los citaban.
 */
export async function sustituirSegmentos(
  reunionId: string,
  fuente: Segmento['fuente'],
  segs: SegmentoNuevo[],
  cuales: { fuente: Segmento['fuente'] } | { grabacionId: string }
): Promise<void> {
  if (!segs.length) return
  const porGrabacion = 'grabacionId' in cuales
  await query(
    `UPDATE auditoria_segmentos SET sustituido = TRUE, rev = nextval('auditoria_rev_seq')
      WHERE reunion_id = $1::uuid AND NOT sustituido AND NOT corregido AND NOT (clave = ANY($3::text[]))
        AND ${porGrabacion ? 'grabacion_id = $2::uuid' : 'fuente = $2'}`,
    [reunionId, porGrabacion ? cuales.grabacionId : cuales.fuente, segs.map((s) => s.clave)]
  )
  await guardarSegmentos(reunionId, fuente, segs, porGrabacion ? cuales.grabacionId : null)
  await query(
    `UPDATE auditoria_segmentos SET sustituido = FALSE, rev = nextval('auditoria_rev_seq')
      WHERE reunion_id = $1::uuid AND sustituido AND clave = ANY($2::text[])`,
    [reunionId, segs.map((s) => s.clave)]
  )
  const { recolocarFicha } = await import('./ficha-store')
  await recolocarFicha(reunionId)
}
