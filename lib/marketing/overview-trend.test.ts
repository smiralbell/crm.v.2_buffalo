import { describe, expect, it, vi } from 'vitest'
vi.mock('@/lib/leads/analytics', () => ({ getLeadsAnalytics: vi.fn() }))
vi.mock('@/lib/marketing/overview', () => ({ totalsOf: vi.fn() }))
import { trendBuckets } from '@/lib/marketing/overview-trend'
import { presetRange } from '@/lib/marketing/date-range'

describe('trendBuckets', () => {
  it('días hasta dos semanas', () => {
    const b = trendBuckets({ since: '2026-11-25', until: '2026-12-01' })
    expect(b.bucket).toBe('day')
    expect(b.parts).toHaveLength(7)
  })
  it('semanas recortadas al final del rango', () => {
    const b = trendBuckets({ since: '2026-11-02', until: '2026-12-01' })
    expect(b.bucket).toBe('week')
    expect(b.parts).toHaveLength(5)
    expect(b.parts[4]).toEqual({ since: '2026-11-30', until: '2026-12-01' })
  })
  it('meses recortados a los extremos', () => {
    const b = trendBuckets({ since: '2026-03-15', until: '2026-12-01' })
    expect(b.bucket).toBe('month')
    expect(b.parts[0]).toEqual({ since: '2026-03-15', until: '2026-03-31' })
    expect(b.parts.at(-1)).toEqual({ since: '2026-12-01', until: '2026-12-01' })
  })
})

describe('atajos de Planificación', () => {
  const today = new Date(2026, 11, 1)
  it('mes entero y siguiente', () => {
    expect(presetRange('mes_entero', today)).toEqual({ since: '2026-12-01', until: '2026-12-31' })
    expect(presetRange('mes_siguiente', today)).toEqual({ since: '2027-01-01', until: '2027-01-31' })
    expect(presetRange('prox_30d', today)).toEqual({ since: '2026-12-01', until: '2026-12-30' })
  })
})
