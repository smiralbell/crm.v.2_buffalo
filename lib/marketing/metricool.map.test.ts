import { describe, expect, it } from 'vitest'
import { followerRows, listOf, mapPost, mapReel, mapStory, metricoolDate, percent, timelineByDay, watchSeconds } from '@/lib/marketing/metricool.map'

describe('metricool.map', () => {
  it('fechas locales de Madrid a ISO (invierno y verano)', () => {
    expect(metricoolDate({ dateTime: '2026-11-02T10:00:00', timezone: 'Europe/Madrid' })).toBe('2026-11-02T09:00:00.000Z')
    expect(metricoolDate({ dateTime: '2026-07-02T10:00:00' })).toBe('2026-07-02T08:00:00.000Z')
    expect(metricoolDate('2026-07-02T10:00:00Z')).toBe('2026-07-02T10:00:00.000Z')
    expect(metricoolDate(null)).toBeNull()
  })

  it('tiempo visto y porcentajes', () => {
    expect(watchSeconds(8200, 19)).toBe(8.2)
    expect(watchSeconds(8.2, 19)).toBe(8.2)
    expect(watchSeconds(0, 19)).toBeNull()
    expect(percent(0.42)).toBe(42)
    expect(percent(42)).toBe(42)
  })

  it('reel con todos sus números', () => {
    const r = mapReel(
      {
        reelId: '179',
        publishedAt: { dateTime: '2026-11-02T10:00:00' },
        url: 'https://instagram.com/reel/x',
        content: 'Hola',
        imageUrl: 'https://img',
        views: 1200,
        reach: 900,
        likes: 40,
        comments: 3,
        shares: 5,
        saved: 7,
        durationSeconds: 20,
        averageWatchTime: 9000,
        reelsSkipRate: 0.35,
        follows: 2,
      },
      'buffalo.ia'
    )!
    expect(r).toMatchObject({ external_id: '179', formato: 'reel', vistas: 1200, tiempo_medio_s: 9, retencion_pct: 45, salto_pct: 35, guardados: 7, account: 'buffalo.ia' })
  })

  it('posts: carrusel, foto y vídeos fuera (van por reels); historias', () => {
    const base = { publishedAt: { dateTime: '2026-11-02T10:00:00' }, likes: 1 }
    expect(mapPost({ ...base, postId: '1', type: 'CAROUSEL_ALBUM' }, null)?.formato).toBe('carrusel')
    expect(mapPost({ ...base, postId: '2', type: 'IMAGE' }, null)?.formato).toBe('post')
    expect(mapPost({ ...base, postId: '3', type: 'VIDEO' }, null)).toBeNull()
    expect(mapPost({ postId: '4' }, null)).toBeNull()
    expect(mapStory({ ...base, postId: '5', impressions: 80, reach: 70, replies: 2, permalink: 'https://p' }, null)).toMatchObject({ formato: 'historia', vistas: 80, comentarios: 2, url: 'https://p' })
  })

  it('listas y serie de seguidores', () => {
    expect(listOf({ data: [{ a: 1 }] })).toHaveLength(1)
    expect(listOf([{ a: 1 }, null])).toHaveLength(1)
    expect(listOf({ error: 'x' })).toHaveLength(0)
    const byDay = timelineByDay({
      data: [{ metric: 'followers', values: [{ dateTime: '2026-11-01T00:00:00', value: 100 }, { dateTime: '2026-11-02T00:00:00', value: 104 }] }],
    })
    expect(byDay).toEqual({ '2026-11-01': 100, '2026-11-02': 104 })
    expect(followerRows(byDay, 'buffalo.ia')).toMatchObject([{ seguidores: 100, seguidores_nuevos: null }, { seguidores: 104, seguidores_nuevos: 4 }])
  })
})
