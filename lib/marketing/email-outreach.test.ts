import { describe, expect, it } from 'vitest'
import { buildEmailData, demoEmailData, isPersonalEmail, lowerIsBetter, nichoOf, THRESHOLDS, type DailyRow } from '@/lib/marketing/email-outreach.types'

const d = (p: Partial<DailyRow>): DailyRow => ({
  fecha: '2026-11-10', campaign_id: 'c1', campaign_name: 'AF · v1', enviados: 100, contactos_nuevos: 50, respuestas: 4, positivas: 2, bajas: 1, rebotes: 1, ...p,
})
const base = { period: '2026-11', nicho: null, last_sync: null, steps: [], mailboxes: [], contacts: [], replies: [], reuniones_prev: 0, objetivo_reuniones: null, propuestas: 0, clientes: 0 }

describe('email outreach', () => {
  it('tasas sobre contactos, no sobre emails, y coste por reunión', () => {
    const r = buildEmailData({ ...base, daily: [d({}), d({ campaign_id: 'c2', campaign_name: 'INM · v1', contactos_nuevos: 50, positivas: 0 })], meetings: [{ lead_id: 1, campaign_id: 'c1', auto: false }], gasto: 300 })
    expect(r.funnel).toMatchObject({ contactados: 100, respondieron: 8, positivas: 2, reunion: 1, reuniones_por_100: 1 })
    expect(r.kpis).toMatchObject({ tasa_positiva: 2, coste_reunion: 300 })
    expect(r.salud.rebotes_pct).toBe(1)
    expect(r.campaigns[0]).toMatchObject({ campaign_id: 'c1', reuniones: 1, coste_reunion: 150 })
  })
  it('filtra por nicho y reparte el gasto por contactos', () => {
    const r = buildEmailData({ ...base, nicho: 'Inmobiliarias', daily: [d({}), d({ campaign_id: 'c2', campaign_name: 'INM · v1', contactos_nuevos: 150 })], meetings: [{ lead_id: 1, campaign_id: 'c1', auto: false }], gasto: 200 })
    expect(r.funnel.contactados).toBe(150)
    expect(r.kpis.gasto).toBe(150)
    expect(r.kpis.reuniones).toBe(0)
    expect(r.nichos).toEqual(['Administradores de fincas', 'Inmobiliarias'])
  })
  it('avisa de positivas sin contestar, buzones malos y falta de costes', () => {
    const now = new Date('2026-11-26T12:00:00Z')
    const r = buildEmailData({
      ...base, now, daily: [d({})], meetings: [], gasto: 0,
      mailboxes: [{ email: 'v1@x.es', estado: 'mal', enviados_hoy: 10, limite_dia: 30 }],
      replies: [{ id: '1', email: 'a@b.es', campaign_id: 'c1', tipo: 'positiva', recibida_at: '2026-11-24T12:00:00Z' }],
    })
    const t = r.alerts.map((a) => a.text).join(' | ')
    expect(t).toContain('1 respuesta positiva sin contestar')
    expect(t).toContain('v1@x.es con mala salud')
    expect(t).toContain('Sin costes apuntados')
  })
  it('reconoce emails genéricos, nichos y umbrales', () => {
    expect(isPersonalEmail('info@despacho.es')).toBe(false)
    expect(isPersonalEmail('oficina2@x.es')).toBe(false)
    expect(isPersonalEmail('laura.garcia@x.es')).toBe(true)
    expect(nichoOf('AF · Cataluña')).toBe('Administradores de fincas')
    expect(nichoOf('INM v2')).toBe('Inmobiliarias')
    expect(lowerIsBetter(1.5, THRESHOLDS.rebotes)).toBe('good')
    expect(lowerIsBetter(6, THRESHOLDS.rebotes)).toBe('bad')
  })
  it('los datos de ejemplo cuadran', () => {
    const r = demoEmailData('2026-11', null)
    expect(r.demo).toBe(true)
    expect(r.kpis.reuniones).toBe(4)
    expect(r.campaigns).toHaveLength(2)
    expect(r.funnel.contactados).toBe(372)
    expect(demoEmailData('2026-11', 'Inmobiliarias').funnel.contactados).toBe(208)
  })
})
