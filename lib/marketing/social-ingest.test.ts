import { afterEach, describe, expect, it, vi } from 'vitest'
import { checkSocialSecret, socialIngestInput, manualResultInput } from '@/lib/marketing/social'

describe('entrada de Zernio y Metricool', () => {
  afterEach(() => vi.unstubAllEnvs())
  it('clave obligatoria y larga', () => {
    vi.stubEnv('SOCIAL_INGEST_SECRET', '')
    expect(checkSocialSecret('Bearer x')).toBe('off')
    vi.stubEnv('SOCIAL_INGEST_SECRET', 'clave-larga-de-prueba-para-redes-1')
    expect(checkSocialSecret('Bearer clave-larga-de-prueba-para-redes-1')).toBe('ok')
    expect(checkSocialSecret('Bearer mala')).toBe('bad')
  })
  it('valida publicaciones y deja lo opcional vacío', () => {
    const ok = socialIngestInput.parse({ source: 'metricool', posts: [{ network: 'instagram', external_id: '1', published_at: '2026-12-01T08:00:00Z', formato: 'reel', vistas: '10' }] })
    expect(ok.posts[0]).toMatchObject({ vistas: 10, me_gusta: 0, guardados: null })
    expect(socialIngestInput.safeParse({ source: 'otra', posts: [] }).success).toBe(false)
    expect(socialIngestInput.safeParse({ source: 'zernio', posts: [{ network: 'facebook', external_id: '1', published_at: '2026-12-01', formato: 'reel' }] }).success).toBe(false)
    expect(socialIngestInput.safeParse({ source: 'zernio', posts: [{ network: 'tiktok', external_id: '1', published_at: '2026-12-01', formato: 'baile' }] }).success).toBe(false)
    expect(manualResultInput.safeParse({ plan_item_id: 3, network: 'linkedin', formato: 'post', published_at: '2026-12-01T09:00:00Z', vistas: 360 }).success).toBe(true)
  })
})
