import type { NextApiRequest, NextApiResponse } from 'next'
import { readMedia } from '@/lib/marketing/plan-media'

export const config = { api: { responseLimit: false } }

/**
 * Archivo de una pieza de Planificación, público pero con clave larga en la dirección.
 * Lo descargan Instagram (API de Meta) y Zernio cuando publican. Admite peticiones por rangos (vídeos).
 */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return res.status(405).end()
  const token = typeof req.query.token === 'string' ? req.query.token : ''
  const file = await readMedia(token).catch(() => null)
  if (!file) return res.status(404).json({ error: 'No encontrado' })
  const total = file.datos.length
  res.setHeader('Content-Type', file.mime)
  res.setHeader('Accept-Ranges', 'bytes')
  res.setHeader('Cache-Control', 'public, max-age=86400, immutable')
  res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(file.nombre)}"`)
  const range = typeof req.headers.range === 'string' ? req.headers.range.match(/bytes=(\d*)-(\d*)/) : null
  if (range && (range[1] || range[2])) {
    const start = range[1] ? Number(range[1]) : Math.max(0, total - Number(range[2]))
    const end = range[1] && range[2] ? Math.min(Number(range[2]), total - 1) : total - 1
    if (start >= total || start > end) {
      res.setHeader('Content-Range', `bytes */${total}`)
      return res.status(416).end()
    }
    res.status(206)
    res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`)
    res.setHeader('Content-Length', String(end - start + 1))
    return req.method === 'HEAD' ? res.end() : res.end(file.datos.subarray(start, end + 1))
  }
  res.setHeader('Content-Length', String(total))
  return req.method === 'HEAD' ? res.status(200).end() : res.status(200).end(file.datos)
}
