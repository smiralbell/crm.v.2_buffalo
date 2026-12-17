import { describe, expect, it, vi } from 'vitest'
import {
  estadoTrasRespuestaPositiva,
  formatPositiveReplyMail,
  handleWarmblyWebhook,
  signWarmblyPayload,
  verifyWarmblySignature,
  type SavedReply,
  type WarmblyPositiveReply,
  type WarmblyWebhookDeps,
  type WebhookCallLog,
} from '@/lib/marketing/warmbly-webhook'
import { webhookStatus } from '@/lib/help/status'

const SECRET = 'whsec_prueba_1234567890'
const NOW = Date.UTC(2026, 11, 17, 10, 0, 0)
const T = Math.floor(NOW / 1000)

const event = (data: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) =>
  JSON.stringify({
    id: 'evt_1',
    event: 'campaign.reply_received',
    version: '1',
    created_at: '2026-12-17T09:59:00Z',
    data: {
      contact_email: '  Laura@Empresa.ES ',
      contact_id: 'ct_9',
      campaign_id: 'cmp_1',
      intent: 'positive',
      confidence: 0.92,
      subject: 'Re: ¿hablamos?',
      snippet: 'Sí, me interesa. Llamadme el jueves.',
      thread_id: 'th_1',
      ...data,
    },
    content: '…',
    ...extra,
  })

function setup(opts: { seen?: boolean; saveFails?: boolean; secret?: string } = {}) {
  const logs: WebhookCallLog[] = []
  const saved: SavedReply = { contactId: 7, leadId: 42, leadCreated: true, estadoAntes: null, estadoDespues: 'caliente' }
  const deps: WarmblyWebhookDeps = {
    secret: opts.secret ?? SECRET,
    now: () => NOW,
    alreadyProcessed: vi.fn(async () => Boolean(opts.seen)),
    logCall: vi.fn(async (row: WebhookCallLog) => {
      logs.push({ ...row })
    }),
    saveReply: vi.fn(async () => {
      if (opts.saveFails) throw new Error('la base de datos no responde')
      return saved
    }),
    notifyTeam: vi.fn(async () => undefined),
  }
  return { deps, logs }
}

const headers = (raw: string, sig = signWarmblyPayload(raw, SECRET, T), id = 'evt_1') => ({
  'x-warmbly-event': 'campaign.reply_received',
  'x-warmbly-event-id': id,
  'x-warmbly-signature': sig,
  'user-agent': 'Warmbly-Webhooks/1.0',
})

describe('firma de Warmbly', () => {
  it('acepta la firma buena y rechaza la mala, la mal formada y la caducada', () => {
    const raw = event()
    const sig = signWarmblyPayload(raw, SECRET, T)
    expect(verifyWarmblySignature(sig, raw, SECRET, T)).toBe('ok')
    expect(verifyWarmblySignature(sig, raw, SECRET, T + 299)).toBe('ok')
    expect(verifyWarmblySignature(sig, raw, 'otro-secreto', T)).toBe('mismatch')
    expect(verifyWarmblySignature(sig, raw + ' ', SECRET, T)).toBe('mismatch')
    expect(verifyWarmblySignature(sig, raw, SECRET, T + 301)).toBe('expired')
    expect(verifyWarmblySignature(sig, raw, SECRET, T - 301)).toBe('expired')
    expect(verifyWarmblySignature('v1=abc', raw, SECRET, T)).toBe('malformed')
    expect(verifyWarmblySignature(undefined, raw, SECRET, T)).toBe('missing')
  })
  it('acepta varias v1 (rotación de secreto) si una coincide', () => {
    const raw = event()
    const good = signWarmblyPayload(raw, SECRET, T).split('v1=')[1]
    expect(verifyWarmblySignature(`t=${T},v1=${'0'.repeat(64)},v1=${good}`, raw, SECRET, T)).toBe('ok')
  })
})

describe('webhook de respuestas positivas', () => {
  it('firma válida y positiva: guarda el lead, avisa y responde 200', async () => {
    const { deps, logs } = setup()
    const raw = event()
    const out = await handleWarmblyWebhook({ headers: headers(raw), rawBody: raw, ip: '1.2.3.4' }, deps)
    expect(out.status).toBe(200)
    expect(out.body).toMatchObject({ ok: true, resultado: 'ok', lead_id: 42, lead_created: true })
    const reply = vi.mocked(deps.saveReply).mock.calls[0][0]
    expect(reply.contact_email).toBe('laura@empresa.es')
    expect(reply).toMatchObject({ campaign_id: 'cmp_1', thread_id: 'th_1', confidence: 0.92, event_id: 'evt_1', subject: 'Re: ¿hablamos?' })
    expect(reply.received_at.toISOString()).toBe('2026-12-17T09:59:00.000Z')
    expect(deps.notifyTeam).toHaveBeenCalledTimes(1)
    expect(logs).toHaveLength(1)
    expect(logs[0]).toMatchObject({ resultado: 'ok', http_status: 200, event_id: 'evt_1', lead_id: 42, contact_email: 'laura@empresa.es', ip: '1.2.3.4' })
  })

  it('firma mala: 401, no guarda nada y queda en el registro', async () => {
    const { deps, logs } = setup()
    const raw = event()
    const out = await handleWarmblyWebhook({ headers: headers(raw, signWarmblyPayload(raw, 'otro', T)), rawBody: raw }, deps)
    expect(out.status).toBe(401)
    expect(deps.saveReply).not.toHaveBeenCalled()
    expect(deps.notifyTeam).not.toHaveBeenCalled()
    expect(logs[0]).toMatchObject({ resultado: 'firma_mala', http_status: 401 })
  })

  it('firma caducada (más de 5 minutos): 401', async () => {
    const { deps, logs } = setup()
    const raw = event()
    const out = await handleWarmblyWebhook({ headers: headers(raw, signWarmblyPayload(raw, SECRET, T - 6 * 60)), rawBody: raw }, deps)
    expect(out.status).toBe(401)
    expect(logs[0].detalle).toMatch(/5 minutos/)
    expect(deps.saveReply).not.toHaveBeenCalled()
  })

  it('sin secreto en el servidor: 503 y no acepta nada', async () => {
    const { deps, logs } = setup({ secret: '' })
    const raw = event()
    const out = await handleWarmblyWebhook({ headers: headers(raw), rawBody: raw }, deps)
    expect(out.status).toBe(503)
    expect(logs[0]).toMatchObject({ resultado: 'error' })
    expect(deps.saveReply).not.toHaveBeenCalled()
  })

  it('evento repetido: 200 sin volver a guardar ni avisar', async () => {
    const { deps, logs } = setup({ seen: true })
    const raw = event()
    const out = await handleWarmblyWebhook({ headers: headers(raw), rawBody: raw }, deps)
    expect(out.status).toBe(200)
    expect(out.body).toMatchObject({ resultado: 'duplicado' })
    expect(deps.alreadyProcessed).toHaveBeenCalledWith('evt_1')
    expect(deps.saveReply).not.toHaveBeenCalled()
    expect(deps.notifyTeam).not.toHaveBeenCalled()
    expect(logs[0].resultado).toBe('duplicado')
  })

  it('intención no positiva u otro evento: 200 sin hacer nada', async () => {
    for (const raw of [event({ intent: 'negative' }), event({ intent: 'out_of_office' }), event({ intent: null })]) {
      const { deps, logs } = setup()
      const out = await handleWarmblyWebhook({ headers: headers(raw), rawBody: raw }, deps)
      expect(out.status).toBe(200)
      expect(out.body).toMatchObject({ resultado: 'ignorado' })
      expect(deps.saveReply).not.toHaveBeenCalled()
      expect(logs[0].resultado).toBe('ignorado')
    }
    const raw = event({}, { event: 'campaign.email_sent' })
    const { deps } = setup()
    const h = { ...headers(raw), 'x-warmbly-event': 'campaign.email_sent' }
    expect((await handleWarmblyWebhook({ headers: h, rawBody: raw }, deps)).body).toMatchObject({ resultado: 'ignorado' })
  })

  it('positiva sin email válido: 400 y no guarda', async () => {
    const { deps, logs } = setup()
    const raw = event({ contact_email: 'no-es-un-email' })
    const out = await handleWarmblyWebhook({ headers: headers(raw), rawBody: raw }, deps)
    expect(out.status).toBe(400)
    expect(deps.saveReply).not.toHaveBeenCalled()
    expect(logs[0].resultado).toBe('error')
  })

  it('si falla guardar el lead: 500 para que Warmbly reintente, y sin aviso', async () => {
    const { deps, logs } = setup({ saveFails: true })
    const raw = event()
    const out = await handleWarmblyWebhook({ headers: headers(raw), rawBody: raw }, deps)
    expect(out.status).toBe(500)
    expect(deps.notifyTeam).not.toHaveBeenCalled()
    expect(logs[0]).toMatchObject({ resultado: 'error', http_status: 500 })
  })

  it('un aviso que falla no cambia la respuesta', async () => {
    const { deps } = setup()
    deps.notifyTeam = vi.fn(() => Promise.reject(new Error('SMTP caído')))
    const raw = event()
    const out = await handleWarmblyWebhook({ headers: headers(raw), rawBody: raw }, deps)
    expect(out.status).toBe(200)
  })

  it('usa el id del cuerpo si falta la cabecera X-Warmbly-Event-Id', async () => {
    const { deps } = setup({ seen: true })
    const raw = event()
    const h: Record<string, string> = { ...headers(raw) }
    delete h['x-warmbly-event-id']
    const out = await handleWarmblyWebhook({ headers: h, rawBody: raw }, deps)
    expect(out.body).toMatchObject({ resultado: 'duplicado' })
  })
})

describe('estado del lead tras una respuesta positiva', () => {
  it('sube a caliente desde frío, nuevo, perdido o sin estado', () => {
    for (const e of [null, '', 'frio', 'nuevo', 'perdido']) expect(estadoTrasRespuestaPositiva(e)).toBe('caliente')
  })
  it('nunca baja a un lead más avanzado', () => {
    for (const e of ['caliente', 'reunion', 'propuesta', 'negociando', 'cerrado', 'activo', 'en_proceso']) expect(estadoTrasRespuestaPositiva(e)).toBe(e)
  })
})

describe('correo al equipo', () => {
  const reply: WarmblyPositiveReply = {
    contact_email: 'laura@empresa.es',
    contact_id: null,
    campaign_id: 'cmp_1',
    intent: 'positive',
    confidence: 0.92,
    subject: 'Re: ¿hablamos?\r\nBcc: x@y.z',
    snippet: '<script>alert(1)</script> Sí, me interesa',
    thread_id: null,
    contact_name: null,
    first_name: null,
    last_name: null,
    company: null,
    event_id: 'evt_1',
    received_at: new Date(NOW),
  }
  it('lleva el asunto pedido en una sola línea, el fragmento escapado y el enlace a la ficha', () => {
    const m = formatPositiveReplyMail(reply, { contactId: 1, leadId: 42, leadCreated: false, estadoAntes: 'frio', estadoDespues: 'caliente' }, 'https://crm.buffaloia.com/leads/42')
    expect(m.subject).toBe('🔥 Respuesta positiva: laura@empresa.es – Re: ¿hablamos? Bcc: x@y.z')
    expect(m.subject).not.toMatch(/[\r\n]/)
    expect(m.html).not.toContain('<script>')
    expect(m.html).toContain('https://crm.buffaloia.com/leads/42')
    expect(m.text).toContain('Sí, me interesa')
    expect(m.text).toContain('frio → caliente')
    expect(m.text).toContain('92 %')
  })
})

describe('estado en la Ayuda', () => {
  it('gris sin secreto, verde con secreto y ámbar si la última llamada falló', () => {
    expect(webhookStatus(false, null, 'Falta WARMBLY_SIGNING_SECRET')).toEqual({ estado: 'off', detalle: 'Falta WARMBLY_SIGNING_SECRET' })
    expect(webhookStatus(true, null).estado).toBe('ok')
    expect(webhookStatus(true, { received_at: '2026-12-17T10:00:00Z', resultado: 'ok' }).estado).toBe('ok')
    expect(webhookStatus(true, { received_at: '2026-12-17T10:00:00Z', resultado: 'firma_mala' }).estado).toBe('aviso')
  })
})
