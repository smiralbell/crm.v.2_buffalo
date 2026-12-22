import { idFromQuery, objetivosHandler } from '@/lib/objetivos/api'
import { addObjetivoTarea, deleteObjetivo, objetivoUpdateInput, tareaCreateInput, updateObjetivo } from '@/lib/objetivos/store'

/**
 * PATCH  { titulo, fecha_limite, tareas, quitar } → editar
 * POST   { titulo, persona_id }                   → añadir una tarea
 * DELETE                                          → quitar el objetivo (recuperable: deleted_at)
 */
export default objetivosHandler(async (req, res) => {
  const id = idFromQuery(req)
  if (!id) return res.status(400).json({ error: 'Objetivo no válido' })
  const missing = () => res.status(404).json({ error: 'Ese objetivo ya no existe. Recarga la página.' })

  if (req.method === 'PATCH') {
    const objetivo = await updateObjetivo(id, objetivoUpdateInput.parse(req.body))
    return objetivo ? res.status(200).json({ objetivo }) : missing()
  }
  if (req.method === 'POST') {
    const tarea = await addObjetivoTarea(id, tareaCreateInput.parse(req.body))
    return tarea ? res.status(201).json({ tarea }) : missing()
  }
  if (req.method === 'DELETE') {
    return (await deleteObjetivo(id)) ? res.status(200).json({ ok: true }) : missing()
  }
  return res.status(405).json({ error: 'Método no permitido' })
})
