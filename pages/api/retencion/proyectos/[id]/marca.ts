import type { NextApiRequest, NextApiResponse } from 'next'
import { requireAuthAPI } from '@/lib/auth'
import { assertProjectAccess } from '@/lib/project-access'
import { assertRetencionEligible } from '@/lib/retencion/eligibility'
import { limpiarDominio } from '@/lib/retencion/marca'
import { logoDeDominio } from '@/lib/retencion/marca-logo'
import { dominiosDeCliente, guardarDominio } from '@/lib/retencion/resumen-datos'

/** GET: el logo del cliente, sacado de su propia web. PUT (admin): cambia su web. */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET' && req.method !== 'PUT') return res.status(405).json({ error: 'Method not allowed' })
  try {
    const user = await requireAuthAPI(req, res)
    const id = String(req.query.id || '')
    await assertProjectAccess(user, id, res)
    const ok = await assertRetencionEligible(id)
    if (!ok.ok) return res.status(ok.status).json({ error: ok.error })

    if (req.method === 'PUT') {
      if (user.role !== 'admin') return res.status(403).json({ error: 'Solo un administrador puede cambiar la web del cliente.' })
      const raw = String(req.body?.dominio ?? '').trim()
      const dominio = raw ? limpiarDominio(raw) : null
      if (raw && !dominio) return res.status(400).json({ error: 'Esa web no parece válida. Escríbela así: empresa.es' })
      await guardarDominio(id, dominio)
      return res.status(200).json({ dominio: (await dominiosDeCliente([id])).get(id) ?? null })
    }

    const dominio = (await dominiosDeCliente([id])).get(id)
    const logo = dominio ? await logoDeDominio(dominio) : null
    if (!logo) {
      res.setHeader('Cache-Control', 'private, max-age=600')
      return res.status(404).json({ error: 'Sin logo' })
    }
    // Es un archivo de una web ajena: que el navegador solo pueda pintarlo como imagen
    res.setHeader('Content-Type', logo.tipo)
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox")
    res.setHeader('Cache-Control', 'private, max-age=86400')
    return res.status(200).send(logo.datos)
  } catch (err) {
    if (res.headersSent) return
    console.error('[retencion/marca]', err)
    return res.status(500).json({ error: 'No se ha podido completar. Vuelve a intentarlo.' })
  }
}
