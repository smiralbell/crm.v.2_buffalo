import { ErrorVisible, quien, reunionDeLaRuta, rutaAuditoria } from '@/lib/auditoria/api'
import { cerrar, cierreCompleto, apuntarCierre } from '@/lib/auditoria/cerrar'
import { AccionCierreSchema, aplicarAccionCierre, responsablePorDefecto, type ClaveSeccion, type Seccion } from '@/lib/auditoria/cierre'
import { cambiarCierre, deshacerCierre } from '@/lib/auditoria/cierre-store'
import { fichaDe } from '@/lib/auditoria/ficha-store'

/** GET: el acta · POST: escribirla o actualizarla ({ deshacer: true } vuelve a la anterior) · PATCH: editarla. */
export default rutaAuditoria(async (req, res, user) => {
  const r = await reunionDeLaRuta(req)
  if (req.method === 'GET') return res.json(await cierreCompleto(r))
  if (req.method === 'POST') {
    if (req.body?.deshacer) {
      if (!(await deshacerCierre(r.id, quien(user)))) throw new ErrorVisible('No hay una versión anterior')
      await apuntarCierre(r).catch(() => undefined)
      return res.json(await cierreCompleto(r))
    }
    if (!process.env.OPENROUTER_API_KEY) throw new ErrorVisible('Falta configurar OPENROUTER_API_KEY para usar la IA', 503)
    void cerrar(r.id).catch((e) => console.error('[auditorias] cerrar', e))
    return res.status(202).json({ ...(await cierreCompleto(r)), estado: 'en_marcha', error: null })
  }
  if (req.method === 'PATCH') {
    const p = AccionCierreSchema.safeParse(req.body)
    if (!p.success) throw new ErrorVisible('Revisa el texto: está vacío o es demasiado largo')
    const antes = await cierreCompleto(r)
    if (!antes.secciones) throw new ErrorVisible('Todavía no hay acta que editar', 409)
    const visibles: Record<ClaveSeccion, Seccion> = antes.secciones
    const responsable = responsablePorDefecto((await fichaDe(r.id)).ficha)
    await cambiarCierre(r.id, quien(user), (c) => aplicarAccionCierre(c, p.data, visibles, responsable))
    await apuntarCierre(r).catch((e) => console.warn('[auditorias] historial', e instanceof Error ? e.message : e))
    return res.json(await cierreCompleto(r))
  }
  throw new ErrorVisible('Método no permitido', 405)
})
