import type { NextApiRequest, NextApiResponse } from 'next'
import { z, ZodError } from 'zod'
import { requireAuthAPI } from '@/lib/auth'
import { assertProjectAccess } from '@/lib/project-access'
import { assertRetencionEligible } from '@/lib/retencion/eligibility'
import { MUESTRA_MAX, MUESTRA_MIN, getPrueba, listPruebas, runPrueba, stopPrueba } from '@/lib/retencion/vigilancia/normas-prueba'

const postSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('probar'),
    regla: z.string().trim().min(5, 'Escribe la norma que quieres probar').max(1000),
    contexto: z.string().trim().max(2000).nullish(),
    como_comprobar: z.string().trim().max(2000).nullish(),
    gravedad: z.enum(['alta', 'media', 'baja']).optional(),
    code: z.string().trim().max(40).nullish(),
    muestra: z.number().int().min(MUESTRA_MIN).max(MUESTRA_MAX).optional(),
  }),
  z.object({ action: z.literal('parar') }),
])

/**
 * Probar una norma con conversaciones reales antes de aprobarla.
 * GET (?id=): una prueba · GET: las últimas · POST: lanzar o parar.
 */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    const user = await requireAuthAPI(req, res)
    const proyectoId = String(req.query.id || '')
    if (!proyectoId) return res.status(400).json({ error: 'id requerido' })
    await assertProjectAccess(user, proyectoId, res)
    const eligible = await assertRetencionEligible(proyectoId)
    if (!eligible.ok) return res.status(eligible.status).json({ error: eligible.error })

    if (req.method === 'GET') {
      const pid = typeof req.query.prueba === 'string' ? req.query.prueba : ''
      if (pid) {
        const run = await getPrueba(proyectoId, pid)
        if (!run) return res.status(404).json({ error: 'No existe esa prueba' })
        return res.status(200).json({ run })
      }
      return res.status(200).json({ runs: await listPruebas(proyectoId) })
    }

    if (user.role !== 'admin') return res.status(403).json({ error: 'Solo administradores' })
    if (req.method === 'POST') {
      const body = postSchema.parse(req.body || {})
      if (body.action === 'parar') {
        await stopPrueba(proyectoId)
        return res.status(200).json({ ok: true })
      }
      const id = await runPrueba(proyectoId, { regla: body.regla, contexto: body.contexto, como_comprobar: body.como_comprobar, gravedad: body.gravedad, code: body.code }, body.muestra)
      if (!id) return res.status(409).json({ error: 'Ya hay una prueba en marcha. Espera a que acabe o párala.' })
      return res.status(202).json({ id })
    }
    return res.status(405).json({ error: 'Método no permitido' })
  } catch (e) {
    if (e instanceof ZodError) return res.status(400).json({ error: e.issues[0]?.message || 'Datos no válidos' })
    if (res.headersSent) return
    const msg = e instanceof Error ? e.message : 'Error'
    return res.status(/no autenticado|unauthorized/i.test(msg) ? 401 : 500).json({ error: msg })
  }
}
