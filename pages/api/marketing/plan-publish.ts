import type { NextApiRequest, NextApiResponse } from 'next'
import { requireMarketingAPI } from '@/lib/auth'
import { publishPlanItem } from '@/lib/marketing/plan-publisher'

/** Publicar ya (o reintentar) una pieza de Planificación. POST ?id=N */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    await requireMarketingAPI(req, res)
  } catch {
    return
  }
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })
  const id = Number(req.query.id)
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'id inválido' })
  try {
    const r = await publishPlanItem(id, { force: true })
    return r.ok ? res.status(200).json(r) : res.status(422).json(r)
  } catch (err) {
    console.error('[api/marketing/plan-publish]', err)
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Error interno' })
  }
}
