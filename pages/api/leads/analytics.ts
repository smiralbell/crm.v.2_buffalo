import type { NextApiRequest, NextApiResponse } from 'next'
import { requireAuthAPI } from '@/lib/auth'
import { canSeeClientPrices } from '@/lib/price-visibility'
import { currentPeriod, getLeadsAnalytics, listRecentPeriods } from '@/lib/leads/analytics'
import { rangeFromParams } from '@/lib/marketing/date-range'

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    const user = await requireAuthAPI(req, res)
    // Incluye lo cobrado a clientes (ROI): no para quien no ve precios
    if (!canSeeClientPrices(user.role)) {
      return res.status(403).json({ error: 'Acceso denegado' })
    }
  } catch {
    return
  }

  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' })
  }

  const raw = typeof req.query.period === 'string' ? req.query.period : currentPeriod()
  const period = /^\d{4}-\d{2}$/.test(raw) ? raw : currentPeriod()

  try {
    // ?since&until (YYYY-MM-DD) para un rango de días; si no, el mes
    const data = await getLeadsAnalytics(period, rangeFromParams(req.query.since, req.query.until))
    return res.status(200).json({
      ...data,
      periods: listRecentPeriods(14),
    })
  } catch (err) {
    console.error('[api/leads/analytics]', err)
    return res.status(500).json({ error: 'Error cargando analítica de leads' })
  }
}
