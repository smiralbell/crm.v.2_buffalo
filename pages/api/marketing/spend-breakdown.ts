import type { NextApiRequest, NextApiResponse } from 'next'
import { requireMarketingAPI } from '@/lib/auth'
import { costsDetailForRange } from '@/lib/leads/channel-costs'
import { rangeFromParams, rangeFromQuery, rangeLabel } from '@/lib/marketing/date-range'

/** Desglose de la inversión de marketing por canal, partida y pago. GET ?since=YYYY-MM-DD&until=YYYY-MM-DD */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    await requireMarketingAPI(req, res)
  } catch {
    return
  }
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' })
  const range = rangeFromParams(req.query.since, req.query.until) ?? rangeFromQuery({}).range
  const [ys, ms, ds] = range.since.split('-').map(Number)
  const [ye, me, de] = range.until.split('-').map(Number)
  try {
    const channels = (await costsDetailForRange(range.until.slice(0, 7), new Date(ys, ms - 1, ds), new Date(ye, me - 1, de, 23, 59, 59, 999)))
      .map((c) => ({ ...c, lines: c.lines.filter((l) => l.spend_eur > 0 || (l.bank_items?.length ?? 0) > 0) }))
      .filter((c) => c.total_eur > 0 || c.lines.length > 0)
      .sort((a, b) => b.total_eur - a.total_eur)
    const total = Math.round(channels.reduce((s, c) => s + c.total_eur, 0) * 100) / 100
    return res.status(200).json({ range, label: rangeLabel(range), total, channels })
  } catch (err) {
    console.error('[api/marketing/spend-breakdown]', err)
    return res.status(500).json({ error: 'No se pudo cargar el desglose' })
  }
}
