import { manejarMcpCrm } from '@/lib/crm-mcp/http'

/** MCP del CRM completo con el token en la cabecera Authorization: Bearer <token>. */
export default manejarMcpCrm

export const config = { api: { bodyParser: { sizeLimit: '4mb' }, responseLimit: false } }
