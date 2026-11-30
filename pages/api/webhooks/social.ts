import type { NextApiRequest, NextApiResponse } from 'next'
import { z } from 'zod'
import { checkSocialSecret, ingestSocial, socialIngestInput } from '@/lib/marketing/social'

export const config = { api: { bodyParser: { sizeLimit: '5mb' } } }

/**
 * Zernio (YouTube, TikTok) y Metricool (Instagram) → CRM. POST con `Authorization: Bearer <SOCIAL_INGEST_SECRET>`
 * y el JSON de docs/REDES_SOCIALES_CONEXION.md. Solo escribe en las tablas social_*.
 */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  const auth = checkSocialSecret(req.headers.authorization)
  if (auth === 'off') return res.status(503).json({ error: 'Falta SOCIAL_INGEST_SECRET (mínimo 24 caracteres) en el servidor' })
  if (auth === 'bad') return res.status(401).json({ error: 'Clave incorrecta' })
  try {
    return res.status(200).json({ ok: true, saved: await ingestSocial(socialIngestInput.parse(req.body)) })
  } catch (err) {
    if (err instanceof z.ZodError) {
      const e = err.errors[0]
      return res.status(400).json({ error: `${e.path.join('.')}: ${e.message}` })
    }
    console.error('[webhooks/social]', err)
    return res.status(500).json({ error: 'Error interno' })
  }
}
