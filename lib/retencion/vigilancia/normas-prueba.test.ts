import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/db', () => ({ query: vi.fn() }))

import { elegirMuestra, parsePruebaConv, resumenPrueba, type PruebaItem } from './normas-prueba'

const conv = (i: number) => ({ fuente: 'whatsapp', conv_id: `c${i}`, at: '2026-12-01T10:00:00.000Z' })
const mk = (i: number, resultado: PruebaItem['resultado'], comprobable = true): PruebaItem => ({ conv: conv(i), resultado, porque: `p${i}`, cita: resultado === 'incumple' ? `cita ${i}` : null, comprobable })
const lista = (n: number, r: PruebaItem['resultado']) => Array.from({ length: n }, (_, i) => mk(i, r))

describe('elegirMuestra', () => {
  it('reparte la muestra por todo el periodo', () => {
    const todas = Array.from({ length: 100 }, (_, i) => i)
    const m = elegirMuestra(todas, 10)
    expect(m).toHaveLength(10)
    expect(m[0]).toBe(0)
    expect(m[9]).toBeGreaterThan(80)
    expect(new Set(m).size).toBe(10)
  })
  it('si hay menos que las pedidas, devuelve todas', () => {
    expect(elegirMuestra([1, 2, 3], 10)).toEqual([1, 2, 3])
    expect(elegirMuestra([], 5)).toEqual([])
  })
})

describe('parsePruebaConv', () => {
  const texto = 'Agente: Te lo confirmo por escrito, son 120 euros al mes.'
  it('un fallo con cita real se mantiene', () => {
    const r = parsePruebaConv({ resultado: 'incumple', porque: 'da precio', cita: 'son 120 euros al mes', comprobable: true }, texto)
    expect(r.resultado).toBe('incumple')
    expect(r.cita).toContain('120 euros')
  })
  it('un fallo con la cita inventada baja a duda', () => {
    const r = parsePruebaConv({ resultado: 'incumple', porque: 'da precio', cita: 'cuesta cincuenta mil pesetas exactamente', comprobable: true }, texto)
    expect(r.resultado).toBe('duda')
    expect(r.porque).toMatch(/no aparece/)
  })
  it('un resultado raro se queda en duda', () => {
    expect(parsePruebaConv({ resultado: 'quizá' }, texto).resultado).toBe('duda')
  })
  it('no_aplica y cumple no llevan cita', () => {
    expect(parsePruebaConv({ resultado: 'cumple', cita: 'algo' }, texto).cita).toBeNull()
  })
})

describe('resumenPrueba', () => {
  it('con pocas conversaciones no concluye', () => {
    expect(resumenPrueba(lista(3, 'cumple'), 20).veredicto).toBe('sin_datos')
    expect(resumenPrueba([], 20).lectura).toMatch(/No se pudo leer/)
  })
  it('cuenta cuántas habrían fallado y da ejemplos', () => {
    const items = [...lista(3, 'incumple'), ...lista(2, 'duda'), ...lista(5, 'cumple'), ...lista(10, 'no_aplica')]
    const r = resumenPrueba(items, 20)
    expect(r.incumplen).toBe(3)
    expect(r.dudas).toBe(2)
    expect(r.leidas).toBe(20)
    expect(r.veredicto).toBe('salta')
    expect(r.lectura).toContain('3 de 20')
    expect(r.ejemplos[0].resultado).toBe('incumple')
    expect(r.ejemplos.length).toBeLessThanOrEqual(4)
  })
  it('avisa si salta en muchas', () => {
    const r = resumenPrueba([...lista(8, 'incumple'), ...lista(4, 'cumple'), ...lista(8, 'no_aplica')], 20)
    expect(r.veredicto).toBe('salta_mucho')
  })
  it('detecta una norma que nunca sale', () => {
    expect(resumenPrueba(lista(15, 'no_aplica'), 15).veredicto).toBe('no_aplica')
  })
  it('detecta una norma que no se puede comprobar leyendo', () => {
    const items = [...Array.from({ length: 10 }, (_, i) => mk(i, 'duda', false)), ...lista(4, 'no_aplica')]
    expect(resumenPrueba(items, 14).veredicto).toBe('no_comprobable')
  })
  it('si no falla ninguna, se cumple', () => {
    expect(resumenPrueba([...lista(6, 'cumple'), ...lista(8, 'no_aplica')], 14).veredicto).toBe('se_cumple')
  })
})
