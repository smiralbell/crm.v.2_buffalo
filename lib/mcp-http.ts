import type { NextApiRequest, NextApiResponse } from 'next'
import type { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'

/**
 * Atiende una petición MCP (sin sesión, respuesta JSON) en una ruta de Next.
 * No se usa el transporte de Node del SDK: como Next ya ha leído el cuerpo, cree que quedó a medias y
 * cierra la conexión medio segundo después de responder, y la siguiente petición falla a ratos.
 */
export async function atenderMcp(server: Server, req: NextApiRequest, res: NextApiResponse): Promise<void> {
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
  try {
    await server.connect(transport)
    const headers = new Headers()
    for (const [k, v] of Object.entries(req.headers)) if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(', ') : v)
    const r = await transport.handleRequest(new Request('http://crm.interno/mcp', { method: 'POST', headers }), { parsedBody: req.body })
    res.status(r.status)
    r.headers.forEach((v, k) => res.setHeader(k, v))
    res.send(Buffer.from(await r.arrayBuffer()))
  } finally {
    await server.close()
  }
}
