import type { NextApiRequest, NextApiResponse } from 'next'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { connectionForRow } from './api'
import { callMcpTool, McpSignInRequired } from './client'
import { getMcpServer, patchMcpServer } from './store'
import { crearServidorUnificado, type DepsUnificado } from './unificado'
import { anotarUsoUnificado, entradasUnificadas, tokenValido } from './unificado-store'

/**
 * Punto de entrada HTTP del MCP único de clientes (Streamable HTTP, sin sesión).
 * El token va en la URL (/api/mcp/clientes/<token>, para ChatGPT y Claude, que piden solo una URL)
 * o en la cabecera Authorization: Bearer <token>.
 */

function tokenDe(req: NextApiRequest): string {
  const enRuta = typeof req.query.token === 'string' ? req.query.token : ''
  if (enRuta) return enRuta
  const auth = String(req.headers.authorization || '')
  return auth.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : ''
}

const errorRpc = (res: NextApiResponse, status: number, message: string) =>
  res.status(status).json({ jsonrpc: '2.0', error: { code: -32000, message }, id: null })

/** Lo de verdad: la BD del CRM y los MCP de los clientes. */
const DEPS_REALES: DepsUnificado = {
  listar: entradasUnificadas,
  anotarUso: anotarUsoUnificado,
  llamar: async (entrada, herramienta, args) => {
    const row = await getMcpServer(entrada.id)
    if (!row) return { ok: false, error: 'el conector ya no existe en Retención' }
    try {
      return await callMcpTool(connectionForRow(row), herramienta, args, { reuse: true })
    } catch (e) {
      if (e instanceof McpSignInRequired) {
        await patchMcpServer(row.id, { estado: 'pendiente', detalle: null }).catch(() => null)
        return { ok: false, error: `hay que volver a iniciar sesión en su MCP desde el CRM (Retención → ${entrada.cliente} → MCP → Conectar).` }
      }
      throw e
    }
  },
}

/** Crea el manejador. En las pruebas se cambian la comprobación del token y las dependencias. */
export function crearManejador(opts: { validar?: (token: string) => Promise<boolean>; deps?: DepsUnificado } = {}) {
  const validar = opts.validar || tokenValido
  const deps = opts.deps || DEPS_REALES
  return async function manejar(req: NextApiRequest, res: NextApiResponse) {
    res.setHeader('Cache-Control', 'no-store')
    try {
      if (!(await validar(tokenDe(req)))) {
        return errorRpc(res, 401, 'Enlace del MCP de clientes no válido o desactivado. Cópialo otra vez en el CRM: Retención → MCP único.')
      }
      if (req.method !== 'POST') {
        // Sin sesión no hay canal abierto por GET ni sesión que cerrar por DELETE
        res.setHeader('Allow', 'POST')
        return errorRpc(res, 405, 'Este MCP solo acepta POST.')
      }

      const server = crearServidorUnificado(deps)
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
      res.on('close', () => {
        void transport.close()
        void server.close()
      })
      await server.connect(transport)
      await transport.handleRequest(req, res, req.body)
    } catch (e) {
      console.error('[mcp-unificado]', e)
      if (!res.headersSent) errorRpc(res, 500, 'Error interno del MCP de clientes.')
    }
  }
}

export const manejarMcpUnificado = crearManejador()
