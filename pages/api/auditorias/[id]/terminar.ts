import { ErrorVisible, reunionDeLaRuta, rutaAuditoria } from '@/lib/auditoria/api'
import { desconectar } from '@/lib/auditoria/fireflies-vivo'
import { empezarReunion, leerReunion, terminarReunion } from '@/lib/auditoria/store'

/** POST: da la reunión por terminada ({ reabrir: true } la vuelve a abrir). */
export default rutaAuditoria(async (req, res) => {
  if (req.method !== 'POST') throw new ErrorVisible('Método no permitido', 405)
  const r = await reunionDeLaRuta(req)
  if (req.body?.reabrir) await empezarReunion(r.id)
  else {
    desconectar(r.id)
    await terminarReunion(r.id)
  }
  return res.json({ reunion: await leerReunion(r.id) })
})
