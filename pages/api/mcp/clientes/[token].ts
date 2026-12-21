import { manejarMcpUnificado } from '@/lib/retencion/mcp/unificado-http'

/** MCP único de clientes con el token en la URL (la que se pega en ChatGPT o Claude). */
export default manejarMcpUnificado

export const config = { api: { bodyParser: { sizeLimit: '1mb' }, responseLimit: false } }
