import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  getVigRun: vi.fn(),
  getVigConfig: vi.fn(),
  setRunNodos: vi.fn(),
  send: vi.fn(),
  saveMessage: vi.fn(),
  socios: new Set<string>(['34600000001']),
}))

vi.mock('@/lib/db', () => ({ query: async () => ({ rows: [{ name: 'Vicente' }] }) }))
vi.mock('@/lib/retencion/qa/store', () => ({ listNormas: vi.fn(async () => []) }))
vi.mock('@/lib/ops-alerts', () => ({ crmPublicBaseUrl: () => 'https://crm.test', telegramChatIds: () => [] }))
vi.mock('@/lib/telegram-agent/store', () => ({ saveMessage: m.saveMessage }))
vi.mock('@/lib/whatsapp-agent/evolution-api', () => ({ sendWhatsAppText: m.send }))
vi.mock('@/lib/whatsapp-agent/config', () => ({
  isAllowedWhatsAppNumber: (p: string) => m.socios.has(p),
  allowedWhatsAppNumbers: () => m.socios,
  isWhatsAppAgentEnabled: () => true,
  waChatId: (p: string) => Number(p),
}))
vi.mock('./pdf', () => ({ renderDailyPdf: vi.fn(), renderWeeklyPdf: vi.fn() }))
vi.mock('./experiencia', () => ({ parteExperiencia: () => [] }))
vi.mock('./weekly', () => ({ experienciaSemana: vi.fn(async () => null), lastWeekStart: () => '2026-11-30', runWeekly: vi.fn() }))
vi.mock('./runner', () => ({ closeOrphans: vi.fn(), dayBounds: vi.fn(), runVigilancia: vi.fn(), todayMadrid: () => '2026-12-09', yesterdayMadrid: () => '2026-12-08' }))
vi.mock('./store', () => ({
  claimDigest: vi.fn(),
  getPrograma: vi.fn(),
  getVigConfig: m.getVigConfig,
  getVigRun: m.getVigRun,
  getWeekly: vi.fn(),
  hasWeeklyFor: vi.fn(),
  lastDigestDay: vi.fn(),
  latestRunForDay: vi.fn(),
  listConvReviews: vi.fn(async () => []),
  listEnabledProjects: vi.fn(async () => []),
  listVigRuns: vi.fn(async () => []),
  listWeekly: vi.fn(async () => []),
  openTickets: vi.fn(async () => []),
  setRunNodos: m.setRunNodos,
}))

import { enviarResultadoDeEjecucion } from './delivery'

const run = (p: Record<string, unknown> = {}) => ({
  id: 'r1',
  proyecto_id: 'p1',
  day: '2026-12-08',
  trigger: 'manual',
  status: 'ok',
  estado: 'verde',
  razones: [],
  coverage: { total: 5, revisadas: 5, hasta: '2026-12-09T00:00:00Z', verificable: true },
  metrics: { incumplen: 0, dudosas: 0, normas_comprobadas: 3 },
  ...p,
})
const cfg = (p: Record<string, unknown> = {}) => ({ wa_socios: true, wa_numeros: [], wa_manual: true, ...p })

beforeEach(() => {
  vi.clearAllMocks()
  m.getVigRun.mockResolvedValue(run())
  m.getVigConfig.mockResolvedValue(cfg())
  m.send.mockResolvedValue(undefined)
  m.setRunNodos.mockResolvedValue(undefined)
  m.saveMessage.mockResolvedValue(undefined)
})

describe('el último nodo (WhatsApp) también se ejecuta al terminar una revisión a mano o una prueba', () => {
  it('una revisión a mano se manda a los socios, marcada como tal, y queda apuntada', async () => {
    await enviarResultadoDeEjecucion('r1')
    expect(m.send).toHaveBeenCalledTimes(1)
    const [tel, texto] = m.send.mock.calls[0]
    expect(tel).toBe('34600000001')
    expect(texto).toContain('(revisión a mano)')
    expect(m.setRunNodos.mock.calls[0][1].whatsapp).toMatchObject({ origen: 'manual', destinos: ['Socios'] })
  })

  it('una prueba lo dice y va también a los otros números', async () => {
    m.getVigRun.mockResolvedValue(run({ trigger: 'prueba' }))
    m.getVigConfig.mockResolvedValue(cfg({ wa_numeros: ['34611111111'] }))
    await enviarResultadoDeEjecucion('r1')
    expect(m.send.mock.calls.map((c) => c[0]).sort()).toEqual(['34600000001', '34611111111'])
    expect(m.send.mock.calls[0][1]).toContain('prueba con 5 conversaciones')
  })

  it('la de cada mañana no se manda aquí (la manda el parte)', async () => {
    m.getVigRun.mockResolvedValue(run({ trigger: 'cron' }))
    await enviarResultadoDeEjecucion('r1')
    expect(m.send).not.toHaveBeenCalled()
  })

  it('una ejecución que no terminó bien no manda nada', async () => {
    m.getVigRun.mockResolvedValue(run({ status: 'stopped' }))
    await enviarResultadoDeEjecucion('r1')
    expect(m.send).not.toHaveBeenCalled()
  })

  it('con el interruptor apagado solo lo apunta, y dice por qué', async () => {
    m.getVigConfig.mockResolvedValue(cfg({ wa_manual: false }))
    await enviarResultadoDeEjecucion('r1')
    expect(m.send).not.toHaveBeenCalled()
    expect(m.setRunNodos.mock.calls[0][1].whatsapp.omitido).toContain('Desactivado')
  })

  it('sin destinatarios lo dice en vez de callar', async () => {
    m.getVigConfig.mockResolvedValue(cfg({ wa_socios: false }))
    await enviarResultadoDeEjecucion('r1')
    expect(m.send).not.toHaveBeenCalled()
    expect(m.setRunNodos.mock.calls[0][1].whatsapp.omitido).toContain('Sin destinatarios')
  })

  it('si un número falla, los demás reciben y el fallo queda apuntado', async () => {
    m.getVigConfig.mockResolvedValue(cfg({ wa_numeros: ['34611111111'] }))
    m.send.mockImplementation(async (tel: string) => {
      if (tel === '34611111111') throw new Error('not exists')
    })
    await enviarResultadoDeEjecucion('r1')
    expect(m.setRunNodos.mock.calls[0][1].whatsapp.fallos).toEqual([{ numero: '34611111111', error: 'not exists' }])
  })

  it('si algo va mal, el mensaje trae «Qué hacer»', async () => {
    m.getVigRun.mockResolvedValue(run({ estado: 'naranja', metrics: { incumplen: 0, dudosas: 2, normas_comprobadas: 3 } }))
    await enviarResultadoDeEjecucion('r1')
    expect(m.send.mock.calls[0][1]).toContain('Qué hacer:')
    expect(m.send.mock.calls[0][1]).toContain('2 dudosas')
  })
})
