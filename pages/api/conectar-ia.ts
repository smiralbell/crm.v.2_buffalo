import type { NextApiRequest, NextApiResponse } from 'next'
import { requireAdminAPI, type AuthUser } from '@/lib/auth'
import { aprobar, porAprobar, rechazar } from '@/lib/crm-mcp/aprobaciones'
import { puertoDe } from '@/lib/crm-mcp/http'
import { herramientasCrm } from '@/lib/crm-mcp/herramientas'
import { borrarEnlace, crearEnlace, leerEnlace, tokenDeEnlace, ultimosCambios } from '@/lib/crm-mcp/store'
import { findCrmUserById } from '@/lib/crm-users'
import { crmPublicBaseUrl } from '@/lib/ops-alerts'
import { entradasUnificadas } from '@/lib/retencion/mcp/unificado-store'

/**
 * Pantalla «Conectar IA» (solo admin): el enlace del MCP del CRM de quien entra.
 * GET: enlace, por aprobar y últimos cambios · POST {accion}: crear, aprobar o rechazar · DELETE: desactivar.
 */

function baseUrl(req: NextApiRequest): string {
  if (process.env.NEXT_PUBLIC_BASE_URL || process.env.APP_BASE_URL) return crmPublicBaseUrl()
  return req.headers.host ? `http://${req.headers.host}` : crmPublicBaseUrl()
}

async function estado(req: NextApiRequest, user: AuthUser) {
  const [enlace, pendientes, cambios, clientes] = await Promise.all([leerEnlace(user.id), porAprobar(user), ultimosCambios(user.id), entradasUnificadas().catch(() => [])])
  return {
    url: enlace ? `${baseUrl(req)}/api/mcp/crm/${tokenDeEnlace(enlace)}` : null,
    ultimo_uso: enlace?.ultimo_uso ?? null,
    usos: enlace?.usos ?? 0,
    herramientas: herramientasCrm().length,
    clientes: clientes.map((c) => ({ id: c.id, nombre: c.cliente, conectado: c.estado === 'conectado' })),
    pendientes,
    cambios,
  }
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    const user = await requireAdminAPI(req, res)
    res.setHeader('Cache-Control', 'no-store')
    if (req.method === 'GET') return res.status(200).json(await estado(req, user))
    if (req.method === 'POST') {
      const { accion, id } = (req.body || {}) as { accion?: string; id?: string }
      if (accion === 'crear') {
        // El administrador local (id 0) no es un usuario del CRM: no puede tener enlace
        if (!(await findCrmUserById(user.id))) return res.status(400).json({ error: 'Entra con tu usuario de Google para crear tu enlace.' })
        await crearEnlace(user.id)
        return res.status(200).json(await estado(req, user))
      }
      if (accion === 'aprobar' && id) {
        const r = await aprobar(user, puertoDe(req), id)
        return res.status(200).json({ ...(await estado(req, user)), aviso: r.resultado || r.error, aviso_ok: r.ok })
      }
      if (accion === 'rechazar' && id) {
        await rechazar(user, id)
        return res.status(200).json({ ...(await estado(req, user)), aviso: 'Cancelado. No se ha borrado nada.', aviso_ok: true })
      }
      return res.status(400).json({ error: 'Acción no válida.' })
    }
    if (req.method === 'DELETE') {
      await borrarEnlace(user.id)
      return res.status(200).json(await estado(req, user))
    }
    res.setHeader('Allow', 'GET, POST, DELETE')
    return res.status(405).json({ error: 'Método no permitido' })
  } catch (e) {
    if (res.headersSent) return
    console.error('[conectar-ia]', e)
    return res.status(500).json({ error: 'No se ha podido cargar. Vuelve a probar en un momento.' })
  }
}
