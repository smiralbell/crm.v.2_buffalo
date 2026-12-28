import { ErrorVisible, reunionDeLaRuta, rutaAuditoria } from '@/lib/auditoria/api'
import { claveTemporal, configDirecto, haySoniox, urlSonioxDirecto } from '@/lib/auditoria/soniox'

/** POST: clave de un solo uso para que el navegador mande el audio a Soniox. La nuestra no sale de aquí. */
export default rutaAuditoria(async (req, res) => {
  if (req.method !== 'POST') throw new ErrorVisible('Método no permitido', 405)
  if (!haySoniox()) throw new ErrorVisible('Falta configurar SONIOX_API_KEY para transcribir en directo', 503)
  const r = await reunionDeLaRuta(req)
  let clave: string
  try {
    clave = await claveTemporal()
  } catch (e) {
    console.error('[auditorias] soniox', e instanceof Error ? e.message : e)
    throw new ErrorVisible('Soniox no ha dado permiso para transcribir. Revisa SONIOX_API_KEY y el saldo de la cuenta.', 502)
  }
  return res.json({ clave, url: urlSonioxDirecto(), config: configDirecto(r) })
})
