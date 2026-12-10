import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({
  query: vi.fn(),
  notify: vi.fn(),
  claimDigest: vi.fn(),
  getPrograma: vi.fn(),
  runVigilancia: vi.fn(),
  runWeekly: vi.fn(),
  latestRunForDay: vi.fn(),
  saveMessage: vi.fn(),
  send: vi.fn(),
  getVigConfig: vi.fn(),
  contradicciones: vi.fn(),
  socios: new Set<string>(),
}))

vi.mock('@/lib/db', () => ({ query: m.query }))
vi.mock('./normas-store', () => ({ contradiccionesPendientes: m.contradicciones }))
vi.mock('@/lib/retencion/qa/store', () => ({ listNormas: vi.fn(async () => []) }))
vi.mock('@/lib/ops-alerts', () => ({ crmPublicBaseUrl: () => 'https://crm.test', telegramChatIds: () => [] }))
vi.mock('@/lib/notifications/notify', () => ({ notify: m.notify }))
vi.mock('@/lib/telegram-agent/store', () => ({ saveMessage: m.saveMessage }))
vi.mock('@/lib/whatsapp-agent/evolution-api', () => ({ sendWhatsAppText: m.send }))
vi.mock('@/lib/whatsapp-agent/config', () => ({
  isAllowedWhatsAppNumber: (p: string) => m.socios.has(p),
  allowedWhatsAppNumbers: () => m.socios,
  isWhatsAppAgentEnabled: () => m.socios.size > 0,
  waChatId: (p: string) => Number(p),
}))
vi.mock('./pdf', () => ({ renderDailyPdf: vi.fn(), renderWeeklyPdf: vi.fn() }))
vi.mock('./weekly', () => ({ experienciaSemana: vi.fn(async () => null), lastWeekStart: () => '2026-11-30', runWeekly: m.runWeekly }))
vi.mock('./runner', () => ({
  closeOrphans: vi.fn(async () => undefined),
  dayBounds: () => ({ hasta: new Date('2026-12-09T00:00:00Z') }),
  runVigilancia: m.runVigilancia,
  todayMadrid: (now = new Date()) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid' }).format(now),
  yesterdayMadrid: (now = new Date()) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid' }).format(new Date(now.getTime() - 86_400_000)),
}))
vi.mock('./store', () => ({
  claimDigest: m.claimDigest,
  getPrograma: m.getPrograma,
  getVigConfig: m.getVigConfig,
  getVigRun: vi.fn(),
  getWeekly: vi.fn(),
  hasWeeklyFor: vi.fn(async () => true),
  lastDigestDay: vi.fn(async () => '2026-12-04'),
  latestRunForDay: m.latestRunForDay,
  listConvReviews: vi.fn(async () => []),
  setRunNodos: vi.fn(async () => undefined),
  listEnabledProjects: vi.fn(async () => [{ proyecto_id: 'p1', name: 'Vicente' }]),
  listVigRuns: vi.fn(async () => []),
  listWeekly: vi.fn(async () => []),
  openTickets: vi.fn(async () => []),
}))

import { DEFAULT_PROGRAMA, normalizaPrograma } from './programa'
import { runDueVigilancia } from './delivery'

/** Madrid en diciembre = UTC+1. */
const madrid = (iso: string) => new Date(`${iso}+01:00`)
const revisado = { status: 'ok', trigger: 'cron', estado: 'verde', razones: [], coverage: { total: 3, revisadas: 3, hasta: '2026-12-10T00:00:00Z' }, metrics: { incumplen: 0, dudosas: 0, normas_comprobadas: 4 } }

beforeEach(() => {
  vi.clearAllMocks()
  m.query.mockResolvedValue({ rows: [] })
  m.claimDigest.mockResolvedValue(true)
  m.latestRunForDay.mockResolvedValue(revisado)
  m.getPrograma.mockResolvedValue(DEFAULT_PROGRAMA)
  m.getVigConfig.mockResolvedValue({ wa_socios: true, wa_numeros: [] })
  m.saveMessage.mockResolvedValue(undefined)
  m.send.mockResolvedValue(undefined)
  m.contradicciones.mockResolvedValue([])
  m.socios.clear()
})

describe('el parte sale cuando toca', () => {
  it('cada día a las 8:30: antes de esa hora no, y a esa hora sí (con lo del día anterior)', async () => {
    await runDueVigilancia(madrid('2026-12-09T08:29:00'))
    expect(m.notify).not.toHaveBeenCalled()
    await runDueVigilancia(madrid('2026-12-09T08:30:00'))
    expect(m.notify).toHaveBeenCalledTimes(1)
    expect(m.claimDigest).toHaveBeenCalledWith('2026-12-08')
  })

  it('con otra hora, sale a esa hora', async () => {
    m.getPrograma.mockResolvedValue(normalizaPrograma({ parte_hora: '10:15' }))
    await runDueVigilancia(madrid('2026-12-09T09:00:00'))
    expect(m.notify).not.toHaveBeenCalled()
    await runDueVigilancia(madrid('2026-12-09T10:15:00'))
    expect(m.notify).toHaveBeenCalledTimes(1)
  })

  it('solo los días marcados: el miércoles no, el jueves sí', async () => {
    m.getPrograma.mockResolvedValue(normalizaPrograma({ parte_modo: 'dias', parte_dias: [1, 4] }))
    await runDueVigilancia(madrid('2026-12-09T09:00:00')) // miércoles
    expect(m.notify).not.toHaveBeenCalled()
    expect(m.claimDigest).not.toHaveBeenCalled()
    await runDueVigilancia(madrid('2026-12-10T09:00:00')) // jueves
    expect(m.notify).toHaveBeenCalledTimes(1)
  })

  it('cada 3 días desde el 1: el 7 sí, el 8 no', async () => {
    m.getPrograma.mockResolvedValue(normalizaPrograma({ parte_modo: 'cada_n', parte_cada: 3, parte_ancla: '2026-12-01' }))
    await runDueVigilancia(madrid('2026-12-08T09:00:00'))
    expect(m.notify).not.toHaveBeenCalled()
    await runDueVigilancia(madrid('2026-12-07T09:00:00'))
    expect(m.notify).toHaveBeenCalledTimes(1)
  })

  it('apagado: no manda nada', async () => {
    m.getPrograma.mockResolvedValue(normalizaPrograma({ parte_activo: false }))
    await runDueVigilancia(madrid('2026-12-09T09:00:00'))
    expect(m.notify).not.toHaveBeenCalled()
    expect(m.claimDigest).not.toHaveBeenCalled()
  })

  it('si el mismo día ya salió, no se repite', async () => {
    m.claimDigest.mockResolvedValue(false)
    await runDueVigilancia(madrid('2026-12-09T09:00:00'))
    expect(m.notify).not.toHaveBeenCalled()
  })

  it('si algo sigue revisando, espera hasta 90 minutos y luego sale con lo que haya', async () => {
    m.latestRunForDay.mockResolvedValue({ ...revisado, status: 'running' })
    await runDueVigilancia(madrid('2026-12-09T09:00:00'))
    expect(m.notify).not.toHaveBeenCalled()
    await runDueVigilancia(madrid('2026-12-09T10:00:00'))
    expect(m.notify).toHaveBeenCalledTimes(1)
  })

  it('el mensaje dice cómo pedir el informe', async () => {
    await runDueVigilancia(madrid('2026-12-09T08:30:00'))
    const text: string = m.notify.mock.calls[0][0].text
    expect(text).toContain('«informe Vicente»')
    expect(text).toContain('Vicente')
  })

  it('si hay normas que se contradicen, los socios lo ven y el cliente no', async () => {
    m.socios.add('34600000001')
    m.getVigConfig.mockResolvedValue({ wa_socios: true, wa_numeros: ['34611111111'] })
    m.contradicciones.mockResolvedValue(['Una pide tratar de usted y la otra tutear.'])
    await runDueVigilancia(madrid('2026-12-09T08:30:00'))
    expect(m.contradicciones).toHaveBeenCalledWith('p1')
    const socios: string = m.notify.mock.calls[0][0].text
    expect(socios).toContain('1 contradicción en las normas por decidir')
    expect(socios).toContain('Una pide tratar de usted y la otra tutear.')
    expect(m.send.mock.calls.map((c) => c[0])).toEqual(['34611111111'])
    expect(m.send.mock.calls[0][1]).not.toContain('contradicción')
  })

  it('un socio que está en los números del cliente también recibe el aviso', async () => {
    m.socios.add('34600000001')
    m.getVigConfig.mockResolvedValue({ wa_socios: false, wa_numeros: ['34600000001'] })
    m.contradicciones.mockResolvedValue(['Dos precios distintos para la consulta.'])
    await runDueVigilancia(madrid('2026-12-09T08:30:00'))
    expect(m.send.mock.calls[0][1]).toContain('Dos precios distintos para la consulta.')
  })

  it('si no se pueden leer las contradicciones, el parte sale igual', async () => {
    m.contradicciones.mockRejectedValue(new Error('sin base de datos'))
    await runDueVigilancia(madrid('2026-12-09T08:30:00'))
    expect(m.notify).toHaveBeenCalledTimes(1)
    expect(m.notify.mock.calls[0][0].text).not.toContain('contradicci')
  })

  it('cada empresa va en su propio mensaje', async () => {
    const { listEnabledProjects } = await import('./store')
    vi.mocked(listEnabledProjects).mockResolvedValueOnce([
      { proyecto_id: 'p1', name: 'Vicente' },
      { proyecto_id: 'p2', name: 'PREICO Jurídicos' },
    ])
    await runDueVigilancia(madrid('2026-12-09T08:30:00'))
    expect(m.notify).toHaveBeenCalledTimes(2)
    const [uno, dos] = m.notify.mock.calls.map((c) => c[0])
    expect(uno.subject).toBe('Vicente')
    expect(dos.subject).toBe('PREICO Jurídicos')
    expect(dos.text).not.toContain('Vicente')
    expect(uno.dedupeKey).not.toBe(dos.dedupeKey)
  })

  it('a un socio que además está en los números del cliente no le llega dos veces', async () => {
    m.socios.add('34600000001')
    m.getVigConfig.mockResolvedValue({ wa_socios: true, wa_numeros: ['34600000001', '34611111111'] })
    await runDueVigilancia(madrid('2026-12-09T08:30:00'))
    expect(m.notify).toHaveBeenCalledTimes(1)
    expect(m.send.mock.calls.map((c) => c[0])).toEqual(['34611111111'])
  })

  it('si el cliente no va a los socios, su número sí lo recibe', async () => {
    m.socios.add('34600000001')
    m.getVigConfig.mockResolvedValue({ wa_socios: false, wa_numeros: ['34600000001'] })
    await runDueVigilancia(madrid('2026-12-09T08:30:00'))
    expect(m.notify).not.toHaveBeenCalled()
    expect(m.send.mock.calls.map((c) => c[0])).toEqual(['34600000001'])
  })

  it('si pasan varios días entre un parte y otro, trae cómo salió cada uno', async () => {
    m.getPrograma.mockResolvedValue(normalizaPrograma({ parte_modo: 'dias', parte_dias: [4] }))
    await runDueVigilancia(madrid('2026-12-10T09:00:00')) // jueves: el último parte fue el 4
    const text: string = m.notify.mock.calls[0][0].text
    expect(text).toContain('Días desde el último parte')
    expect(text).toContain('🟢')
  })
})
