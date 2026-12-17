import type { NextApiRequest, NextApiResponse } from 'next'
import { requireMarketingAPI } from '@/lib/auth'
import { warmblySigningSecret, WARMBLY_REPLY_EVENT } from '@/lib/marketing/warmbly-webhook'
import { listWarmblyWebhookCalls, type WarmblyWebhookCall } from '@/lib/marketing/warmbly-webhook.store'

export interface WarmblyWebhookInfo {
  url: string
  event: string
  secret_configured: boolean
  calls: WarmblyWebhookCall[]
  calls_error: string | null
}

/** Dirección pública del CRM: la de las variables; si no hay, la de esta petición. */
function publicBase(req: NextApiRequest): string {
  const env = (process.env.NEXT_PUBLIC_BASE_URL || process.env.APP_BASE_URL || '').trim().replace(/\/+$/, '')
  if (env) return env
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim()
  if (!host) return 'https://crm.buffaloia.com'
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() || (/^(localhost|127\.)/.test(host) ? 'http' : 'https')
  return `${proto}://${host}`
}

/** Marketing → Email outreach: dirección del webhook, si está el secreto (nunca el secreto) y últimas llamadas. */
export default async function handler(req: NextApiRequest, res: NextApiResponse<WarmblyWebhookInfo | { error: string }>) {
  try {
    await requireMarketingAPI(req, res)
  } catch {
    return
  }
  if (req.method !== 'GET') return res.status(405).json({ error: 'Método no permitido' })
  let calls: WarmblyWebhookCall[] = []
  let callsError: string | null = null
  try {
    calls = await listWarmblyWebhookCalls(15)
  } catch (e) {
    console.error('[api/marketing/warmbly-webhook]', e)
    callsError = 'No se pudo leer el registro de llamadas. Prueba a recargar en un rato.'
  }
  return res.status(200).json({
    url: `${publicBase(req)}/api/webhooks/warmbly`,
    event: WARMBLY_REPLY_EVENT,
    secret_configured: Boolean(warmblySigningSecret()),
    calls,
    calls_error: callsError,
  })
}
