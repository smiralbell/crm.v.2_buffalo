import { analizar } from '@/lib/auditoria/analizar'
import { ErrorVisible, reunionDeLaRuta, rutaAuditoria } from '@/lib/auditoria/api'
import { AccionSchema, aplicarAccion } from '@/lib/auditoria/ficha'
import { cambiarFicha, fichaDe } from '@/lib/auditoria/ficha-store'

/** PATCH: corregir la ficha a mano · POST: pedir preguntas nuevas. */
export default rutaAuditoria(async (req, res) => {
  const r = await reunionDeLaRuta(req)
  if (req.method === 'PATCH') {
    const a = AccionSchema.safeParse(req.body)
    if (!a.success) throw new ErrorVisible('Escribe el texto antes de guardar')
    const { ficha, version } = await cambiarFicha(r.id, (f) => aplicarAccion(f, a.data))
    return res.json({ ficha, version })
  }
  if (req.method === 'POST') {
    if (!process.env.OPENROUTER_API_KEY) throw new ErrorVisible('Falta configurar OPENROUTER_API_KEY para usar la IA', 503)
    try {
      await analizar(r.id, { pedidas: true })
    } catch {
      throw new ErrorVisible('La IA no ha contestado. Vuelve a intentarlo en un momento.', 502)
    }
    const { ficha, version } = await fichaDe(r.id)
    return res.json({ ficha, version })
  }
  throw new ErrorVisible('Método no permitido', 405)
})
