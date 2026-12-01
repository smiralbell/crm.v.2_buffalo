import type { NextApiRequest, NextApiResponse } from 'next'
import { requireAuthAPI } from '@/lib/auth'
import { linkPayment, linksFor, searchPayments, unlinkPayment, validLink, LINK_CHANNELS, type LinkChannel } from '@/lib/leads/payment-links'

/**
 * Pagos del banco ↔ canales de marketing.
 * GET  ?ids=a,b                      → asociaciones de esos pagos (lista de gastos de Finanzas)
 * GET  ?q=texto|importe&from&to      → buscar gastos para asociar (diálogo de Costes)
 * POST { tx_id, channel, cost_kind, note } → asociar (o cambiar)
 * DELETE ?tx_id=…                    → quitar la asociación
 */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  let user
  try {
    user = await requireAuthAPI(req, res)
  } catch {
    return
  }
  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
  const day = (v: unknown) => (/^\d{4}-\d{2}-\d{2}$/.test(str(v)) ? str(v) : undefined)
  try {
    if (req.method === 'GET') {
      const ids = str(req.query.ids)
      if (ids) return res.status(200).json({ links: await linksFor(ids.split(',').filter(Boolean)) })
      const channel = LINK_CHANNELS.includes(str(req.query.channel) as LinkChannel) ? (str(req.query.channel) as LinkChannel) : undefined
      return res.status(200).json({
        payments: await searchPayments({ q: str(req.query.q), from: day(req.query.from), to: day(req.query.to), channel, limit: Number(req.query.limit) || 50 }),
      })
    }
    if (req.method === 'POST') {
      const body = (req.body || {}) as Record<string, unknown>
      const txId = str(body.tx_id)
      const v = validLink(body.channel, body.cost_kind)
      if (!txId || !v) return res.status(400).json({ error: 'Falta el pago o el canal' })
      const note = str(body.note).slice(0, 300) || null
      const link = await linkPayment(txId, v.channel, v.kind, note, (user as { email?: string }).email ?? null)
      return res.status(200).json({ link })
    }
    if (req.method === 'DELETE') {
      const txId = str(req.query.tx_id)
      if (!txId) return res.status(400).json({ error: 'Falta el pago' })
      return res.status(200).json({ ok: await unlinkPayment(txId) })
    }
    return res.status(405).json({ error: 'Method not allowed' })
  } catch (err) {
    console.error('[api/marketing/payment-links]', err)
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Error' })
  }
}
