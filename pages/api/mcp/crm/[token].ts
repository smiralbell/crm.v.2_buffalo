import { manejarMcpCrm } from '@/lib/crm-mcp/http'

/** MCP del CRM completo con el token en la URL (la que se pega en ChatGPT o Claude). */
export default manejarMcpCrm

export const config = { api: { bodyParser: { sizeLimit: '4mb' }, responseLimit: false } }
