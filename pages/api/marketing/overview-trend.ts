import type { NextApiRequest, NextApiResponse } from 'next'
import { requireAuthAPI } from '@/lib/auth'
import { canSeeClientPrices } from '@/lib/price-visibility'
import { getOverviewTrend } from '@/lib/marketing/overview-trend'

/** Panel general: evolución mensual. GET ?period=YYYY-MM (último mes) &months=6|12 */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    const user = await requireAuthAPI(req, res)
    // Incluye lo cobrado a clientes: solo para quien ve precios (igual que el Panel general)
    if (!canSeeClientPrices(user.role)) return res.status(403).json({ error: 'Acceso denegado' })
  } catch {
    return
  }
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' })
  const now = new Date()
  const raw = typeof req.query.period === 'string' ? req.query.period : ''
  const period = /^\d{4}-(0[1-9]|1[0-2])$/.test(raw) ? raw : `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
  const months = Number(req.query.months) || 12
  try {
    return res.status(200).json({ period, points: await getOverviewTrend(period, months) })
  } catch (err) {
    console.error('[api/marketing/overview-trend]', err)
    return res.status(500).json({ error: 'No se pudo cargar la evolución' })
  }
}
