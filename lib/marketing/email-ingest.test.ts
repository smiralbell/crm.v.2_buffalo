import { afterEach, describe, expect, it, vi } from 'vitest'
import { checkIngestSecret, ingestInput } from '@/lib/marketing/email-outreach'

describe('entrada de Warmbly', () => {
  afterEach(() => vi.unstubAllEnvs())
  it('sin clave configurada no acepta nada; con clave, solo la correcta', () => {
    vi.stubEnv('WARMBLY_INGEST_SECRET', '')
    expect(checkIngestSecret('Bearer x')).toBe('off')
    vi.stubEnv('WARMBLY_INGEST_SECRET', 'corta')
    expect(checkIngestSecret('Bearer corta')).toBe('off')
    vi.stubEnv('WARMBLY_INGEST_SECRET', 'una-clave-larga-de-prueba-123456')
    expect(checkIngestSecret('Bearer una-clave-larga-de-prueba-123456')).toBe('ok')
    expect(checkIngestSecret('Bearer otra')).toBe('bad')
    expect(checkIngestSecret(undefined)).toBe('bad')
  })
  it('valida el formato y rellena lo opcional', () => {
    const ok = ingestInput.parse({ daily: [{ fecha: '2026-12-01', campaign_id: 'c', campaign_name: 'AF', enviados: '3', contactos_nuevos: 1 }] })
    expect(ok.daily[0]).toMatchObject({ enviados: 3, respuestas: 0, rebotes: 0 })
    expect(ok.replies).toEqual([])
    expect(ingestInput.safeParse({ daily: [{ fecha: '1/12/2026', campaign_id: 'c', campaign_name: 'AF' }] }).success).toBe(false)
    expect(ingestInput.safeParse({ replies: [{ id: '1', email: 'a@b.es', campaign_id: 'c', tipo: 'genial', recibida_at: '2026-12-01T10:00:00Z' }] }).success).toBe(false)
    expect(ingestInput.safeParse({ mailboxes: [{ email: 'v@x.es', estado: 'healthy', enviados_hoy: 1, limite_dia: 30 }] }).success).toBe(false)
  })
})
