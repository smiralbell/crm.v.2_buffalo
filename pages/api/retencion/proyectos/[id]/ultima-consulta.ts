import type { NextApiRequest, NextApiResponse } from 'next'
import { requireAuthAPI } from '@/lib/auth'
import { assertProjectAccess } from '@/lib/project-access'
import { assertRetencionEligible } from '@/lib/retencion/eligibility'
import { ultimaConsulta } from '@/lib/retencion/ultima-consulta'

/** GET: cuándo habló la última persona con el sistema del cliente, preguntado a su MCP. Solo la fecha. */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' })
  try {
    const user = await requireAuthAPI(req, res)
    const id = String(req.query.id || '')
    await assertProjectAccess(user, id, res)
    const ok = await assertRetencionEligible(id)
    if (!ok.ok) return res.status(ok.status).json({ error: ok.error })
    return res.status(200).json({ ultima: await ultimaConsulta(id) })
  } catch (err) {
    if (res.headersSent) return
    console.error('[retencion/ultima-consulta]', err)
    return res.status(500).json({ error: 'No se ha podido preguntar al MCP del cliente.' })
  }
}
