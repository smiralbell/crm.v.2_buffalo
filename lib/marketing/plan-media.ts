import { randomBytes } from 'crypto'
import { getPool } from '@/lib/db'
import type { PlanMedia } from '@/lib/marketing/plan.types'

/*
 * Imágenes y vídeos de las piezas de Planificación. Se guardan en el CRM (tabla marketing_plan_media) y se sirven en
 * una dirección pública difícil de adivinar (/api/public/marketing-media/<id>-<clave>), que es la que se da a Instagram
 * (API de Meta) y a Zernio (YouTube y TikTok) para que descarguen el archivo cuando toca publicar.
 * Hace falta NEXT_PUBLIC_BASE_URL con la dirección pública del CRM (https).
 */

export const MAX_IMAGE_BYTES = 8 * 1024 * 1024
export const MAX_VIDEO_BYTES = 200 * 1024 * 1024
const IMAGE_MIMES = ['image/jpeg', 'image/png', 'image/webp']
const VIDEO_MIMES = ['video/mp4', 'video/quicktime']

const SQL = `CREATE TABLE IF NOT EXISTS marketing_plan_media (
  id          TEXT PRIMARY KEY,
  clave       TEXT NOT NULL,
  nombre      TEXT NOT NULL,
  mime        TEXT NOT NULL,
  tamano      INTEGER NOT NULL,
  datos       BYTEA NOT NULL,
  subido_por  TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
)`
let ready: Promise<void> | null = null
const ensure = () => (ready ??= getPool().query(SQL).then(() => undefined).catch((e) => ((ready = null), Promise.reject(e))))

export function publicBaseUrl(): string | null {
  const base = (process.env.NEXT_PUBLIC_BASE_URL || process.env.APP_BASE_URL || '').trim().replace(/\/+$/, '')
  return /^https?:\/\//.test(base) ? base : null
}

/** Comprueba tipo y tamaño. Devuelve el tipo (imagen o vídeo) o el motivo del rechazo. */
export function checkMedia(mime: string, size: number): { ok: true; kind: 'image' | 'video' } | { ok: false; error: string } {
  const m = mime.toLowerCase()
  if (IMAGE_MIMES.includes(m)) return size <= MAX_IMAGE_BYTES ? { ok: true, kind: 'image' } : { ok: false, error: 'Las imágenes pueden ocupar como mucho 8 MB' }
  if (VIDEO_MIMES.includes(m)) return size <= MAX_VIDEO_BYTES ? { ok: true, kind: 'video' } : { ok: false, error: 'Los vídeos pueden ocupar como mucho 200 MB' }
  return { ok: false, error: 'Solo imágenes JPG, PNG o WebP y vídeos MP4 o MOV (lo que aceptan Instagram, YouTube y TikTok)' }
}

export async function saveMedia(input: { name: string; mime: string; buffer: Buffer; by: string | null }): Promise<PlanMedia> {
  const check = checkMedia(input.mime, input.buffer.length)
  if (!check.ok) throw new Error(check.error)
  const base = publicBaseUrl()
  if (!base) throw new Error('Falta NEXT_PUBLIC_BASE_URL (dirección pública del CRM): sin ella Instagram y Zernio no pueden descargar el archivo')
  await ensure()
  const id = randomBytes(8).toString('hex')
  const clave = randomBytes(16).toString('hex')
  const ext = input.mime.includes('png') ? 'png' : input.mime.includes('webp') ? 'webp' : input.mime.includes('quicktime') ? 'mov' : input.mime.startsWith('video') ? 'mp4' : 'jpg'
  await getPool().query(`INSERT INTO marketing_plan_media (id, clave, nombre, mime, tamano, datos, subido_por) VALUES ($1,$2,$3,$4,$5,$6,$7)`, [
    id,
    clave,
    input.name.slice(0, 300),
    input.mime,
    input.buffer.length,
    input.buffer,
    input.by,
  ])
  return { id, url: `${base}/api/public/marketing-media/${id}-${clave}.${ext}`, mime: input.mime, kind: check.kind, name: input.name.slice(0, 300), size: input.buffer.length }
}

/** Lee un archivo por «id-clave(.ext)». Null si no existe o la clave no coincide. */
export async function readMedia(token: string): Promise<{ mime: string; nombre: string; datos: Buffer } | null> {
  const m = token.match(/^([a-f0-9]{16})-([a-f0-9]{32})(?:\.[a-z0-9]{2,5})?$/)
  if (!m) return null
  await ensure()
  const { rows } = await getPool().query<{ mime: string; nombre: string; datos: Buffer }>(
    `SELECT mime, nombre, datos FROM marketing_plan_media WHERE id = $1 AND clave = $2`,
    [m[1], m[2]]
  )
  return rows[0] ?? null
}
