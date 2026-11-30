import { describe, expect, it } from 'vitest'
import { fillArgs, findItems, inPeriod, itemsFromPage, parseDate, parseLoose, unverifiableReason } from './census-parse'
import { digestLine, semaforo } from './semaforo'
import type { Coverage, DayMetrics, SourceMap } from './types'

const src: SourceMap = {
  fuente: 'conversaciones',
  servidor: 'agentes',
  list_tool: 'listar_conversaciones',
  list_args: { desde: '{desde}', hasta: '{hasta_fecha}', pagina: '{pagina}' },
  items_path: null,
  id_field: 'id',
  date_field: 'created_at',
  date_filter: true,
  page_mode: 'page',
  page_size: 50,
  detail_tool: 'ver_conversacion',
  detail_id_arg: 'id',
}

const cov = (o: Partial<Coverage> = {}): Coverage => ({
  verificable: true,
  motivo: null,
  total: 10,
  revisadas: 10,
  sin_leer: 0,
  truncado: false,
  por_fuente: {},
  ...o,
})
const met = (o: Partial<DayMetrics> = {}): DayMetrics => ({
  conversaciones: 10,
  revisadas: 10,
  bien: 10,
  incumplen: 0,
  dudosas: 0,
  sin_leer: 0,
  nota_media: 4.5,
  normas_comprobadas: 6,
  incidencias_abiertas: 0,
  incidencias_nuevas: 0,
  tickets_abiertos: 0,
  tickets_urgentes: 0,
  por_resultado: {},
  ...o,
})

describe('recuento: leer lo que devuelve el MCP', () => {
  it('saca el JSON aunque venga con texto alrededor', () => {
    expect(parseLoose('Resultado:\n[{"id":1}]\nfin')).toEqual([{ id: 1 }])
  })

  it('encuentra la lista dentro de la respuesta', () => {
    expect(findItems({ total: 2, data: { items: [{ id: 'a' }, { id: 'b' }] } }, null)).toHaveLength(2)
    expect(findItems({ conversaciones: [{ id: 1 }] }, 'conversaciones')).toHaveLength(1)
  })

  it('cada elemento con su id y su fecha', () => {
    const { items, parsed } = itemsFromPage(JSON.stringify({ items: [{ id: 7, created_at: '2026-11-29T10:00:00Z' }, { nombre: 'sin id' }] }), src)
    expect(parsed).toBe(true)
    expect(items).toEqual([{ fuente: 'conversaciones', id: '7', at: '2026-11-29T10:00:00.000Z', raw: { id: 7, created_at: '2026-11-29T10:00:00Z' } }])
  })

  it('entiende fechas españolas y marcas de tiempo', () => {
    expect(parseDate('29/11/2026 10:30')?.getDate()).toBe(29)
    expect(parseDate(1764410400)?.getUTCFullYear()).toBe(2025)
  })

  it('rellena desde/hasta, página y límite', () => {
    const a = fillArgs(src.list_args, { desde: new Date('2026-11-29T00:00:00Z'), hasta: new Date('2026-11-30T00:00:00Z'), pagina: 2, offset: 50, limite: 50 })
    expect(a).toEqual({ desde: '2026-11-29T00:00:00.000Z', hasta: '2026-11-30', pagina: 2 })
  })

  it('filtra por el día con la fecha de cada elemento', () => {
    const d = new Date('2026-11-29T00:00:00Z')
    const h = new Date('2026-11-30T00:00:00Z')
    expect(inPeriod({ fuente: 'c', id: '1', at: '2026-11-29T12:00:00Z', raw: null }, d, h, false)).toBe(true)
    expect(inPeriod({ fuente: 'c', id: '1', at: '2026-11-28T12:00:00Z', raw: null }, d, h, false)).toBe(false)
    expect(inPeriod({ fuente: 'c', id: '1', at: null, raw: null }, d, h, false)).toBe(false)
  })

  it('sin filtro de fecha ni fecha en la lista, no se puede verificar', () => {
    expect(unverifiableReason({ ...src, date_filter: false, date_field: null })).toMatch(/no se puede saber/)
    expect(unverifiableReason(src)).toBeNull()
  })
})

describe('semáforo con reglas fijas', () => {
  it('verde solo si se han leído todas y no hay nada', () => {
    expect(semaforo({ coverage: cov(), metrics: met(), incumpleAlta: 0 }).estado).toBe('verde')
  })

  it('naranja si queda alguna sin leer, aunque todo lo leído esté bien', () => {
    const r = semaforo({ coverage: cov({ revisadas: 9, sin_leer: 1 }), metrics: met(), incumpleAlta: 0 })
    expect(r.estado).toBe('naranja')
    expect(r.razones).toContain('1 sin poder leer')
  })

  it('gris si no se pueden contar las conversaciones: nunca verde', () => {
    expect(semaforo({ coverage: cov({ verificable: false, motivo: 'sin fecha' }), metrics: met(), incumpleAlta: 0 }).estado).toBe('gris')
  })

  it('rojo con un incumplimiento grave o una incidencia nueva, aunque no se pueda verificar', () => {
    expect(semaforo({ coverage: cov(), metrics: met({ incumplen: 1 }), incumpleAlta: 1 }).estado).toBe('rojo')
    expect(semaforo({ coverage: cov({ verificable: false }), metrics: met({ incidencias_nuevas: 1 }), incumpleAlta: 0 }).estado).toBe('rojo')
  })

  it('la línea del parte dice cuántas se han leído de cuántas', () => {
    expect(digestLine('Vicente', 'verde', cov({ total: 47, revisadas: 47 }), met(), [])).toBe(
      '🟢 Vicente: 47/47 leídas enteras · 6 normas · 0 incumplimientos · 0 errores'
    )
  })
})
