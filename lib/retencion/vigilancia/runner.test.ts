import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { FECHAS, startFakePreico } from './test-preico-server'

/**
 * Una revisión entera (recuento → lectura una a una → semáforo) contra un MCP que imita al de PREICO.
 * Solo se marca «parada» si alguien pulsa Parar, y queda escrito quién fue.
 */

const state = vi.hoisted(() => ({
  url: '',
  nodos: [] as Record<string, unknown>[],
  enviados: [] as string[],
  finished: [] as { id: string; status: string; error: string | null; coverage: { total: number; revisadas: number } | null }[],
  stoppedInDb: [] as string[],
  orphans: 0,
  runs: 0,
  onReview: null as null | (() => Promise<void>),
}))

vi.mock('@/lib/db', () => ({ query: async (sql: string) => ({ rows: /FROM proyectos/.test(sql) ? [{ name: 'Ejemplo' }] : [{ abiertas: 0, nuevas: 0 }] }) }))
vi.mock('@/lib/retencion/mcp/api', () => ({ connectionForRow: (row: { url: string }) => ({ url: row.url, transport: 'http', headers: {} }) }))
vi.mock('@/lib/retencion/mcp/store', () => ({ listMcpServers: async () => [{ nombre: 'PREICO', estado: 'conectado', url: state.url }] }))
vi.mock('@/lib/retencion/qa/store', () => ({ getBrainRow: async () => ({ brain: null }), listNormas: async () => [] }))
vi.mock('./normas-store', () => ({ listRefs: async () => [] }))
vi.mock('./seguimiento-store', () => ({
  historialVolumen: async () => [],
  promesasVencidas: async () => [],
  guardarPromesas: async () => undefined,
  convsRecientes: async () => [],
}))
vi.mock('@/lib/retencion/qa/llm', () => ({
  qaModel: () => 'anthropic/prueba',
  qaChat: async () => {
    await state.onReview?.()
    return { text: '{"veredicto":"bien","motivo":"Correcto","nota":4,"normas":[]}', usage: { tokens_in: 1, tokens_out: 1, cost_usd: 0.001 } }
  },
}))
vi.mock('./delivery', () => ({ enviarResultadoDeEjecucion: async (id: string) => void state.enviados.push(id) }))
vi.mock('./store', () => ({
  startVigRun: async () => `r${++state.runs}`,
  finishVigRun: async (id: string, r: Record<string, unknown>) => void state.finished.push({ id, ...(r as Omit<(typeof state.finished)[number], 'id'>) }),
  getVigConfig: async () => ({ enabled: true, max_conversaciones: 200, model: null, verificar: false, mapping: MAPPING }),
  saveVigConfig: async () => undefined,
  saveConvReview: async () => undefined,
  setRunNodos: async (id: string, n: Record<string, unknown>) => void state.nodos.push({ id, ...n }),
  vigHeartbeat: async () => undefined,
  vigAlive: async () => undefined,
  lastCoveredUntil: async () => null,
  openTickets: async () => [],
  markVigRunsStopped: async (_id: string, motivo: string) => void state.stoppedInDb.push(motivo),
  closeOrphanVigRuns: async () => void state.orphans++,
}))

import { MCP_PACE } from '@/lib/retencion/mcp/client'
import { closeOrphans, REINTENTOS, runVigilancia, stopVigilancia } from './runner'
import { MAP_VERSION } from './types'

const MAPPING = {
  version: MAP_VERSION,
  problema: null,
  checked_at: null,
  sources: [
    {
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
    },
  ],
}

const wait = (n: number) => vi.waitFor(() => expect(state.finished).toHaveLength(n), { timeout: 20_000, interval: 20 })

describe('una revisión entera', () => {
  let fake: Awaited<ReturnType<typeof startFakePreico>>

  beforeAll(async () => {
    fake = await startFakePreico()
    state.url = fake.url
    MCP_PACE.retryDelays = [5, 5, 5]
    MCP_PACE.baseGap = 0
    MCP_PACE.limitedGap = 1
    MCP_PACE.maxGap = 5
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-04T09:00:00Z'), shouldAdvanceTime: true })
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  })
  afterAll(async () => {
    vi.useRealTimers()
    await fake.stop()
  })
  beforeEach(() => {
    state.finished = []
    state.nodos = []
    state.enviados = []
    state.onReview = null
  })

  it('termina sola, con todos leídos', async () => {
    await runVigilancia('p1', '2026-12-04', 'manual')
    await wait(1)
    const r = state.finished[0]
    expect(r.error).toBeNull()
    expect(r.status).toBe('ok')
    expect(r.coverage!.total).toBeGreaterThan(0)
    expect(r.coverage!.revisadas).toBe(r.coverage!.total)
    // El recuento y la revisión dejan lo que sacaron para el Historial, y el último nodo (WhatsApp) también se ejecuta
    const n = state.nodos[0] as { recuento?: { fuentes: { fuente: string; encontradas: number }[] }; revision?: { modelo: string } }
    expect(n.recuento?.fuentes.length).toBeGreaterThan(0)
    expect(n.recuento!.fuentes.reduce((a, x) => a + x.encontradas, 0)).toBe(r.coverage!.total)
    expect(n.revision?.modelo).toBeTruthy()
    expect(state.enviados).toHaveLength(1)
  }, 30_000)

  it('un teléfono sin conversación no cuenta, y lo que falla se reintenta hasta leerlo', async () => {
    REINTENTOS.pausas = [5, 5]
    FECHAS['04-12-2026'].push('34600000099')
    let fallos = 1
    state.onReview = async () => {
      if (fallos-- > 0) throw new Error('OpenRouter 503: OpenRouter no respondió tras 3 intentos')
    }
    await runVigilancia('p1', '2026-12-04', 'manual')
    await wait(1)
    FECHAS['04-12-2026'].pop()
    const c = state.finished[0].coverage as unknown as { total: number; revisadas: number; sin_leer: number; sin_conversacion: number }
    expect(c).toMatchObject({ total: 3, revisadas: 3, sin_leer: 0, sin_conversacion: 1 })
  }, 30_000)

  it('si alguien pulsa Parar queda escrito quién, y la siguiente vuelve a terminar', async () => {
    let parar = true
    state.onReview = async () => {
      if (parar) await stopVigilancia('p1', 'Ana')
      parar = false
      // La lectura tarda: da tiempo a que la parada corte
      await new Promise((r) => setTimeout(r, 900))
    }
    await runVigilancia('p1', '2026-12-04', 'manual')
    await wait(1)
    expect(state.finished[0].status).toBe('stopped')
    expect(state.finished[0].error).toMatch(/^Parada con el botón «Parar» por Ana el /)

    await runVigilancia('p1', '2026-12-04', 'manual')
    await wait(2)
    expect(state.finished[1].status).toBe('ok')
  }, 30_000)

  it('una que ya no corre en el servidor se cierra; una en marcha, no', async () => {
    await closeOrphans('p1')
    expect(state.orphans).toBe(1)
    state.onReview = async () => {
      await closeOrphans('p1')
    }
    await runVigilancia('p1', '2026-12-04', 'manual')
    await wait(1)
    expect(state.orphans).toBe(1)
  }, 30_000)
})
