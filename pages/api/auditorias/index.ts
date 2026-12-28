import { z } from 'zod'
import { ErrorVisible, quien, rutaAuditoria } from '@/lib/auditoria/api'
import { query } from '@/lib/db'
import { crearReunionManual, leerReunion, listarReuniones } from '@/lib/auditoria/store'

const Nueva = z.object({
  lead_id: z.number().int().positive(),
  titulo: z.string().trim().max(200).default(''),
  modalidad: z.enum(['videollamada', 'presencial', 'sin_definir']),
  inicio: z.string().datetime(),
  minutos: z.number().int().min(10).max(600).default(60),
  enlace: z.string().trim().url().regex(/^https?:\/\//).nullable().default(null),
  lugar: z.string().trim().max(300).nullable().default(null),
})

/** GET ?lead_id= → reuniones con clientes. POST → crea una a mano. */
export default rutaAuditoria(async (req, res, user) => {
  if (req.method === 'GET') {
    const leadId = Number(req.query.lead_id) || undefined
    return res.json({ reuniones: await listarReuniones({ leadId }) })
  }
  if (req.method !== 'POST') throw new ErrorVisible('Método no permitido', 405)
  const p = Nueva.safeParse(req.body)
  if (!p.success) throw new ErrorVisible('Revisa los datos: hace falta el lead, el día y la hora, y el enlace debe empezar por https://')
  const d = p.data
  const lead = await query<{ nombre: string }>(
    `SELECT COALESCE(NULLIF(c.empresa, ''), NULLIF(c.nombre, ''), c.email, 'el lead') AS nombre FROM leads l JOIN contacts c ON c.id = l.contact_id WHERE l.id = $1`,
    [d.lead_id]
  )
  if (!lead.rows[0]) throw new ErrorVisible('Ese lead no existe', 404)
  const inicio = new Date(d.inicio)
  const id = await crearReunionManual({
    leadId: d.lead_id,
    titulo: d.titulo || `Auditoría con ${lead.rows[0].nombre}`,
    modalidad: d.modalidad,
    inicio,
    fin: new Date(inicio.getTime() + d.minutos * 60_000),
    enlace: d.enlace,
    lugar: d.lugar,
    por: quien(user),
  })
  return res.status(201).json({ reunion: await leerReunion(id) })
})
