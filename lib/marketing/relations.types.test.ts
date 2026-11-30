import { describe, expect, it } from 'vitest'
import { buildRelations, relationKind, relationStage, type RelationLead } from '@/lib/marketing/relations.types'

const lead = (o: Partial<RelationLead>): RelationLead => ({
  id: 1, name: 'Ana', empresa: null, origen: 'referido', kind: 'referido', stage: 'nuevo', estado: null, channel: 'referral', channel_label: 'Referido',
  created_at: '2026-11-10T10:00:00Z', ...o,
})

describe('relaciones', () => {
  it('tipo y punto del lead', () => {
    expect(relationKind('Partner Kontactalia', 'referral')).toBe('partner')
    expect(relationKind('ponencia ICAB', 'event')).toBe('ponencia')
    expect(relationKind('Feria legaltech', 'event')).toBe('evento')
    expect(relationKind('recomendación de cliente', 'referral')).toBe('referido')
    expect(relationStage('cerrado', false)).toBe('ganado')
    expect(relationStage('frio', true)).toBe('reunion')
    expect(relationStage('negociando', true)).toBe('propuesta')
    expect(relationStage(null, false)).toBe('nuevo')
  })

  it('resumen, por tipo y por punto', () => {
    const d = buildRelations(
      { since: '2026-11-01', until: '2026-11-30' },
      [lead({ id: 1, stage: 'ganado' }), lead({ id: 2, kind: 'partner', stage: 'reunion', created_at: '2026-11-20T10:00:00Z' }), lead({ id: 3, stage: 'nuevo' }), lead({ id: 4, kind: 'evento', stage: 'propuesta' })],
      [lead({ id: 9 })]
    )
    expect(d.summary).toEqual({ leads: 4, reuniones: 3, avanzados: 2, ganados: 1, conversion_pct: 25 })
    expect(d.prev.leads).toBe(1)
    expect(d.leads[0].id).toBe(2)
    expect(d.by_kind.find((k) => k.id === 'referido')).toMatchObject({ leads: 2, ganados: 1 })
    expect(d.by_stage.find((s) => s.id === 'reunion')?.leads).toBe(1)
  })
})
