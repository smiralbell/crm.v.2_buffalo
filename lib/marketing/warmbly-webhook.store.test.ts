import { beforeEach, describe, expect, it, vi } from 'vitest'

// Base de datos en memoria: solo lo que usa saveWarmblyPositiveReply
type Contact = { id: number; nombre: string | null; email: string | null; empresa: string | null }
type Lead = { id: number; contact_id: number; estado: string | null; origen_principal: string | null; ultima_interaccion: Date | null }
const db = { contacts: [] as Contact[], leads: [] as Lead[] }

vi.mock('@/lib/prisma', () => ({
  prisma: {
    contact: {
      findFirst: vi.fn(async ({ where }: { where: { email: { equals: string } } }) =>
        db.contacts.find((c) => (c.email || '').toLowerCase() === where.email.equals.toLowerCase()) ?? null
      ),
      create: vi.fn(async ({ data }: { data: Partial<Omit<Contact, 'id'>> }) => {
        const c: Contact = { id: db.contacts.length + 1, nombre: data.nombre ?? null, email: data.email ?? null, empresa: data.empresa ?? null }
        db.contacts.push(c)
        return c
      }),
      update: vi.fn(async ({ where, data }: { where: { id: number }; data: Partial<Contact> }) => {
        const c = db.contacts.find((x) => x.id === where.id)!
        Object.assign(c, data)
        return c
      }),
    },
    lead: {
      findUnique: vi.fn(async ({ where }: { where: { contact_id: number } }) => db.leads.find((l) => l.contact_id === where.contact_id) ?? null),
      create: vi.fn(async ({ data }: { data: Omit<Lead, 'id'> }) => {
        const l = { id: 100 + db.leads.length, ...data }
        db.leads.push(l)
        return l
      }),
      update: vi.fn(async ({ where, data }: { where: { id: number }; data: Partial<Lead> }) => {
        const l = db.leads.find((x) => x.id === where.id)!
        Object.assign(l, data)
        return l
      }),
    },
  },
}))
vi.mock('@/lib/crm/activities', () => ({ logEmailActivity: vi.fn(async () => true) }))
vi.mock('@/lib/db', () => ({ getPool: vi.fn() }))
vi.mock('@/lib/alerts/lead-fallback', () => ({ sendFallbackMail: vi.fn(async () => true) }))
vi.mock('@/lib/notifications/notify', () => ({ notify: vi.fn(async () => undefined) }))
vi.mock('@/lib/ops-alerts', () => ({ opsLink: (p: string) => `https://crm.buffaloia.com${p}` }))

import { logEmailActivity } from '@/lib/crm/activities'
import { sendFallbackMail } from '@/lib/alerts/lead-fallback'
import { notify } from '@/lib/notifications/notify'
import { normalizeChannel } from '@/lib/leads/channel-normalize'
import { notifyWarmblyPositiveReply, saveWarmblyPositiveReply, WARMBLY_LEAD_ORIGIN } from '@/lib/marketing/warmbly-webhook.store'
import type { WarmblyPositiveReply } from '@/lib/marketing/warmbly-webhook'

const reply = (over: Partial<WarmblyPositiveReply> = {}): WarmblyPositiveReply => ({
  contact_email: 'laura@empresa.es',
  contact_id: 'ct_9',
  campaign_id: 'cmp_1',
  intent: 'positive',
  confidence: 0.9,
  subject: 'Re: ¿hablamos?',
  snippet: 'Me interesa',
  thread_id: 'th_1',
  contact_name: null,
  first_name: 'Laura',
  last_name: 'Gil',
  company: 'Fincas Gil',
  event_id: 'evt_1',
  received_at: new Date('2026-12-17T09:59:00Z'),
  ...over,
})

beforeEach(() => {
  db.contacts.length = 0
  db.leads.length = 0
  vi.clearAllMocks()
})

describe('lead desde una respuesta positiva de Warmbly', () => {
  it('alta: crea contacto y lead caliente con origen Warmbly (canal email) y lo apunta en el historial', async () => {
    const out = await saveWarmblyPositiveReply(reply())
    expect(out).toMatchObject({ leadCreated: true, estadoAntes: null, estadoDespues: 'caliente' })
    expect(db.contacts).toEqual([{ id: 1, nombre: 'Laura Gil', email: 'laura@empresa.es', empresa: 'Fincas Gil' }])
    expect(db.leads[0]).toMatchObject({ contact_id: 1, estado: 'caliente', origen_principal: WARMBLY_LEAD_ORIGIN })
    expect(normalizeChannel(db.leads[0].origen_principal)).toBe('email')
    const act = vi.mocked(logEmailActivity).mock.calls[0][0]
    expect(act).toMatchObject({ contactId: 1, leadId: out.leadId, messageId: 'warmbly:evt_1', body: 'Me interesa', createdBy: 'warmbly' })
    expect(act.title).toContain('Re: ¿hablamos?')
    expect(act.meta).toMatchObject({ source: 'warmbly', campaign_id: 'cmp_1', thread_id: 'th_1', confidence: 0.9, subject: 'Re: ¿hablamos?' })
    expect(act.sentAt.toISOString()).toBe('2026-12-17T09:59:00.000Z')
  })

  it('actualización: reutiliza el contacto (email sin distinguir mayúsculas), no duplica y sube de frío a caliente', async () => {
    db.contacts.push({ id: 5, nombre: 'Laura', email: 'Laura@Empresa.es', empresa: null })
    db.leads.push({ id: 50, contact_id: 5, estado: 'frio', origen_principal: 'cold_calling', ultima_interaccion: null })
    const out = await saveWarmblyPositiveReply(reply())
    expect(out).toMatchObject({ contactId: 5, leadId: 50, leadCreated: false, estadoAntes: 'frio', estadoDespues: 'caliente' })
    expect(db.contacts).toHaveLength(1)
    expect(db.leads).toHaveLength(1)
    // El origen es el primer contacto: no se pisa
    expect(db.leads[0]).toMatchObject({ estado: 'caliente', origen_principal: 'cold_calling' })
    expect(db.leads[0].ultima_interaccion).toBeInstanceOf(Date)
    // El nombre que ya tenía se respeta; la empresa vacía se rellena
    expect(db.contacts[0]).toMatchObject({ nombre: 'Laura', empresa: 'Fincas Gil' })
    expect(vi.mocked(logEmailActivity).mock.calls[0][0].title).toContain('frio → caliente')
  })

  it('no baja de estado a un lead en reunión y rellena el origen si estaba vacío', async () => {
    db.contacts.push({ id: 5, nombre: 'Laura', email: 'laura@empresa.es', empresa: null })
    db.leads.push({ id: 50, contact_id: 5, estado: 'reunion', origen_principal: null, ultima_interaccion: null })
    const out = await saveWarmblyPositiveReply(reply())
    expect(out).toMatchObject({ estadoAntes: 'reunion', estadoDespues: 'reunion' })
    expect(db.leads[0]).toMatchObject({ estado: 'reunion', origen_principal: WARMBLY_LEAD_ORIGIN })
  })

  it('contacto sin lead: crea solo el lead', async () => {
    db.contacts.push({ id: 9, nombre: null, email: 'laura@empresa.es', empresa: null })
    const out = await saveWarmblyPositiveReply(reply())
    expect(out).toMatchObject({ contactId: 9, leadCreated: true })
    expect(db.contacts).toHaveLength(1)
    expect(db.contacts[0].nombre).toBe('Laura Gil')
  })

  it('si falla el historial, lanza (el webhook devuelve 500 y Warmbly reintenta)', async () => {
    vi.mocked(logEmailActivity).mockRejectedValueOnce(new Error('sin conexión'))
    await expect(saveWarmblyPositiveReply(reply())).rejects.toThrow('sin conexión')
  })

  it('aviso: correo al buzón de leads y aviso de lead a los socios, nunca al prospecto', async () => {
    await notifyWarmblyPositiveReply(reply(), { contactId: 1, leadId: 100, leadCreated: true, estadoAntes: null, estadoDespues: 'caliente' })
    const mail = vi.mocked(sendFallbackMail).mock.calls[0][0]
    expect(mail.subject).toBe('🔥 Respuesta positiva: laura@empresa.es – Re: ¿hablamos?')
    expect(mail.text).toContain('https://crm.buffaloia.com/leads/100')
    expect(mail).not.toHaveProperty('to')
    expect(vi.mocked(notify).mock.calls[0][0]).toMatchObject({ event: 'lead_nuevo', url: '/leads/100', data: { origen: 'email' }, dedupeKey: 'warmbly:evt_1' })
  })
})
