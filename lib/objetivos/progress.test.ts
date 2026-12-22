import { describe, expect, it } from 'vitest'
import { deadlineInfo, objetivoProgress, sortObjetivos } from '@/lib/objetivos/progress'
import type { Objetivo } from '@/lib/objetivos/types'

const obj = (id: number, fecha_limite: string, hechas: boolean[]): Objetivo => ({
  id,
  titulo: `O${id}`,
  fecha_limite,
  tareas: hechas.map((hecha, i) => ({ id: id * 10 + i, titulo: 't', persona_id: null, persona: null, hecha })),
})

describe('objetivos del equipo', () => {
  it('cada tarea tachada hace subir el porcentaje', () => {
    expect(objetivoProgress(obj(1, '2026-12-31', [true, false, false]).tareas)).toEqual({ done: 1, total: 3, pct: 33, completed: false })
    expect(objetivoProgress(obj(1, '2026-12-31', [true, true]).tareas).completed).toBe(true)
  })
  it('sin tareas no está conseguido', () => {
    expect(objetivoProgress([])).toEqual({ done: 0, total: 0, pct: 0, completed: false })
  })
  it('explica la fecha límite', () => {
    expect(deadlineInfo('2026-12-31', '2026-12-22', false)).toEqual({ label: 'Quedan 9 días', tone: 'ok' })
    expect(deadlineInfo('2027-01-02', '2026-12-31', false)).toEqual({ label: 'Quedan 2 días', tone: 'soon' })
    expect(deadlineInfo('2026-12-22', '2026-12-22', false).label).toBe('Vence hoy')
    expect(deadlineInfo('2026-12-20', '2026-12-22', false)).toEqual({ label: 'Venció hace 2 días', tone: 'late' })
    expect(deadlineInfo('2026-12-20', '2026-12-22', true).tone).toBe('done')
  })
  it('ordena por fecha y deja lo conseguido al final', () => {
    const list = [obj(1, '2026-01-01', [true]), obj(2, '2027-03-01', [false]), obj(3, '2027-01-01', [])]
    expect(sortObjetivos(list).map((o) => o.id)).toEqual([3, 2, 1])
  })
})
