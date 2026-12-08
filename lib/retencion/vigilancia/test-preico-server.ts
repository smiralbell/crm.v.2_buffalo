import { createServer, type Server } from 'http'
import type { AddressInfo } from 'net'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { z } from 'zod'

/**
 * Un MCP de prueba que imita al de PREICO (solo para los tests): listar_logs por día con un archivo por teléfono,
 * ver_conversaciones paginado (del más antiguo al más nuevo, con mensajes, conversaciones y llamadas) y ver_llamada.
 * Puede responder «Too many requests» (HTTP 429, o dentro de una herramienta) las veces que se le pida.
 */

export type FakeStats = {
  /** Peticiones recibidas por método MCP (initialize, tools/list, tools/call…) */
  methods: Record<string, number>
  /** Llamadas a herramientas, con sus argumentos */
  calls: { tool: string; args: Record<string, unknown> }[]
  /** Cuántas de las próximas peticiones HTTP responden 429 */
  limitHttp: number
  /** Cuántas de las próximas llamadas a herramientas responden «Too many requests» como error de la herramienta */
  limitTool: number
}

export const FECHAS: Record<string, string[]> = {
  '04-12-2026': ['34600000001'],
  '03-12-2026': ['34600000001', '34600000002'],
  '02-12-2026': ['34600000003'],
}

/** 250 mensajes del teléfono 34600000002: 200 del 1 de diciembre y 50 del 3 (del más antiguo al más nuevo). */
export function mensajes(): { id: number; conversacion: string; emisor: string; fecha: string; texto: string }[] {
  const out = []
  for (let i = 0; i < 250; i++) {
    const viejo = i < 200
    const fecha = viejo ? `2026-12-01T10:${String(i % 60).padStart(2, '0')}:00Z` : `2026-12-03T13:${String(i % 60).padStart(2, '0')}:00Z`
    out.push({ id: i + 1, conversacion: 'conv-1', emisor: i % 2 ? 'ia' : 'cliente', fecha, texto: viejo ? `antiguo ${i}` : `de hoy ${i}` })
  }
  return out
}

const text = (o: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify({ aviso: 'x', datos: o }, null, 2) }] })

export function startFakePreico(): Promise<{ server: Server; url: string; stats: FakeStats; stop: () => Promise<void> }> {
  const stats: FakeStats = { methods: {}, calls: [], limitHttp: 0, limitTool: 0 }
  const server = createServer(async (req, res) => {
    let body = ''
    req.on('data', (c) => (body += c))
    await new Promise<void>((r) => req.on('end', () => r()))
    const json = body ? JSON.parse(body) : undefined
    const msgs = Array.isArray(json) ? json : json ? [json] : []
    for (const m of msgs) if (m?.method) stats.methods[m.method] = (stats.methods[m.method] || 0) + 1
    if (stats.limitHttp > 0) {
      stats.limitHttp--
      res.statusCode = 429
      res.end('Too many requests, please try again later')
      return
    }
    const ro = { readOnlyHint: true }
    const mcp = new McpServer({ name: 'preico-demo', version: '1.0.0' })
    const guard = (tool: string, args: Record<string, unknown>) => {
      stats.calls.push({ tool, args })
      if (stats.limitTool > 0) {
        stats.limitTool--
        return { content: [{ type: 'text' as const, text: 'Too many requests, please try again later' }], isError: true }
      }
      return null
    }
    mcp.registerTool('listar_logs', { description: 'Lista los logs de un día: <teléfono>_DD-MM-YYYY.log', inputSchema: { fecha: z.string().optional() }, annotations: ro }, async (a) => {
      const limited = guard('listar_logs', a)
      if (limited) return limited
      const fecha = a.fecha || '03-12-2026'
      return text({
        total: 2 + (FECHAS[fecha]?.length || 0),
        archivos: [
          { nombre: `${fecha}.log`, lineas: 670 },
          ...(FECHAS[fecha] || []).map((t) => ({ nombre: `${t}_${fecha}.log`, lineas: 15 })),
          { nombre: `emails_${fecha}.log`, lineas: 3 },
        ],
      })
    })
    mcp.registerTool(
      'ver_conversaciones',
      { description: 'Historial de un teléfono', inputSchema: { telefono: z.string(), por_pagina: z.number().optional(), pagina: z.number().optional() }, annotations: ro },
      async (a) => {
        const limited = guard('ver_conversaciones', a)
        if (limited) return limited
        // Un teléfono que sale en el registro pero no es nadie (aviso vacío de WhatsApp)
        if (a.telefono.endsWith('99')) return { content: [{ type: 'text' as const, text: 'No existe ningún lead con ese número' }], isError: true }
        const todos = a.telefono === '34600000002' ? mensajes() : []
        const por = a.por_pagina || 100
        const pagina = a.pagina || 1
        const totalPaginas = Math.ceil(todos.length / por)
        return text({
          telefono: a.telefono,
          conversaciones: [{ id: 'conv-1', canal: 'whatsapp', inicio: '2026-12-01T10:00:00Z', fin: '2026-12-03T13:59:00Z', num_mensajes: todos.length }],
          llamadas: [
            { id: 'call_viejo', estado: 'completed', inicio: '2026-12-01T09:00:00Z', resumen: 'llamada antigua' },
            { id: 'call_hoy', estado: 'completed', inicio: '2026-12-03T13:25:32Z', resumen: 'Jorge llamó por honorarios' },
          ],
          mensajes: todos.slice((pagina - 1) * por, pagina * por),
          paginacion: { pagina, por_pagina: por, total: todos.length, total_paginas: totalPaginas, hay_siguiente: pagina < totalPaginas },
        })
      }
    )
    mcp.registerTool('ver_llamada', { description: 'Una llamada con transcripción', inputSchema: { llamada: z.string() }, annotations: ro }, async (a) => {
      const limited = guard('ver_llamada', a)
      if (limited) return limited
      return text({ id: a.llamada, transcripcion: `AGENTE: Hola. CLIENTE: precio de ${a.llamada}` })
    })
    mcp.registerTool('ver_lead', { description: 'Datos de un contacto', inputSchema: { telefono: z.string() }, annotations: ro }, async (a) => {
      const limited = guard('ver_lead', a)
      if (limited) return limited
      return text({ telefono: a.telefono, departamento: { nombre: 'Civil' }, datos: { name: 'Persona de Prueba', dni: '00000000T', email: 'prueba@example.com' } })
    })
    mcp.registerTool(
      'buscar_eventos',
      { description: 'Busca eventos del registro', inputSchema: { evento: z.string().optional(), desde: z.string().optional(), hasta: z.string().optional(), por_pagina: z.number().optional(), pagina: z.number().optional() }, annotations: ro },
      async (a) => {
        const limited = guard('buscar_eventos', a)
        if (limited) return limited
        const ev = (telefono: string, fecha: string, motivo: string) => ({ telefono, fecha, motivo, evento: 'friction' })
        const paginas = [
          [ev('34600000002', '2026-12-03T10:00:00Z', 'repeated_input'), ev('34600000002', '2026-12-03T11:00:00Z', 'fallback_reply')],
          // La segunda trae uno de antes del periodo, que no cuenta
          [ev('34600000002', '2026-12-03T09:00:00Z', 'repeated_input'), ev('34600000003', '2026-12-01T09:00:00Z', 'repeated_input')],
        ]
        const pagina = a.pagina || 1
        return text({ eventos: paginas[pagina - 1] || [], paginacion: { pagina, total_paginas: paginas.length, hay_siguiente: pagina < paginas.length } })
      }
    )
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined })
    res.on('close', () => void transport.close())
    await mcp.connect(transport)
    await transport.handleRequest(req, res, json)
  })
  return new Promise((resolve) =>
    server.listen(0, '127.0.0.1', () =>
      resolve({
        server,
        url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`,
        stats,
        stop: () =>
          new Promise<void>((r) => {
            server.closeAllConnections?.()
            server.close(() => r())
          }),
      })
    )
  )
}
