import { z } from 'zod'
import { ErrorVisible, reunionDeLaRuta, rutaAuditoria } from '@/lib/auditoria/api'
import { editarReunion, leerReunion, quitarReunion, recuperarReunion } from '@/lib/auditoria/store'

const Cambios = z
  .object({
    titulo: z.string().trim().min(1).max(200),
    modalidad: z.enum(['videollamada', 'presencial', 'sin_definir']),
    inicio: z.string().datetime().transform((v) => new Date(v)),
    fin: z.string().datetime().transform((v) => new Date(v)).nullable(),
    enlace: z.string().trim().url().regex(/^https?:\/\//).nullable(),
    lugar: z.string().trim().max(300).nullable(),
    linkedin_texto: z.string().trim().max(20_000).nullable(),
    recuperar: z.literal(true),
  })
  .partial()

/** GET la reunión · PATCH la cambia · DELETE la quita (se puede recuperar). */
export default rutaAuditoria(async (req, res) => {
  const r = await reunionDeLaRuta(req)
  if (req.method === 'GET') return res.json({ reunion: r })
  if (req.method === 'PATCH') {
    const p = Cambios.safeParse(req.body)
    if (!p.success) throw new ErrorVisible('Revisa los datos: el enlace debe empezar por https://')
    const { recuperar, ...cambios } = p.data
    // El día y la hora de una reunión de calendario se cambian en el calendario: aquí se volverían a pisar
    if (r.origen !== 'manual' && (cambios.inicio || cambios.fin)) {
      throw new ErrorVisible('Esta reunión viene del calendario: cambia allí el día y la hora')
    }
    if (recuperar) await recuperarReunion(r.id)
    await editarReunion(r.id, cambios)
    return res.json({ reunion: await leerReunion(r.id) })
  }
  if (req.method === 'DELETE') {
    await quitarReunion(r.id)
    return res.json({ ok: true })
  }
  throw new ErrorVisible('Método no permitido', 405)
})
