import { z } from 'zod'
import { ErrorVisible, quien, reunionDeLaRuta, rutaAuditoria } from '@/lib/auditoria/api'
import { crearEvaluacion, leerEvaluacion, listarEvaluaciones } from '@/lib/auditoria/evaluaciones-store'
import { hacerEvaluacion } from '@/lib/auditoria/evaluar'

const Nueva = z.object({ pregunta: z.string().trim().max(1000).default(''), segs: z.array(z.number().int()).max(20).default([]) })

/** GET: lo evaluado en la reunión · POST: evaluar cómo resolver un problema. */
export default rutaAuditoria(async (req, res, user) => {
  const r = await reunionDeLaRuta(req)
  if (req.method === 'GET') return res.json({ evaluaciones: await listarEvaluaciones(r.id) })
  if (req.method !== 'POST') throw new ErrorVisible('Método no permitido', 405)
  const p = Nueva.safeParse(req.body)
  if (!p.success || (!p.data.pregunta && !p.data.segs.length)) throw new ErrorVisible('Escribe qué hay que resolver')
  if (!process.env.OPENROUTER_API_KEY) throw new ErrorVisible('Falta configurar OPENROUTER_API_KEY para usar la IA', 503)
  const id = await crearEvaluacion({ reunionId: r.id, pregunta: p.data.pregunta, segs: p.data.segs, por: quien(user) })
  void hacerEvaluacion(id).catch((e) => console.error('[auditorias] evaluar', e))
  return res.status(202).json({ evaluacion: await leerEvaluacion(id) })
})
