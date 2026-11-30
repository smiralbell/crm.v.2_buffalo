import { describe, expect, it } from 'vitest'
import { bucketTrend, buildTrend } from '@/lib/marketing/meta-trend'

const day = (date: string, spend: number, clicks: number, leads: number) => ({
  date,
  spend,
  impressions: clicks * 50,
  link_clicks: clicks,
  landing_page_views: clicks - 1,
  leads_meta: leads,
})

describe('meta-trend', () => {
  it('suma campañas por día, rellena huecos y deriva CPC y coste/lead', () => {
    const t = buildTrend(
      [[day('2026-11-01', 10, 5, 1)], [day('2026-11-01', 20, 5, 0), day('2026-11-03', 9, 3, 3)], [day('2026-10-31', 99, 9, 9)]],
      { since: '2026-11-01', until: '2026-11-03' }
    )
    expect(t.map((p) => p.date)).toEqual(['2026-11-01', '2026-11-02', '2026-11-03'])
    expect(t[0]).toMatchObject({ spend: 30, link_clicks: 10, leads_meta: 1, cpc: 3, cost_per_lead: 30 })
    expect(t[1]).toMatchObject({ spend: 0, cpc: null, cost_per_lead: null })
    expect(t[2]).toMatchObject({ cpc: 3, cost_per_lead: 3 })
  })

  it('agrupa por semanas con rangos largos', () => {
    const t = buildTrend([[day('2026-06-03', 10, 2, 1)]], { since: '2026-01-01', until: '2026-06-30' })
    const b = bucketTrend(t)
    expect(b.weekly).toBe(true)
    expect(b.points.length).toBeLessThan(30)
    expect(b.points.reduce((s, p) => s + (p.spend || 0), 0)).toBe(10)
    expect(bucketTrend(t.slice(0, 30)).weekly).toBe(false)
  })
})
