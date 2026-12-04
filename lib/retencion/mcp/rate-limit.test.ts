import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { startFakePreico } from '@/lib/retencion/vigilancia/test-preico-server'
import { callMcpTool, inspectMcp, isRateLimited, MCP_PACE } from './client'

describe('isRateLimited', () => {
  it('reconoce los mensajes de límite de peticiones', () => {
    expect(isRateLimited('Streamable HTTP error: Error POSTing to endpoint: Too many requests, please try again later.')).toBe(true)
    expect(isRateLimited('HTTP 429')).toBe(true)
    expect(isRateLimited('rate limit exceeded')).toBe(true)
    expect(isRateLimited('Herramienta no encontrada')).toBe(false)
  })
})

describe('cliente MCP con límite de peticiones', () => {
  let fake: Awaited<ReturnType<typeof startFakePreico>>
  const conn = () => ({ url: fake.url, transport: 'http' as const, headers: {} })

  beforeAll(async () => {
    fake = await startFakePreico()
    // Esperas mínimas para que el test sea rápido
    MCP_PACE.retryDelays = [5, 5, 5, 5, 5]
    MCP_PACE.baseGap = 0
    MCP_PACE.limitedGap = 1
    MCP_PACE.maxGap = 5
  })
  afterAll(() => fake.stop())
  beforeEach(() => {
    fake.stats.limitHttp = 0
    fake.stats.limitTool = 0
    fake.stats.methods = {}
    fake.stats.calls = []
  })

  it('si el MCP responde «Too many requests» (429), espera y reintenta hasta conseguirlo', async () => {
    fake.stats.limitHttp = 3
    const r = await callMcpTool(conn(), 'listar_logs', { fecha: '03-12-2026' })
    expect(r.ok).toBe(true)
    expect(r.ok && r.resultado).toContain('34600000002_03-12-2026.log')
  })

  it('si el límite viene como error de la herramienta, también reintenta', async () => {
    fake.stats.limitTool = 2
    const r = await callMcpTool(conn(), 'listar_logs', { fecha: '03-12-2026' })
    expect(r.ok && r.esError).toBe(false)
    expect(fake.stats.calls.filter((c) => c.tool === 'listar_logs').length).toBe(3)
  })

  it('si sigue limitando tras todos los reintentos, lo dice claro en vez de romper', async () => {
    fake.stats.limitHttp = 1000
    const r = await callMcpTool(conn(), 'listar_logs', {})
    expect(r.ok).toBe(false)
    expect(r.ok === false && r.error).toMatch(/limitando las peticiones/)
  })

  it('al inspeccionar el MCP también reintenta si le piden calma', async () => {
    fake.stats.limitHttp = 2
    const res = await inspectMcp(conn())
    expect(res.tools.map((t) => t.name)).toContain('listar_logs')
    expect(res.check.ok).toBe(true)
  })

  it('reutilizando la conexión, muchas llamadas seguidas no abren una sesión cada vez', async () => {
    for (let i = 0; i < 8; i++) {
      const r = await callMcpTool(conn(), 'listar_logs', { fecha: '03-12-2026' }, { reuse: true })
      expect(r.ok).toBe(true)
    }
    // Sin reutilizar serían 8 «initialize»; con la conexión compartida, una
    expect(fake.stats.methods['initialize'] || 0).toBeLessThanOrEqual(1)
    expect(fake.stats.methods['tools/call']).toBe(8)
  })

  it('sin reutilizar, cada llamada abre y comprueba su propia conexión (como antes)', async () => {
    await callMcpTool(conn(), 'listar_logs', {})
    await callMcpTool(conn(), 'listar_logs', {})
    expect(fake.stats.methods['initialize']).toBe(2)
    expect(fake.stats.methods['tools/list']).toBe(2)
  })
})
