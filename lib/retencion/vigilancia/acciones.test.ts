import { describe, expect, it } from 'vitest'
import { opcionesDeMejora } from './acciones'
import type { ConvReview, Coverage, DayMetrics } from './types'

const cov = (p: Partial<Coverage> = {}): Coverage => ({ verificable: true, motivo: null, total: 10, revisadas: 10, sin_leer: 0, truncado: false, por_fuente: {}, ...p })
const met = (p: Partial<DayMetrics> = {}) => ({ incumplen: 0, dudosas: 0, incidencias_nuevas: 0, tickets_urgentes: 0, ...p }) as DayMetrics
const run = (p: Record<string, unknown> = {}) => ({ status: 'ok' as const, estado: 'naranja' as const, error: null, coverage: cov(), metrics: met(), ...p })
const conv = (p: Partial<ConvReview>): ConvReview => ({ fuente: 'c', conv_id: '1', at: null, veredicto: 'incumple', normas: ['N-1'], gravedad: 'media', motivo: '', nota: null, resultado: null, mejora: null, ...p })

describe('qué hacer cuando algo va mal', () => {
  it('todo bien: nada que hacer', () => {
    expect(opcionesDeMejora(run({ estado: 'verde' }), [])).toEqual([])
  })

  it('una revisión que falló dice cómo repetirla', () => {
    const r = opcionesDeMejora(run({ status: 'error', error: 'MCP caído', coverage: null, metrics: null }), [])
    expect(r).toHaveLength(1)
    expect(r[0]).toContain('Revisar ayer')
  })

  it('sin poder contar: manda a reconectar el MCP', () => {
    const r = opcionesDeMejora(run({ coverage: cov({ verificable: false, motivo: 'sin lista' }), estado: 'gris' }), [])
    expect(r[0]).toContain('Volver a detectar')
  })

  it('la norma que más falla y las mejoras propuestas, sin repetir', () => {
    const convs = [
      conv({ conv_id: '1', normas: ['N-2'], mejora: 'Confirmar el DNI antes de dar cita', hallazgos: [{ codigo: 'N-2', regla: 'Pide el DNI', resultado: 'incumple', porque: '', cita: '' }] }),
      conv({ conv_id: '2', normas: ['N-2'], mejora: 'Confirmar el DNI antes de dar cita' }),
      conv({ conv_id: '3', normas: ['N-1'], mejora: 'Avisar del horario' }),
    ]
    const r = opcionesDeMejora(run({ metrics: met({ incumplen: 3 }) }), convs, 6)
    expect(r[0]).toContain('N-2 es la que más falla (2 contactos)')
    expect(r[0]).toContain('Pide el DNI')
    expect(r.filter((x) => x.startsWith('Mejora propuesta'))).toHaveLength(2)
  })

  it('dudosas, sin leer y tickets: una línea cada uno, con tope', () => {
    const r = opcionesDeMejora(run({ metrics: met({ dudosas: 1, tickets_urgentes: 2 }), coverage: cov({ sin_leer: 3 }) }), [], 3)
    expect(r).toHaveLength(3)
    expect(r[0]).toContain('1 dudosa:')
    expect(r[1]).toContain('3 contactos sin poder leer')
  })
})
