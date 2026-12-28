import { ErrorVisible, reunionDeLaRuta, rutaAuditoria } from '@/lib/auditoria/api'
import { buscarEnFireflies, estadoFireflies } from '@/lib/auditoria/fireflies-vivo'
import { listarGrabaciones } from '@/lib/auditoria/grabaciones'
import { segmentosDesde } from '@/lib/auditoria/segmentos-store'
import { haySoniox } from '@/lib/auditoria/soniox'
import type { Directo } from '@/lib/auditoria/types'

/** GET ?desde=<versión>: lo nuevo desde la última vez. Se pide cada pocos segundos. */
export default rutaAuditoria(async (req, res) => {
  if (req.method !== 'GET') throw new ErrorVisible('Método no permitido', 405)
  const r = await reunionDeLaRuta(req)
  // Con la sala abierta se busca más a menudo que con el planificador
  if (r.modalidad !== 'presencial' && r.estado !== 'terminada' && r.estado !== 'cancelada') {
    void buscarEnFireflies(20_000).catch((e) => console.warn('[auditorias] Fireflies', e instanceof Error ? e.message : e))
  }
  const [nuevo, grabaciones] = await Promise.all([segmentosDesde(r.id, Number(req.query.desde) || 0), listarGrabaciones(r.id)])
  const d: Directo = { ...nuevo, estado: r.estado, grabaciones, fireflies: estadoFireflies(r.id), soniox: haySoniox() }
  return res.json(d)
})
