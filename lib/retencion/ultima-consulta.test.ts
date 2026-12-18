import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/** Los tres tipos de MCP que hay hoy: con hora (M7), por día en archivos de registro (Preico) y con el día a secas (Elías y Muñoz). */

const e = vi.hoisted(() => ({
  servidores: [] as { nombre: string; estado: string }[],
  sources: [] as unknown[],
  tools: [] as { name: string; inputSchema?: unknown }[],
  llamar: (() => null) as (tool: string, args: Record<string, unknown>) => unknown,
}))
vi.mock('@/lib/retencion/mcp/store', () => ({ listMcpServers: async () => e.servidores }))
vi.mock('@/lib/retencion/mcp/api', () => ({ connectionForRow: () => ({ url: 'https://x', transport: 'http', headers: {} }) }))
vi.mock('@/lib/retencion/vigilancia/store', () => ({ getVigConfig: async () => ({ mapping: { sources: e.sources } }) }))
vi.mock('@/lib/retencion/qa/llm', () => ({ qaChat: vi.fn() }))
vi.mock('@/lib/retencion/mcp/client', () => ({
  inspectMcp: async () => ({ tools: e.tools }),
  callMcpTool: async (_c: unknown, tool: string, args: Record<string, unknown>) => {
    const datos = e.llamar(tool, args)
    return datos ? { ok: true, esError: false, resultado: JSON.stringify({ datos }) } : { ok: true, esError: true, resultado: 'fallo' }
  },
}))

import { herramientasDeCharla, ultimaConsulta } from './ultima-consulta'

const fuente = (p: object) => ({
  fuente: 'llamadas', servidor: 'A', list_tool: 'listar_llamadas', list_args: {}, items_path: null, id_field: 'id', date_field: null,
  date_filter: false, page_mode: 'none', page_size: 50, detail_tool: null, detail_id_arg: null, ...p,
})
let n = 0
// Cada vez un proyecto distinto: la respuesta se guarda 5 minutos
const preguntar = () => ultimaConsulta(`p${n++}`)

describe('última consulta, preguntada al MCP', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-18T19:00:00Z') })
    Object.assign(e, { servidores: [{ nombre: 'A', estado: 'conectado' }], sources: [], tools: [], llamar: () => null })
  })
  afterEach(() => vi.useRealTimers())

  it('sin mapa de Vigilancia, encuentra la lista de llamadas y coge la más reciente', async () => {
    e.tools = [{ name: 'listar_errores' }, { name: 'ver_llamada', inputSchema: { required: ['call_id'] } }, { name: 'listar_llamadas' }]
    e.llamar = (t) => t === 'listar_llamadas' && { llamadas: [{ callId: 'a', createdAt: '2026-12-18T18:40:04.242Z' }, { callId: 'b', createdAt: '2026-12-17T10:00:00Z' }] }
    expect(await preguntar()).toEqual({ at: '2026-12-18T18:40:04.242Z', solo_dia: false, motivo: null })
  })

  it('con el mapa por fechas, usa esa herramienta', async () => {
    e.sources = [fuente({ id_field: 'callId', date_field: 'createdAt', date_filter: true, list_args: { desde: '{desde_fecha}' } })]
    e.llamar = (_t, a) => ({ llamadas: String(a.desde) <= '2026-12-14' ? [{ callId: 'a', createdAt: '2026-12-14T09:10:00Z' }] : [] })
    expect(await preguntar()).toMatchObject({ at: '2026-12-14T09:10:00.000Z', solo_dia: false })
  })

  it('un registro por día da el día, sin inventar la hora', async () => {
    e.sources = [fuente({ list_tool: 'listar_logs', list_args: { fecha: '{fecha_dma}' }, id_field: 'nombre', id_pattern: '^([0-9]{8,15})_', date_filter: true, por_dia: true })]
    e.llamar = (_t, a) => ({ archivos: a.fecha === '17-12-2026' ? [{ nombre: '34600000001_17-12-2026.log' }] : [{ nombre: `${a.fecha}.log` }] })
    expect(await preguntar()).toEqual({ at: '2026-12-17T00:00:00.000Z', solo_dia: true, motivo: null })
  })

  it('las 00:00 en punto son un día sin hora', async () => {
    e.sources = [fuente({ date_field: 'fecha' })]
    e.llamar = () => ({ llamadas: [{ id: 2, fecha: '2026-12-18T00:00:00.000Z' }] })
    expect(await preguntar()).toMatchObject({ at: '2026-12-18T00:00:00.000Z', solo_dia: true })
  })

  it('si no se sabe, dice por qué', async () => {
    e.servidores = []
    expect((await preguntar())?.motivo).toBe('sin MCP')
    e.servidores = [{ nombre: 'A', estado: 'pendiente' }]
    expect((await preguntar())?.motivo).toBe('falta iniciar sesión en el MCP')
    e.servidores = [{ nombre: 'A', estado: 'conectado' }]
    e.tools = [{ name: 'listar_conversaciones' }]
    e.llamar = () => ({ conversaciones: [{ session_id: 'x', mensajes: 2 }] })
    expect((await preguntar())?.motivo).toBe('el MCP no da la fecha')
  })

  it('solo prueba herramientas que listan charlas y no piden argumentos', () => {
    const t = (name: string, required: string[] = []) => ({ name, inputSchema: { required } }) as never
    expect(herramientasDeCharla([t('listar_llamadas'), t('listar_leads'), t('ver_llamada', ['id']), t('listar_mensajes', ['telefono']), t('list_calls')])).toEqual(['listar_llamadas', 'list_calls'])
  })
})
