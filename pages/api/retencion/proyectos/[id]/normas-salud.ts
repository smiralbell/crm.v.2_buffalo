import type { NextApiRequest, NextApiResponse } from 'next'
import { z, ZodError } from 'zod'
import { requireAuthAPI } from '@/lib/auth'
import { assertProjectAccess } from '@/lib/project-access'
import { assertRetencionEligible } from '@/lib/retencion/eligibility'
import { ignorarAviso, listAvisos } from '@/lib/retencion/qa/norma-avisos'
import { getStatsProyecto, lecturaStats, saludNorma, type NormaSalud } from '@/lib/retencion/vigilancia/normas-stats'

const postSchema = z.object({ action: z.literal('ignorar_aviso'), id: z.string().min(1).max(40) })

/**
 * Cómo van las normas: cuántas veces han avisado en los últimos 30 días (y cuántas fueron falsa
 * alarma) y qué normas puede haber dejado viejas un cambio del sistema.
 * GET: números y avisos · POST: ignorar un aviso.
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
      const [st, avisos] = await Promise.all([getStatsProyecto(proyectoId), listAvisos(proyectoId)])
      const normas: Record<string, NormaSalud> = {}
      for (const code of Object.keys(st.porNorma)) {
        const stats = st.porNorma[code]
        normas[code] = { stats, salud: saludNorma(stats, st.revisadas), lectura: lecturaStats(stats, st.revisadas, st.dias) }
      }
      return res.status(200).json({ dias: st.dias, revisadas: st.revisadas, normas, avisos })
    }

    if (user.role !== 'admin') return res.status(403).json({ error: 'Solo administradores' })
    if (req.method === 'POST') {
      const body = postSchema.parse(req.body || {})
      const ok = await ignorarAviso(proyectoId, body.id)
      if (!ok) return res.status(404).json({ error: 'Ese aviso ya no existe' })
      return res.status(200).json({ avisos: await listAvisos(proyectoId) })
    }
    return res.status(405).json({ error: 'Método no permitido' })
  } catch (e) {
    if (e instanceof ZodError) return res.status(400).json({ error: e.issues[0]?.message || 'Datos no válidos' })
    if (res.headersSent) return
    const msg = e instanceof Error ? e.message : 'Error'
    return res.status(/no autenticado|unauthorized/i.test(msg) ? 401 : 500).json({ error: msg })
  }
}
