import { z } from 'zod'
import { ErrorVisible, reunionDeLaRuta, rutaAuditoria } from '@/lib/auditoria/api'
import { elegirAlternativa, leerEvaluacion, quitarEvaluacion } from '@/lib/auditoria/evaluaciones-store'
import { apuntarEvaluacion, hacerEvaluacion } from '@/lib/auditoria/evaluar'

const Cambio = z.object({ elegida: z.string().max(200).nullable() }).or(z.object({ quitada: z.boolean() }))

/** PATCH: elegir una alternativa o quitar la evaluación · POST: repetirla con lo que se sabe ahora. */
export default rutaAuditoria(async (req, res) => {
  const r = await reunionDeLaRuta(req)
  const id = String(req.query.eid)
  if (req.method === 'PATCH') {
    const p = Cambio.safeParse(req.body)
    if (!p.success || !/^[0-9a-f-]{36}$/i.test(id)) throw new ErrorVisible('No se ha podido guardar el cambio')
    if ('quitada' in p.data) {
      await quitarEvaluacion(id, p.data.quitada, r.id)
      return res.json({ ok: true })
    }
    const e = await leerEvaluacion(id)
    if (!e || e.reunion_id !== r.id) throw new ErrorVisible('Esta evaluación ya no existe', 404)
    const { elegida } = p.data
    if (elegida && !e.datos?.alternativas.some((a) => a.nombre === elegida)) throw new ErrorVisible('Esa alternativa ya no está')
    await elegirAlternativa(id, elegida)
    const nueva = (await leerEvaluacion(id))!
    await apuntarEvaluacion(r, nueva).catch(() => undefined)
    return res.json({ evaluacion: nueva })
  }
  if (req.method === 'POST') {
    const e = await leerEvaluacion(id)
    if (!e || e.reunion_id !== r.id) throw new ErrorVisible('Esta evaluación ya no existe', 404)
    if (!process.env.OPENROUTER_API_KEY) throw new ErrorVisible('Falta configurar OPENROUTER_API_KEY para usar la IA', 503)
    void hacerEvaluacion(id).catch((x) => console.error('[auditorias] evaluar', x))
    return res.status(202).json({ evaluacion: { ...e, estado: 'en_marcha', error: null } })
  }
  throw new ErrorVisible('Método no permitido', 405)
})
