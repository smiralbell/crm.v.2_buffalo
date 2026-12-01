import { describe, expect, it } from 'vitest'
import { buildSocialData, demoSocialData, durationBucket, matchPlan, retention, type SocialPost } from '@/lib/marketing/social.types'
import type { PlanItem } from '@/lib/marketing/plan.types'

const post = (o: Partial<SocialPost>): SocialPost => ({
  network: 'instagram', external_id: 'x', source: 'metricool', account: null, url: null, published_at: '2026-12-03T08:00:00Z', formato: 'reel', texto: null, miniatura: null,
  duracion_s: 30, vistas: 100, alcance: null, me_gusta: 1, comentarios: 0, compartidos: 0, guardados: null, tiempo_medio_s: 12, retencion_pct: null, salto_pct: null,
  seguidores_nuevos: null, visitas_perfil: null, clics: null, plan_item_id: null, ...o,
})
const item = (o: Partial<PlanItem>): PlanItem => ({
  id: 1, fecha: '2026-12-03', titulo: 't', formato: 'reel', canal: 'instagram', pilar: 'dolor', sector: null, estado: 'programado', responsable: null, enlace: null, notas: null,
  created_by: null, created_at: '', updated_at: '', hora: null, texto: null, media: [], auto_publicar: false, yt_titulo: null, tiktok_ok: false,
  pub_estado: null, pub_error: null, pub_at: null, ...o,
})

describe('redes sociales', () => {
  it('une calendario y publicaciones: por id, por enlace y por red y fecha', () => {
    const m = matchPlan(
      [item({ id: 1 }), item({ id: 2, enlace: 'https://www.instagram.com/reel/ABC/?igsh=1', fecha: '2026-12-10' }), item({ id: 3, canal: 'youtube', fecha: '2026-12-05' })],
      [post({ external_id: 'a', plan_item_id: 1 }), post({ external_id: 'b', url: 'instagram.com/reel/ABC', published_at: '2026-12-12T08:00:00Z' }), post({ external_id: 'c', network: 'youtube', published_at: '2026-12-06T08:00:00Z' })]
    )
    expect(m.get(1)?.external_id).toBe('a')
    expect(m.get(2)?.external_id).toBe('b')
    expect(m.get(3)?.external_id).toBe('c')
  })
  it('no une si hay dos candidatas el mismo día', () => {
    const m = matchPlan([item({ id: 1 })], [post({ external_id: 'a' }), post({ external_id: 'b' })])
    expect(m.size).toBe(0)
  })
  it('retención: la de Metricool o tiempo medio ÷ duración', () => {
    expect(retention(post({ retencion_pct: 58 }))).toBe(58)
    expect(retention(post({ tiempo_medio_s: 15, duracion_s: 30 }))).toBe(50)
    expect(retention(post({ tiempo_medio_s: null }))).toBeNull()
    expect(durationBucket(34)).toBe('21-35 s')
  })
  it('estado de cada pieza del plan y avisos', () => {
    const d = buildSocialData({
      period: '2026-12', red: null, last_sync: null, today: '2026-12-20', prevVistas: {}, accounts: [], leads: {},
      posts: [post({ external_id: 'a', plan_item_id: 1 })],
      planItems: [item({ id: 1 }), item({ id: 2, fecha: '2026-12-15', estado: 'idea', canal: 'tiktok' }), item({ id: 3, fecha: '2026-12-22', estado: 'programado', canal: 'youtube' })],
    })
    expect(d.plan.map((p) => p.situacion)).toEqual(['publicado', 'atrasado', 'programado'])
    expect(d.alerts.map((a) => a.text).join(' ')).toContain('1 pieza del calendario con fecha pasada')
    expect(d.connected.instagram).toBe(true)
    expect(d.connected.tiktok).toBe(false)
  })
  it('los datos de ejemplo cuadran y se filtran por red', () => {
    const all = demoSocialData('2026-11', null)
    expect(all.demo).toBe(true)
    expect(all.kpis.publicadas).toBe(14)
    expect(all.kpis.plan_publicadas).toBe(8)
    expect(all.top[0].vistas).toBe(1240)
    expect(all.top[0].pilar).toBe('Prueba / casos')
    const ig = demoSocialData('2026-11', 'instagram')
    expect(ig.redes).toHaveLength(1)
    expect(ig.kpis.leads).toBe(3)
    expect(ig.plan.find((p) => p.titulo.startsWith('Demo bonita'))?.situacion).toBe('atrasado')
  })
})
