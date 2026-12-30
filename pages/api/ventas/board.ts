import type { NextApiRequest, NextApiResponse } from 'next'
import { requireMarketingAPI } from '@/lib/auth'
import { loadBoard, syncNuevosLeads } from '@/lib/ventas/board'

/** GET: tablero del pipeline de ventas. Antes mete en «Nuevo» los leads que aún no tienen tarjeta. */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    await requireMarketingAPI(req, res)
  } catch {
    return
  }
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' })
  try {
    await syncNuevosLeads().catch((e) => console.warn('[api/ventas/board] sync leads:', e instanceof Error ? e.message : e))
    return res.status(200).json(await loadBoard({ incluirPruebas: req.query.pruebas === '1' }))
  } catch (err) {
    console.error('[api/ventas/board]', err)
    return res.status(500).json({ error: 'Error cargando el pipeline' })
  }
}
