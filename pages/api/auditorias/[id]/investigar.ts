import { ErrorVisible, reunionDeLaRuta, rutaAuditoria } from '@/lib/auditoria/api'
import { investigarSiguiente } from '@/lib/auditoria/preauditoria'

/** POST: lanza (o repite) la preauditoría. Tarda uno o dos minutos: la pantalla va preguntando. */
export default rutaAuditoria(async (req, res) => {
  if (req.method !== 'POST') throw new ErrorVisible('Método no permitido', 405)
  if (!process.env.OPENROUTER_API_KEY) throw new ErrorVisible('Falta configurar OPENROUTER_API_KEY para usar la IA', 503)
  const r = await reunionDeLaRuta(req)
  void investigarSiguiente(r.id).catch((e) => console.error('[auditorias] investigar', e))
  return res.status(202).json({ ok: true })
})
