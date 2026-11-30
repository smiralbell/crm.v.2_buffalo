import { describe, expect, it } from 'vitest'
import { mapZernioPost, zernioAccounts, zernioFollowerRows } from '@/lib/marketing/zernio.map'

describe('zernio.map', () => {
  it('post de YouTube con platformAnalytics', () => {
    const rows = mapZernioPost({
      _id: 'z1',
      content: 'Contratar a otra persona no lo arregla',
      publishedAt: '2026-12-02T07:30:16Z',
      status: 'published',
      thumbnailUrl: 'https://i.ytimg.com/x.jpg',
      platformAnalytics: [
        {
          platform: 'youtube',
          platformPostId: 'oXtb34VuJR0',
          platformPostUrl: 'https://www.youtube.com/watch?v=oXtb34VuJR0',
          accountUsername: 'buffaloia',
          analytics: { views: 470, likes: 9, comments: 1, shares: 0, saves: 0, reach: 0, videoDurationSeconds: 19, igReelsAvgWatchTime: 8200, follows: 2 },
        },
      ],
    })
    expect(rows).toEqual([
      expect.objectContaining({
        network: 'youtube',
        external_id: 'oXtb34VuJR0',
        formato: 'short',
        vistas: 470,
        alcance: null,
        guardados: null,
        duracion_s: 19,
        tiempo_medio_s: 8.2,
        seguidores_nuevos: 2,
        account: 'buffaloia',
        url: 'https://www.youtube.com/watch?v=oXtb34VuJR0',
      }),
    ])
  })

  it('TikTok externo con datos en el propio post; vídeo largo de YouTube; programados fuera', () => {
    const tk = mapZernioPost(
      { _id: 'z2', platform: 'tiktok', platformPostId: '736', isExternal: true, publishedAt: '2026-12-01T10:00:00Z', accountId: 'acc2', analytics: { views: 240, likes: 6, shares: 1, saves: 3 } },
      { acc2: 'buffaloia' }
    )
    expect(tk[0]).toMatchObject({ network: 'tiktok', external_id: '736', formato: 'video', vistas: 240, guardados: 3, account: 'buffaloia' })
    const yt = mapZernioPost({ _id: 'z3', platform: 'youtube', publishedAt: '2026-12-01T10:00:00Z', status: 'published', analytics: { views: 10, videoDurationSeconds: 600 } })
    expect(yt[0].formato).toBe('video')
    expect(mapZernioPost({ _id: 'z4', platform: 'tiktok', status: 'scheduled', publishedAt: '2026-12-09T10:00:00Z' })).toEqual([])
    expect(mapZernioPost({ _id: 'z5', platform: 'instagram', publishedAt: '2026-12-01T10:00:00Z' })).toEqual([])
  })

  it('cuentas y seguidores por día', () => {
    const accs = zernioAccounts({
      accounts: [
        { _id: 'a1', platform: 'youtube', username: 'buffaloia', status: 'connected' },
        { _id: 'a2', platform: 'tiktok', username: '@buffaloia' },
        { _id: 'a3', platform: 'instagram', username: 'x' },
      ],
    })
    expect(accs).toEqual([
      { id: 'a1', network: 'youtube', username: 'buffaloia' },
      { id: 'a2', network: 'tiktok', username: 'buffaloia' },
    ])
    const rows = zernioFollowerRows({ stats: { a1: [{ date: '2026-12-02', followers: 97 }, { date: '2026-12-01', followers: 96 }] } }, accs)
    expect(rows).toEqual([
      { fecha: '2026-12-01', network: 'youtube', account: 'buffaloia', seguidores: 96, seguidores_nuevos: null, alcance: null, visitas_perfil: null },
      { fecha: '2026-12-02', network: 'youtube', account: 'buffaloia', seguidores: 97, seguidores_nuevos: 1, alcance: null, visitas_perfil: null },
    ])
  })
})
