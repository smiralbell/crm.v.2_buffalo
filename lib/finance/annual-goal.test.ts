import { describe, expect, it } from 'vitest'
import { buildAnnualGoalDetail, requiredPace } from '@/lib/finance/kpi-details'
import { timelineWindow } from '@/lib/finance/timeline-window'

const goal = (now: Date) => buildAnnualGoalDetail({ ytdInvoiced: 40_000, invoiced_this_month: 0, target: 65_000, now })

describe('objetivo anual', () => {
  it('cuenta los días hasta el 31 de diciembre', () => {
    expect(goal(new Date(2026, 11, 22, 10)).days_remaining).toBe(9)
    expect(goal(new Date(2026, 11, 31, 23)).days_remaining).toBe(0)
    expect(goal(new Date(2026, 11, 31, 23)).year_elapsed_pct).toBe(100)
    expect(goal(new Date(2026, 0, 1)).days_remaining).toBe(364)
    expect(goal(new Date(2028, 0, 1)).days_remaining).toBe(365)
  })
  it('da el ritmo necesario en la unidad que tiene sentido', () => {
    expect(requiredPace(goal(new Date(2026, 5, 1))).unit).toBe('mes')
    expect(requiredPace(goal(new Date(2026, 11, 22)))).toEqual({ amount: 17_500, unit: 'semana' })
    expect(requiredPace(goal(new Date(2026, 11, 30)))).toEqual({ amount: 25_000, unit: 'total' })
  })
})

describe('meses de la gráfica financiera', () => {
  it('con pocos meses enseña los doce que acaban en el rango', () => {
    const m = timelineWindow({ since: '2026-02-03', until: '2026-02-20' })
    expect([m.length, m[0], m[11]]).toEqual([12, '2025-03', '2026-02'])
  })
  it('con un rango largo enseña sus propios meses', () => {
    const m = timelineWindow({ since: '2025-11-10', until: '2026-06-01' })
    expect([m.length, m[0], m[7]]).toEqual([8, '2025-11', '2026-06'])
  })
})
