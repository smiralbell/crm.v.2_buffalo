import type { NextApiRequest, NextApiResponse } from 'next'
import { z } from 'zod'
import { requireMarketingAPI } from '@/lib/auth'
import { canSeeClientPrices } from '@/lib/price-visibility'
import { rangeFromParams } from '@/lib/marketing/date-range'
import { OBJETIVO_CLAVES, defaultRange, getPanel, saveObjetivo, type ObjetivoClave } from '@/lib/ventas/panel'

const objetivoInput = z.object({
  period: z.string().regex(/^\d{4}-\d{2}$/),
  clave: z.enum(OBJETIVO_CLAVES as unknown as [ObjetivoClave, ...ObjetivoClave[]]),
  valor: z.number().min(0).max(10_000_000).nullable(),
})

/** GET ?since&until: números del Panel. PUT: guarda un objetivo del mes. */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  let user
  try {
    user = await requireMarketingAPI(req, res)
  } catch {
    return
  }
  try {
    if (req.method === 'GET') {
      const range = rangeFromParams(req.query.since, req.query.until) ?? defaultRange()
      const data = await getPanel(range)
      // Quien no ve precios de clientes no ve los euros
      if (!canSeeClientPrices(user.role)) {
        data.kpis.euros = { setup: 0, mrr: 0, antes: 0 }
        data.canales = data.canales.map((c) => ({ ...c, euros: 0 }))
      }
      return res.status(200).json(data)
    }
    if (req.method === 'PUT') {
      const input = objetivoInput.parse(req.body)
      await saveObjetivo(input.period, input.clave, input.valor, user.email)
      return res.status(200).json({ ok: true })
    }
    return res.status(405).json({ error: 'Method not allowed' })
  } catch (err) {
    if (err instanceof z.ZodError) return res.status(400).json({ error: err.errors[0].message })
    console.error('[api/ventas/panel]', err)
    return res.status(500).json({ error: 'Error cargando el panel' })
  }
}
