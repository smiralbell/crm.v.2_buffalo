import { createServer, type Server } from 'http'
import type { AddressInfo } from 'net'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { z } from 'zod'
import { callMcpTool, inspectMcp } from './client'
import { catalogo, crearServidorUnificado, nombrePublico, ponerPrefijos, slug, type EntradaUnificada } from './unificado'

const ro = { readOnlyHint: true }
const entrada = (p: Partial<EntradaUnificada> & { id: number }): EntradaUnificada => ({
  proyecto_id: `p${p.id}`,
  cliente: 'Cliente',
  conector: 'MCP',
  estado: 'conectado',
  detalle: null,
  tools: [],
  disabled_tools: [],
  ...p,
})

describe('nombres del MCP único', () => {
  it('pasa el nombre del cliente a un prefijo sin tildes ni espacios', () => {
    expect(slug('Elías y Muñoz')).toBe('elias_y_munoz')
    expect(slug('PREICO Jurídicos')).toBe('preico_juridicos')
    expect(slug('¡¡')).toBe('cliente')
  })

  it('distingue clientes repetidos y varios MCP del mismo cliente', () => {
    const con = ponerPrefijos([
      entrada({ id: 1, proyecto_id: 'a', cliente: 'PrestaPro' }),
      entrada({ id: 2, proyecto_id: 'b', cliente: 'Preico', conector: 'Voz' }),
      entrada({ id: 3, proyecto_id: 'b', cliente: 'Preico', conector: 'Chat' }),
      entrada({ id: 4, proyecto_id: 'c', cliente: 'PrestaPro' }),
    ])
    expect(con.map((e) => e.prefijo)).toEqual(['prestapro', 'preico_voz', 'preico_chat', 'prestapro_2'])
  })

  it('no pasa de 64 caracteres y sigue siendo único', () => {
    const largo = 'herramienta_con_un_nombre_larguisimo_que_no_cabe_en_ningun_sitio_x'
    const a = nombrePublico('elias_y_munoz_abogados', largo)
    const b = nombrePublico('elias_y_munoz_abogados', `${largo}y`)
    expect(a.length).toBeLessThanOrEqual(64)
    expect(a).not.toBe(b)
    expect(nombrePublico('preico', 'ver.lead')).toBe('preico__ver_lead')
  })

  it('solo publica herramientas de conectores conectados y no apagadas', () => {
    const lista = catalogo(
      ponerPrefijos([
        entrada({ id: 1, cliente: 'A', tools: [{ name: 'listar', annotations: ro }, { name: 'ver', annotations: ro }], disabled_tools: ['ver'] }),
        entrada({ id: 2, cliente: 'B', estado: 'pendiente', tools: [{ name: 'listar', annotations: ro }] }),
      ])
    )
    expect(lista.map((h) => h.nombre)).toEqual(['a__listar'])
  })
})

/** MCP de cliente falso por HTTP, con una herramienta de lectura. */
function startCliente(nombre: string): Promise<{ server: Server; url: string }> {
  const server = createServer(async (req, res) => {
    const mcp = new McpServer({ name: nombre, version: '1.0.0' })
    mcp.registerTool(
      'listar_llamadas',
      { description: 'Lista llamadas. Fechas en YYYY-MM-DD.', inputSchema: { desde: z.string().optional() }, annotations: ro },
      async ({ desde }) => ({ content: [{ type: 'text', text: `${nombre}: 2 llamadas desde ${desde || 'siempre'}` }] })
    )
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined })
    res.on('close', () => void transport.close())
    await mcp.connect(transport)
    let body = ''
    req.on('data', (c) => (body += c))
    req.on('end', () => void transport.handleRequest(req, res, body ? JSON.parse(body) : undefined))
  })
  return new Promise((resolve) =>
    server.listen(0, '127.0.0.1', () => resolve({ server, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp` }))
  )
}

describe('MCP único contra MCP de clientes reales', () => {
  let prestapro: Awaited<ReturnType<typeof startCliente>>
  let preico: Awaited<ReturnType<typeof startCliente>>
  let hub: Server
  let hubUrl = ''
  const usos: string[] = []

  beforeAll(async () => {
    prestapro = await startCliente('prestapro')
    preico = await startCliente('preico')
    const urls: Record<number, string> = { 1: prestapro.url, 2: preico.url }
    const entradas = async () => {
      const out: EntradaUnificada[] = []
      for (const [id, cliente] of [[1, 'PrestaPro'], [2, 'PREICO']] as const) {
        const { tools } = await inspectMcp({ url: urls[id], transport: 'http', headers: {} })
        out.push(entrada({ id, cliente, tools }))
      }
      out.push(entrada({ id: 3, cliente: 'Elías y Muñoz', estado: 'pendiente', tools: [{ name: 'resumen', annotations: ro }] }))
      return out
    }
    hub = createServer(async (req, res) => {
      const server = crearServidorUnificado({
        listar: entradas,
        anotarUso: (h) => usos.push(h),
        llamar: (e, h, args) => callMcpTool({ url: urls[e.id], transport: 'http', headers: {} }, h, args),
      })
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
      res.on('close', () => void transport.close())
      await server.connect(transport)
      let body = ''
      req.on('data', (c) => (body += c))
      req.on('end', () => void transport.handleRequest(req, res, body ? JSON.parse(body) : undefined))
    })
    await new Promise<void>((r) => hub.listen(0, '127.0.0.1', () => r()))
    hubUrl = `http://127.0.0.1:${(hub.address() as AddressInfo).port}/mcp`
  })

  afterAll(async () => {
    for (const s of [prestapro.server, preico.server, hub]) await new Promise<void>((r) => s.close(() => r()))
  })

  async function conectar() {
    const client = new Client({ name: 'chatgpt-de-prueba', version: '1.0.0' })
    await client.connect(new StreamableHTTPClientTransport(new URL(hubUrl)))
    return client
  }

  it('publica las herramientas de cada cliente con su prefijo, todas de lectura', async () => {
    const client = await conectar()
    try {
      const { tools } = await client.listTools()
      expect(tools.map((t) => t.name)).toEqual(['listar_clientes', 'prestapro__listar_llamadas', 'preico__listar_llamadas'])
      expect(tools.every((t) => t.annotations?.readOnlyHint === true)).toBe(true)
      expect(tools[1].description).toMatch(/^\[Cliente: PrestaPro\] Lista llamadas/)
      expect(client.getInstructions()).toMatch(/SOLO LECTURA/)
    } finally {
      await client.close()
    }
  })

  it('reenvía la llamada al MCP del cliente correcto con sus argumentos', async () => {
    const client = await conectar()
    try {
      const r = await client.callTool({ name: 'preico__listar_llamadas', arguments: { desde: '2026-12-01' } })
      expect(r.content).toEqual([{ type: 'text', text: 'preico: 2 llamadas desde 2026-12-01' }])
      expect(usos).toContain('preico__listar_llamadas')
    } finally {
      await client.close()
    }
  })

  it('lista los clientes y avisa del que falta conectar', async () => {
    const client = await conectar()
    try {
      const r = await client.callTool({ name: 'listar_clientes', arguments: {} })
      const datos = JSON.parse((r.content as { text: string }[])[0].text)
      expect(datos.clientes.map((c: { prefijo: string }) => c.prefijo)).toEqual(['prestapro__', 'preico__', 'elias_y_munoz__'])
      expect(datos.clientes[2].estado).toMatch(/falta iniciar sesión/)

      const fuera = await client.callTool({ name: 'elias_y_munoz__resumen', arguments: {} })
      expect(fuera.isError).toBe(true)
      expect((fuera.content as { text: string }[])[0].text).toMatch(/Elías y Muñoz no está disponible/)
    } finally {
      await client.close()
    }
  })
})
