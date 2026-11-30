import { beforeEach, describe, expect, it, vi } from 'vitest'

type MailArg = { to: string; subject: string; text?: string; html?: string }

const m = vi.hoisted(() => ({
  sendMail: vi.fn<(input: MailArg) => Promise<unknown>>(async () => ({})),
  isSmtpConfigured: vi.fn(() => true),
  isWhatsAppAgentEnabled: vi.fn(() => true),
}))

vi.mock('@/lib/mail/smtp', () => ({
  sendMail: m.sendMail,
  isSmtpConfigured: m.isSmtpConfigured,
}))
vi.mock('@/lib/whatsapp-agent/config', () => ({
  isWhatsAppAgentEnabled: m.isWhatsAppAgentEnabled,
}))

import {
  __resetLeadFallbackForTests,
  DEFAULT_FALLBACK_EMAIL,
  sendAiDownAlert,
  sendChannelDownAlert,
  sendUrgentLeadAlert,
  tickWhatsAppHealth,
} from './lead-fallback'

const sendLeadFormAlert = (lines: string[], quien: string) =>
  sendUrgentLeadAlert({ origen: 'Web', quien, lines })

describe('canal de respaldo por correo', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    __resetLeadFallbackForTests()
    delete process.env.LEAD_FALLBACK_EMAIL
    m.isSmtpConfigured.mockReturnValue(true)
    m.isWhatsAppAgentEnabled.mockReturnValue(true)
  })

  it('un lead de formulario sale urgente a la dirección de respaldo', async () => {
    const ok = await sendLeadFormAlert(['Nuevo formulario web: Ana'], 'NUEVO LEAD WEB: Ana')
    expect(ok).toBe(true)
    expect(m.sendMail).toHaveBeenCalledTimes(1)
    const arg = m.sendMail.mock.calls[0][0]
    expect(arg.to).toBe(DEFAULT_FALLBACK_EMAIL)
    expect(arg.subject.startsWith('[URGENTE] ')).toBe(true)
  })

  it('usa LEAD_FALLBACK_EMAIL si está definida', async () => {
    process.env.LEAD_FALLBACK_EMAIL = 'otro@ejemplo.com'
    await sendLeadFormAlert(['x'], 'x')
    expect(m.sendMail.mock.calls[0][0].to).toBe('otro@ejemplo.com')
  })

  it('no repite la plantilla de WhatsApp caído dentro del intervalo', async () => {
    await sendChannelDownAlert('motivo A')
    await sendChannelDownAlert('motivo B')
    expect(m.sendMail).toHaveBeenCalledTimes(1)
  })

  it('la plantilla de la IA tiene su propio límite de repetición', async () => {
    await sendAiDownAlert('sin saldo')
    await sendAiDownAlert('sin saldo')
    await sendChannelDownAlert('x')
    expect(m.sendMail).toHaveBeenCalledTimes(2)
  })

  it('si el correo falla, no lanza error', async () => {
    m.sendMail.mockRejectedValueOnce(new Error('SMTP caído'))
    await expect(sendLeadFormAlert(['x'], 'x')).resolves.toBe(false)
  })

  it('sin SMTP configurado no intenta enviar', async () => {
    m.isSmtpConfigured.mockReturnValue(false)
    await expect(sendLeadFormAlert(['x'], 'x')).resolves.toBe(false)
    expect(m.sendMail).not.toHaveBeenCalled()
  })

  it('la comprobación avisa si la instancia no está abierta y no pregunta de nuevo antes de 5 min', async () => {
    const getState = vi.fn(async () => 'close')
    await tickWhatsAppHealth(getState, 1_000_000)
    await tickWhatsAppHealth(getState, 1_000_000 + 60_000)
    expect(getState).toHaveBeenCalledTimes(1)
    expect(m.sendMail).toHaveBeenCalledTimes(1)
  })

  it('si Evolution no responde, avisa con la plantilla de WhatsApp caído', async () => {
    const getState = vi.fn(async () => {
      throw new Error('Evolution 401: Unauthorized')
    })
    await tickWhatsAppHealth(getState, 2_000_000)
    expect(m.sendMail).toHaveBeenCalledTimes(1)
    expect(m.sendMail.mock.calls[0][0].text).toContain('Evolution no responde')
  })

  it('con la instancia abierta no envía nada', async () => {
    const getState = vi.fn(async () => 'open')
    await tickWhatsAppHealth(getState, 3_000_000)
    expect(m.sendMail).not.toHaveBeenCalled()
  })
})
