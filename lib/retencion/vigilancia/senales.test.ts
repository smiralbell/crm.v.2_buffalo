import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { MCP_PACE } from '@/lib/retencion/mcp/client'
import type { Conn } from './census'
import { readSenalesLog } from './senales'
import { startFakePreico } from './test-preico-server'

describe('señales de fricción del registro del cliente', () => {
  let fake: Awaited<ReturnType<typeof startFakePreico>>
  let conns: Conn[]

  beforeAll(async () => {
    MCP_PACE.baseGap = 0
    fake = await startFakePreico()
    conns = [{ nombre: 'PREICO', conn: { url: fake.url, transport: 'http', headers: {} } }]
  })
  afterAll(async () => {
    await fake.stop()
  })

  it('pide todas las páginas, se queda con lo del periodo y lo reparte por teléfono', async () => {
    const out = await readSenalesLog(conns, new Date('2026-12-03T00:00:00Z'), new Date('2026-12-04T00:00:00Z'))
    expect(out.get('34600000002')).toEqual({ repeated_input: 2, fallback_reply: 1 })
    expect(out.has('34600000003')).toBe(false)
    const calls = fake.stats.calls.filter((c) => c.tool === 'buscar_eventos')
    expect(calls.map((c) => c.args.pagina)).toEqual([1, 2])
    expect(calls[0].args).toMatchObject({ evento: 'friction', desde: '03-12-2026', hasta: '03-12-2026' })
  })

  it('si no hay MCP con registro, no hay señales', async () => {
    expect((await readSenalesLog([], new Date(), new Date())).size).toBe(0)
  })
})
