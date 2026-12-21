import type { NextApiRequest, NextApiResponse } from 'next'
import { requireAdminAPI } from '@/lib/auth'
import { crmPublicBaseUrl } from '@/lib/ops-alerts'
import { catalogo, ponerPrefijos } from '@/lib/retencion/mcp/unificado'
import {
  desactivarMcpUnificado,
  entradasUnificadas,
  generarTokenUnificado,
  leerMcpUnificado,
  tokenEnClaro,
} from '@/lib/retencion/mcp/unificado-store'

/**
 * MCP único de clientes (solo admin).
 * GET: enlace, último uso y clientes que entran · POST: crear o cambiar el enlace · DELETE: desactivarlo.
 */

function baseUrl(req: NextApiRequest): string {
  if (process.env.NEXT_PUBLIC_BASE_URL || process.env.APP_BASE_URL) return crmPublicBaseUrl()
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '')
  const proto = String(req.headers['x-forwarded-proto'] || (host.startsWith('localhost') ? 'http' : 'https')).split(',')[0]
  return host ? `${proto}://${host}` : crmPublicBaseUrl()
}

async function estado(req: NextApiRequest) {
  const [row, entradas] = await Promise.all([leerMcpUnificado(), entradasUnificadas()])
  const conPrefijo = ponerPrefijos(entradas)
  const herramientas = catalogo(conPrefijo)
  return {
    activo: Boolean(row),
    url: row ? `${baseUrl(req)}/api/mcp/clientes/${tokenEnClaro(row)}` : null,
    creado_en: row?.creado_en ?? null,
    ultimo_uso: row?.ultimo_uso ?? null,
    ultima_herramienta: row?.ultima_herramienta ?? null,
    usos: row?.usos ?? 0,
    clientes: conPrefijo.map((e) => ({
      id: e.id,
      cliente: e.cliente,
      conector: e.conector,
      prefijo: e.prefijo,
      estado: e.estado,
      herramientas: herramientas.filter((h) => h.entrada.id === e.id).length,
    })),
  }
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  try {
    const user = await requireAdminAPI(req, res)
    if (req.method === 'GET') return res.status(200).json(await estado(req))
    if (req.method === 'POST') {
      await generarTokenUnificado(user.email || user.name || null)
      return res.status(200).json(await estado(req))
    }
    if (req.method === 'DELETE') {
      await desactivarMcpUnificado()
      return res.status(200).json(await estado(req))
    }
    res.setHeader('Allow', 'GET, POST, DELETE')
    return res.status(405).json({ error: 'Método no permitido' })
  } catch (e) {
    if (res.headersSent) return
    console.error('[retencion/mcp-unificado]', e)
    return res.status(500).json({ error: 'No se ha podido leer el MCP único. Vuelve a probar en un momento.' })
  }
}
