import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { startFakePreico } from './test-preico-server'

/**
 * El recorrido completo del recuento contra un MCP que imita al de PREICO (logs por día, historial paginado, llamadas):
 * detectar cómo listar → contar día a día → abrir cada conversación. La IA que detecta está simulada.
 */

const state = vi.hoisted(() => ({ url: '', answers: [] as string[], asked: [] as string[] }))

vi.mock('@/lib/retencion/mcp/api', () => ({ connectionForRow: (row: { url: string }) => ({ url: row.url, transport: 'http', headers: {} }) }))
vi.mock('@/lib/retencion/mcp/store', () => ({ listMcpServers: async () => [{ nombre: 'PREICO', estado: 'conectado', url: state.url }] }))
vi.mock('@/lib/retencion/qa/store', () => ({ getBrainRow: async () => ({ brain: null }) }))
vi.mock('@/lib/retencion/qa/llm', () => ({
  qaChat: async (messages: { content: string }[]) => {
    state.asked.push(messages.map((m) => m.content).join('\n'))
    return { text: state.answers.shift() ?? '{"sources":[],"problema":"nada"}', usage: { tokens_in: 1, tokens_out: 1, cost_usd: 0 } }
  },
}))

import { MCP_PACE } from '@/lib/retencion/mcp/client'
import { detectMapping, findFichas, projectConnections, readContact, readConversation, runCensus } from './census'
import { MAP_VERSION, type SourceMap, type VigMapping } from './types'

const SOURCE = {
  fuente: 'conversaciones y llamadas',
  servidor: 'PREICO',
  list_tool: 'listar_logs',
  list_args: { fecha: '{fecha_dma}' },
  items_path: 'datos.archivos',
  id_field: 'nombre',
  id_pattern: '^([0-9]{8,15})_',
  date_field: null,
  date_filter: true,
  por_dia: true,
  page_mode: 'none',
  page_size: 500,
  detail_tool: 'ver_conversaciones',
  detail_id_arg: 'telefono',
  detail_args: { por_pagina: 100 },
  detail_page_arg: 'pagina',
  detail_follow: { tool: 'ver_llamada', arg: 'llamada', items_path: 'datos.llamadas', id_field: 'id' },
  aproximado: false,
  nota: null,
}
const ANSWER = JSON.stringify({ sources: [SOURCE], problema: null })

describe('recuento de punta a punta contra un MCP tipo PREICO', () => {
  let fake: Awaited<ReturnType<typeof startFakePreico>>
  const noop = () => {}

  beforeAll(async () => {
    fake = await startFakePreico()
    state.url = fake.url
    MCP_PACE.retryDelays = [5, 5, 5, 5, 5]
    MCP_PACE.baseGap = 0
    MCP_PACE.limitedGap = 1
    MCP_PACE.maxGap = 5
  })
  afterAll(() => fake.stop())
  // La detección prueba con «ayer»: el MCP de prueba tiene actividad hasta el 4 de diciembre
  afterEach(() => vi.useRealTimers())
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-04T09:00:00Z'), shouldAdvanceTime: true })
    state.answers = []
    state.asked = []
    fake.stats.limitHttp = 0
    fake.stats.limitTool = 0
    fake.stats.methods = {}
    fake.stats.calls = []
  })

  it('detecta listar_logs día a día, comprueba la lista y abre de verdad una conversación', async () => {
    state.answers = [ANSWER]
    const m = await detectMapping('p1', noop)
    expect(m.problema).toBeNull()
    expect(m.version).toBe(MAP_VERSION)
    expect(m.sources).toHaveLength(1)
    expect(m.sources[0]).toMatchObject({ list_tool: 'listar_logs', por_dia: true, aproximado: false, id_pattern: '^([0-9]{8,15})_' })
    // Se probó la lista y se abrió una conversación de verdad
    expect(fake.stats.calls.some((c) => c.tool === 'listar_logs')).toBe(true)
    expect(fake.stats.calls.some((c) => c.tool === 'ver_conversaciones')).toBe(true)
  })

  it('la detección aguanta que el MCP diga «Too many requests» mientras comprueba', async () => {
    state.answers = [ANSWER]
    fake.stats.limitHttp = 4
    fake.stats.limitTool = 2
    const m = await detectMapping('p1', noop)
    expect(m.sources).toHaveLength(1)
    expect(m.problema).toBeNull()
  })

  it('si la IA no propone nada, se le vuelve a pedir con las herramientas candidatas', async () => {
    state.answers = ['{"sources":[],"problema":"no hay listado"}', ANSWER]
    const m = await detectMapping('p1', noop)
    expect(m.sources).toHaveLength(1)
    expect(state.asked).toHaveLength(2)
    expect(state.asked[1]).toContain('listar_logs')
  })

  it('una detección que no encuentra nada no borra el mapa que ya funcionaba', async () => {
    const previous: VigMapping = { sources: [SOURCE as SourceMap], problema: null, checked_at: '2026-12-03T10:00:00Z', version: 2 }
    state.answers = ['{"sources":[],"problema":"no sé"}', '{"sources":[],"problema":"no sé"}']
    const m = await detectMapping('p1', noop, previous)
    expect(m.sources).toHaveLength(1)
    expect(m.sources[0].list_tool).toBe('listar_logs')
    expect(m.problema).toBeNull()
  })

  it('cuenta tres días, sin repetir contactos, aunque el MCP limite a mitad de camino', async () => {
    const conns = await projectConnections('p1')
    const mapping: VigMapping = { sources: [SOURCE as SourceMap], problema: null, checked_at: null, version: MAP_VERSION }
    fake.stats.limitHttp = 3
    const pasos: string[] = []
    const c = await runCensus(conns, mapping, new Date('2026-12-02T05:30:00Z'), new Date('2026-12-04T05:30:00Z'), 200, noop, async (n, d) => void pasos.push(`${n}:${d}`))
    expect(c.verificable).toBe(true)
    expect(c.aproximado).toBeUndefined()
    expect(c.items.map((i) => i.id).sort()).toEqual(['34600000001', '34600000002', '34600000003'])
    expect(c.encontradas).toBe(3)
    // El log general y el de correos no cuentan como contactos
    expect(c.items.some((i) => i.id.includes('log') || i.id.includes('emails'))).toBe(false)
    // El contacto con actividad en dos días sale una vez, con el día más reciente
    expect(c.items.find((i) => i.id === '34600000001')?.at).toBe('2026-12-04T00:00:00.000Z')
    expect(pasos.length).toBeGreaterThanOrEqual(3)
    // Una llamada por día
    expect(fake.stats.calls.filter((x) => x.tool === 'listar_logs').map((x) => x.args.fecha)).toEqual(['04-12-2026', '03-12-2026', '02-12-2026'])
  })

  it('lee solo lo del día: empieza por las últimas páginas y descarta lo anterior', async () => {
    const conns = await projectConnections('p1')
    const mapping: VigMapping = { sources: [SOURCE as SourceMap], problema: null, checked_at: null, version: MAP_VERSION }
    const item = { fuente: 'conversaciones y llamadas', id: '34600000002', at: '2026-12-03T00:00:00.000Z', raw: {} }
    const r = await readConversation(conns, mapping, item)
    expect(r.ok).toBe(true)
    // Lo de hoy está; lo del día 1 no
    expect(r.text).toContain('de hoy 249')
    expect(r.text).toContain('de hoy 200')
    expect(r.text).not.toContain('antiguo 0')
    expect(r.text).not.toContain('antiguo 150')
    // La llamada de hoy se abre entera con su transcripción; la antigua no
    expect(r.text).toContain('call_hoy')
    expect(r.text).toContain('AGENTE: Hola. CLIENTE: precio de call_hoy')
    expect(r.text).not.toContain('call_viejo')
    // No se leyó todo el historial: como mucho unas pocas páginas
    expect(fake.stats.calls.filter((x) => x.tool === 'ver_conversaciones').length).toBeLessThanOrEqual(3)
  })

  it('cuenta los mensajes, llamadas y conversaciones del periodo y saca la hora del último', async () => {
    const conns = await projectConnections('p1')
    const mapping: VigMapping = { sources: [SOURCE as SourceMap], problema: null, checked_at: null, version: MAP_VERSION }
    const r = await readConversation(conns, mapping, { fuente: 'conversaciones y llamadas', id: '34600000002', at: '2026-12-03T00:00:00.000Z', raw: {} })
    expect(r.actividad).toMatchObject({ conversaciones: 1, mensajes: 50, llamadas: 1 })
    expect(r.actividad?.ultima).toBe('2026-12-03T13:59:00.000Z')
  })

  it('encuentra la ficha del contacto en el MCP y saca nombre, DNI y correo', async () => {
    const conns = await projectConnections('p1')
    const mapping: VigMapping = { sources: [SOURCE as SourceMap], problema: null, checked_at: null, version: MAP_VERSION }
    const fichas = await findFichas(conns, mapping)
    expect(fichas['conversaciones y llamadas']).toMatchObject({ tool: 'ver_lead', arg: 'telefono' })
    const c = await readContact(conns, fichas['conversaciones y llamadas'], { fuente: 'conversaciones y llamadas', id: '34600000002', at: null, raw: {} })
    expect(c).toEqual({ nombre: 'Persona de Prueba', telefono: '34600000002', dni: '00000000T', email: 'prueba@example.com' })
  })

  it('un contacto con actividad en dos días del periodo se lee desde el más antiguo', async () => {
    const conns = await projectConnections('p1')
    const mapping: VigMapping = { sources: [SOURCE as SourceMap], problema: null, checked_at: null, version: MAP_VERSION }
    const c = await runCensus(conns, mapping, new Date('2026-12-02T00:00:00Z'), new Date('2026-12-04T23:00:00Z'), 200, noop)
    expect(c.items.find((i) => i.id === '34600000001')).toMatchObject({ at: '2026-12-04T00:00:00.000Z', desde: '2026-12-03T00:00:00.000Z' })
  })

  it('leer muchas conversaciones seguidas reutiliza la conexión en vez de abrir una por llamada', async () => {
    const conns = await projectConnections('p1')
    const mapping: VigMapping = { sources: [SOURCE as SourceMap], problema: null, checked_at: null, version: MAP_VERSION }
    const item = { fuente: 'conversaciones y llamadas', id: '34600000001', at: '2026-12-03T00:00:00.000Z', raw: {} }
    for (let i = 0; i < 6; i++) expect((await readConversation(conns, mapping, item)).ok).toBe(true)
    expect(fake.stats.methods['initialize'] || 0).toBeLessThanOrEqual(1)
  })
})

describe('pruebas: últimas N conversaciones', () => {
  it('con 90 días de margen, para en cuanto reúne las N y no recorre todos los días', async () => {
    const fake = await startFakePreico()
    state.url = fake.url
    try {
      const conns = await projectConnections('p1')
      const mapping: VigMapping = { sources: [SOURCE as SourceMap], problema: null, checked_at: null, version: MAP_VERSION }
      const c = await runCensus(conns, mapping, new Date('2026-09-05T00:00:00Z'), new Date('2026-12-04T05:30:00Z'), 1, () => {})
      expect(c.items).toHaveLength(1)
      expect(c.items[0].id).toBe('34600000001')
      // Se paró en el primer día con actividad: una sola lista de logs
      expect(fake.stats.calls.filter((x) => x.tool === 'listar_logs').length).toBeLessThanOrEqual(2)
      expect(c.recortado).toBe(true)
    } finally {
      await fake.stop()
    }
  })
})
