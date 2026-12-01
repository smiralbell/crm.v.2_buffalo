import type { NextApiRequest, NextApiResponse } from 'next'
import { requireAuthAPI } from '@/lib/auth'
import { canSeeClientPrices } from '@/lib/price-visibility'
import { getOverviewTrend } from '@/lib/marketing/overview-trend'
import { rangeFromParams, rangeFromQuery } from '@/lib/marketing/date-range'

/** Panel general: evolución dentro de las fechas. GET ?since=YYYY-MM-DD&until=YYYY-MM-DD (por defecto, últimos 30 días) */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    const user = await requireAuthAPI(req, res)
    // Incluye lo cobrado a clientes: solo para quien ve precios (igual que el Panel general)
    if (!canSeeClientPrices(user.role)) return res.status(403).json({ error: 'Acceso denegado' })
  } catch {
    return
  }
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' })
  const range = rangeFromParams(req.query.since, req.query.until) ?? rangeFromQuery({}).range
  try {
    return res.status(200).json(await getOverviewTrend(range))
  } catch (err) {
    console.error('[api/marketing/overview-trend]', err)
    return res.status(500).json({ error: 'No se pudo cargar la evolución' })
  }
}
