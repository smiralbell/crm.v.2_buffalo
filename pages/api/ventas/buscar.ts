import type { NextApiRequest, NextApiResponse } from 'next'
import { requireMarketingAPI } from '@/lib/auth'
import { buscarLeads } from '@/lib/ventas/board'

/** GET ?q=texto → leads de la base que coinciden (nombre, empresa, email o teléfono) y si ya están en el pipeline. Sin texto, los últimos leads. Solo lee. */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    await requireMarketingAPI(req, res)
  } catch {
    return
  }
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' })
  const q = String(req.query.q ?? '').slice(0, 100)
  try {
    return res.status(200).json({ leads: await buscarLeads(q) })
  } catch (err) {
    console.error('[api/ventas/buscar]', err)
    return res.status(500).json({ error: 'Error interno' })
  }
}
