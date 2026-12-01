import { describe, expect, it } from 'vitest'
import { igSteps, publishAt, publishProblems, zernioPostBody } from '@/lib/marketing/plan-publish.map'
import type { PlanMedia } from '@/lib/marketing/plan.types'

const img = (n: number): PlanMedia => ({ id: `i${n}`, url: `https://crm/x/i${n}.jpg`, mime: 'image/jpeg', kind: 'image', name: `i${n}.jpg`, size: 10 })
const vid: PlanMedia = { id: 'v', url: 'https://crm/x/v.mp4', mime: 'video/mp4', kind: 'video', name: 'v.mp4', size: 10 }

describe('publicar desde Planificación', () => {
  it('hora de Madrid (invierno y verano)', () => {
    expect(publishAt({ fecha: '2026-12-02', hora: '09:30' }).toISOString()).toBe('2026-12-02T08:30:00.000Z')
    expect(publishAt({ fecha: '2026-07-02', hora: '09:30' }).toISOString()).toBe('2026-07-02T07:30:00.000Z')
    expect(publishAt({ fecha: '2026-12-02', hora: null }).toISOString()).toBe('2026-12-02T09:00:00.000Z')
  })

  it('qué le falta a cada pieza', () => {
    expect(publishProblems({ canal: 'instagram', formato: 'reel', media: [vid], texto: 'x', tiktok_ok: false })).toEqual([])
    expect(publishProblems({ canal: 'instagram', formato: 'carrusel', media: [img(1)], texto: 'x', tiktok_ok: false })).toContain('Un carrusel lleva de 2 a 10 imágenes o vídeos')
    expect(publishProblems({ canal: 'tiktok', formato: 'video', media: [vid], texto: 'x', tiktok_ok: false })).toContain('Falta confirmar que has revisado el vídeo (lo exige TikTok)')
    expect(publishProblems({ canal: 'youtube', formato: 'short', media: [img(1)], texto: null, tiktok_ok: false })).toContain('Hace falta un solo vídeo')
    expect(publishProblems({ canal: 'linkedin', formato: 'post', media: [], texto: null, tiktok_ok: false })).toEqual(['Este canal no se publica solo desde aquí'])
  })

  it('contenedores de Instagram', () => {
    expect(igSteps({ formato: 'reel', media: [vid], texto: 'Hola' })).toEqual({
      kind: 'single',
      params: { media_type: 'REELS', video_url: vid.url, caption: 'Hola', share_to_feed: 'true' },
      video: true,
    })
    expect(igSteps({ formato: 'post', media: [img(1)], texto: 'Hola' })).toEqual({ kind: 'single', params: { image_url: img(1).url, caption: 'Hola' }, video: false })
    const c = igSteps({ formato: 'carrusel', media: [img(1), vid], texto: 'Hola' })
    expect(c.kind).toBe('carousel')
    if (c.kind === 'carousel') {
      expect(c.children[1]).toEqual({ params: { video_url: vid.url, is_carousel_item: 'true', media_type: 'VIDEO' }, video: true })
      expect(c.params).toEqual({ media_type: 'CAROUSEL', caption: 'Hola' })
    }
    expect(igSteps({ formato: 'historia', media: [img(2)], texto: '' })).toMatchObject({ params: { media_type: 'STORIES', image_url: img(2).url } })
  })

  it('cuerpo para Zernio', () => {
    const yt = zernioPostBody({ id: 7, canal: 'youtube', titulo: 'Título largo', texto: 'Descripción', media: [vid], yt_titulo: 'Mi short' }, 'acc1')
    expect(yt).toMatchObject({ content: 'Descripción', mediaItems: [{ url: vid.url, type: 'video' }], publishNow: true, externalId: 'crm-plan-7' })
    expect(yt.platforms[0]).toMatchObject({ platform: 'youtube', accountId: 'acc1', platformSpecificData: { title: 'Mi short', visibility: 'public' } })
    const tk = zernioPostBody({ id: 8, canal: 'tiktok', titulo: 't', texto: null, media: [vid], yt_titulo: null }, 'acc2', 'SELF_ONLY')
    expect(tk.content).toBe('t')
    expect(tk.platforms[0]).toMatchObject({ platform: 'tiktok', platformSpecificData: { tiktokSettings: { privacy_level: 'SELF_ONLY', express_consent_given: true } } })
  })
})
