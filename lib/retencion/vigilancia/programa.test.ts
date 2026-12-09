import { describe, expect, it } from 'vitest'
import { DEFAULT_PROGRAMA, cleanHora, describePrograma, diaSemana, diasEntre, normalizaPrograma, parteToca, proximoParte } from './programa'

const prog = (p: Record<string, unknown>) => normalizaPrograma({ ...DEFAULT_PROGRAMA, ...p })

describe('programa del parte', () => {
  it('limpia las horas', () => {
    expect(cleanHora('8:5')).toBe('08:05')
    expect(cleanHora('23:59')).toBe('23:59')
    expect(cleanHora('24:00')).toBeNull()
    expect(cleanHora('hola')).toBeNull()
  })

  it('con datos raros vuelve a lo de siempre (cada día a las 08:30)', () => {
    expect(normalizaPrograma(null)).toEqual(DEFAULT_PROGRAMA)
    expect(normalizaPrograma({ parte_modo: 'raro', parte_hora: 'x', parte_dias: [] })).toEqual(DEFAULT_PROGRAMA)
  })

  it('no deja mandar el parte antes de las 6:00 ni más de 30 días', () => {
    expect(prog({ parte_hora: '04:00' }).parte_hora).toBe('06:00')
    expect(prog({ parte_cada: 99 }).parte_cada).toBe(30)
    expect(prog({ parte_cada: 1 }).parte_cada).toBe(2)
  })

  it('días de la semana: 2026-12-07 es lunes y 2026-12-13 domingo', () => {
    expect(diaSemana('2026-12-07')).toBe(1)
    expect(diaSemana('2026-12-13')).toBe(7)
    expect(diasEntre('2026-12-01', '2026-12-09')).toBe(8)
  })

  it('diaria: toca todos los días; apagada: ninguno', () => {
    expect(parteToca(prog({}), '2026-12-09')).toBe(true)
    expect(parteToca(prog({ parte_activo: false }), '2026-12-09')).toBe(false)
  })

  it('días concretos: solo lunes y jueves', () => {
    const p = prog({ parte_modo: 'dias', parte_dias: [1, 4] })
    expect(parteToca(p, '2026-12-07')).toBe(true) // lunes
    expect(parteToca(p, '2026-12-08')).toBe(false)
    expect(parteToca(p, '2026-12-10')).toBe(true) // jueves
  })

  it('cada N días cuenta desde el ancla y no manda antes de ella', () => {
    const p = prog({ parte_modo: 'cada_n', parte_cada: 3, parte_ancla: '2026-12-01' })
    expect(['2026-12-01', '2026-12-04', '2026-12-07'].map((d) => parteToca(p, d))).toEqual([true, true, true])
    expect(['2026-12-02', '2026-12-03', '2026-12-05'].map((d) => parteToca(p, d))).toEqual([false, false, false])
    expect(parteToca(p, '2026-11-28')).toBe(false)
  })

  it('el próximo parte: hoy si aún no ha pasado la hora, si no el siguiente día que toque', () => {
    const p = prog({ parte_modo: 'dias', parte_dias: [1, 4], parte_hora: '09:00' })
    expect(proximoParte(p, '2026-12-07', 8 * 60)).toEqual({ dia: '2026-12-07', hora: '09:00' })
    expect(proximoParte(p, '2026-12-07', 9 * 60 + 1)).toEqual({ dia: '2026-12-10', hora: '09:00' })
    expect(proximoParte(prog({ parte_activo: false }), '2026-12-07', 0)).toBeNull()
  })

  it('lo cuenta en una frase', () => {
    expect(describePrograma(prog({}))).toBe('Cada día a las 08:30')
    expect(describePrograma(prog({ parte_modo: 'dias', parte_dias: [1, 2, 3, 4, 5] }))).toBe('De lunes a viernes a las 08:30')
    expect(describePrograma(prog({ parte_modo: 'dias', parte_dias: [1, 3, 5], parte_hora: '9:00' }))).toBe('Lunes, miércoles y viernes a las 09:00')
    expect(describePrograma(prog({ parte_modo: 'dias', parte_dias: [1] }))).toBe('Cada lunes a las 08:30')
    expect(describePrograma(prog({ parte_modo: 'cada_n', parte_cada: 3 }))).toBe('Cada 3 días a las 08:30')
    expect(describePrograma(prog({ parte_activo: false }))).toBe('Parte apagado')
  })
})
