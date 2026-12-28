import { z } from 'zod'
import { ErrorVisible, quien, reunionDeLaRuta, rutaAuditoria } from '@/lib/auditoria/api'
import { crearGrabacion } from '@/lib/auditoria/grabaciones'

const Nueva = z.object({
  id: z.string().uuid(),
  fuente: z.enum(['micro', 'pestana']),
  mime: z.string().regex(/^audio\/[\w.+-]+(;\s*codecs=[\w.,"-]+)?$/).max(80),
  iniciada_at: z.string().datetime(),
})

/** POST: empieza una grabación. Repetir la petición no crea otra. */
export default rutaAuditoria(async (req, res, user) => {
  if (req.method !== 'POST') throw new ErrorVisible('Método no permitido', 405)
  const r = await reunionDeLaRuta(req)
  const p = Nueva.safeParse(req.body)
  if (!p.success) throw new ErrorVisible('Este navegador no graba en un formato compatible')
  const g = await crearGrabacion(r.id, { ...p.data, iniciada: new Date(p.data.iniciada_at), por: quien(user) })
  if (!g) throw new ErrorVisible('Esa grabación ya no existe', 404)
  return res.status(201).json({ grabacion: g })
})
