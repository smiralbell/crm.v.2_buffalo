import { describe, expect, it } from 'vitest'
import { buildSocialTrend } from '@/lib/marketing/social-trend'
import { buildSocialContextMarkdown } from '@/lib/marketing/social-context'
import { buildSocialData, demoSocialData, madridParts, type SocialPost } from '@/lib/marketing/social.types'

const post = (o: Partial<SocialPost>): SocialPost => ({
  network: 'instagram', external_id: 'x', source: 'meta', account: 'buffalo.ia', url: null, published_at: '2026-11-03T09:00:00Z', formato: 'reel', texto: 'Hola',
  miniatura: null, duracion_s: null, vistas: 100, alcance: 80, me_gusta: 5, comentarios: 1, compartidos: 2, guardados: 3, tiempo_medio_s: null, retencion_pct: null,
  salto_pct: null, seguidores_nuevos: null, visitas_perfil: null, clics: null, plan_item_id: null, ...o,
})

describe('redes por rango', () => {
  it('hora de Madrid', () => {
    expect(madridParts('2026-11-03T09:00:00Z')).toEqual({ weekday: 2, hour: 10 })
    expect(madridParts('2026-07-05T22:30:00Z')).toEqual({ weekday: 1, hour: 0 })
  })

  it('gráfica: piezas por día de publicación y seguidores por día', () => {
    const t = buildSocialTrend(
      [post({ external_id: 'a' }), post({ external_id: 'b', published_at: '2026-11-03T22:30:00Z', vistas: 50, alcance: null, guardados: null }), post({ external_id: 'h', formato: 'historia', vistas: 999 })],
      [{ fecha: '2026-11-02', network: 'instagram', account: 'buffalo.ia', seguidores: 500, seguidores_nuevos: 4, alcance: null, visitas_perfil: null }],
      { since: '2026-11-02', until: '2026-11-04' }
    )
    expect(t.map((p) => p.date)).toEqual(['2026-11-02', '2026-11-03', '2026-11-04'])
    expect(t[0]).toMatchObject({ vistas: 0, seguidores_nuevos: 4 })
    // 22:30 UTC del 3 ya es día 3 a las 23:30 en Madrid
    expect(t[1]).toMatchObject({ vistas: 150, alcance: 80, interacciones: 19, seguidores_nuevos: null })
  })

  it('datos por rango: leads de la red, interacción y lista de piezas', () => {
    const d = buildSocialData({
      period: '2026-11',
      since: '2026-11-01',
      until: '2026-11-07',
      red: 'instagram',
      last_sync: null,
      posts: [post({ external_id: 'a' }), post({ external_id: 'b', vistas: 300, published_at: '2026-11-05T09:00:00Z' })],
      prevVistas: { instagram: 200 },
      accounts: [{ fecha: '2026-11-06', network: 'instagram', account: 'buffalo.ia', seguidores: 557, seguidores_nuevos: 3, alcance: null, visitas_perfil: null }],
      planItems: [],
      leads: {},
      leadItems: [
        { id: 1, name: 'Ana', empresa: null, channel: 'instagram', channel_label: 'Instagram', created_at: '2026-11-02T10:00:00Z', reunion: true, estado: null },
        { id: 2, name: 'Luis', empresa: null, channel: 'web', channel_label: 'Web', created_at: '2026-11-03T10:00:00Z', reunion: false, estado: null },
      ],
    })
    expect(d.range).toEqual({ since: '2026-11-01', until: '2026-11-07' })
    expect(d.kpis).toMatchObject({ leads: 1, reuniones: 1, publicadas: 2, vistas: 400, vistas_prev: 200, seguidores: 557, seguidores_nuevos: 3, alcance: 160, interacciones: 22 })
    expect(d.kpis.engagement_pct).toBe(13.8)
    expect(d.posts.map((p) => p.external_id)).toEqual(['b', 'a'])
    expect(d.lead_items.map((l) => l.name)).toEqual(['Ana'])
    expect(d.por_dia.length).toBeGreaterThan(0)
  })

  it('el total incluye los leads de la web y el Markdown sale entero', () => {
    const d = demoSocialData('2026-11', null)
    const md = buildSocialContextMarkdown(d, new Date('2026-11-30T12:00:00Z'))
    expect(md).toContain('# Redes sociales · todas las redes')
    expect(md).toContain('## Publicaciones')
    expect(md).toContain('## Qué funciona')
    expect(md).not.toMatch(/@[a-z0-9.-]+\.[a-z]{2,}/i) // sin emails
  })
})
