import { describe, expect, it } from 'vitest'
import { igAccountRows, igDate, igKind, insightValues, mapIgMedia } from '@/lib/marketing/instagram.map'

describe('instagram.map', () => {
  it('fechas y tipos', () => {
    expect(igDate('2026-11-02T09:00:00+0000')).toBe('2026-11-02T09:00:00.000Z')
    expect(igKind({ media_product_type: 'REELS' })).toBe('REELS')
    expect(igKind({ media_product_type: 'FEED', media_type: 'CAROUSEL_ALBUM' })).toBe('FEED')
  })

  it('insights con values o total_value', () => {
    expect(
      insightValues({ data: [{ name: 'reach', values: [{ value: 900 }] }, { name: 'views', total_value: { value: 1200 } }, { name: 'x' }] })
    ).toEqual({ reach: 900, views: 1200 })
  })

  it('reel con sus métricas', () => {
    const p = mapIgMedia(
      { id: '179', media_product_type: 'REELS', media_type: 'VIDEO', timestamp: '2026-11-02T09:00:00+0000', permalink: 'https://ig/reel', thumbnail_url: 'https://t', caption: 'Hola', like_count: 1, comments_count: 1 },
      { views: 1200, reach: 900, likes: 40, comments: 3, shares: 5, saved: 7, ig_reels_avg_watch_time: 8240, follows: 2 },
      'buffalo.ia'
    )!
    expect(p).toMatchObject({ formato: 'reel', vistas: 1200, alcance: 900, me_gusta: 40, comentarios: 3, compartidos: 5, guardados: 7, tiempo_medio_s: 8.2, seguidores_nuevos: 2, miniatura: 'https://t' })
  })

  it('carrusel, foto e historia; sin insights usa like_count', () => {
    const base = { timestamp: '2026-11-02T09:00:00+0000', like_count: 12, comments_count: 4 }
    expect(mapIgMedia({ ...base, id: '1', media_product_type: 'FEED', media_type: 'CAROUSEL_ALBUM' }, {}, null)).toMatchObject({ formato: 'carrusel', me_gusta: 12, comentarios: 4, vistas: 0 })
    expect(mapIgMedia({ ...base, id: '2', media_product_type: 'FEED', media_type: 'IMAGE', media_url: 'https://img' }, { impressions: 50 }, null)).toMatchObject({ formato: 'post', vistas: 50, miniatura: 'https://img' })
    expect(mapIgMedia({ ...base, id: '3', media_product_type: 'STORY', media_type: 'IMAGE' }, { views: 80, replies: 2 }, null)).toMatchObject({ formato: 'historia', vistas: 80, comentarios: 2, guardados: null })
    expect(mapIgMedia({ id: '4' }, {}, null)).toBeNull()
  })

  it('seguidores: ganados por día y total de hoy', () => {
    const rows = igAccountRows(
      { data: [{ name: 'follower_count', values: [{ value: 3, end_time: '2026-11-29T08:00:00+0000' }, { value: 5, end_time: '2026-11-30T08:00:00+0000' }] }] },
      { fecha: '2026-11-30', seguidores: 812 },
      'buffalo.ia'
    )
    expect(rows).toEqual([
      { fecha: '2026-11-29', network: 'instagram', account: 'buffalo.ia', seguidores: null, seguidores_nuevos: 3, alcance: null, visitas_perfil: null },
      { fecha: '2026-11-30', network: 'instagram', account: 'buffalo.ia', seguidores: 812, seguidores_nuevos: 5, alcance: null, visitas_perfil: null },
    ])
  })
})
