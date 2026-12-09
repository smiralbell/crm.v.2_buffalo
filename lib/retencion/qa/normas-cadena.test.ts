import { describe, expect, it } from 'vitest'
import { filtroHecho, salidasListas, type CadenaNormas } from './normas-cadena'

const base: CadenaNormas = { cargado: true, filtrando: false, fuentes: 2, unif: 'ok', porDecidir: 0 }

describe('orden de los nodos del flujo de normas', () => {
  it('las cajas del final esperan mientras el filtro trabaja', () => {
    expect(salidasListas({ ...base, filtrando: true, unif: 'running' })).toBe(false)
  })
  it('esperan si el filtro no ha corrido nunca o falló', () => {
    expect(salidasListas({ ...base, unif: null })).toBe(false)
    expect(salidasListas({ ...base, unif: 'error' })).toBe(false)
    expect(salidasListas({ ...base, unif: 'stopped' })).toBe(false)
  })
  it('esperan mientras quede algo por decidir', () => {
    expect(filtroHecho({ ...base, porDecidir: 3 })).toBe(false)
    expect(salidasListas({ ...base, porDecidir: 3 })).toBe(false)
  })
  it('se encienden cuando el filtro ha terminado y todo está decidido', () => {
    expect(filtroHecho(base)).toBe(true)
    expect(salidasListas(base)).toBe(true)
  })
  it('sin fuentes que filtrar valen por lo que ya hay, pero no antes de cargar', () => {
    expect(salidasListas({ ...base, fuentes: 0, unif: null })).toBe(true)
    expect(salidasListas({ ...base, fuentes: 0, unif: null, cargado: false })).toBe(false)
  })
})
