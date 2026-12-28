import { z } from 'zod'
import { ErrorVisible, reunionDeLaRuta, rutaAuditoria } from '@/lib/auditoria/api'
import { leerGrabacion } from '@/lib/auditoria/grabaciones'
import { corregirSegmento, guardarSegmentos } from '@/lib/auditoria/segmentos-store'

const Nuevos = z.object({
  grabacion_id: z.string().uuid(),
  segmentos: z
    .array(
      z.object({
        clave: z.string().min(1).max(120),
        hablante: z.string().trim().min(1).max(80),
        texto: z.string().trim().min(1).max(5000),
        idioma: z.string().max(12).nullable(),
        en: z.string().datetime(),
      })
    )
    .min(1)
    .max(200),
})
const Correccion = z.object({ id: z.number().int().positive(), texto: z.string().trim().min(1).max(5000) })

/** POST: frases transcritas en el navegador · PATCH: corregir una a mano. */
export default rutaAuditoria(async (req, res) => {
  const r = await reunionDeLaRuta(req)
  if (req.method === 'POST') {
    const p = Nuevos.safeParse(req.body)
    if (!p.success) throw new ErrorVisible('Transcripción no válida')
    const gr = await leerGrabacion(r.id, p.data.grabacion_id)
    if (!gr) throw new ErrorVisible('Esa grabación ya no existe', 404)
    const unicos = Array.from(new Map(p.data.segmentos.map((s) => [s.clave, s])).values())
    await guardarSegmentos(r.id, 'soniox', unicos, gr.id)
    return res.json({ ok: true })
  }
  if (req.method === 'PATCH') {
    const p = Correccion.safeParse(req.body)
    if (!p.success) throw new ErrorVisible('Escribe el texto corregido')
    if (!(await corregirSegmento(r.id, p.data.id, p.data.texto))) throw new ErrorVisible('Ese fragmento ya no existe', 404)
    return res.json({ ok: true })
  }
  throw new ErrorVisible('Método no permitido', 405)
})
