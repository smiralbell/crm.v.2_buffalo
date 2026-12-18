import { beforeEach, describe, expect, it, vi } from 'vitest'

const query = vi.hoisted(() => vi.fn())
vi.mock('@/lib/db', () => ({ query }))
import { dominiosDeCliente, resumenDeProyectos } from './resumen-datos'

const error = (code: string) => Object.assign(new Error(code), { code })

describe('datos del resumen de Retención', () => {
  beforeEach(() => {
    query.mockReset()
  })

  it('junta lo de cada tabla con su proyecto', async () => {
    query.mockImplementation(async (sql: string) => {
      if (sql.includes('retencion_incidents')) return { rows: [{ id: 'b', n: 2 }] }
      if (sql.includes('retencion_vig_runs')) {
        return { rows: [{ id: 'a', day: '2026-12-17', at: new Date(), estado: 'verde', razones: [], coverage: { total: 3, revisadas: 3 }, metrics: null }] }
      }
      return { rows: [] }
    })
    const r = await resumenDeProyectos(['a', 'b'])
    expect(r.get('a')).toMatchObject({ salud: 'bien', incidencias: 0, revision: { total: 3, revisadas: 3 } })
    expect(r.get('b')).toMatchObject({ salud: 'hoy', incidencias: 2, revision: null })
  })

  it('una tabla sin crear sale vacía, pero otro fallo no se esconde', async () => {
    query.mockRejectedValue(error('42P01'))
    expect((await resumenDeProyectos(['a'])).get('a')).toMatchObject({ salud: 'sin_datos', incidencias: 0 })
    query.mockRejectedValue(error('57P01'))
    await expect(resumenDeProyectos(['a'])).rejects.toThrow()
  })

  it('la web puesta a mano manda sobre la del correo', async () => {
    query.mockImplementation(async (sql: string) => {
      if (sql.includes('SELECT proyecto_id')) return { rows: [{ id: 'a', dominio: 'buena.es' }] }
      if (sql.includes('FROM proyectos')) return { rows: [{ id: 'a', lead: 'x@correo.es', proyecto: null }, { id: 'b', lead: 'x@gmail.com', proyecto: 'y@otra.es' }] }
      return { rows: [] }
    })
    const d = await dominiosDeCliente(['a', 'b'])
    expect(d.get('a')).toBe('buena.es')
    expect(d.get('b')).toBe('otra.es')
  })
})
