import type { NextApiRequest, NextApiResponse } from 'next'
import { z } from 'zod'
import { checkIngestSecret, ingest, ingestInput } from '@/lib/marketing/email-outreach'
import { handleWarmblyWebhook, warmblySigningSecret } from '@/lib/marketing/warmbly-webhook'
import {
  logWarmblyWebhookCall,
  notifyWarmblyPositiveReply,
  saveWarmblyPositiveReply,
  warmblyEventAlreadyProcessed,
} from '@/lib/marketing/warmbly-webhook.store'
import { getClientIP } from '@/lib/rate-limit'

// La firma se calcula sobre el cuerpo tal cual llega: hay que leerlo sin que Next lo parsee
export const config = { api: { bodyParser: false } }

const MAX_BYTES = 5 * 1024 * 1024

class TooLarge extends Error {}

async function readRawBody(req: NextApiRequest): Promise<string> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    const buf = typeof chunk === 'string' ? Buffer.from(chunk) : (chunk as Buffer)
    size += buf.length
    if (size > MAX_BYTES) throw new TooLarge('El cuerpo supera 5 MB')
    chunks.push(buf)
  }
  return Buffer.concat(chunks).toString('utf8')
}

/**
 * Warmbly → CRM. Dos formas de llamar a la misma dirección:
 *
 *  1) Respuestas positivas (webhook firmado): cabecera X-Warmbly-Signature: t=<unix>,v1=<hex>
 *     con HMAC-SHA256(WARMBLY_SIGNING_SECRET, "<t>." + cuerpo). Crea o actualiza el lead,
 *     lo apunta en su historial y avisa al equipo por correo. Ver docs/EMAIL_OUTREACH_WARMBLY.md.
 *  2) Ingesta antigua de datos de campañas: Authorization: Bearer <WARMBLY_INGEST_SECRET>.
 *     Solo escribe en las tablas email_outreach_*.
 */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método no permitido' })

  let raw: string
  try {
    raw = await readRawBody(req)
  } catch (e) {
    return res.status(e instanceof TooLarge ? 413 : 400).json({ error: e instanceof Error ? e.message : 'No se pudo leer el cuerpo' })
  }

  const signed = Boolean(req.headers['x-warmbly-signature'])
  const bearer = /^Bearer\s+\S+/i.test(req.headers.authorization || '')

  if (!signed && bearer) return legacyIngest(req, res, raw)

  const out = await handleWarmblyWebhook(
    { headers: req.headers, rawBody: raw, ip: getClientIP(req) },
    {
      secret: warmblySigningSecret(),
      alreadyProcessed: warmblyEventAlreadyProcessed,
      logCall: logWarmblyWebhookCall,
      saveReply: saveWarmblyPositiveReply,
      notifyTeam: notifyWarmblyPositiveReply,
    }
  )
  return res.status(out.status).json(out.body)
}

async function legacyIngest(req: NextApiRequest, res: NextApiResponse, raw: string) {
  const auth = checkIngestSecret(req.headers.authorization)
  if (auth === 'off') return res.status(503).json({ error: 'Falta WARMBLY_INGEST_SECRET (mínimo 24 caracteres) en el servidor' })
  if (auth === 'bad') return res.status(401).json({ error: 'Clave incorrecta' })
  try {
    const saved = await ingest(ingestInput.parse(JSON.parse(raw || '{}')))
    return res.status(200).json({ ok: true, saved })
  } catch (err) {
    if (err instanceof SyntaxError) return res.status(400).json({ error: 'El cuerpo no es un JSON válido' })
    if (err instanceof z.ZodError) {
      const e = err.errors[0]
      return res.status(400).json({ error: `${e.path.join('.')}: ${e.message}` })
    }
    console.error('[webhooks/warmbly]', err)
    return res.status(500).json({ error: 'Error interno' })
  }
}
