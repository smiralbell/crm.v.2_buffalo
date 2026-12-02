import { describe, expect, it } from 'vitest'
import { localParts, mapZernioScheduled } from '@/lib/marketing/zernio-schedule.map'

describe('mapZernioScheduled', () => {
  it('pasa a hora de Madrid y una pieza por red', () => {
    const out = mapZernioScheduled([
      { _id: 'a1', status: 'scheduled', content: 'Hola mundo\nsegunda línea', scheduledFor: '2026-12-10T08:30:00Z', timezone: 'Europe/Madrid', platforms: [{ platform: 'tiktok' }, { platform: 'facebook' }] },
    ])
    expect(out).toHaveLength(2)
    expect(out[0]).toMatchObject({ fecha: '2026-12-10', hora: '09:30', canal: 'tiktok', estado: 'programada', titulo: 'Hola mundo' })
    expect(out[1].canal).toBe('otro')
  })
  it('salta las del propio calendario, borradores y sin fecha', () => {
    const out = mapZernioScheduled([
      { _id: 'b', externalId: 'crm-plan-5', status: 'scheduled', scheduledFor: '2026-12-10T08:00:00Z', platforms: [{ platform: 'youtube' }] },
      { _id: 'c', status: 'draft', platforms: [{ platform: 'youtube' }] },
      { _id: 'd', status: 'published', platforms: [{ platform: 'youtube', publishedAt: '2026-12-01T10:00:00Z', platformPostUrl: 'https://y/1' }] },
    ])
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({ estado: 'publicada', url: 'https://y/1', canal: 'youtube' })
  })
  it('localParts respeta el cambio de hora', () => {
    expect(localParts('2026-07-01T22:30:00Z')).toEqual({ fecha: '2026-07-02', hora: '00:30' })
  })
})
