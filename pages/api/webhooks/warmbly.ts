import type { NextApiRequest, NextApiResponse } from 'next'
import { z } from 'zod'
import { checkIngestSecret, ingest, ingestInput } from '@/lib/marketing/email-outreach'

export const config = { api: { bodyParser: { sizeLimit: '5mb' } } }

/**
 * Warmbly → CRM. POST con `Authorization: Bearer <WARMBLY_INGEST_SECRET>` y el JSON de
 * docs/EMAIL_OUTREACH_WARMBLY.md. Solo escribe en las tablas email_outreach_*.
 */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  const auth = checkIngestSecret(req.headers.authorization)
  if (auth === 'off') return res.status(503).json({ error: 'Falta WARMBLY_INGEST_SECRET (mínimo 24 caracteres) en el servidor' })
  if (auth === 'bad') return res.status(401).json({ error: 'Clave incorrecta' })
  try {
    const saved = await ingest(ingestInput.parse(req.body))
    return res.status(200).json({ ok: true, saved })
  } catch (err) {
    if (err instanceof z.ZodError) {
      const e = err.errors[0]
      return res.status(400).json({ error: `${e.path.join('.')}: ${e.message}` })
    }
    console.error('[webhooks/warmbly]', err)
    return res.status(500).json({ error: 'Error interno' })
  }
}
