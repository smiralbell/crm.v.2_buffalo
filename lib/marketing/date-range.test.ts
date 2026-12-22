import { describe, expect, it } from 'vitest'
import { daysInRange, isIsoDay, periodOfRange, presetRange, rangeFromQuery, rangeLabel } from '@/lib/marketing/date-range'

const today = new Date(2026, 10, 30) // 30 nov 2026

describe('date-range', () => {
  it('los atajos incluyen hoy', () => {
    expect(presetRange('7d', today)).toEqual({ since: '2026-11-24', until: '2026-11-30' })
    expect(presetRange('30d', today)).toEqual({ since: '2026-11-01', until: '2026-11-30' })
    expect(presetRange('mes', today)).toEqual({ since: '2026-11-01', until: '2026-11-30' })
    expect(presetRange('mes_anterior', today)).toEqual({ since: '2026-10-01', until: '2026-10-31' })
  })

  it('cuenta los días del rango', () => {
    expect(daysInRange({ since: '2026-02-27', until: '2026-03-02' })).toEqual(['2026-02-27', '2026-02-28', '2026-03-01', '2026-03-02'])
    expect(daysInRange({ since: '2026-03-02', until: '2026-03-01' })).toHaveLength(2)
  })

  it('lee la URL y cae en 30 días si no hay nada válido', () => {
    expect(rangeFromQuery({ rango: 'custom', desde: '2026-10-05', hasta: '2026-10-20' }, today)).toEqual({
      preset: 'custom',
      range: { since: '2026-10-05', until: '2026-10-20' },
    })
    expect(rangeFromQuery({ rango: 'custom', desde: '2026-02-30', hasta: '2026-03-01' }, today).preset).toBe('30d')
    expect(rangeFromQuery({ rango: '7d' }, today).range.since).toBe('2026-11-24')
  })

  it('etiquetas y mes', () => {
    expect(rangeLabel({ since: '2026-11-03', until: '2026-12-02' })).toBe('3 nov – 2 dic 2026')
    expect(rangeLabel({ since: '2025-12-30', until: '2026-01-02' })).toBe('30 dic 2025 – 2 ene 2026')
    expect(periodOfRange({ since: '2026-11-03', until: '2026-12-02' })).toBe('2026-12')
    expect(isIsoDay('2026-13-01')).toBe(false)
  })

  it('años enteros del dashboard', () => {
    expect(presetRange('ano', new Date(2026, 11, 22))).toEqual({ since: '2026-01-01', until: '2026-12-22' })
    expect(presetRange('ano_anterior', new Date(2026, 11, 22))).toEqual({ since: '2025-01-01', until: '2025-12-31' })
  })
})
