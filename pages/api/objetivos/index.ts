import { objetivosHandler } from '@/lib/objetivos/api'
import { createObjetivo, listObjetivoPersonas, listObjetivos, objetivoCreateInput } from '@/lib/objetivos/store'

/**
 * Objetivos del equipo (Dashboard).
 * GET  → objetivos con sus tareas y las personas a las que se pueden asignar
 * POST { titulo, fecha_limite, tareas: [{ titulo, persona_id }] }
 */
export default objetivosHandler(async (req, res, user) => {
  if (req.method === 'GET') {
    const [objetivos, personas] = await Promise.all([listObjetivos(), listObjetivoPersonas()])
    return res.status(200).json({ objetivos, personas })
  }
  if (req.method === 'POST') {
    return res.status(201).json({ objetivo: await createObjetivo(objetivoCreateInput.parse(req.body), user.email) })
  }
  return res.status(405).json({ error: 'Método no permitido' })
})
