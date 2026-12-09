import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/db', () => ({ query: vi.fn() }))

import { datosParaIA, lecturaStats, saludNorma, statsDesdeFilas, type ConvStatRow, type NormaStats } from './normas-stats'

const h = (codigo: string) => ({ codigo, regla: null, resultado: 'incumple' as const, porque: null, cita: null })
const fila = (veredicto: string, codes: string[], verificacion: string | null = null, at = '2026-12-01T10:00:00.000Z'): ConvStatRow => ({
  veredicto,
  verificacion,
  hallazgos: codes.length ? codes.map(h) : null,
  at,
})

describe('statsDesdeFilas', () => {
  it('cuenta confirmados, falsas alarmas y dudas por norma', () => {
    const rows: ConvStatRow[] = [
      fila('incumple', ['N-1'], 'Confirmado por un segundo auditor.'),
      fila('dudosa', ['N-1'], 'Un segundo auditor no lo confirmó: la cita no está.'),
      fila('dudosa', ['N-1']),
      fila('bien', []),
      fila('incumple', ['N-2', 'N-1'], 'Confirmado por un segundo auditor.', '2026-12-05T10:00:00.000Z'),
    ]
    const st = statsDesdeFilas(rows)
    expect(st.revisadas).toBe(5)
    expect(st.porNorma['N-1']).toMatchObject({ avisos: 4, confirmados: 2, falsas_alarmas: 1, dudas: 1, ultimo: '2026-12-05T10:00:00.000Z' })
    expect(st.porNorma['N-2']).toMatchObject({ avisos: 1, confirmados: 1 })
  })

  it('una norma repetida dentro de la misma conversación cuenta una sola vez', () => {
    const st = statsDesdeFilas([fila('incumple', ['N-1', 'N-1'])])
    expect(st.porNorma['N-1'].avisos).toBe(1)
  })

  it('ignora hallazgos sin código', () => {
    const st = statsDesdeFilas([fila('incumple', [''])])
    expect(Object.keys(st.porNorma)).toHaveLength(0)
  })
})

describe('saludNorma', () => {
  const mk = (avisos: number, falsas = 0, conf = avisos - falsas): NormaStats => ({ code: 'N-1', avisos, confirmados: conf, falsas_alarmas: falsas, dudas: 0, ultimo: null })

  it('sin avisos: «no salta» solo con suficientes conversaciones', () => {
    expect(saludNorma(undefined, 200)).toBe('no_salta')
    expect(saludNorma(undefined, 12)).toBe('sin_datos')
  })
  it('con pocas conversaciones no juzga', () => {
    expect(saludNorma(mk(3, 3), 6)).toBe('sin_datos')
  })
  it('detecta muchas falsas alarmas', () => {
    expect(saludNorma(mk(10, 8), 200)).toBe('falsas_alarmas')
  })
  it('detecta una norma que salta en más de una de cada cuatro', () => {
    expect(saludNorma(mk(60, 5), 200)).toBe('salta_mucho')
  })
  it('lo demás es normal', () => {
    expect(saludNorma(mk(5, 1), 200)).toBe('normal')
  })
})

describe('textos', () => {
  it('lecturaStats resume los números', () => {
    const txt = lecturaStats({ code: 'N-1', avisos: 12, confirmados: 8, falsas_alarmas: 3, dudas: 1, ultimo: null }, 200)
    expect(txt).toContain('12 avisos en 200 conversaciones')
    expect(txt).toContain('8 confirmados')
    expect(txt).toContain('3 falsas alarmas')
  })
  it('datosParaIA no inventa nada sin datos suficientes', () => {
    expect(datosParaIA(undefined, 5)).toBeNull()
    expect(datosParaIA(undefined, 300)).toContain('No ha avisado')
  })
})
