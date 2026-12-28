import { ErrorVisible, reunionDeLaRuta, rutaAuditoria } from '@/lib/auditoria/api'
import { invitarFireflies } from '@/lib/auditoria/fireflies-vivo'
import { isFirefliesConfigured } from '@/lib/integrations/fireflies/client'

/** POST: pide a Fireflies que entre en la videollamada. */
export default rutaAuditoria(async (req, res) => {
  if (req.method !== 'POST') throw new ErrorVisible('Método no permitido', 405)
  if (!isFirefliesConfigured()) throw new ErrorVisible('Falta configurar FIREFLIES_API_KEY', 503)
  const r = await reunionDeLaRuta(req)
  if (!r.enlace) throw new ErrorVisible('Falta el enlace de la videollamada')
  try {
    await invitarFireflies(r)
  } catch (e) {
    const m = e instanceof Error ? e.message : String(e)
    console.warn('[auditorias] invitar a Fireflies', m)
    throw new ErrorVisible(
      /429|too many|rate/i.test(m) ? 'Fireflies solo deja pedirlo 3 veces cada 20 minutos. Invítalo desde su web o graba aquí.' : 'Fireflies no ha podido entrar. Comprueba que la videollamada ha empezado o graba desde aquí.',
      502
    )
  }
  return res.json({ ok: true })
})
