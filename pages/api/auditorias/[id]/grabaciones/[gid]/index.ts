import { z } from 'zod'
import { ErrorVisible, reunionDeLaRuta, rutaAuditoria } from '@/lib/auditoria/api'
import { borrarAudio, cambiarGrabacion, leerGrabacion } from '@/lib/auditoria/grabaciones'
import { haySoniox, transcribirGrabacion } from '@/lib/auditoria/soniox'

const Cambios = z.object({
  estado: z.enum(['grabando', 'pausada', 'terminada']).optional(),
  duracion_ms: z.number().int().min(0).max(2 ** 31 - 1).optional(),
  huecos: z.boolean().optional(),
  pausas: z.array(z.tuple([z.number().min(0), z.number().min(0)])).max(2000).optional(),
})

/** PATCH: pausar, seguir o terminar · POST: transcribir otra vez desde el audio · DELETE: borrar solo el audio. */
export default rutaAuditoria(async (req, res) => {
  const r = await reunionDeLaRuta(req)
  const g = await leerGrabacion(r.id, String(req.query.gid))
  if (!g) throw new ErrorVisible('Esa grabación ya no existe', 404)
  if (req.method === 'PATCH') {
    const p = Cambios.safeParse(req.body)
    if (!p.success) throw new ErrorVisible('Datos no válidos')
    await cambiarGrabacion(g.id, p.data)
    return res.json({ ok: true })
  }
  if (req.method === 'POST') {
    if (!haySoniox()) throw new ErrorVisible('Falta configurar SONIOX_API_KEY para transcribir', 503)
    if (g.audio_borrado || !g.bytes) throw new ErrorVisible('Esta grabación no tiene audio guardado')
    if (g.estado !== 'terminada') throw new ErrorVisible('Termina la grabación antes de volver a transcribirla')
    void transcribirGrabacion(r, g.id).catch((e) => console.error('[auditorias] transcribir', e))
    return res.status(202).json({ ok: true })
  }
  if (req.method === 'DELETE') {
    if (g.estado !== 'terminada') throw new ErrorVisible('Termina la grabación antes de borrar el audio')
    await borrarAudio(g.id)
    return res.json({ ok: true })
  }
  throw new ErrorVisible('Método no permitido', 405)
})
