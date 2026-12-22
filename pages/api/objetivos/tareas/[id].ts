import { idFromQuery, objetivosHandler } from '@/lib/objetivos/api'
import { tareaToggleInput, toggleObjetivoTarea } from '@/lib/objetivos/store'

/** PATCH { hecha } → tachar o destachar una tarea de un objetivo */
export default objetivosHandler(async (req, res) => {
  if (req.method !== 'PATCH') return res.status(405).json({ error: 'Método no permitido' })
  const id = idFromQuery(req)
  if (!id) return res.status(400).json({ error: 'Tarea no válida' })
  const tarea = await toggleObjetivoTarea(id, tareaToggleInput.parse(req.body).hecha)
  return tarea ? res.status(200).json({ tarea }) : res.status(404).json({ error: 'Esa tarea ya no existe. Recarga la página.' })
})
