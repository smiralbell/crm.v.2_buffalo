import type { NextApiRequest, NextApiResponse } from 'next'
import { atenderMcp } from '@/lib/mcp-http'
import { DEPS_REALES, errorRpc, tokenDe } from '@/lib/retencion/mcp/unificado-http'
import { crearServidorCrm } from './servidor'
import { anotarUso, usuarioDeToken } from './store'

/** El puerto en el que escucha este mismo servidor. */
export const puertoDe = (req: NextApiRequest) => req.socket.localPort || Number(process.env.PORT) || 3000

/** Entrada HTTP del MCP del CRM: /api/mcp/crm/<token>, o /api/mcp/crm con Authorization: Bearer <token>. */
export async function manejarMcpCrm(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader('Cache-Control', 'no-store')
  try {
    const user = await usuarioDeToken(tokenDe(req))
    if (!user) return errorRpc(res, 401, 'Enlace del MCP del CRM no válido o desactivado. Cópialo otra vez en el CRM → Conectar IA.')
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST')
      return errorRpc(res, 405, 'Este MCP solo acepta POST.')
    }
    const server = crearServidorCrm({ user, puerto: puertoDe(req), clientes: DEPS_REALES, anotarUso: (h) => anotarUso(user.id, h) })
    await atenderMcp(server, req, res)
  } catch (e) {
    console.error('[crm-mcp]', e)
    if (!res.headersSent) errorRpc(res, 500, 'Error interno del MCP del CRM.')
  }
}
