import { describe, expect, it } from 'vitest'
import { dailyFromCohort, listOf, mailboxFrom, replyFromThread, replyTypeFrom, stepsFromStats } from '@/lib/marketing/warmbly.map'

// Forma real de un día de una campaña en Warmbly (30-nov-2026)
const cohort = {
  bounces: 1,
  emails_sent: 15,
  name: 'Fincas Cataluña · Avisos de comunidades',
  replies: 3,
  positive_replies: 1,
  unsubscribes: 1,
  reply_breakdown: { positive: 1, neutral: 1, negative: 0, out_of_office: 1, auto_reply: 0, unsubscribe: 1 },
  steps: [
    { position: 1, emails_sent: 4, replies: 1, step_id: 's1' },
    { position: 2, emails_sent: 11, replies: 2, positive_replies: 1, bounces: 1, step_id: 's2' },
  ],
}

describe('warmbly.map', () => {
  it('un día de campaña', () => {
    expect(dailyFromCohort(cohort, '2026-11-20', { id: 'c1', name: 'x' })).toEqual({
      fecha: '2026-11-20',
      campaign_id: 'c1',
      campaign_name: 'Fincas Cataluña · Avisos de comunidades',
      enviados: 15,
      contactos_nuevos: 4,
      respuestas: 3,
      positivas: 1,
      ahora_no: 1,
      negativas: 0,
      fuera_oficina: 1,
      bajas: 1,
      rebotes: 1,
      quejas: 0,
    })
  })

  it('pasos, buzones y listas', () => {
    expect(stepsFromStats(cohort, 'c1', { s2: 'Avisos de comunidades' })[1]).toEqual({
      campaign_id: 'c1', paso: 2, variante: 'A', asunto: 'Avisos de comunidades', enviados: 11, respuestas: 2, positivas: 1, rebotes: 1,
    })
    expect(mailboxFrom({ email: 'Sergi@Agencia-Buffalo.com', health: { status: 'healthy' }, daily_usage: { campaign_sent: 8, campaign_limit: 50 } })).toEqual({
      email: 'sergi@agencia-buffalo.com', estado: 'sano', enviados_hoy: 8, limite_dia: 50,
    })
    expect(mailboxFrom({ email: 'a@b.com', health_status: 'throttled', sent_today: { campaign_sent: 2, campaign_limit: 30 } })?.estado).toBe('aviso')
    expect(mailboxFrom({ email: 'a@b.com', health: { status: 'blocked' } })?.estado).toBe('mal')
    expect(listOf({ data: [{ id: 1 }] })).toHaveLength(1)
    expect(listOf({ campaigns: [{ id: 1 }, { id: 2 }] })).toHaveLength(2)
  })

  it('tipo de respuesta', () => {
    expect(replyTypeFrom('positive')).toBe('positiva')
    expect(replyTypeFrom(null, ['Interesado'])).toBe('positiva')
    expect(replyTypeFrom('out_of_office')).toBe('fuera_oficina')
    expect(replyTypeFrom(null, ['Not interested'])).toBe('negativa')
    expect(replyTypeFrom('unsubscribe')).toBe('baja')
    expect(replyTypeFrom('neutral')).toBe('ahora_no')
    expect(replyTypeFrom(null)).toBe('otra')
  })

  it('hilos: respuestas del contacto sí, envíos sin respuesta no', () => {
    const ours = new Set(['sergi@agencia-buffalo.com'])
    const reply = replyFromThread(
      { thread_id: 't1', campaign_id: 'c1', internal_date: '2026-11-21T10:00:00Z', from_addr: ['Laura <laura@fincas.es>'], to_addr: ['sergi@agencia-buffalo.com'], message_count: 2, labels: [{ title: 'Interested' }] },
      ours,
      new Set()
    )
    expect(reply).toMatchObject({ id: 't1', email: 'laura@fincas.es', tipo: 'positiva', contestada_at: null })
    const answered = replyFromThread(
      { thread_id: 't2', campaign_id: 'c1', internal_date: '2026-11-22T10:00:00Z', from_addr: ['sergi@agencia-buffalo.com'], to_addr: ['pepe@x.es'], message_count: 3 },
      ours,
      new Set(['t2'])
    )
    expect(answered).toMatchObject({ email: 'pepe@x.es', contestada_at: '2026-11-22T10:00:00.000Z' })
    expect(replyFromThread({ thread_id: 't3', campaign_id: 'c1', date: '2026-11-22T10:00:00Z', from: 'Sergi <sergi@agencia-buffalo.com>', message_count: 1 }, ours, new Set())).toBeNull()
  })
})
