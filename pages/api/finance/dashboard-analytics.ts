import type { NextApiRequest, NextApiResponse } from 'next'
import { requireAuthAPI } from '@/lib/auth'
import { getFinanceDashboardAnalytics } from '@/lib/finance/dashboard-analytics'
import { presetRange, rangeFromParams } from '@/lib/marketing/date-range'

/** GET ?since=YYYY-MM-DD&until=YYYY-MM-DD (sin rango: este mes hasta hoy). */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    await requireAuthAPI(req, res)
  } catch {
    return
  }

  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' })
  }

  try {
    const range = rangeFromParams(req.query.since, req.query.until) ?? presetRange('mes')
    return res.status(200).json(await getFinanceDashboardAnalytics(range))
  } catch (err) {
    console.error('[api/finance/dashboard-analytics]', err)
    return res.status(500).json({ error: 'Error cargando analítica financiera' })
  }
}
