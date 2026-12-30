import type { NextApiRequest, NextApiResponse } from 'next'
import { z } from 'zod'
import { requireMarketingAPI } from '@/lib/auth'
import { copiarTarjetas, proponerCopia } from '@/lib/ventas/migracion'
import { VENTAS_STAGES, type VentasStageKey } from '@/lib/ventas/config'

const input = z.object({
  items: z
    .array(z.object({ card_id: z.string().uuid(), to: z.enum(VENTAS_STAGES.map((s) => s.key) as [VentasStageKey, ...VentasStageKey[]]) }))
    .min(1)
    .max(300),
})

/** GET: propuesta de tarjetas del pipeline anterior · POST: copia las aprobadas (el anterior no se toca) */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  let user
  try {
    user = await requireMarketingAPI(req, res)
  } catch {
    return
  }
  try {
    if (req.method === 'GET') return res.status(200).json({ items: await proponerCopia() })
    if (req.method === 'POST') return res.status(200).json({ copiadas: await copiarTarjetas(input.parse(req.body).items, user.email) })
    return res.status(405).json({ error: 'Method not allowed' })
  } catch (err) {
    if (err instanceof z.ZodError) return res.status(400).json({ error: err.errors[0].message })
    console.error('[api/ventas/migracion]', err)
    return res.status(500).json({ error: 'Error interno' })
  }
}
